"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { clientSchema, policySchema } from "./schema";
import {
  toUTCNoonDate,
  buildPolicyReceiptsDrafts,
} from "./dateUtils";
import {
  classifyPolicyRamo,
  canonicalCompanyName,
  resolveImportedRowRamo,
} from "@/lib/ramosCatalog";
import {
  normalizePolicyNumberKey,
  normalizePersonNameKey,
  normalizeEmailKey,
  findMatchingPolicyInList,
  type PolicyLookupRecord,
} from "@/lib/policyDedupe";
import { z } from "zod";
import { put, del } from "@vercel/blob";

async function getSessionContext(requestedAgencyId?: string | null) {
  const session = await auth();
  if (!session?.user?.id) throw new Error("No autorizado");

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, agencyId: true },
  });

  const role = dbUser?.role || session.user.role || "AGENTE";
  const impersonateId =
    role === "SUPER_ADMIN" ? cookies().get("impersonateAgencyId")?.value : undefined;
  const superAdminRequestedAgency =
    role === "SUPER_ADMIN" &&
    requestedAgencyId &&
    requestedAgencyId !== "ALL" &&
    requestedAgencyId !== "DEFAULT"
      ? requestedAgencyId
      : undefined;
  const agencyId = (superAdminRequestedAgency ||
    impersonateId ||
    session.user.agencyId ||
    dbUser?.agencyId ||
    "aacom") as string;
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";

  return {
    userId: session.user.id,
    role,
    agencyId,
    isAdmin,
  };
}

async function shouldAutoApproveForActor(agencyId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  try {
    const cfg = await prisma.setting.findUnique({
      where: { key: `ranking_config_${agencyId}` },
    });
    if (!cfg?.value) return true;
    const parsed = JSON.parse(cfg.value);
    if (parsed && parsed.requireAdminApproval === true) {
      return false;
    }
  } catch {
    // Fallback seguro: reflejo inmediato
  }
  return true;
}

export async function getCarteraFormCatalogs(targetAgencyId?: string) {
  const ctx = await getSessionContext(targetAgencyId);

  const [agencyAgents, agencyCompanies] = await Promise.all([
    prisma.user.findMany({
      where: {
        agencyId: ctx.agencyId,
        active: true,
        role: { in: ["AGENTE", "AGENTE_LITE", "ADMIN", "SUPER_ADMIN"] },
      },
      select: { id: true, name: true, email: true, role: true },
      orderBy: [{ name: "asc" }, { email: "asc" }],
    }),
    prisma.insuranceCompany.findMany({
      where: { agencyId: ctx.agencyId },
      select: { id: true, name: true, active: true, color: true },
      orderBy: [{ active: "desc" }, { order: "asc" }, { name: "asc" }],
    }),
  ]);

  return {
    isAdmin: ctx.isAdmin,
    currentUserId: ctx.userId,
    agencyId: ctx.agencyId,
    agencyAgents: agencyAgents.map((a) => ({
      id: a.id,
      name: a.name || a.email,
      email: a.email,
      role: a.role,
    })),
    agencyCompanies,
  };
}

function inferRamoAndVigencia(
  product?: string | null,
  company?: string | null,
  explicitRamo?: string | null,
  explicitTipo?: string | null,
  explicitSubRamo?: string | null,
  explicitVidaObjetivo?: string | null,
  observations?: string | null,
  contractor?: string | null
) {
  const resolved = resolveImportedRowRamo({
    ramo: explicitRamo,
    subRamo: explicitSubRamo,
    vidaObjetivo: explicitVidaObjetivo,
    product,
    insuranceCompany: company,
    observations,
    contractor,
    explicitTipoVigencia: explicitTipo,
  });

  return {
    ramo: resolved.ramo,
    subRamo: resolved.subRamo,
    vidaObjetivo: resolved.vidaObjetivo,
    tipoVigencia: resolved.tipoVigencia,
  };
}

/**
 * Genera o sincroniza los recibos del ciclo anual en curso para una póliza.
 */
export async function syncReceiptsForPolicy(
  policy: any,
  options: { autoMarkHistoricalPaid?: boolean; replacePending?: boolean } = {}
) {
  if (!policy?.id || policy.isArchived) return;
  if (policy.status === "CANCELADA" || policy.status === "TERMINADA") return;

  const drafts = buildPolicyReceiptsDrafts(policy, {
    autoMarkHistoricalPaid: options.autoMarkHistoricalPaid ?? false,
  });

  if (drafts.length === 0) return;

  if (options.replacePending) {
    // Si cambió la prima o forma de pago, borrar recibos aún no pagados del año actual para regenerarlos
    await prisma.policyReceipt.deleteMany({
      where: {
        policyId: policy.id,
        status: { in: ["PENDIENTE", "EN_GRACIA", "POR_CONFIRMAR"] },
      },
    });
  }

  await prisma.policyReceipt.createMany({
    data: drafts,
    skipDuplicates: true,
  });
}

/**
 * Asegura que todas las pólizas activas de la lista tengan su calendario de recibos generado.
 */
export async function ensurePoliciesHaveReceipts(policies: any[]) {
  const policiesWithoutReceipts = policies.filter(
    (p) =>
      !p.isArchived &&
      p.status !== "CANCELADA" &&
      p.status !== "TERMINADA" &&
      (!p.receipts || p.receipts.length === 0)
  );

  if (policiesWithoutReceipts.length === 0) return false;

  const allDrafts = policiesWithoutReceipts.flatMap((p) =>
    buildPolicyReceiptsDrafts(p, { autoMarkHistoricalPaid: true })
  );

  if (allDrafts.length > 0) {
    await prisma.policyReceipt.createMany({
      data: allDrafts,
      skipDuplicates: true,
    });
    return true;
  }

  return false;
}

/**
 * Marca un recibo como PAGADO en Pesos (MXN), actualiza el estatus de la póliza a VIGENTE y
 * alimenta en vivo Producción y Primas + Ranking directamente desde Mi Cartera
 * (sin duplicar ni mutar filas históricas de AgentEmission).
 */
export async function markReceiptAsPaid(data: {
  receiptId: string;
  paidDate?: string;
  paidAmount?: number | null;
  paymentNotes?: string;
}) {
  const ctx = await getSessionContext();

  const receipt = await prisma.policyReceipt.findFirst({
    where: ctx.isAdmin
      ? { id: data.receiptId, agencyId: ctx.agencyId }
      : {
          id: data.receiptId,
          OR: [{ userId: ctx.userId }, { policy: { sharedWithUserId: ctx.userId } }],
        },
    include: {
      policy: {
        include: { client: true },
      },
    },
  });

  if (!receipt) {
    throw new Error("Recibo no encontrado o sin permisos");
  }

  const paidAtDate = toUTCNoonDate(data.paidDate) || new Date();
  const policy = receipt.policy;
  const resolvedPaidAmount =
    data.paidAmount !== undefined &&
    data.paidAmount !== null &&
    !isNaN(Number(data.paidAmount)) &&
    Number(data.paidAmount) > 0
      ? Number(data.paidAmount)
      : Number(receipt.amount) || 0;

  const adminApproved = await shouldAutoApproveForActor(
    policy.agencyId || ctx.agencyId,
    ctx.isAdmin
  );

  const updatedReceipt = await prisma.policyReceipt.update({
    where: { id: receipt.id },
    data: {
      status: "PAGADO",
      paidAt: paidAtDate,
      paidAmount: resolvedPaidAmount,
      adminApproved: policy.adminApproved === false ? adminApproved : true,
      paymentNotes: data.paymentNotes?.trim() || receipt.paymentNotes || null,
      updatedAt: new Date(),
    },
  });

  // Si la póliza estaba en riesgo o por confirmar, devolverla a VIGENTE al recibir el pago
  if (policy.status === "EN_RIESGO" || policy.status === "POR_CONFIRMAR") {
    await prisma.policy.update({
      where: { id: policy.id },
      data: { status: "VIGENTE" },
    });
  }

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (policy.clientId) revalidatePath(`/cartera/clientes/${policy.clientId}`);
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");

  return {
    success: true,
    receipt: updatedReceipt,
    syncedToProduction: true,
  };
}

