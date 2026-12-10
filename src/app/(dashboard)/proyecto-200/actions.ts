"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

const REFERRAL_PRIORITY_SOURCES = new Set([
  "REFERIDO_25_PUNTOS",
  "ENCUESTA_SATISFACCION",
  "REFERIDO_DIRECTO",
]);

function isFreshPriorityReferral(contact: {
  source?: string | null;
  status?: string | null;
  attemptsCount?: number | null;
  classification?: string | null;
}): boolean {
  if (
    contact.classification === "DESCALIFICADO" ||
    contact.status === "DESCARTADO"
  ) {
    return false;
  }
  const src = (contact.source || "").toUpperCase();
  return (
    REFERRAL_PRIORITY_SOURCES.has(src) &&
    contact.status === "POR_CONTACTAR" &&
    (contact.attemptsCount || 0) === 0
  );
}

function getContactPriorityTier(
  contact: {
    source?: string | null;
    status?: string | null;
    attemptsCount?: number | null;
    classification?: string | null;
    nextActionAt?: Date | string | null;
  },
  endOfToday: Date
): number {
  if (
    contact.classification === "DESCALIFICADO" ||
    contact.status === "DESCARTADO"
  ) {
    return 3;
  }
  if (isFreshPriorityReferral(contact)) {
    return 0;
  }
  if (
    contact.status === "RECORDATORIO_PROGRAMADO" &&
    contact.nextActionAt &&
    new Date(contact.nextActionAt) <= endOfToday
  ) {
    return 1;
  }
  return 2;
}

function compareProject200Contacts<
  T extends {
    source?: string | null;
    status?: string | null;
    attemptsCount?: number | null;
    classification?: string | null;
    nextActionAt?: Date | string | null;
    priorityScore: number;
    createdAt: Date | string;
  }
>(a: T, b: T, endOfToday: Date): number {
  const tierA = getContactPriorityTier(a, endOfToday);
  const tierB = getContactPriorityTier(b, endOfToday);
  if (tierA !== tierB) return tierA - tierB;

  if (tierA === 1) {
    const timeA = a.nextActionAt
      ? new Date(a.nextActionAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    const timeB = b.nextActionAt
      ? new Date(b.nextActionAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    if (timeA !== timeB) return timeA - timeB;
  }

  if (b.priorityScore !== a.priorityScore) {
    return b.priorityScore - a.priorityScore;
  }
  const attDiff = (a.attemptsCount || 0) - (b.attemptsCount || 0);
  if (attDiff !== 0) return attDiff;

  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
}

const MEXICO_TZ = "America/Mexico_City";

function getMexicoDateParts(date: Date = new Date()): {
  year: string;
  month: string;
  day: string;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MEXICO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  return {
    year: parts.find((p) => p.type === "year")?.value || "2026",
    month: parts.find((p) => p.type === "month")?.value || "01",
    day: parts.find((p) => p.type === "day")?.value || "01",
  };
}

function getMexicoDayBounds(referenceDate: Date = new Date()): {
  startOfToday: Date;
  endOfToday: Date;
} {
  const { year, month, day } = getMexicoDateParts(referenceDate);
  return {
    startOfToday: new Date(`${year}-${month}-${day}T00:00:00-06:00`),
    endOfToday: new Date(`${year}-${month}-${day}T23:59:59.999-06:00`),
  };
}

function parseScheduledDateTime(
  scheduledDate?: string,
  scheduledTime?: string,
  scheduledAtIso?: string,
  fallback: Date = new Date()
): Date {
  if (scheduledAtIso) {
    const isoParsed = new Date(scheduledAtIso);
    if (!isNaN(isoParsed.getTime())) {
      return isoParsed;
    }
  }
  if (!scheduledDate) return fallback;
  const timeStr = scheduledTime || "10:00";
  const parsed = new Date(`${scheduledDate}T${timeStr}:00-06:00`);
  return isNaN(parsed.getTime()) ? fallback : parsed;
}

function appendFormattedNote(
  existingNotes: string | null | undefined,
  incomingNote?: string | null
): string | null {
  const trimmed = (incomingNote || "").trim();
  if (!trimmed) return existingNotes ?? null;
  const { day, month } = getMexicoDateParts(new Date());
  const stamped = `[${day}/${month}] ${trimmed}`;
  if (!existingNotes || !existingNotes.trim()) {
    return stamped;
  }
  return `${existingNotes.trim()}\n${stamped}`;
}

function calculatePriorityScore(params: {
  closingProbability: string;
  estimatedSalary: number;
  relationship: string;
  source?: string;
  attemptsCount?: number;
}): number {
  const src = (params.source || "").toUpperCase();
  if (
    REFERRAL_PRIORITY_SOURCES.has(src) &&
    (params.attemptsCount || 0) === 0
  ) {
    return 100;
  }

  let score = 0;

  const prob = (params.closingProbability || "MEDIA").toUpperCase();
  if (prob === "ALTA") score += 45;
  else if (prob === "MEDIA") score += 25;
  else score += 10;

  const salary = Number(params.estimatedSalary) || 0;
  if (salary >= 80000) score += 30;
  else if (salary >= 50000) score += 22;
  else if (salary >= 30000) score += 15;
  else if (salary >= 15000) score += 8;
  else score += 3;

  const rel = (params.relationship || "").toLowerCase();

  if (
    REFERRAL_PRIORITY_SOURCES.has(src) ||
    rel.includes("referid")
  ) {
    score += 20;
  } else if (rel.includes("familiar") || rel.includes("amigo") || rel.includes("hermano") || rel.includes("primo")) {
    score += 18;
  } else if (rel.includes("trabajo") || rel.includes("compañero") || rel.includes("colega") || rel.includes("socio") || rel.includes("cliente")) {
    score += 14;
  } else {
    score += 8;
  }

  if ((params.attemptsCount || 0) === 0) {
    score += 5;
  }

  return Math.max(1, Math.min(100, score));
}

function normalizeSinglePhoneSegment(rawSegment: string): string {
  let str = String(rawSegment || "").trim();
  if (!str) return "";

  // Si viene en notación científica de Excel (ej. 5.512345678E+9)
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(str)) {
    const num = Number(str);
    if (!Number.isNaN(num) && Number.isFinite(num)) {
      str = Math.round(num).toString();
    }
  }

  // Quitar decimales .0 / .00 típicos de celdas numéricas exportadas de Excel
  str = str.replace(/\.0+$/, "");

  // Quitar extensiones al final (ej. "ext 123", "ext. 45", "x102")
  str = str.replace(/\b(ext|extension|extensi[oó]n|x)\.?\s*\d+.*$/i, "");

  const digits = str.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.length === 13 && (digits.startsWith("521") || digits.startsWith("044") || digits.startsWith("045"))) {
    return digits.slice(3);
  }
  if (digits.length === 12 && (digits.startsWith("52") || digits.startsWith("01"))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return digits.slice(1);
  }
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

function normalizePhone(rawPhone: string | number): string {
  if (typeof rawPhone === "number" && Number.isFinite(rawPhone)) {
    return normalizeSinglePhoneSegment(Math.round(rawPhone).toString());
  }
  const rawStr = String(rawPhone ?? "").trim();
  if (!rawStr) return "";

  // Si una celda incluye varios teléfonos separados por /, ;, |, " o "
  const segments = rawStr.split(/[\/|;]|\s+o\s+/i);
  for (const seg of segments) {
    const candidate = normalizeSinglePhoneSegment(seg);
    if (candidate.length === 10) {
      return candidate;
    }
  }
  return normalizeSinglePhoneSegment(rawStr);
}

function parseSmartSalary(rawInput: any): number {
  if (typeof rawInput === "number" && Number.isFinite(rawInput)) {
    if (rawInput <= 0) return 0;
    return rawInput < 300 ? Math.round(rawInput * 1000) : Math.round(rawInput);
  }
  let str = String(rawInput ?? "").trim().toLowerCase();
  if (!str) return 0;

  const parseToken = (token: string): number => {
    let t = token.trim();
    const hasMil = /\b(mil|k)\b|\d+k\b/i.test(t);
    // Quitar centavos finales tipo .00 o ,00
    t = t.replace(/[.,]\d{2}(?!\d)$/, "");
    // Dejar solo dígitos y punto si es decimal corto (ej. 45.5 mil)
    const clean = hasMil
      ? t.replace(/[^0-9.]/g, "")
      : t.replace(/[^0-9]/g, "");
    let val = Number(clean) || 0;
    if (val <= 0) return 0;
    if (hasMil && val < 1000) {
      val = val * 1000;
    } else if (val > 0 && val < 300) {
      val = val * 1000;
    }
    return Math.round(val);
  };

  // Detectar si es un rango salarial (ej. "$30,000 - $50,000" o "30 a 40 mil")
  if (/(\d[\d.,]*\s*(?:-|a|al|to)\s*\d)/i.test(str)) {
    const parts = str.split(/\s*(?:-|a|al|to)\s*/i);
    const hasGlobalMil = /\b(mil|k)\b/i.test(str);
    const nums = parts
      .map((p) => parseToken(hasGlobalMil && !/mil|k/i.test(p) ? p + " mil" : p))
      .filter((n) => n > 0);
    if (nums.length >= 2) {
      return Math.round((nums[0] + nums[1]) / 2);
    }
  }

  return parseToken(str);
}

function parseSmartProbability(rawInput: any): string {
  if (rawInput === null || rawInput === undefined) return "";
  if (typeof rawInput === "number" && Number.isFinite(rawInput)) {
    const pct = rawInput > 0 && rawInput <= 1 ? rawInput * 100 : rawInput;
    if (pct >= 70 || rawInput === 1) return "ALTA";
    if (pct >= 40 || rawInput === 2) return "MEDIA";
    if (pct > 0) return "BAJA";
    return "";
  }
  const probRaw = String(rawInput)
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!probRaw) return "";

  if (
    probRaw.includes("ALT") ||
    probRaw.includes("MUCH") ||
    probRaw.includes("CALIENT") ||
    probRaw.includes("HIGH") ||
    probRaw.includes("EXCEL") ||
    probRaw.includes("SEGUR") ||
    probRaw === "A" ||
    probRaw === "1" ||
    probRaw === "SI"
  ) {
    return "ALTA";
  }
  if (
    probRaw.includes("MED") ||
    probRaw.includes("REGUL") ||
    probRaw.includes("TIBI") ||
    probRaw.includes("MOD") ||
    probRaw.includes("NORM") ||
    probRaw.includes("PROM") ||
    probRaw === "M" ||
    probRaw === "2"
  ) {
    return "MEDIA";
  }
  if (
    probRaw.includes("BAJ") ||
    probRaw.includes("POC") ||
    probRaw.includes("FRI") ||
    probRaw.includes("LOW") ||
    probRaw.includes("DIFIC") ||
    probRaw === "B" ||
    probRaw === "3" ||
    probRaw === "NO"
  ) {
    return "BAJA";
  }

  // Si escribieron un porcentaje (ej. "80%", "50%")
  const numMatch = probRaw.match(/(\d+(?:\.\d+)?)\s*%?/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    const pct = n > 0 && n <= 1 ? n * 100 : n;
    if (pct >= 70) return "ALTA";
    if (pct >= 40) return "MEDIA";
    if (pct > 0) return "BAJA";
  }

  return "";
}