/**
 * Cambia el estatus de un recibo (ej. deshacer pago a PENDIENTE o marcar como NO_PAGADO).
 */
export async function updateReceiptStatus(data: {
  receiptId: string;
  status: "PENDIENTE" | "EN_GRACIA" | "POR_CONFIRMAR" | "NO_PAGADO";
}) {
  const ctx = await getSessionContext();

  const receipt = await prisma.policyReceipt.findFirst({
    where: ctx.isAdmin
      ? { id: data.receiptId, agencyId: ctx.agencyId }
      : { id: data.receiptId, userId: ctx.userId },
    include: { policy: true },
  });

  if (!receipt) {
    throw new Error("Recibo no encontrado o sin permisos");
  }

  const updated = await prisma.policyReceipt.update({
    where: { id: receipt.id },
    data: {
      status: data.status,
      paidAt: null,
      paidAmount: null,
      syncedEmissionId: null,
      updatedAt: new Date(),
    },
  });

  // Si se marca explícitamente como NO_PAGADO, poner la póliza en POR_CONFIRMAR / EN_RIESGO
  if (data.status === "NO_PAGADO" && receipt.policy.status === "VIGENTE") {
    await prisma.policy.update({
      where: { id: receipt.policyId },
      data: { status: "POR_CONFIRMAR" },
    });
  }

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (receipt.policy.clientId) {
    revalidatePath(`/cartera/clientes/${receipt.policy.clientId}`);
  }
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");

  return { success: true, receipt: updated };
}

export async function togglePolicyAdminApproval(policyId: string, approved: boolean) {
  const ctx = await getSessionContext();
  if (!ctx.isAdmin) {
    throw new Error("Solo un Administrador puede aprobar o desaprobar pólizas.");
  }

  const existing = await prisma.policy.findFirst({
    where: { id: policyId, agencyId: ctx.agencyId, isArchived: false },
  });
  if (!existing) throw new Error("Póliza no encontrada en tu agencia.");

  await prisma.$transaction([
    prisma.policy.update({
      where: { id: policyId },
      data: { adminApproved: approved },
    }),
    prisma.policyReceipt.updateMany({
      where: { policyId },
      data: { adminApproved: approved },
    }),
  ]);

  revalidatePath("/cartera");
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");
  return { success: true, adminApproved: approved };
}

export async function togglePolicyRenewalFlag(policyId: string, isRenewalCapture: boolean) {
  const ctx = await getSessionContext();

  const existing = await prisma.policy.findFirst({
    where: ctx.isAdmin
      ? { id: policyId, agencyId: ctx.agencyId, isArchived: false }
      : { id: policyId, userId: ctx.userId, isArchived: false },
  });
  if (!existing) throw new Error("Póliza no encontrada o sin permisos.");

  await prisma.policy.update({
    where: { id: policyId },
    data: {
      isRenewalCapture,
      subStatus: isRenewalCapture ? "RENOVACION" : (existing.subStatus === "RENOVACION" ? null : existing.subStatus),
    },
  });

  revalidatePath("/cartera");
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");
  return { success: true, isRenewalCapture };
}

export async function getClients() {
  const ctx = await getSessionContext();

  const whereClause: any = { isArchived: false };
  if (ctx.isAdmin) {
    whereClause.agencyId = ctx.agencyId;
  } else {
    whereClause.userId = ctx.userId;
  }

  return await prisma.client.findMany({
    where: whereClause,
    include: {
      policies: { where: { isArchived: false } },
      user: { select: { name: true } },
    },
    orderBy: { name: "asc" },
  });
}

export async function getClientById(id: string) {
  const ctx = await getSessionContext();

  return await prisma.client.findFirst({
    where: ctx.isAdmin
      ? { id, agencyId: ctx.agencyId, isArchived: false }
      : { id, userId: ctx.userId, isArchived: false },
    include: {
      policies: {
        where: { isArchived: false },
        include: {
          receipts: { orderBy: [{ policyYear: "asc" }, { receiptNumber: "asc" }] },
        },
      },
    },
  });
}

export async function createClient(data: z.infer<typeof clientSchema>) {
  const ctx = await getSessionContext();
  const parsed = clientSchema.parse(data);

  if (ctx.agencyId === "demo-agency-id") {
    const clientCount = await prisma.client.count({
      where: { agencyId: "demo-agency-id", isArchived: false },
    });
    if (clientCount >= 5) {
      throw new Error(
        "Límite de demostración alcanzado (máx. 5 clientes). Adquiere una suscripción para uso ilimitado."
      );
    }
  }

  const client = await prisma.client.create({
    data: {
      agencyId: ctx.agencyId,
      name: parsed.name.trim(),
      email: parsed.email?.trim() || null,
      phone: parsed.phone?.trim() || null,
      birthDate: toUTCNoonDate(parsed.birthDate),
      rfc: parsed.rfc?.trim().toUpperCase() || null,
      curp: parsed.curp?.trim().toUpperCase() || null,
      notes: parsed.notes?.trim() || null,
      userId: ctx.userId,
    },
  });

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  return client;
}

export async function updateClient(id: string, data: z.infer<typeof clientSchema>) {
  const ctx = await getSessionContext();
  const parsed = clientSchema.parse(data);

  const existing = await prisma.client.findFirst({
    where: ctx.isAdmin
      ? { id, agencyId: ctx.agencyId }
      : { id, userId: ctx.userId },
  });
  if (!existing) throw new Error("Cliente no encontrado o sin permisos");

  const client = await prisma.client.update({
    where: { id },
    data: {
      name: parsed.name.trim(),
      email: parsed.email?.trim() || null,
      phone: parsed.phone?.trim() || null,
      birthDate: toUTCNoonDate(parsed.birthDate),
      rfc: parsed.rfc !== undefined ? (parsed.rfc?.trim().toUpperCase() || null) : existing.rfc,
      curp: parsed.curp !== undefined ? (parsed.curp?.trim().toUpperCase() || null) : existing.curp,
      notes: parsed.notes !== undefined ? (parsed.notes?.trim() || null) : existing.notes,
    },
  });

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  revalidatePath(`/cartera/clientes/${id}`);
  return client;
}

export async function saveClientBirthdayWhatsAppConfig(input: {
  clientId: string;
  phone?: string | null;
  birthdayAutoWhatsApp?: boolean;
  birthdayCustomMessage?: string | null;
  lastBirthdayGreetingYear?: number | null;
}) {
  const ctx = await getSessionContext();

  const existing = await prisma.client.findFirst({
    where: ctx.isAdmin
      ? { id: input.clientId, agencyId: ctx.agencyId }
      : { id: input.clientId, agencyId: ctx.agencyId, userId: ctx.userId },
  });

  if (!existing) {
    return {
      success: false as const,
      code: "NOT_FOUND" as const,
      error: "Cliente no encontrado o sin permisos.",
    };
  }

  const nextPhone =
    input.phone !== undefined ? input.phone?.trim() || null : existing.phone;
  const cleanDigits = (nextPhone || "").replace(/\D/g, "");

  if (input.birthdayAutoWhatsApp === true && cleanDigits.length < 10) {
    return {
      success: false as const,
      code: "MISSING_PHONE" as const,
      error:
        "Necesitas capturar un número de WhatsApp válido (mínimo 10 dígitos) antes de activar la automatización.",
    };
  }

  const updateData: Record<string, any> = {};
  if (input.phone !== undefined) {
    updateData.phone = nextPhone;
  }
  if (input.birthdayAutoWhatsApp !== undefined) {
    updateData.birthdayAutoWhatsApp = Boolean(input.birthdayAutoWhatsApp);
  }
  if (input.birthdayCustomMessage !== undefined) {
    updateData.birthdayCustomMessage =
      input.birthdayCustomMessage?.trim() || null;
  }
  if (input.lastBirthdayGreetingYear !== undefined) {
    updateData.lastBirthdayGreetingYear = input.lastBirthdayGreetingYear;
  }

  const updated = await prisma.client.update({
    where: { id: existing.id },
    data: updateData,
  });

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  revalidatePath(`/cartera/clientes/${existing.id}`);

  return {
    success: true as const,
    client: updated,
  };
}