async function getAuthenticatedUser() {
  const session = await auth();
  if (!session?.user?.email) {
    throw new Error("No autenticado");
  }

  const dbUser = await prisma.user.findUnique({
    where: { email: session.user.email.toLowerCase() },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      agencyId: true,
      agency: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!dbUser) {
    throw new Error("Usuario no encontrado");
  }

  return dbUser;
}

export async function getProject200DashboardData() {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";

    const [contacts, surveyReferrals, recentLogs] = await Promise.all([
      prisma.project200Contact.findMany({
        where: { userId: user.id },
        include: {
          _count: {
            select: { logs: true },
          },
          logs: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
        orderBy: [
          { priorityScore: "desc" },
          { createdAt: "desc" },
        ],
      }),
      prisma.surveyReferral.findMany({
        where: {
          userId: user.id,
        },
        include: {
          survey: {
            select: {
              intervieweeName: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.project200Log.findMany({
        where: { userId: user.id },
        include: {
          contact: {
            select: { fullName: true, phone: true, classification: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
    ]);

    const linkedReferralIds = new Set(
      contacts.map((c) => c.surveyReferralId).filter(Boolean)
    );
    const existingPhones = new Set(
      contacts.map((c) => normalizePhone(c.phone))
    );

    const pendingSurveyReferrals = surveyReferrals.filter(
      (sr) =>
        !sr.project200ContactId &&
        !linkedReferralIds.has(sr.id) &&
        !existingPhones.has(normalizePhone(sr.phone))
    );

    const totalContacts = contacts.length;
    const goalThreshold = 200;
    const missingFor200 = Math.max(0, goalThreshold - totalContacts);
    const hasReached200 = totalContacts >= goalThreshold;
    const progressPercentage = Math.min(
      100,
      Math.round((totalContacts / goalThreshold) * 100)
    );

    const prospectosCount = contacts.filter((c) => c.classification === "PROSPECTO").length;
    const referidoresCount = contacts.filter((c) => c.classification === "REFERIDOR").length;
    const descalificadosCount = contacts.filter((c) => c.classification === "DESCALIFICADO").length;

    const qualifiedCount = prospectosCount + referidoresCount;
    const qualifiedGoalThreshold = 100;
    const missingFor100Qualified = Math.max(0, qualifiedGoalThreshold - qualifiedCount);
    const fuelLevelPct = Math.min(100, Math.round((qualifiedCount / qualifiedGoalThreshold) * 100));
    const fuelStatus: "OPTIMO" | "MEDIO" | "RESERVA" | "CRITICO" =
      qualifiedCount >= 100
        ? "OPTIMO"
        : qualifiedCount >= 65
        ? "MEDIO"
        : qualifiedCount >= 35
        ? "RESERVA"
        : "CRITICO";

    const referralsOriginCount = contacts.filter(
      (c) =>
        c.classification !== "DESCALIFICADO" &&
        (c.source === "ENCUESTA_SATISFACCION" ||
          c.source === "REFERIDO_25_PUNTOS" ||
          c.source === "REFERIDO_DIRECTO" ||
          c.classification === "REFERIDOR" ||
          (c.relationship || "").toLowerCase().includes("referid"))
    ).length;
    const baseContactsCount = Math.max(0, qualifiedCount - referralsOriginCount);

    const porContactarCount = contacts.filter((c) => c.status === "POR_CONTACTAR").length;
    const enSeguimientoCount = contacts.filter((c) => c.status === "EN_SEGUIMIENTO").length;
    const citasAgendadasCount = contacts.filter((c) => c.status === "CITA_AGENDADA").length;
    const recordatoriosProgramadosCount = contacts.filter(
      (c) => c.status === "RECORDATORIO_PROGRAMADO"
    ).length;

    const { endOfToday } = getMexicoDayBounds();
    const recordatoriosParaHoyCount = contacts.filter(
      (c) =>
        c.classification !== "DESCALIFICADO" &&
        c.status === "RECORDATORIO_PROGRAMADO" &&
        c.nextActionAt &&
        new Date(c.nextActionAt) <= endOfToday
    ).length;

    const activeCallableCount = contacts.filter(
      (c) =>
        c.classification !== "DESCALIFICADO" &&
        (c.status === "POR_CONTACTAR" ||
          c.status === "EN_SEGUIMIENTO" ||
          (c.status === "RECORDATORIO_PROGRAMADO" &&
            c.nextActionAt &&
            new Date(c.nextActionAt) <= endOfToday))
    ).length;

    const totalAttempts = contacts.reduce((acc, c) => acc + (c.attemptsCount || 0), 0);
    const estimatedMarketValue = contacts
      .filter((c) => c.classification !== "DESCALIFICADO")
      .reduce((acc, c) => acc + (Number(c.estimatedSalary) || 0), 0);
    const estimatedMonthlySavingsPotential = Math.round(estimatedMarketValue * 0.1);

    const stats = {
      totalContacts,
      goalThreshold,
      missingFor200,
      hasReached200,
      progressPercentage,
      prospectosCount,
      referidoresCount,
      descalificadosCount,
      qualifiedCount,
      qualifiedGoalThreshold,
      missingFor100Qualified,
      fuelLevelPct,
      fuelStatus,
      referralsOriginCount,
      baseContactsCount,
      activeCallableCount,
      porContactarCount,
      enSeguimientoCount,
      citasAgendadasCount,
      recordatoriosProgramadosCount,
      recordatoriosParaHoyCount,
      totalAttempts,
      estimatedMarketValue,
      estimatedMonthlySavingsPotential,
    };

    const sortedContacts = [...contacts].sort((a, b) =>
      compareProject200Contacts(a, b, endOfToday)
    );

    return {
      success: true,
      user: {
        id: user.id,
        name: user.name || "Asesor",
        email: user.email,
        role: user.role,
        agencyId: effectiveAgencyId,
        agencyName: user.agency?.name || "Grupo AACOM",
      },
      contacts: sortedContacts,
      pendingSurveyReferrals,
      unimportedReferrals: pendingSurveyReferrals,
      recentLogs,
      stats,
    };
  } catch (error: any) {
    console.error("Error in getProject200DashboardData:", error);
    return {
      success: false,
      error: error.message || "Error al cargar el Proyecto 200",
    };
  }
}

export interface BulkImportRowInput {
  rowNumber?: number;
  fullName: string;
  phone: string;
  relationship: string;
  estimatedSalary: number | string;
  closingProbability: string;
  classification?: string;
  disqualificationReason?: string;
  notes?: string;
}

const TEMPLATE_SAMPLE_SIGNATURES = new Set([
  "alejandro morales mendez|5512345678",
  "dra mariana gomez torres|5587654321",
  "lic roberto villarreal soto|8112349876",
]);

function isTemplateSampleRow(fullName: string, cleanPhone: string): boolean {
  const normName = fullName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return TEMPLATE_SAMPLE_SIGNATURES.has(`${normName}|${cleanPhone}`);
}

export async function bulkImportProject200Contacts(
  rows: BulkImportRowInput[],
  options?: { applySmartDefaults?: boolean }
) {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";
    const applySmartDefaults = options?.applySmartDefaults !== false;

    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: "No se recibieron contactos válidos para importar." };
    }

    const existingContacts = await prisma.project200Contact.findMany({
      where: { userId: user.id },
      select: { phone: true },
    });

    const existingPhones = new Set(existingContacts.map((c) => normalizePhone(c.phone)));
    const seenInCurrentFile = new Set<string>();
    const validToCreate: any[] = [];
    const excludedRows: {
      rowNumber: number;
      fullName: string;
      phone: string;
      reasons: string[];
      rawRow: BulkImportRowInput;
    }[] = [];
    let skippedDuplicates = 0;
    let autoCompletedCount = 0;
    let ignoredEmptyRows = 0;
    let ignoredTemplateSampleRows = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = row.rowNumber || i + 2;
      const fullName = String(row.fullName || "")
        .replace(/\s+/g, " ")
        .trim();
      const rawPhoneStr = String(row.phone ?? "").trim();
      const cleanPhone = normalizePhone(row.phone);
      let relationship = String(row.relationship || "").trim();
      let estimatedSalary = parseSmartSalary(row.estimatedSalary);
      let closingProbability = parseSmartProbability(row.closingProbability);

      // Ignorar silenciosamente filas completamente en blanco al final de hojas Excel
      if (!fullName && !rawPhoneStr && !relationship && estimatedSalary <= 0) {
        ignoredEmptyRows++;
        continue;
      }

      // Omitir automáticamente las filas ficticias de muestra de la plantilla oficial Excel
      if (isTemplateSampleRow(fullName, cleanPhone)) {
        ignoredTemplateSampleRows++;
        continue;
      }

      const classRaw = String(row.classification || "PROSPECTO")
        .trim()
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      let classification = "PROSPECTO";
      if (classRaw.includes("REF") || classRaw.includes("CENTRO") || classRaw.includes("INFLUENC")) {
        classification = "REFERIDOR";
      } else if (classRaw.includes("DESC") || classRaw.includes("BAJA") || classRaw.includes("NO CALIF")) {
        classification = "DESCALIFICADO";
      }

      let disqReason = String(row.disqualificationReason || "").trim();

      // Si está activo el modo de auto-completado inteligente, rellenar campos secundarios faltantes
      let rowWasAutoCompleted = false;
      if (applySmartDefaults && fullName.length >= 2 && cleanPhone.length === 10) {
        if (!relationship) {
          relationship = "Conocido / Red Personal";
          rowWasAutoCompleted = true;
        }
        if (estimatedSalary <= 0) {
          estimatedSalary = 35000;
          rowWasAutoCompleted = true;
        }
        if (!closingProbability) {
          closingProbability = "MEDIA";
          rowWasAutoCompleted = true;
        }
        if (classification === "DESCALIFICADO" && disqReason.length < 3) {
          disqReason = "Descalificado en carga inicial de archivo";
          rowWasAutoCompleted = true;
        }
      }

      const reasons: string[] = [];
      if (fullName.length < 2) {
        reasons.push("Falta Nombre Completo");
      }
      if (cleanPhone.length !== 10) {
        reasons.push(
          rawPhoneStr
            ? `Teléfono inválido ("${rawPhoneStr}" tiene ${cleanPhone.length} dígitos, requiere 10)`
            : "Falta Teléfono (10 dígitos)"
        );
      }
      if (!relationship) {
        reasons.push("Falta Relación con el agente");
      }
      if (estimatedSalary <= 0) {
        reasons.push("Falta Sueldo Estimado (> $0)");
      }
      if (!closingProbability) {
        reasons.push("Falta Probabilidad de Cierre (Alta, Media o Baja)");
      }
      if (classification === "DESCALIFICADO" && disqReason.length < 3) {
        reasons.push("Descalificado sin motivo especificado");
      }

      if (reasons.length > 0) {
        excludedRows.push({
          rowNumber,
          fullName: fullName || "(Sin nombre)",
          phone: rawPhoneStr,
          reasons,
          rawRow: {
            rowNumber,
            fullName,
            phone: rawPhoneStr,
            relationship: relationship || "Conocido / Red Personal",
            estimatedSalary: estimatedSalary > 0 ? estimatedSalary : 35000,
            closingProbability: closingProbability || "MEDIA",
            classification,
            disqualificationReason: disqReason,
            notes: row.notes ? String(row.notes).trim() : "",
          },
        });
        continue;
      }

      if (existingPhones.has(cleanPhone) || seenInCurrentFile.has(cleanPhone)) {
        skippedDuplicates++;
        const isInternalDup = seenInCurrentFile.has(cleanPhone);
        excludedRows.push({
          rowNumber,
          fullName,
          phone: cleanPhone,
          reasons: [
            isInternalDup
              ? `Teléfono repetido dentro del mismo archivo (${cleanPhone})`
              : `Teléfono duplicado (${cleanPhone} ya existe en tu Proyecto 200)`,
          ],
          rawRow: {
            rowNumber,
            fullName,
            phone: cleanPhone,
            relationship,
            estimatedSalary,
            closingProbability,
            classification,
            disqualificationReason: disqReason,
            notes: row.notes ? String(row.notes).trim() : "",
          },
        });
        continue;
      }

      seenInCurrentFile.add(cleanPhone);
      existingPhones.add(cleanPhone);
      if (rowWasAutoCompleted) {
        autoCompletedCount++;
      }

      const priorityScore = calculatePriorityScore({
        closingProbability,
        estimatedSalary,
        relationship,
        source: "EXCEL",
        attemptsCount: 0,
      });

      validToCreate.push({
        userId: user.id,
        agencyId: effectiveAgencyId,
        fullName,
        phone: cleanPhone,
        relationship,
        estimatedSalary,
        closingProbability,
        classification,
        disqualificationReason: classification === "DESCALIFICADO" ? disqReason : null,
        status: classification === "DESCALIFICADO" ? "DESCARTADO" : "POR_CONTACTAR",
        priorityScore,
        source: "EXCEL",
        notes: row.notes ? String(row.notes).trim() : null,
      });
    }

    // Insertar en bloques seguros de 100 registros
    if (validToCreate.length > 0) {
      for (let i = 0; i < validToCreate.length; i += 100) {
        const chunk = validToCreate.slice(i, i + 100);
        await prisma.project200Contact.createMany({
          data: chunk,
        });
      }
    }

    const totalAfter = await prisma.project200Contact.count({
      where: { userId: user.id },
    });

    const missingFor200 = Math.max(0, 200 - totalAfter);
    const hasReached200 = totalAfter >= 200;

    const autoCompletedNote =
      autoCompletedCount > 0
        ? ` (Se auto-completaron datos secundarios en ${autoCompletedCount} contactos para no detener tu carga).`
        : "";
    const templateSamplesNote =
      ignoredTemplateSampleRows > 0
        ? ` (Se omitieron automáticamente ${ignoredTemplateSampleRows} filas de ejemplo de la plantilla).`
        : "";

    const message = hasReached200
      ? `¡Excelente! Se importaron ${validToCreate.length} contactos válidos (${excludedRows.length} filas excluidas).${autoCompletedNote}${templateSamplesNote} Ya cuentas con ${totalAfter} contactos y cumpliste la meta de 200.`
      : `Se importaron ${validToCreate.length} contactos válidos y se excluyeron ${excludedRows.length} filas.${autoCompletedNote}${templateSamplesNote} Actualmente tienes ${totalAfter} contactos; aún te faltan ${missingFor200} contactos válidos para llegar a los 200 requeridos.`;

    revalidatePath("/proyecto-200");
    return {
      success: true,
      importedCount: validToCreate.length,
      excludedCount: excludedRows.length,
      excludedRows,
      skippedDuplicates,
      autoCompletedCount,
      ignoredEmptyRows,
      ignoredTemplateSampleRows,
      totalContacts: totalAfter,
      totalValidContactsInDb: totalAfter,
      missingFor200,
      hasReached200,
      message,
    };
  } catch (error: any) {
    console.error("Error in bulkImportProject200Contacts:", error);
    return {
      success: false,
      error: error.message || "Error al importar los contactos.",
    };
  }
}

export async function createProject200Contact(input: {
  fullName: string;
  phone: string;
  relationship: string;
  estimatedSalary: number;
  closingProbability: string;
  classification?: string;
  disqualificationReason?: string;
  source?: string;
  referredByName?: string;
  surveyReferralId?: string;
  notes?: string;
}) {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";

    const fullName = String(input.fullName || "").trim();
    const cleanPhone = normalizePhone(input.phone);
    const relationship = String(input.relationship || "").trim();
    const estimatedSalary = Number(input.estimatedSalary) || 0;
    const closingProbability = ["ALTA", "MEDIA", "BAJA"].includes(
      String(input.closingProbability || "").toUpperCase()
    )
      ? String(input.closingProbability).toUpperCase()
      : "MEDIA";

    const classification = ["PROSPECTO", "REFERIDOR", "DESCALIFICADO"].includes(
      String(input.classification || "").toUpperCase()
    )
      ? String(input.classification).toUpperCase()
      : "PROSPECTO";

    if (fullName.length < 2) {
      return { success: false, error: "El nombre completo del contacto es obligatorio." };
    }
    if (cleanPhone.length !== 10) {
      return { success: false, error: "El número telefónico es obligatorio y debe tener 10 dígitos válidos." };
    }
    if (!relationship) {
      return { success: false, error: "La relación con el contacto es obligatoria." };
    }
    if (estimatedSalary <= 0) {
      return { success: false, error: "El sueldo mensual estimado debe ser mayor a $0." };
    }

    const disqReason = String(input.disqualificationReason || "").trim();
    if (classification === "DESCALIFICADO" && disqReason.length < 3) {
      return {
        success: false,
        error: "Es obligatorio especificar el motivo por el cual se descalifica al contacto.",
      };
    }

    const source = input.source || (input.surveyReferralId ? "ENCUESTA_SATISFACCION" : "MANUAL");
    const priorityScore = calculatePriorityScore({
      closingProbability,
      estimatedSalary,
      relationship,
      source,
      attemptsCount: 0,
    });

    const newContact = await prisma.project200Contact.create({
      data: {
        userId: user.id,
        agencyId: effectiveAgencyId,
        fullName,
        phone: cleanPhone,
        relationship,
        estimatedSalary,
        closingProbability,
        classification,
        disqualificationReason: classification === "DESCALIFICADO" ? disqReason : null,
        status: classification === "DESCALIFICADO" ? "DESCARTADO" : "POR_CONTACTAR",
        priorityScore,
        source,
        referredByName: input.referredByName ? String(input.referredByName).trim() : null,
        surveyReferralId: input.surveyReferralId || null,
        notes: input.notes ? String(input.notes).trim() : null,
      },
      include: {
        logs: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    if (input.surveyReferralId) {
      await prisma.surveyReferral
        .update({
          where: { id: input.surveyReferralId },
          data: { project200ContactId: newContact.id },
        })
        .catch(() => {});
    }

    await prisma.project200Log.create({
      data: {
        contactId: newContact.id,
        userId: user.id,
        agencyId: effectiveAgencyId,
        actionType: "ALTA_CONTACTO",
        outcome:
          source === "ENCUESTA_SATISFACCION"
            ? `Incorporado desde Encuesta de Satisfacción (Referido por ${input.referredByName || "Cliente"})`
            : `Contacto registrado como ${classification}`,
        notes: input.notes || null,
      },
    });

    revalidatePath("/proyecto-200");
    return { success: true, contact: newContact };
  } catch (error: any) {
    console.error("Error in createProject200Contact:", error);
    return {
      success: false,
      error: error.message || "Error al guardar el contacto.",
    };
  }
}

export async function updateProject200Contact(
  contactId: string,
  input: {
    fullName?: string;
    phone?: string;
    relationship?: string;
    estimatedSalary?: number;
    closingProbability?: string;
    classification?: string;
    disqualificationReason?: string;
    status?: string;
    notes?: string;
  }
) {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";

    const existing = await prisma.project200Contact.findUnique({
      where: { id: contactId },
    });

    if (!existing) {
      return { success: false, error: "Contacto no encontrado." };
    }

    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    if (existing.userId !== user.id && !(isAdmin && existing.agencyId === effectiveAgencyId)) {
      return { success: false, error: "No autorizado para modificar este contacto." };
    }

    const nextClassification = input.classification
      ? input.classification.toUpperCase()
      : existing.classification;

    const nextDisqReason =
      input.disqualificationReason !== undefined
        ? String(input.disqualificationReason || "").trim()
        : existing.disqualificationReason || "";

    if (nextClassification === "DESCALIFICADO" && nextDisqReason.length < 3) {
      return {
        success: false,
        error: "Es obligatorio indicar el motivo por el cual se descalifica al candidato.",
      };
    }

    const nextPhone = input.phone !== undefined ? normalizePhone(input.phone) : existing.phone;
    if (nextPhone.length !== 10) {
      return {
        success: false,
        error: "El número telefónico debe contar forzosamente con 10 dígitos.",
      };
    }

    const nextSalary =
      input.estimatedSalary !== undefined ? Number(input.estimatedSalary) : existing.estimatedSalary;
    const nextProb = input.closingProbability
      ? input.closingProbability.toUpperCase()
      : existing.closingProbability;
    const nextRel = input.relationship !== undefined ? input.relationship.trim() : existing.relationship;

    const priorityScore = calculatePriorityScore({
      closingProbability: nextProb,
      estimatedSalary: nextSalary,
      relationship: nextRel,
      source: existing.source,
      attemptsCount: existing.attemptsCount,
    });

    let nextStatus = input.status || existing.status;
    if (nextClassification === "DESCALIFICADO") {
      nextStatus = "DESCARTADO";
    } else if (existing.classification === "DESCALIFICADO" && nextClassification !== "DESCALIFICADO") {
      nextStatus = "POR_CONTACTAR";
    }

    if (nextClassification !== existing.classification) {
      await prisma.project200Log.create({
        data: {
          contactId,
          userId: user.id,
          agencyId: existing.agencyId || effectiveAgencyId,
          actionType: nextClassification === "DESCALIFICADO" ? "DESCALIFICACION" : "RECLASIFICACION",
          outcome:
            nextClassification === "DESCALIFICADO"
              ? `Descalificado: ${nextDisqReason}`
              : `Reclasificado de ${existing.classification} a ${nextClassification}`,
          notes: input.notes || null,
        },
      });
    }

    const updated = await prisma.project200Contact.update({
      where: { id: contactId },
      data: {
        fullName: input.fullName !== undefined ? input.fullName.trim() : existing.fullName,
        phone: nextPhone,
        relationship: nextRel,
        estimatedSalary: nextSalary,
        closingProbability: nextProb,
        classification: nextClassification,
        disqualificationReason: nextClassification === "DESCALIFICADO" ? nextDisqReason : null,
        status: nextStatus,
        priorityScore,
        notes: input.notes !== undefined ? input.notes : existing.notes,
      },
      include: {
        logs: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    revalidatePath("/proyecto-200");
    return { success: true, contact: updated };
  } catch (error: any) {
    console.error("Error in updateProject200Contact:", error);
    return {
      success: false,
      error: error.message || "Error al actualizar el contacto.",
    };
  }
}

export async function recordGuidedProspectingAction(input: {
  contactId: string;
  actionType:
    | "CITA_AGENDADA"
    | "RECORDATORIO_PROGRAMADO"
    | "NO_CONTESTO"
    | "DOBLE_TOQUE_RESCATE"
    | "SEGUIMIENTO_WHATSAPP"
    | "CONVERTIR_REFERIDOR"
    | "DESCALIFICAR";
  scheduledDate?: string;
  scheduledTime?: string;
  scheduledAtIso?: string;
  disqualificationReason?: string;
  notes?: string;
}) {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";

    const contact = await prisma.project200Contact.findUnique({
      where: { id: input.contactId },
    });

    if (!contact || contact.userId !== user.id) {
      return { success: false, error: "Contacto no encontrado." };
    }

    const now = new Date();
    let nextStatus = contact.status;
    let nextClassification = contact.classification;
    let nextDisqReason = contact.disqualificationReason;
    let nextActionAt: Date | null = contact.nextActionAt;
    let scheduledMeetingAt: Date | null = contact.scheduledMeetingAt;
    let outcomeText = "";

    if (input.actionType === "DESCALIFICAR") {
      const reason = String(input.disqualificationReason || "").trim();
      if (reason.length < 3) {
        return {
          success: false,
          error: "Es obligatorio indicar el motivo por el cual se descalifica al candidato.",
        };
      }
      nextClassification = "DESCALIFICADO";
      nextStatus = "DESCARTADO";
      nextDisqReason = reason;
      nextActionAt = null;
      outcomeText = `Descalificado — Motivo: ${reason}`;
    } else if (input.actionType === "CITA_AGENDADA") {
      if (!input.scheduledDate || !input.scheduledTime) {
        return {
          success: false,
          error: "Debes indicar el día y la hora de la cita agendada.",
        };
      }
      scheduledMeetingAt = parseScheduledDateTime(
        input.scheduledDate,
        input.scheduledTime,
        input.scheduledAtIso,
        now
      );
      nextStatus = "CITA_AGENDADA";
      nextActionAt = scheduledMeetingAt;
      outcomeText = `¡Cita Agendada! (${input.scheduledDate} a las ${input.scheduledTime})`;
    } else if (input.actionType === "RECORDATORIO_PROGRAMADO") {
      if (!input.scheduledDate) {
        return {
          success: false,
          error: "Debes seleccionar la fecha en la que el prospecto te pidió volver a contactarlo.",
        };
      }
      const noteContext = String(input.notes || "").trim();
      if (noteContext.length < 3) {
        return {
          success: false,
          error: "Es obligatorio anotar en la bitácora qué sucedió o por qué te pidió llamarle en esa fecha (ej. 'Búscame en diciembre con el aguinaldo').",
        };
      }
      const timeStr = input.scheduledTime || "10:00";
      nextActionAt = parseScheduledDateTime(
        input.scheduledDate,
        timeStr,
        input.scheduledAtIso,
        now
      );
      nextStatus = "RECORDATORIO_PROGRAMADO";
      outcomeText = `⏰ Recordatorio programado para el ${input.scheduledDate} a las ${timeStr} hrs`;
    } else if (input.actionType === "NO_CONTESTO") {
      nextStatus = "EN_SEGUIMIENTO";
      // Programar siguiente toque automático en 4 horas para rotar la cola inmediatamente
      nextActionAt = new Date(now.getTime() + 4 * 60 * 60 * 1000);
      outcomeText = `Intento #${contact.attemptsCount + 1}: 📵 No contestó llamada / Buzón. Reprogramado en 4 hrs.`;
    } else if (input.actionType === "DOBLE_TOQUE_RESCATE") {
      nextStatus = "EN_SEGUIMIENTO";
      // Llamada no contestada + WhatsApp de rescate enviado -> rotar 12 horas
      nextActionAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);
      outcomeText = `Intento #${contact.attemptsCount + 1}: 📞 Llamada no contestada + 💬 WhatsApp de rescate enviado (Doble Toque).`;
    } else if (input.actionType === "SEGUIMIENTO_WHATSAPP") {
      nextStatus = "EN_SEGUIMIENTO";
      nextActionAt = new Date(now.getTime() + 18 * 60 * 60 * 1000);
      outcomeText = `Intento #${contact.attemptsCount + 1}: Contacto en seguimiento / WhatsApp enviado.`;
    } else if (input.actionType === "CONVERTIR_REFERIDOR") {
      nextClassification = "REFERIDOR";
      nextStatus = "EN_SEGUIMIENTO";
      nextActionAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      outcomeText = "Clasificado como Centro de Influencia / Referidor activo.";
    }

    const newAttemptsCount = contact.attemptsCount + 1;
    const priorityScore = calculatePriorityScore({
      closingProbability: contact.closingProbability,
      estimatedSalary: contact.estimatedSalary,
      relationship: contact.relationship,
      source: contact.source,
      attemptsCount: newAttemptsCount,
    });

    await prisma.project200Log.create({
      data: {
        contactId: contact.id,
        userId: user.id,
        agencyId: effectiveAgencyId,
        actionType: input.actionType,
        outcome: outcomeText,
        notes: input.notes || null,
      },
    });

    const updated = await prisma.project200Contact.update({
      where: { id: contact.id },
      data: {
        classification: nextClassification,
        disqualificationReason: nextDisqReason,
        status: nextStatus,
        attemptsCount: newAttemptsCount,
        lastAttemptAt: now,
        nextActionAt,
        scheduledMeetingAt,
        priorityScore,
        notes: appendFormattedNote(contact.notes, input.notes),
      },
      include: {
        logs: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    revalidatePath("/proyecto-200");
    return { success: true, contact: updated };
  } catch (error: any) {
    console.error("Error in recordGuidedProspectingAction:", error);
    return {
      success: false,
      error: error.message || "Error al registrar la actividad.",
    };
  }
}

export async function addProject200ContactLogAndSchedule(input: {
  contactId: string;
  mode: "NOTA" | "RECORDATORIO" | "CITA" | "REACTIVAR_COLA";
  notes?: string;
  scheduledDate?: string;
  scheduledTime?: string;
  scheduledAtIso?: string;
}) {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

    const contact = await prisma.project200Contact.findUnique({
      where: { id: input.contactId },
    });

    if (
      !contact ||
      (contact.userId !== user.id &&
        !(isAdmin && contact.agencyId === effectiveAgencyId))
    ) {
      return {
        success: false,
        error: "Contacto no encontrado o sin permisos.",
      };
    }

    const now = new Date();
    const cleanNote = String(input.notes || "").trim();

    let nextStatus = contact.status;
    let nextActionAt: Date | null = contact.nextActionAt;
    let scheduledMeetingAt: Date | null = contact.scheduledMeetingAt;
    let actionType = "NOTA_BITACORA";
    let outcomeText = "📝 Comentario registrado en bitácora";

    if (input.mode === "NOTA") {
      if (cleanNote.length < 2) {
        return {
          success: false,
          error: "Escribe el comentario o nota que deseas guardar en la bitácora del prospecto.",
        };
      }
      actionType = "NOTA_BITACORA";
      outcomeText =
        contact.userId !== user.id && isAdmin
          ? `👑 Nota de Coaching (${user.name || "Líder"}): Comentario registrado`
          : "📝 Comentario / acuerdo registrado en bitácora";
    } else if (input.mode === "RECORDATORIO") {
      if (!input.scheduledDate) {
        return {
          success: false,
          error: "Debes elegir la fecha del recordatorio para volver a contactar al prospecto.",
        };
      }
      if (cleanNote.length < 3) {
        return {
          success: false,
          error: "Es obligatorio anotar por qué el prospecto pidió ser contactado en esa fecha (ej. 'Llamar en diciembre cuando reciba aguinaldo').",
        };
      }
      const timeStr = input.scheduledTime || "10:00";
      nextActionAt = parseScheduledDateTime(
        input.scheduledDate,
        timeStr,
        input.scheduledAtIso,
        now
      );
      nextStatus = "RECORDATORIO_PROGRAMADO";
      actionType = "RECORDATORIO_PROGRAMADO";
      outcomeText = `⏰ Recordatorio programado para el ${input.scheduledDate} a las ${timeStr} hrs`;
    } else if (input.mode === "CITA") {
      if (!input.scheduledDate || !input.scheduledTime) {
        return {
          success: false,
          error: "Indica la fecha y hora de la cita agendada.",
        };
      }
      scheduledMeetingAt = parseScheduledDateTime(
        input.scheduledDate,
        input.scheduledTime,
        input.scheduledAtIso,
        now
      );
      nextActionAt = scheduledMeetingAt;
      nextStatus = "CITA_AGENDADA";
      actionType = "CITA_AGENDADA";
      outcomeText = `¡Cita Agendada desde CRM! (${input.scheduledDate} a las ${input.scheduledTime})`;
    } else if (input.mode === "REACTIVAR_COLA") {
      nextStatus = "EN_SEGUIMIENTO";
      nextActionAt = now;
      actionType = "REACTIVAR_COLA";
      outcomeText = "⚡ Prospecto reactivado para llamada inmediata hoy";
    }

    await prisma.project200Log.create({
      data: {
        contactId: contact.id,
        userId: user.id,
        agencyId: effectiveAgencyId,
        actionType,
        outcome: outcomeText,
        notes: cleanNote || null,
      },
    });

    const updated = await prisma.project200Contact.update({
      where: { id: contact.id },
      data: {
        status: nextStatus,
        nextActionAt,
        scheduledMeetingAt,
        notes: appendFormattedNote(contact.notes, cleanNote),
      },
      include: {
        logs: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    revalidatePath("/proyecto-200");
    return { success: true, contact: updated };
  } catch (error: any) {
    console.error("Error in addProject200ContactLogAndSchedule:", error);
    return {
      success: false,
      error: error.message || "Error al guardar en la bitácora del contacto.",
    };
  }
}

export async function deleteProject200Contact(contactId: string) {
  try {
    const user = await getAuthenticatedUser();
    const existing = await prisma.project200Contact.findUnique({
      where: { id: contactId },
    });

    if (!existing || existing.userId !== user.id) {
      return { success: false, error: "Contacto no encontrado o sin permisos." };
    }

    await prisma.project200Contact.delete({
      where: { id: contactId },
    });

    revalidatePath("/proyecto-200");
    return { success: true };
  } catch (error: any) {
    console.error("Error in deleteProject200Contact:", error);
    return { success: false, error: "Error al eliminar el contacto." };
  }
}

export async function getAdminProject200Analytics() {
  try {
    const user = await getAuthenticatedUser();
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

    if (!isAdmin) {
      return { success: false, error: "Acceso restringido a administradores de promotoría." };
    }

    // Regla de Oro SaaS Multi-Tenancy: aislamiento estricto por agencyId
    const effectiveAgencyId = user.agencyId || "aacom";
    const hiddenSettingKey = `proyecto200_hidden_agents_${effectiveAgencyId}`;

    const { startOfToday } = getMexicoDayBounds();
    const startOf7DaysAgo = new Date(
      startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000
    );

    const [
      agencyAgents,
      allContacts,
      recentLogs,
      actionCountsByAgent,
      todayCountsByAgent,
      weekCountsByAgent,
      hiddenSetting,
    ] = await Promise.all([
      prisma.user.findMany({
        where: {
          agencyId: effectiveAgencyId,
          active: true,
          role: { in: ["AGENTE", "ADMIN", "SUPER_ADMIN"] },
        },
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
          role: true,
          reportsToId: true,
          reportsTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          createdAt: true,
        },
        orderBy: { name: "asc" },
      }),
      prisma.project200Contact.findMany({
        where: { agencyId: effectiveAgencyId },
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
          _count: {
            select: { logs: true },
          },
          logs: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
        orderBy: [{ priorityScore: "desc" }, { updatedAt: "desc" }],
      }),
      prisma.project200Log.findMany({
        where: { agencyId: effectiveAgencyId },
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
          contact: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              classification: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
      prisma.project200Log.groupBy({
        by: ["userId", "actionType"],
        where: { agencyId: effectiveAgencyId },
        _count: { _all: true },
      }),
      prisma.project200Log.groupBy({
        by: ["userId"],
        where: {
          agencyId: effectiveAgencyId,
          createdAt: { gte: startOfToday },
          actionType: { notIn: ["ALTA_CONTACTO", "RECLASIFICACION"] },
        },
        _count: { _all: true },
      }),
      prisma.project200Log.groupBy({
        by: ["userId"],
        where: {
          agencyId: effectiveAgencyId,
          createdAt: { gte: startOf7DaysAgo },
          actionType: { notIn: ["ALTA_CONTACTO", "RECLASIFICACION"] },
        },
        _count: { _all: true },
      }),
      prisma.setting.findUnique({
        where: { key: hiddenSettingKey },
      }),
    ]);

    let hiddenAgentIds: string[] = [];
    if (hiddenSetting?.value) {
      try {
        const parsed = JSON.parse(hiddenSetting.value);
        if (Array.isArray(parsed)) {
          hiddenAgentIds = parsed.map((id) => String(id));
        }
      } catch {
        hiddenAgentIds = [];
      }
    }

    const agentMap = new Map<
      string,
      {
        agentId: string;
        name: string;
        email: string;
        image: string | null;
        role: string;
        reportsToId: string | null;
        reportsToName: string | null;
        totalContacts: number;
        missingFor200: number;
        hasReached200: boolean;
        prospectosCount: number;
        referidoresCount: number;
        descalificadosCount: number;
        qualifiedCount: number;
        missingFor100Qualified: number;
        fuelLevelPct: number;
        fuelStatus: "OPTIMO" | "MEDIO" | "RESERVA" | "CRITICO";
        referralsOriginCount: number;
        baseContactsCount: number;
        activeCallableCount: number;
        porContactarCount: number;
        enSeguimientoCount: number;
        citasAgendadasCount: number;
        recordatoriosProgramadosCount: number;
        totalAttempts: number;
        touchesTodayCount: number;
        touchesWeekCount: number;
        phoneTouchesCount: number;
        whatsappTouchesCount: number;
        whatsappRatioPct: number;
        estimatedMarketSalarySum: number;
        lastActivityAt: Date | null;
      }
    >();

    for (const ag of agencyAgents) {
      agentMap.set(ag.id, {
        agentId: ag.id,
        name: ag.name || ag.email,
        email: ag.email,
        image: ag.image,
        role: ag.role,
        reportsToId: ag.reportsToId || null,
        reportsToName: ag.reportsTo ? ag.reportsTo.name || ag.reportsTo.email : null,
        totalContacts: 0,
        missingFor200: 200,
        hasReached200: false,
        prospectosCount: 0,
        referidoresCount: 0,
        descalificadosCount: 0,
        qualifiedCount: 0,
        missingFor100Qualified: 100,
        fuelLevelPct: 0,
        fuelStatus: "CRITICO",
        referralsOriginCount: 0,
        baseContactsCount: 0,
        activeCallableCount: 0,
        porContactarCount: 0,
        enSeguimientoCount: 0,
        citasAgendadasCount: 0,
        recordatoriosProgramadosCount: 0,
        totalAttempts: 0,
        touchesTodayCount: 0,
        touchesWeekCount: 0,
        phoneTouchesCount: 0,
        whatsappTouchesCount: 0,
        whatsappRatioPct: 0,
        estimatedMarketSalarySum: 0,
        lastActivityAt: null,
      });
    }

    for (const c of allContacts) {
      let entry = agentMap.get(c.userId);
      if (!entry && c.user) {
        entry = {
          agentId: c.user.id,
          name: c.user.name || c.user.email,
          email: c.user.email,
          image: null,
          role: "AGENTE",
          reportsToId: null,
          reportsToName: null,
          totalContacts: 0,
          missingFor200: 200,
          hasReached200: false,
          prospectosCount: 0,
          referidoresCount: 0,
          descalificadosCount: 0,
          qualifiedCount: 0,
          missingFor100Qualified: 100,
          fuelLevelPct: 0,
          fuelStatus: "CRITICO",
          referralsOriginCount: 0,
          baseContactsCount: 0,
          activeCallableCount: 0,
          porContactarCount: 0,
          enSeguimientoCount: 0,
          citasAgendadasCount: 0,
          recordatoriosProgramadosCount: 0,
          totalAttempts: 0,
          touchesTodayCount: 0,
          touchesWeekCount: 0,
          phoneTouchesCount: 0,
          whatsappTouchesCount: 0,
          whatsappRatioPct: 0,
          estimatedMarketSalarySum: 0,
          lastActivityAt: null,
        };
        agentMap.set(c.userId, entry);
      }

      if (entry) {
        entry.totalContacts += 1;
        entry.missingFor200 = Math.max(0, 200 - entry.totalContacts);
        entry.hasReached200 = entry.totalContacts >= 200;

        if (c.classification === "PROSPECTO") {
          entry.prospectosCount += 1;
          entry.estimatedMarketSalarySum += Number(c.estimatedSalary) || 0;
        } else if (c.classification === "REFERIDOR") {
          entry.referidoresCount += 1;
        } else if (c.classification === "DESCALIFICADO") {
          entry.descalificadosCount += 1;
        }

        const isReferralOrigin =
          c.classification !== "DESCALIFICADO" &&
          (c.source === "ENCUESTA_SATISFACCION" ||
            c.source === "REFERIDO_25_PUNTOS" ||
            c.source === "REFERIDO_DIRECTO" ||
            c.classification === "REFERIDOR" ||
            (c.relationship || "").toLowerCase().includes("referid"));
        if (isReferralOrigin) {
          entry.referralsOriginCount += 1;
        }

        if (c.status === "POR_CONTACTAR") entry.porContactarCount += 1;
        else if (c.status === "EN_SEGUIMIENTO") entry.enSeguimientoCount += 1;
        else if (c.status === "CITA_AGENDADA") entry.citasAgendadasCount += 1;
        else if (c.status === "RECORDATORIO_PROGRAMADO")
          entry.recordatoriosProgramadosCount += 1;

        if (
          c.classification !== "DESCALIFICADO" &&
          (c.status === "POR_CONTACTAR" || c.status === "EN_SEGUIMIENTO")
        ) {
          entry.activeCallableCount += 1;
        }

        entry.totalAttempts += c.attemptsCount || 0;

        const touchDate = c.lastAttemptAt || c.updatedAt;
        if (!entry.lastActivityAt || touchDate > entry.lastActivityAt) {
          entry.lastActivityAt = touchDate;
        }
      }
    }

    for (const grp of actionCountsByAgent) {
      const entry = agentMap.get(grp.userId);
      if (!entry) continue;
      const cnt = grp._count._all || 0;
      if (grp.actionType === "SEGUIMIENTO_WHATSAPP") {
        entry.whatsappTouchesCount += cnt;
      } else if (
        grp.actionType === "CITA_AGENDADA" ||
        grp.actionType === "RECORDATORIO_PROGRAMADO" ||
        grp.actionType === "NO_CONTESTO" ||
        grp.actionType === "DOBLE_TOQUE_RESCATE" ||
        grp.actionType === "CONVERTIR_REFERIDOR" ||
        grp.actionType === "DESCALIFICAR" ||
        grp.actionType === "VOLVER_PROSPECTO"
      ) {
        entry.phoneTouchesCount += cnt;
      }
    }

    for (const tGrp of todayCountsByAgent) {
      const entry = agentMap.get(tGrp.userId);
      if (entry) entry.touchesTodayCount = tGrp._count._all || 0;
    }

    for (const wGrp of weekCountsByAgent) {
      const entry = agentMap.get(wGrp.userId);
      if (entry) entry.touchesWeekCount = wGrp._count._all || 0;
    }

    for (const entry of Array.from(agentMap.values())) {
      entry.qualifiedCount = entry.prospectosCount + entry.referidoresCount;
      entry.missingFor100Qualified = Math.max(0, 100 - entry.qualifiedCount);
      entry.baseContactsCount = Math.max(0, entry.qualifiedCount - entry.referralsOriginCount);
      entry.fuelLevelPct = Math.min(100, Math.round((entry.qualifiedCount / 100) * 100));
      entry.fuelStatus =
        entry.qualifiedCount >= 100
          ? "OPTIMO"
          : entry.qualifiedCount >= 65
          ? "MEDIO"
          : entry.qualifiedCount >= 35
          ? "RESERVA"
          : "CRITICO";

      const totalLoggedTouches = entry.phoneTouchesCount + entry.whatsappTouchesCount;
      entry.whatsappRatioPct =
        totalLoggedTouches > 0
          ? Math.round((entry.whatsappTouchesCount / totalLoggedTouches) * 100)
          : 0;
    }

    const agentSummaries = Array.from(agentMap.values()).sort(
      (a, b) => b.qualifiedCount - a.qualifiedCount || b.totalContacts - a.totalContacts
    );

    return {
      success: true,
      agencyId: effectiveAgencyId,
      agentSummaries,
      hiddenAgentIds,
      allContacts,
      recentLogs,
    };
  } catch (error: any) {
    console.error("Error in getAdminProject200Analytics:", error);
    return {
      success: false,
      error: error.message || "Error al cargar el tablero ejecutivo de Proyecto 200.",
    };
  }
}

export async function toggleProject200AgentTracking(
  targetAgentId: string,
  hideFromDashboard: boolean
) {
  try {
    const user = await getAuthenticatedUser();
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

    if (!isAdmin) {
      return {
        success: false,
        error: "Solo administradores de la promotoría pueden gestionar agentes en seguimiento.",
      };
    }

    const effectiveAgencyId = user.agencyId || "aacom";

    // Verificar que el agente pertenezca a la misma agencia (Aislamiento Multi-Tenant)
    const targetAgent = await prisma.user.findFirst({
      where: {
        id: targetAgentId,
        agencyId: effectiveAgencyId,
      },
      select: { id: true, name: true, email: true },
    });

    if (!targetAgent) {
      return {
        success: false,
        error: "Agente no encontrado en tu promotoría.",
      };
    }

    const hiddenSettingKey = `proyecto200_hidden_agents_${effectiveAgencyId}`;
    const existing = await prisma.setting.findUnique({
      where: { key: hiddenSettingKey },
    });

    let currentHidden: string[] = [];
    if (existing?.value) {
      try {
        const parsed = JSON.parse(existing.value);
        if (Array.isArray(parsed)) {
          currentHidden = parsed.map((id) => String(id));
        }
      } catch {
        currentHidden = [];
      }
    }

    const hiddenSet = new Set(currentHidden);
    if (hideFromDashboard) {
      hiddenSet.add(targetAgentId);
    } else {
      hiddenSet.delete(targetAgentId);
    }

    const updatedHidden = Array.from(hiddenSet);

    await prisma.setting.upsert({
      where: { key: hiddenSettingKey },
      update: { value: JSON.stringify(updatedHidden) },
      create: { key: hiddenSettingKey, value: JSON.stringify(updatedHidden) },
    });

    revalidatePath("/proyecto-200");

    return {
      success: true,
      hiddenAgentIds: updatedHidden,
      agentName: targetAgent.name || targetAgent.email,
    };
  } catch (error: any) {
    console.error("Error in toggleProject200AgentTracking:", error);
    return {
      success: false,
      error: error.message || "Error al actualizar visibilidad del agente.",
    };
  }
}

export async function getProject200CrmContactsPage(params: {
  page?: number;
  pageSize?: number;
  search?: string;
  classification?: string;
  closingProbability?: string;
  status?: string;
}) {
  try {
    const user = await getAuthenticatedUser();
    const pageSize = Math.min(100, Math.max(10, Number(params?.pageSize) || 50));

    const where: any = { userId: user.id };
    if (params?.classification && params.classification !== "ALL") {
      where.classification = params.classification;
    }
    if (params?.closingProbability && params.closingProbability !== "ALL") {
      where.closingProbability = params.closingProbability;
    }
    if (params?.status && params.status !== "ALL") {
      where.status = params.status;
    }

    const q = String(params?.search || "").trim();
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { relationship: { contains: q, mode: "insensitive" } },
        { notes: { contains: q, mode: "insensitive" } },
      ];
    }

    const totalCount = await prisma.project200Contact.count({ where });
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(Math.max(1, Math.floor(Number(params?.page) || 1)), totalPages);

    const allMatchingContacts = await prisma.project200Contact.findMany({
      where,
      include: {
        _count: {
          select: { logs: true },
        },
        logs: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
      orderBy: [{ priorityScore: "desc" }, { createdAt: "desc" }],
    });

    const { endOfToday } = getMexicoDayBounds();
    allMatchingContacts.sort((a, b) =>
      compareProject200Contacts(a, b, endOfToday)
    );

    const contacts = allMatchingContacts.slice(
      (safePage - 1) * pageSize,
      safePage * pageSize
    );

    return {
      success: true,
      contacts,
      totalCount,
      page: safePage,
      pageSize,
      totalPages,
    };
  } catch (error: any) {
    console.error("Error in getProject200CrmContactsPage:", error);
    return {
      success: false,
      error: error.message || "Error al paginar contactos del CRM.",
      contacts: [],
      totalCount: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
    };
  }
}

export async function getAdminProject200ContactsPage(params: {
  page?: number;
  pageSize?: number;
  agentId?: string;
  supervisorId?: string;
  classification?: string;
  status?: string;
  search?: string;
}) {
  try {
    const user = await getAuthenticatedUser();
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    if (!isAdmin) {
      return {
        success: false,
        error: "Acceso restringido a administradores de promotoría.",
        contacts: [],
        totalCount: 0,
        page: 1,
        pageSize: 50,
        totalPages: 1,
      };
    }

    const effectiveAgencyId = user.agencyId || "aacom";
    const pageSize = Math.min(100, Math.max(10, Number(params?.pageSize) || 50));
    const hiddenSettingKey = `proyecto200_hidden_agents_${effectiveAgencyId}`;

    const [hiddenSetting, agencyAgents] = await Promise.all([
      prisma.setting.findUnique({ where: { key: hiddenSettingKey } }),
      prisma.user.findMany({
        where: {
          agencyId: effectiveAgencyId,
          active: true,
          role: { in: ["AGENTE", "ADMIN", "SUPER_ADMIN"] },
        },
        select: { id: true, reportsToId: true },
      }),
    ]);

    let hiddenAgentIds: string[] = [];
    if (hiddenSetting?.value) {
      try {
        const parsed = JSON.parse(hiddenSetting.value);
        if (Array.isArray(parsed)) {
          hiddenAgentIds = parsed.map((id) => String(id));
        }
      } catch {
        hiddenAgentIds = [];
      }
    }

    const where: any = { agencyId: effectiveAgencyId };

    if (params?.agentId && params.agentId !== "ALL") {
      where.userId = params.agentId;
    } else {
      let eligibleIds = agencyAgents
        .filter((ag) => !hiddenAgentIds.includes(ag.id))
        .filter((ag) => {
          if (params?.supervisorId && params.supervisorId !== "ALL") {
            return ag.id === params.supervisorId || ag.reportsToId === params.supervisorId;
          }
          return true;
        })
        .map((ag) => ag.id);

      if (params?.supervisorId && params.supervisorId !== "ALL") {
        where.userId = { in: eligibleIds };
      } else if (hiddenAgentIds.length > 0) {
        where.userId = { notIn: hiddenAgentIds };
      }
    }

    if (params?.classification && params.classification !== "ALL") {
      where.classification = params.classification;
    }
    if (params?.status && params.status !== "ALL") {
      where.status = params.status;
    }

    const q = String(params?.search || "").trim();
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { relationship: { contains: q, mode: "insensitive" } },
        { notes: { contains: q, mode: "insensitive" } },
        { user: { name: { contains: q, mode: "insensitive" } } },
        { user: { email: { contains: q, mode: "insensitive" } } },
      ];
    }

    const totalCount = await prisma.project200Contact.count({ where });
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(Math.max(1, Math.floor(Number(params?.page) || 1)), totalPages);

    const contacts = await prisma.project200Contact.findMany({
      where,
      include: {
        user: {
          select: { id: true, name: true, email: true },
        },
        _count: {
          select: { logs: true },
        },
        logs: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
      orderBy: [{ priorityScore: "desc" }, { updatedAt: "desc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
    });

    return {
      success: true,
      contacts,
      totalCount,
      page: safePage,
      pageSize,
      totalPages,
    };
  } catch (error: any) {
    console.error("Error in getAdminProject200ContactsPage:", error);
    return {
      success: false,
      error: error.message || "Error al paginar detalle de contactos.",
      contacts: [],
      totalCount: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
    };
  }
}

export async function getProject200ContactLogs(contactId: string) {
  try {
    const user = await getAuthenticatedUser();
    const effectiveAgencyId = user.agencyId || "aacom";
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

    const contact = await prisma.project200Contact.findUnique({
      where: { id: contactId },
      select: { id: true, userId: true, agencyId: true },
    });

    if (!contact) {
      return { success: false, error: "Contacto no encontrado.", logs: [] };
    }

    const isOwner = contact.userId === user.id;
    const isAgencyAdmin = isAdmin && (contact.agencyId || "aacom") === effectiveAgencyId;
    if (!isOwner && !isAgencyAdmin) {
      return { success: false, error: "No tienes permiso para ver esta bitácora.", logs: [] };
    }

    const logs = await prisma.project200Log.findMany({
      where: { contactId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return { success: true, logs };
  } catch (error: any) {
    console.error("Error in getProject200ContactLogs:", error);
    return {
      success: false,
      error: error.message || "Error al cargar la bitácora del contacto.",
      logs: [],
    };
  }
}