export async function deleteClient(id: string) {
  const ctx = await getSessionContext();

  const existing = await prisma.client.findFirst({
    where: ctx.isAdmin
      ? { id, agencyId: ctx.agencyId }
      : { id, userId: ctx.userId },
    include: { policies: true },
  });
  if (!existing) throw new Error("Cliente no encontrado o sin permisos");

  const now = new Date();
  await prisma.$transaction([
    prisma.policy.updateMany({
      where: { clientId: id },
      data: { isArchived: true, deletedAt: now },
    }),
    prisma.client.update({
      where: { id },
      data: { isArchived: true, deletedAt: now },
    }),
  ]);

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  return { success: true };
}

export async function getPolicies() {
  const ctx = await getSessionContext();

  const whereClause: any = { isArchived: false };
  if (ctx.isAdmin) {
    whereClause.agencyId = ctx.agencyId;
  } else {
    whereClause.OR = [
      { userId: ctx.userId },
      { sharedWithUserId: ctx.userId },
    ];
  }

  return await prisma.policy.findMany({
    where: whereClause,
    include: {
      client: true,
      user: { select: { name: true } },
      sharedWithUser: { select: { id: true, name: true } },
      receipts: { orderBy: [{ policyYear: "asc" }, { receiptNumber: "asc" }] },
    },
    orderBy: { renewalDate: "asc" },
  });
}

async function resolveAgencyMemberId(agencyId: string, candidateId?: string | null): Promise<string | null> {
  if (!candidateId || !candidateId.trim()) return null;
  const user = await prisma.user.findFirst({
    where: { id: candidateId.trim(), agencyId, active: true },
    select: { id: true },
  });
  return user?.id || null;
}

async function findAgencyDuplicatePolicy(
  agencyId: string,
  policyNumber: string,
  insuranceCompany?: string | null,
  excludePolicyId?: string
) {
  const trimmed = String(policyNumber || "").trim();
  if (!trimmed) return null;

  const policies = await prisma.policy.findMany({
    where: { agencyId },
    select: {
      id: true,
      policyNumber: true,
      insuranceCompany: true,
      contractor: true,
      userId: true,
      pdfUrl: true,
      annualPremium: true,
      isArchived: true,
      user: { select: { name: true, email: true } },
    },
  });

  const lookupList: PolicyLookupRecord[] = policies.map((p) => ({
    id: p.id,
    policyNumber: p.policyNumber,
    insuranceCompany: p.insuranceCompany,
    contractor: p.contractor,
    userId: p.userId,
    ownerName: p.user?.name || p.user?.email || null,
    pdfUrl: p.pdfUrl,
    annualPremium: p.annualPremium,
    isArchived: p.isArchived,
  }));

  return findMatchingPolicyInList(
    lookupList,
    trimmed,
    insuranceCompany,
    excludePolicyId
  );
}

export async function createPolicy(
  data: z.infer<typeof policySchema>,
  targetAgencyId?: string
) {
  const ctx = await getSessionContext(targetAgencyId);
  const parsed = policySchema.parse(data);

  let ownerUserId = ctx.userId;

  if (parsed.clientId) {
    const clientExists = await prisma.client.findFirst({
      where: ctx.isAdmin
        ? { id: parsed.clientId, agencyId: ctx.agencyId }
        : { id: parsed.clientId, userId: ctx.userId },
    });
    if (!clientExists) throw new Error("Cliente no encontrado");
    ownerUserId = clientExists.userId;
  }

  // Si un Admin asigna explícitamente un Agente Titular de la agencia, usarlo
  if (ctx.isAdmin && parsed.ownerAgentId) {
    const validOwner = await resolveAgencyMemberId(ctx.agencyId, parsed.ownerAgentId);
    if (validOwner) ownerUserId = validOwner;
  }

  // Validar co-agente en póliza compartida (solo dentro de la misma agencia y distinto al titular)
  let validSharedUserId: string | null = null;
  let validSharedPct = 0;
  if (parsed.sharedWithUserId && Number(parsed.sharedPercentage) > 0) {
    const candidateShared = await resolveAgencyMemberId(ctx.agencyId, parsed.sharedWithUserId);
    if (candidateShared && candidateShared !== ownerUserId) {
      validSharedUserId = candidateShared;
      validSharedPct = Math.min(100, Math.max(0, Number(parsed.sharedPercentage) || 0));
    }
  }

  if (ctx.agencyId === "demo-agency-id") {
    const policyCount = await prisma.policy.count({
      where: { agencyId: "demo-agency-id", isArchived: false },
    });
    if (policyCount >= 5) {
      throw new Error(
        "Límite de demostración alcanzado (máx. 5 pólizas). Adquiere una suscripción para uso ilimitado."
      );
    }
  }

  const effectiveDateUTC = toUTCNoonDate(parsed.effectiveDate);
  const renewalDateUTC = toUTCNoonDate(parsed.renewalDate);

  const annivDay =
    parsed.anniversaryDay ||
    (effectiveDateUTC ? effectiveDateUTC.getUTCDate() : null);
  const annivMonth =
    parsed.anniversaryMonth ||
    (effectiveDateUTC ? effectiveDateUTC.getUTCMonth() + 1 : null);

  const { ramo, subRamo, vidaObjetivo, tipoVigencia } = inferRamoAndVigencia(
    parsed.product,
    parsed.insuranceCompany,
    parsed.ramo,
    parsed.tipoVigencia,
    parsed.subRamo,
    parsed.vidaObjetivo
  );

  const cleanCompany = parsed.insuranceCompany?.trim()
    ? canonicalCompanyName(parsed.insuranceCompany.trim())
    : null;

  const duplicate = await findAgencyDuplicatePolicy(
    ctx.agencyId,
    parsed.policyNumber,
    cleanCompany
  );
  if (duplicate) {
    const ownerLabel = duplicate.match.ownerName || "un agente de tu promotoría";
    if (duplicate.match.userId === ctx.userId || ctx.isAdmin) {
      throw new Error(
        `La póliza ${duplicate.match.policyNumber} ya existe en la cartera (${duplicate.matchType === "NORMALIZED" ? "coincidencia por folio normalizado" : "folio exacto"}, titular: ${ownerLabel}). Puedes editarla o adjuntarle su PDF directamente.`
      );
    }
    throw new Error(
      `La póliza ${duplicate.match.policyNumber} ya está registrada en tu promotoría a nombre de ${ownerLabel}. Solicita al administrador reasignarla o compartirla.`
    );
  }

  const adminApproved = await shouldAutoApproveForActor(ctx.agencyId, ctx.isAdmin);
  const isRenewal = Boolean(parsed.isRenewalCapture) || parsed.subStatus === "RENOVACION";

  let policy: Awaited<ReturnType<typeof prisma.policy.create>>;
  try {
    policy = await prisma.policy.create({
      data: {
        agencyId: ctx.agencyId,
        policyNumber: parsed.policyNumber.trim(),
        clientId: parsed.clientId || null,
        contractor: parsed.contractor?.trim() || null,
        insured: parsed.insured?.trim() || null,
        product: parsed.product?.trim() || null,
        insuranceCompany: cleanCompany,
        ramo,
        subRamo,
        vidaObjetivo,
        tipoVigencia,
        currency: parsed.currency || "MXN",
        originalPremium: parsed.originalPremium ?? null,
        status: parsed.status || "VIGENTE",
        subStatus: isRenewal ? "RENOVACION" : (parsed.subStatus || null),
        isRenewalCapture: isRenewal,
        adminApproved,
        sharedWithUserId: validSharedUserId,
        sharedPercentage: validSharedPct,
        effectiveDate: effectiveDateUTC,
        renewalDate: renewalDateUTC,
        anniversaryDay: annivDay,
        anniversaryMonth: annivMonth,
        annualPremium: parsed.annualPremium || 0,
        paymentMethod: parsed.paymentMethod || "Anual",
        approximateCommission: parsed.approximateCommission || 0,
        approximateBonus: parsed.approximateBonus || 0,
        observations: parsed.observations?.trim() || null,
        pdfUrl: parsed.pdfUrl || null,
        userId: ownerUserId,
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new Error(
        `La póliza ${parsed.policyNumber.trim()} ya fue registrada en tu promotoría (posible envío duplicado simultáneo).`
      );
    }
    throw err;
  }

  // Generar recibos del ciclo actual SIN auto-marcar pagados si no fue confirmado
  await syncReceiptsForPolicy(policy, { autoMarkHistoricalPaid: false });

  // Si el usuario marcó "Primer recibo ya pagado", registrar el pago exacto en el Recibo #1
  if (parsed.firstReceiptPaid) {
    const firstReceipt = await prisma.policyReceipt.findFirst({
      where: { policyId: policy.id },
      orderBy: [{ policyYear: "asc" }, { receiptNumber: "asc" }],
    });
    if (firstReceipt) {
      const paidAt =
        toUTCNoonDate(parsed.firstReceiptPaidDate) ||
        effectiveDateUTC ||
        new Date();
      const paidAmount =
        parsed.firstReceiptPaidAmount !== undefined &&
        parsed.firstReceiptPaidAmount !== null &&
        Number(parsed.firstReceiptPaidAmount) > 0
          ? Number(parsed.firstReceiptPaidAmount)
          : Number(firstReceipt.amount) || 0;

      await prisma.policyReceipt.update({
        where: { id: firstReceipt.id },
        data: {
          status: "PAGADO",
          paidAt,
          paidAmount,
          adminApproved,
          paymentNotes: "Primer recibo marcado como pagado al capturar póliza",
        },
      });
    }
  }

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (parsed.clientId) revalidatePath(`/cartera/clientes/${parsed.clientId}`);
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");
  return policy;
}

export async function updatePolicy(id: string, data: z.infer<typeof policySchema>) {
  const ctx = await getSessionContext();
  const parsed = policySchema.parse(data);

  const existing = await prisma.policy.findFirst({
    where: ctx.isAdmin
      ? { id, agencyId: ctx.agencyId }
      : { id, userId: ctx.userId },
  });
  if (!existing) throw new Error("Póliza no encontrada o sin permisos");

  let nextOwnerUserId = existing.userId;
  if (ctx.isAdmin && parsed.ownerAgentId) {
    const validOwner = await resolveAgencyMemberId(ctx.agencyId, parsed.ownerAgentId);
    if (validOwner) nextOwnerUserId = validOwner;
  }

  let validSharedUserId: string | null = null;
  let validSharedPct = 0;
  if (parsed.sharedWithUserId && Number(parsed.sharedPercentage) > 0) {
    const candidateShared = await resolveAgencyMemberId(ctx.agencyId, parsed.sharedWithUserId);
    if (candidateShared && candidateShared !== nextOwnerUserId) {
      validSharedUserId = candidateShared;
      validSharedPct = Math.min(100, Math.max(0, Number(parsed.sharedPercentage) || 0));
    }
  }

  const effectiveDateUTC = toUTCNoonDate(parsed.effectiveDate);
  const renewalDateUTC = toUTCNoonDate(parsed.renewalDate);

  const annivDay =
    parsed.anniversaryDay ||
    (effectiveDateUTC ? effectiveDateUTC.getUTCDate() : existing.anniversaryDay);
  const annivMonth =
    parsed.anniversaryMonth ||
    (effectiveDateUTC ? effectiveDateUTC.getUTCMonth() + 1 : existing.anniversaryMonth);

  const { ramo, subRamo, vidaObjetivo, tipoVigencia } = inferRamoAndVigencia(
    parsed.product,
    parsed.insuranceCompany,
    parsed.ramo,
    parsed.tipoVigencia,
    parsed.subRamo,
    parsed.vidaObjetivo
  );

  const paymentOrPremiumChanged =
    existing.paymentMethod !== (parsed.paymentMethod || null) ||
    existing.annualPremium !== (parsed.annualPremium || 0) ||
    existing.effectiveDate?.getTime() !== effectiveDateUTC?.getTime();

  const cleanCompany = parsed.insuranceCompany?.trim()
    ? canonicalCompanyName(parsed.insuranceCompany.trim())
    : null;

  if (
    parsed.policyNumber.trim().toLowerCase() !==
    existing.policyNumber.trim().toLowerCase()
  ) {
    const duplicate = await findAgencyDuplicatePolicy(
      ctx.agencyId,
      parsed.policyNumber,
      cleanCompany,
      id
    );
    if (duplicate) {
      throw new Error(
        `Ya existe otra póliza en tu promotoría con el número ${duplicate.match.policyNumber} (${duplicate.matchType === "NORMALIZED" ? "coincidencia por formato de folio" : "folio exacto"}).`
      );
    }
  }

  const isRenewal = Boolean(parsed.isRenewalCapture) || parsed.subStatus === "RENOVACION";

  let policy: Awaited<ReturnType<typeof prisma.policy.update>>;
  try {
    policy = await prisma.policy.update({
      where: { id },
      data: {
        userId: nextOwnerUserId,
        policyNumber: parsed.policyNumber.trim(),
        clientId: parsed.clientId !== undefined ? (parsed.clientId || null) : existing.clientId,
        contractor: parsed.contractor?.trim() || null,
        insured: parsed.insured?.trim() || null,
        product: parsed.product?.trim() || null,
        insuranceCompany: cleanCompany,
        ramo,
        subRamo,
        vidaObjetivo,
        tipoVigencia,
        currency: parsed.currency || existing.currency || "MXN",
        originalPremium: parsed.originalPremium !== undefined ? parsed.originalPremium : existing.originalPremium,
        status: parsed.status || existing.status || "VIGENTE",
        subStatus: isRenewal
          ? "RENOVACION"
          : parsed.subStatus !== undefined
          ? (parsed.subStatus || null)
          : existing.subStatus,
        isRenewalCapture: isRenewal,
        sharedWithUserId: validSharedUserId,
        sharedPercentage: validSharedPct,
        effectiveDate: effectiveDateUTC,
        renewalDate: renewalDateUTC,
        anniversaryDay: annivDay,
        anniversaryMonth: annivMonth,
        annualPremium: parsed.annualPremium || 0,
        paymentMethod: parsed.paymentMethod || null,
        approximateCommission: parsed.approximateCommission ?? existing.approximateCommission ?? 0,
        approximateBonus: parsed.approximateBonus ?? existing.approximateBonus ?? 0,
        observations: parsed.observations?.trim() || null,
        pdfUrl: parsed.pdfUrl !== undefined ? parsed.pdfUrl : existing.pdfUrl,
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new Error(
        `Ya existe otra póliza en tu promotoría con el número ${parsed.policyNumber.trim()}.`
      );
    }
    throw err;
  }

  if (nextOwnerUserId !== existing.userId) {
    await prisma.policyReceipt.updateMany({
      where: { policyId: id },
      data: { userId: nextOwnerUserId },
    });
  }

  await syncReceiptsForPolicy(policy, {
    autoMarkHistoricalPaid: false,
    replacePending: paymentOrPremiumChanged,
  });

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (existing.clientId) revalidatePath(`/cartera/clientes/${existing.clientId}`);
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");
  return policy;
}

export async function deletePolicy(id: string) {
  const ctx = await getSessionContext();

  const existing = await prisma.policy.findFirst({
    where: ctx.isAdmin
      ? { id, agencyId: ctx.agencyId }
      : { id, userId: ctx.userId },
  });
  if (!existing) throw new Error("Póliza no encontrada o sin permisos");

  await prisma.policy.update({
    where: { id },
    data: {
      isArchived: true,
      deletedAt: new Date(),
    },
  });

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (existing.clientId) revalidatePath(`/cartera/clientes/${existing.clientId}`);
  revalidatePath("/admin");
  revalidatePath("/admin/produccion");
  revalidatePath("/ranking");
  return { success: true };
}

export async function uploadPolicyPdf(formData: FormData) {
  try {
    const ctx = await getSessionContext();

    const file = formData.get("file") as File;
    if (!file) return { error: "No se proporcionó archivo" };

    const token = process.env.BLOB_READ_WRITE_TOKEN;
    if (!token) {
      return { error: "Configuración de almacenamiento BLOB_READ_WRITE_TOKEN no disponible" };
    }

    const blob = await put(`policies/${ctx.userId}/${Date.now()}-${file.name}`, file, {
      access: "public",
      token,
    });

    return { success: true, url: blob.url };
  } catch (error: any) {
    console.error("Vercel Blob Upload Error:", error);
    return { error: error.message || "Error al subir a Vercel Blob" };
  }
}

export async function deletePolicyPdf(url: string) {
  try {
    await getSessionContext();
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    if (!token) {
      return { error: "Configuración de almacenamiento BLOB_READ_WRITE_TOKEN no disponible" };
    }

    await del(url, { token });
    return { success: true };
  } catch (error: any) {
    console.error("Vercel Blob Delete Error:", error);
    return { error: error.message || "Error al eliminar de Vercel Blob" };
  }
}

export async function updatePolicyPdfUrl(id: string, pdfUrl: string | null) {
  try {
    const ctx = await getSessionContext();

    const existing = await prisma.policy.findFirst({
      where: ctx.isAdmin
        ? { id, agencyId: ctx.agencyId }
        : { id, userId: ctx.userId },
    });
    if (!existing) return { error: "Póliza no encontrada o sin permisos" };

    await prisma.policy.update({
      where: { id },
      data: { pdfUrl },
    });

    revalidatePath("/cartera");
    revalidatePath("/cartera/clientes");
    if (existing.clientId) revalidatePath(`/cartera/clientes/${existing.clientId}`);
    return { success: true };
  } catch (error: any) {
    console.error("DB Update Error:", error);
    return { error: error.message || "Error al actualizar la URL en la BD" };
  }
}

interface AgencyMemberEntry {
  id: string;
  name: string;
  email: string;
  role: string;
}

async function getAgencyMemberDirectory(agencyId: string) {
  const members = await prisma.user.findMany({
    where: {
      agencyId,
      active: true,
      role: { in: ["AGENTE", "AGENTE_LITE", "ADMIN", "SUPER_ADMIN"] },
    },
    select: { id: true, name: true, email: true, role: true },
    orderBy: [{ name: "asc" }, { email: "asc" }],
  });

  const validIds = new Set(members.map((m) => m.id));
  const byId = new Map<string, AgencyMemberEntry>();
  const byEmail = new Map<string, AgencyMemberEntry>();
  const byName = new Map<string, AgencyMemberEntry>();

  for (const m of members) {
    const entry: AgencyMemberEntry = {
      id: m.id,
      name: m.name || m.email,
      email: m.email,
      role: m.role,
    };
    byId.set(entry.id, entry);
    const emailKey = normalizeEmailKey(m.email);
    if (emailKey) byEmail.set(emailKey, entry);
    const nameKey = normalizePersonNameKey(m.name);
    if (nameKey && !byName.has(nameKey)) {
      byName.set(nameKey, entry);
    }
  }

  return { members, validIds, byId, byEmail, byName };
}

function resolveImportRowAgent(
  row: { ownerAgentId?: string | null; agentHint?: string | null },
  ctx: { userId: string; isAdmin: boolean },
  directory: Awaited<ReturnType<typeof getAgencyMemberDirectory>>,
  defaultAgentId?: string | null
): {
  ownerAgentId: string;
  ownerAgentName: string;
  agentMatchStatus: "SELF" | "EXPLICIT" | "MATCHED_EMAIL" | "MATCHED_NAME" | "DEFAULT" | "UNMATCHED";
} {
  if (!ctx.isAdmin) {
    const self = directory.byId.get(ctx.userId);
    return {
      ownerAgentId: ctx.userId,
      ownerAgentName: self?.name || "Mi usuario",
      agentMatchStatus: "SELF",
    };
  }

  const safeDefaultId =
    defaultAgentId && directory.validIds.has(defaultAgentId)
      ? defaultAgentId
      : ctx.userId;
  const safeDefaultName = directory.byId.get(safeDefaultId)?.name || "Promotor / Admin";

  if (row.ownerAgentId && directory.validIds.has(row.ownerAgentId)) {
    const m = directory.byId.get(row.ownerAgentId)!;
    return { ownerAgentId: m.id, ownerAgentName: m.name, agentMatchStatus: "EXPLICIT" };
  }

  const hint = String(row.agentHint || "").trim();
  if (hint) {
    const emailHit = directory.byEmail.get(normalizeEmailKey(hint));
    if (emailHit) {
      return {
        ownerAgentId: emailHit.id,
        ownerAgentName: emailHit.name,
        agentMatchStatus: "MATCHED_EMAIL",
      };
    }

    const nameKey = normalizePersonNameKey(hint);
    if (nameKey) {
      const exactNameHit = directory.byName.get(nameKey);
      if (exactNameHit) {
        return {
          ownerAgentId: exactNameHit.id,
          ownerAgentName: exactNameHit.name,
          agentMatchStatus: "MATCHED_NAME",
        };
      }
      // Partial token match only when unambiguous (single match)
      const partialHits = Array.from(directory.byName.entries()).filter(
        ([k]) => k.includes(nameKey) || nameKey.includes(k)
      );
      if (partialHits.length === 1) {
        const hit = partialHits[0][1];
        return {
          ownerAgentId: hit.id,
          ownerAgentName: hit.name,
          agentMatchStatus: "MATCHED_NAME",
        };
      }
    }

    return {
      ownerAgentId: safeDefaultId,
      ownerAgentName: safeDefaultName,
      agentMatchStatus: "UNMATCHED",
    };
  }

  return {
    ownerAgentId: safeDefaultId,
    ownerAgentName: safeDefaultName,
    agentMatchStatus: "DEFAULT",
  };
}

export async function previewPoliciesImport(
  rows: Array<{
    policyNumber?: string;
    clientName?: string;
    insuranceCompany?: string;
    agentHint?: string;
    ownerAgentId?: string;
  }>,
  options?: {
    defaultAgentId?: string;
    targetAgencyId?: string;
  }
) {
  const ctx = await getSessionContext(options?.targetAgencyId);
  const directory = await getAgencyMemberDirectory(ctx.agencyId);

  const existingPolicies = await prisma.policy.findMany({
    where: { agencyId: ctx.agencyId },
    select: {
      id: true,
      policyNumber: true,
      insuranceCompany: true,
      contractor: true,
      userId: true,
      pdfUrl: true,
      annualPremium: true,
      isArchived: true,
      user: { select: { name: true, email: true } },
    },
  });

  const dbLookup: PolicyLookupRecord[] = existingPolicies.map((p) => ({
    id: p.id,
    policyNumber: p.policyNumber,
    insuranceCompany: p.insuranceCompany,
    contractor: p.contractor,
    userId: p.userId,
    ownerName: p.user?.name || p.user?.email || null,
    pdfUrl: p.pdfUrl,
    annualPremium: p.annualPremium,
    isArchived: p.isArchived,
  }));

  const seenBatchLookup: PolicyLookupRecord[] = [];

  const results = rows.map((row, idx) => {
    const pNum = String(row.policyNumber || "").trim();
    const company = row.insuranceCompany ? canonicalCompanyName(String(row.insuranceCompany).trim()) : null;
    const resolvedAgent = resolveImportRowAgent(
      row,
      ctx,
      directory,
      options?.defaultAgentId
    );

    const dbMatch = pNum ? findMatchingPolicyInList(dbLookup, pNum, company) : null;
    const inFileMatch =
      !dbMatch && pNum ? findMatchingPolicyInList(seenBatchLookup, pNum, company) : null;

    if (pNum && !dbMatch && !inFileMatch) {
      seenBatchLookup.push({
        id: `batch-${idx}`,
        policyNumber: pNum,
        insuranceCompany: company,
        contractor: row.clientName || null,
        userId: resolvedAgent.ownerAgentId,
        ownerName: resolvedAgent.ownerAgentName,
        isArchived: false,
      });
    }

    const duplicateStatus: "NEW" | "EXISTS_IN_AGENCY" | "DUPLICATE_IN_FILE" = dbMatch
      ? "EXISTS_IN_AGENCY"
      : inFileMatch
      ? "DUPLICATE_IN_FILE"
      : "NEW";

    return {
      rowIndex: idx,
      ownerAgentId: resolvedAgent.ownerAgentId,
      ownerAgentName: resolvedAgent.ownerAgentName,
      agentMatchStatus: resolvedAgent.agentMatchStatus,
      duplicateStatus,
      matchType: dbMatch?.matchType || inFileMatch?.matchType || null,
      existingPolicy: dbMatch
        ? {
            id: dbMatch.match.id,
            policyNumber: dbMatch.match.policyNumber,
            ownerUserId: dbMatch.match.userId,
            ownerName: dbMatch.match.ownerName || "Agente",
            isArchived: dbMatch.match.isArchived,
            canActorUpdate: ctx.isAdmin || dbMatch.match.userId === ctx.userId,
          }
        : null,
    };
  });

  return {
    isAdmin: ctx.isAdmin,
    currentUserId: ctx.userId,
    agencyAgents: directory.members.map((m) => ({
      id: m.id,
      name: m.name || m.email,
      email: m.email,
      role: m.role,
    })),
    results,
    summary: {
      total: results.length,
      newCount: results.filter((r) => r.duplicateStatus === "NEW").length,
      existingCount: results.filter((r) => r.duplicateStatus === "EXISTS_IN_AGENCY").length,
      inFileDuplicateCount: results.filter((r) => r.duplicateStatus === "DUPLICATE_IN_FILE").length,
      unmatchedAgentCount: results.filter((r) => r.agentMatchStatus === "UNMATCHED").length,
    },
  };
}

export async function uploadPoliciesLayout(
  parsedData: any[],
  options?: {
    defaultAgentId?: string;
    duplicateStrategy?: "SKIP" | "COMPLEMENT";
    targetAgencyId?: string;
  }
) {
  try {
    const ctx = await getSessionContext(options?.targetAgencyId);
    const duplicateStrategy = options?.duplicateStrategy || "SKIP";

    let createdClients = 0;
    let createdPolicies = 0;
    let updatedPolicies = 0;
    let skippedDuplicates = 0;
    let skippedInFileDuplicates = 0;

    const safeDateUTCNoon = (val: any): Date | null => {
      if (!val) return null;
      if (typeof val === "number") {
        const excelEpoch = new Date(Math.round((val - 25569) * 864e5));
        return toUTCNoonDate(excelEpoch);
      }

      const dateStr = String(val).trim();
      if (!dateStr) return null;

      const textDateMatch = dateStr
        .toLowerCase()
        .match(/^(\d{1,2})\s+de\s+([a-záéíóú]+)\s+(?:del?|de)\s+(\d{4})$/);
      if (textDateMatch) {
        const [, day, monthStr, year] = textDateMatch;
        const months: Record<string, number> = {
          enero: 0,
          febrero: 1,
          marzo: 2,
          abril: 3,
          mayo: 4,
          junio: 5,
          julio: 6,
          agosto: 7,
          septiembre: 8,
          octubre: 9,
          noviembre: 10,
          diciembre: 11,
        };
        if (months[monthStr] !== undefined) {
          return new Date(Date.UTC(parseInt(year, 10), months[monthStr], parseInt(day, 10), 12, 0, 0));
        }
      }

      return toUTCNoonDate(val);
    };

    const agencyId = ctx.agencyId;
    const directory = await getAgencyMemberDirectory(agencyId);

    // Resolver agente propietario por cada fila estrictamente dentro de ctx.agencyId
    const rowAgents = parsedData.map((row) =>
      resolveImportRowAgent(row, ctx, directory, options?.defaultAgentId)
    );

    // Cargar clientes existentes estrictamente acotados por agencyId (y userId si no es admin)
    const existingClients = await prisma.client.findMany({
      where: ctx.isAdmin
        ? { agencyId, isArchived: false }
        : { agencyId, userId: ctx.userId, isArchived: false },
    });

    const clientByOwnerAndName = new Map<string, (typeof existingClients)[number]>();
    for (const c of existingClients) {
      const key = `${c.userId}|${normalizePersonNameKey(c.name)}`;
      if (!clientByOwnerAndName.has(key)) {
        clientByOwnerAndName.set(key, c);
      }
    }

    const newClientsData: Array<{
      agencyId: string;
      name: string;
      email: string | null;
      phone: string | null;
      birthDate: Date | null;
      userId: string;
    }> = [];
    const queuedClientKeys = new Set<string>();

    for (let idx = 0; idx < parsedData.length; idx++) {
      const row = parsedData[idx];
      const clientName = row.clientName ? String(row.clientName).trim() : "";
      if (!clientName) continue;

      const ownerUserId = rowAgents[idx].ownerAgentId;
      const clientKey = `${ownerUserId}|${normalizePersonNameKey(clientName)}`;

      if (!clientByOwnerAndName.has(clientKey) && !queuedClientKeys.has(clientKey)) {
        queuedClientKeys.add(clientKey);
        newClientsData.push({
          agencyId,
          name: clientName,
          email: row.email ? String(row.email).trim() : null,
          phone: row.phone ? String(row.phone).trim() : null,
          birthDate: safeDateUTCNoon(row.birthDate),
          userId: ownerUserId,
        });
      }
    }

    if (newClientsData.length > 0) {
      await prisma.client.createMany({ data: newClientsData, skipDuplicates: true });
      createdClients += newClientsData.length;

      const refreshedClients = await prisma.client.findMany({
        where: ctx.isAdmin
          ? { agencyId, isArchived: false }
          : { agencyId, userId: ctx.userId, isArchived: false },
      });
      for (const c of refreshedClients) {
        const key = `${c.userId}|${normalizePersonNameKey(c.name)}`;
        if (!clientByOwnerAndName.has(key)) {
          clientByOwnerAndName.set(key, c);
        }
      }
    }

    // Cargar pólizas existentes ESTRICTAMENTE de la agencia actual (aislamiento multi-inquilino)
    const existingPolicies = await prisma.policy.findMany({
      where: { agencyId },
      include: { user: { select: { name: true, email: true } } },
    });
    const existingPolicyById = new Map(existingPolicies.map((p) => [p.id, p]));
    const dbLookup: PolicyLookupRecord[] = existingPolicies.map((p) => ({
      id: p.id,
      policyNumber: p.policyNumber,
      insuranceCompany: p.insuranceCompany,
      contractor: p.contractor,
      userId: p.userId,
      ownerName: p.user?.name || p.user?.email || null,
      pdfUrl: p.pdfUrl,
      annualPremium: p.annualPremium,
      isArchived: p.isArchived,
    }));
    const seenBatchLookup: PolicyLookupRecord[] = [];

    const newPoliciesData: any[] = [];
    const pendingComplementOps: Array<{
      policyId: string;
      patch: Record<string, any>;
      reassignOwnerId: string | null;
    }> = [];
    for (let idx = 0; idx < parsedData.length; idx++) {
      const row = parsedData[idx];
      const clientName = row.clientName ? String(row.clientName).trim() : "";
      const pNum = row.policyNumber ? String(row.policyNumber).trim() : "";
      if (!clientName || !pNum) continue;

      const resolvedAgent = rowAgents[idx];
      const ownerUserId = resolvedAgent.ownerAgentId;

      const effectiveDateUTC = safeDateUTCNoon(row.effectiveDate);
      const renewalDateUTC = safeDateUTCNoon(row.renewalDate);
      const productStr = row.product ? String(row.product).trim() : null;
      const companyStr = row.insuranceCompany ? String(row.insuranceCompany).trim() : null;
      const canonicalComp = companyStr ? canonicalCompanyName(companyStr) : null;
      const obsStr = row.observations ? String(row.observations).trim() : null;
      const { ramo, subRamo, vidaObjetivo, tipoVigencia } = inferRamoAndVigencia(
        productStr,
        companyStr,
        row.subRamoKey || row.ramo,
        row.tipoVigencia,
        row.subRamo,
        row.vidaObjetivo,
        obsStr,
        clientName
      );

      const annivDay = effectiveDateUTC ? effectiveDateUTC.getUTCDate() : null;
      const annivMonth = effectiveDateUTC ? effectiveDateUTC.getUTCMonth() + 1 : null;

      const dbMatch = findMatchingPolicyInList(dbLookup, pNum, canonicalComp);
      if (dbMatch) {
        const existingPol = existingPolicyById.get(dbMatch.match.id);
        if (!existingPol) {
          skippedDuplicates++;
          continue;
        }

        const actorCanModify = ctx.isAdmin || existingPol.userId === ctx.userId;
        if (duplicateStrategy === "COMPLEMENT" && actorCanModify) {
          const patch: Record<string, any> = {};
          if (existingPol.isArchived) {
            patch.isArchived = false;
            patch.deletedAt = null;
          }
          if (!existingPol.product && productStr) patch.product = productStr;
          if (!existingPol.insuranceCompany && canonicalComp) patch.insuranceCompany = canonicalComp;
          if (!existingPol.observations && obsStr) patch.observations = obsStr;
          if (!existingPol.effectiveDate && effectiveDateUTC) {
            patch.effectiveDate = effectiveDateUTC;
            patch.anniversaryDay = annivDay;
            patch.anniversaryMonth = annivMonth;
          }
          if (!existingPol.renewalDate && renewalDateUTC) patch.renewalDate = renewalDateUTC;
          const rowPrem = row.annualPremium
            ? parseFloat(String(row.annualPremium).replace(/[^0-9.-]+/g, "")) || 0
            : 0;
          if ((!existingPol.annualPremium || existingPol.annualPremium <= 0) && rowPrem > 0) {
            patch.annualPremium = rowPrem;
          }
          const explicitReassign =
            ctx.isAdmin &&
            ["EXPLICIT", "MATCHED_EMAIL", "MATCHED_NAME"].includes(resolvedAgent.agentMatchStatus) &&
            ownerUserId !== existingPol.userId;
          if (explicitReassign) {
            patch.userId = ownerUserId;
          }

          if (Object.keys(patch).length > 0) {
            pendingComplementOps.push({
              policyId: existingPol.id,
              patch,
              reassignOwnerId: explicitReassign ? ownerUserId : null,
            });
          } else {
            skippedDuplicates++;
          }
        } else {
          skippedDuplicates++;
        }
        continue;
      }

      const inFileMatch = findMatchingPolicyInList(seenBatchLookup, pNum, canonicalComp);
      if (inFileMatch) {
        skippedInFileDuplicates++;
        continue;
      }

      const clientKey = `${ownerUserId}|${normalizePersonNameKey(clientName)}`;
      const client = clientByOwnerAndName.get(clientKey);
      if (client) {
        newPoliciesData.push({
          agencyId,
          policyNumber: pNum,
          clientId: client.id,
          contractor: clientName,
          insured: row.insured ? String(row.insured).trim() : clientName,
          product: productStr,
          insuranceCompany: canonicalComp,
          ramo,
          subRamo,
          vidaObjetivo,
          tipoVigencia,
          currency: row.currency ? String(row.currency).trim().toUpperCase() : "MXN",
          status: "VIGENTE",
          effectiveDate: effectiveDateUTC,
          renewalDate: renewalDateUTC,
          anniversaryDay: annivDay,
          anniversaryMonth: annivMonth,
          annualPremium: row.annualPremium
            ? parseFloat(String(row.annualPremium).replace(/[^0-9.-]+/g, "")) || 0
            : 0,
          paymentMethod: row.paymentMethod ? String(row.paymentMethod).trim() : "Anual",
          approximateCommission: row.approximateCommission
            ? parseFloat(String(row.approximateCommission).replace(/[^0-9.-]+/g, "")) || 0
            : 0,
          approximateBonus: row.approximateBonus
            ? parseFloat(String(row.approximateBonus).replace(/[^0-9.-]+/g, "")) || 0
            : 0,
          observations: obsStr,
          userId: ownerUserId,
        });

        seenBatchLookup.push({
          id: `batch-${idx}`,
          policyNumber: pNum,
          insuranceCompany: canonicalComp,
          contractor: clientName,
          userId: ownerUserId,
          isArchived: false,
        });
      }
    }

    if (pendingComplementOps.length > 0) {
      const CHUNK_SIZE = 10;
      for (let i = 0; i < pendingComplementOps.length; i += CHUNK_SIZE) {
        const chunk = pendingComplementOps.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map(async (op) => {
            await prisma.policy.update({
              where: { id: op.policyId },
              data: op.patch,
            });
            if (op.reassignOwnerId) {
              await prisma.policyReceipt.updateMany({
                where: {
                  policyId: op.policyId,
                  status: { in: ["PENDIENTE", "EN_GRACIA", "POR_CONFIRMAR"] },
                },
                data: { userId: op.reassignOwnerId },
              });
            }
          })
        );
        updatedPolicies += chunk.length;
      }
    }

    if (newPoliciesData.length > 0) {
      await prisma.policy.createMany({ data: newPoliciesData, skipDuplicates: true });
      createdPolicies += newPoliciesData.length;

      // Generar recibos para las pólizas recién importadas acotado ESTRICTAMENTE por agencyId
      const insertedPolicies = await prisma.policy.findMany({
        where: {
          agencyId,
          policyNumber: { in: newPoliciesData.map((p) => p.policyNumber) },
        },
      });
      const allDrafts = insertedPolicies.flatMap((p) =>
        buildPolicyReceiptsDrafts(p, { autoMarkHistoricalPaid: true })
      );
      if (allDrafts.length > 0) {
        await prisma.policyReceipt.createMany({
          data: allDrafts,
          skipDuplicates: true,
        });
      }
    }

    revalidatePath("/cartera");
    revalidatePath("/cartera/clientes");
    revalidatePath("/admin");
    revalidatePath("/admin/produccion");
    revalidatePath("/ranking");
    return {
      success: true,
      createdClients,
      createdPolicies,
      updatedPolicies,
      skippedDuplicates,
      skippedInFileDuplicates,
    };
  } catch (e: any) {
    console.error("Upload error:", e);
    return { error: String(e.message || e) };
  }
}

/**
 * ETAPA 3: Extrae automáticamente los datos de una carátula PDF usando Gemini 3.5/3.8
 * y sube el archivo a Vercel Blob si está configurado.
 */
export async function extractPolicyFromPdfAction(formData: FormData) {
  try {
    const ctx = await getSessionContext();
    const file = formData.get("file") as File;
    if (!file) {
      return { error: "No se proporcionó ningún archivo PDF." };
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Pdf = Buffer.from(arrayBuffer).toString("base64");

    // 1. Subir en paralelo a Vercel Blob si existe token
    let pdfUrl: string | null = null;
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    if (blobToken) {
      try {
        const blob = await put(
          `policies/${ctx.userId}/${Date.now()}-${file.name}`,
          file,
          { access: "public", token: blobToken }
        );
        pdfUrl = blob.url;
      } catch (blobErr) {
        console.warn("Advertencia: no se pudo subir a Vercel Blob durante extracción IA:", blobErr);
      }
    }

    // 2. Extraer campos con Gemini
    const { extractPolicyWithGeminiFromPdfBase64 } = await import("./pdfExtractorAi");
    const extracted = await extractPolicyWithGeminiFromPdfBase64(base64Pdf, file.name);

    return {
      success: true,
      extracted,
      pdfUrl,
    };
  } catch (error: any) {
    console.error("extractPolicyFromPdfAction error:", error);
    return {
      error: error.message || "Error al analizar la carátula PDF con IA.",
    };
  }
}

/**
 * Crea (o vincula) el Cliente + crea la Póliza + genera sus Recibos en 1 solo paso
 * (con soporte para Agente Titular asignado por Admin, Póliza Compartida y Primer Recibo Pagado).
 */
export async function createClientAndPolicyFromAi(payload: {
  existingClientId?: string | null;
  clientName: string;
  clientRfc?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  clientBirthDate?: string | null;
  targetAgencyId?: string;
  policyData: z.infer<typeof policySchema>;
}) {
  const ctx = await getSessionContext(payload.targetAgencyId);

  const cleanName = (payload.clientName || payload.policyData.contractor || "").trim();
  const validatedClient = clientSchema.parse({
    name: cleanName,
    email: payload.clientEmail?.trim() || "",
    phone: payload.clientPhone?.trim() || "",
    birthDate: payload.clientBirthDate || null,
    rfc: payload.clientRfc?.trim() || null,
  });

  // Validar también la póliza antes de crear el cliente para evitar crear clientes huérfanos si la póliza es inválida
  policySchema.parse(payload.policyData);

  let targetOwnerUserId = ctx.userId;
  if (ctx.isAdmin && payload.policyData.ownerAgentId) {
    const validOwner = await resolveAgencyMemberId(ctx.agencyId, payload.policyData.ownerAgentId);
    if (validOwner) targetOwnerUserId = validOwner;
  }

  // Verificar duplicado ANTES de crear/actualizar el cliente (evita clientes huérfanos)
  const cleanCompany = payload.policyData.insuranceCompany?.trim()
    ? canonicalCompanyName(payload.policyData.insuranceCompany.trim())
    : null;
  const dup = await findAgencyDuplicatePolicy(
    ctx.agencyId,
    payload.policyData.policyNumber,
    cleanCompany
  );

  if (dup) {
    const isOwnedByActor = dup.match.userId === ctx.userId || ctx.isAdmin;
    const ownerLabel = dup.match.ownerName || "un agente de tu promotoría";
    return {
      success: false as const,
      duplicate: {
        policyId: dup.match.id,
        policyNumber: dup.match.policyNumber,
        matchType: dup.matchType,
        ownerUserId: dup.match.userId,
        ownerName: ownerLabel,
        isOwnedByActor,
        existingPdfUrl: dup.match.pdfUrl || null,
        contractor: dup.match.contractor || null,
        insuranceCompany: dup.match.insuranceCompany || null,
        isArchived: dup.match.isArchived,
      },
      error: isOwnedByActor
        ? `La póliza ${dup.match.policyNumber} ya está registrada en tu cartera (${dup.matchType === "NORMALIZED" ? "coincidencia por formato de folio" : "mismo número"}). Puedes adjuntar el PDF o complementar sus datos sin duplicarla.`
        : `La póliza ${dup.match.policyNumber} ya está registrada en tu promotoría a nombre de ${ownerLabel}. Pide a tu administrador reasignarla o compartirla.`,
    };
  }

  let targetClientId = payload.existingClientId || null;
  let newlyCreatedClientId: string | null = null;

  if (!targetClientId) {
    const candidateClients = await prisma.client.findMany({
      where: ctx.isAdmin
        ? { agencyId: ctx.agencyId, isArchived: false }
        : { agencyId: ctx.agencyId, userId: targetOwnerUserId, isArchived: false },
    });

    const normalizedTargetName = normalizePersonNameKey(validatedClient.name);
    const normalizedTargetRfc = validatedClient.rfc?.trim().toUpperCase() || "";

    const existingClient =
      (normalizedTargetRfc
        ? candidateClients.find(
            (c) => (c.rfc || "").trim().toUpperCase() === normalizedTargetRfc
          )
        : undefined) ||
      candidateClients.find(
        (c) => normalizePersonNameKey(c.name) === normalizedTargetName
      );

    if (existingClient) {
      targetClientId = existingClient.id;
      await prisma.client.update({
        where: { id: existingClient.id },
        data: {
          rfc: existingClient.rfc || validatedClient.rfc?.trim().toUpperCase() || null,
          email: existingClient.email || validatedClient.email?.trim() || null,
          phone: existingClient.phone || validatedClient.phone?.trim() || null,
          birthDate: existingClient.birthDate || toUTCNoonDate(validatedClient.birthDate),
        },
      });
    } else {
      const createdClient = await prisma.client.create({
        data: {
          agencyId: ctx.agencyId,
          userId: targetOwnerUserId,
          name: validatedClient.name,
          rfc: validatedClient.rfc?.trim().toUpperCase() || null,
          email: validatedClient.email?.trim() || null,
          phone: validatedClient.phone?.trim() || null,
          birthDate: toUTCNoonDate(validatedClient.birthDate),
        },
      });
      targetClientId = createdClient.id;
      newlyCreatedClientId = createdClient.id;
    }
  }

  let createdPolicy: Awaited<ReturnType<typeof createPolicy>>;
  try {
    createdPolicy = await createPolicy(
      {
        ...payload.policyData,
        clientId: targetClientId,
      },
      payload.targetAgencyId
    );
  } catch (err: any) {
    if (newlyCreatedClientId) {
      await prisma.client
        .delete({ where: { id: newlyCreatedClientId } })
        .catch(() => {});
    }
    const raceDup = await findAgencyDuplicatePolicy(
      ctx.agencyId,
      payload.policyData.policyNumber,
      cleanCompany
    );
    if (raceDup) {
      const isOwnedByActor = raceDup.match.userId === ctx.userId || ctx.isAdmin;
      const ownerLabel = raceDup.match.ownerName || "un agente de tu promotoría";
      return {
        success: false as const,
        duplicate: {
          policyId: raceDup.match.id,
          policyNumber: raceDup.match.policyNumber,
          matchType: raceDup.matchType,
          ownerUserId: raceDup.match.userId,
          ownerName: ownerLabel,
          isOwnedByActor,
          existingPdfUrl: raceDup.match.pdfUrl || null,
          contractor: raceDup.match.contractor || null,
          insuranceCompany: raceDup.match.insuranceCompany || null,
          isArchived: raceDup.match.isArchived,
        },
        error: isOwnedByActor
          ? `La póliza ${raceDup.match.policyNumber} ya está registrada en tu cartera. Puedes adjuntar el PDF o complementar sus datos sin duplicarla.`
          : `La póliza ${raceDup.match.policyNumber} ya está registrada en tu promotoría a nombre de ${ownerLabel}.`,
      };
    }
    throw err;
  }

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (targetClientId) revalidatePath(`/cartera/clientes/${targetClientId}`);

  return {
    success: true as const,
    clientId: targetClientId,
    policy: createdPolicy,
  };
}

export async function attachPdfAndComplementExistingPolicy(input: {
  policyId: string;
  pdfUrl?: string | null;
  product?: string | null;
  insuranceCompany?: string | null;
  observations?: string | null;
  effectiveDate?: string | null;
  renewalDate?: string | null;
  targetAgencyId?: string;
}) {
  const ctx = await getSessionContext(input.targetAgencyId);

  const existing = await prisma.policy.findFirst({
    where: ctx.isAdmin
      ? { id: input.policyId, agencyId: ctx.agencyId }
      : { id: input.policyId, agencyId: ctx.agencyId, userId: ctx.userId },
  });

  if (!existing) {
    throw new Error("Póliza no encontrada o sin permisos en tu promotoría.");
  }

  const patch: Record<string, any> = {};
  if (existing.isArchived) {
    patch.isArchived = false;
    patch.deletedAt = null;
  }
  if (input.pdfUrl) {
    patch.pdfUrl = input.pdfUrl;
  }
  if (!existing.product && input.product?.trim()) {
    patch.product = input.product.trim();
  }
  if (!existing.insuranceCompany && input.insuranceCompany?.trim()) {
    patch.insuranceCompany = canonicalCompanyName(input.insuranceCompany.trim());
  }
  if (!existing.observations && input.observations?.trim()) {
    patch.observations = input.observations.trim();
  }
  const effDate = toUTCNoonDate(input.effectiveDate);
  if (!existing.effectiveDate && effDate) {
    patch.effectiveDate = effDate;
    patch.anniversaryDay = effDate.getUTCDate();
    patch.anniversaryMonth = effDate.getUTCMonth() + 1;
  }
  const renDate = toUTCNoonDate(input.renewalDate);
  if (!existing.renewalDate && renDate) {
    patch.renewalDate = renDate;
  }

  const updated =
    Object.keys(patch).length > 0
      ? await prisma.policy.update({
          where: { id: existing.id },
          data: patch,
        })
      : existing;

  revalidatePath("/cartera");
  revalidatePath("/cartera/clientes");
  if (existing.clientId) revalidatePath(`/cartera/clientes/${existing.clientId}`);

  return {
    success: true as const,
    policy: updated,
  };
}
