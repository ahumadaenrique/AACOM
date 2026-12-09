import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  buildProtectedDocumentUrls,
  optimizePdfBufferServer,
  parseOptionalDateInput,
  resolveTenantAuth,
  safeDeleteBlob,
  uploadDocumentBufferToBlob,
} from "@/lib/documentServerHelper";
import { extractMovementPdfDateWithGemini } from "@/app/(dashboard)/cartera/pdfExtractorAi";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const ALLOWED_MOVEMENT_TYPES = new Set([
  "ENDOSO",
  "PAGO_MENSUAL",
  "MODIFICACION",
  "REHABILITACION",
  "CAMBIO_BENEFICIARIO",
  "OTRO",
]);

function mapMovement(item: any) {
  const urls = buildProtectedDocumentUrls("policy_movement", item.id);
  return {
    id: item.id,
    policyId: item.policyId,
    movementType: item.movementType,
    title: item.title,
    notes: item.notes,
    documentDate: item.documentDate,
    documentDateSource: item.documentDateSource,
    fileName: item.fileName,
    mimeType: item.mimeType,
    originalSizeBytes: item.originalSizeBytes,
    storedSizeBytes: item.storedSizeBytes,
    uploadedAt: item.uploadedAt,
    createdAt: item.createdAt,
    viewUrl: urls.viewUrl,
    downloadUrl: urls.downloadUrl,
  };
}

export async function GET(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const policyId = String(searchParams.get("policyId") || "").trim();
    if (!policyId) {
      return NextResponse.json({ error: "Falta policyId" }, { status: 400 });
    }

    const policy = await prisma.policy.findFirst({
      where: authCtx.isAdmin
        ? { id: policyId, agencyId: authCtx.effectiveAgencyId }
        : {
            id: policyId,
            agencyId: authCtx.effectiveAgencyId,
            OR: [
              { userId: authCtx.userId },
              { sharedWithUserId: authCtx.userId },
            ],
          },
      select: { id: true },
    });

    if (!policy) {
      return NextResponse.json(
        { error: "Póliza no encontrada o sin acceso" },
        { status: 404 }
      );
    }

    const movements = await prisma.policyMovement.findMany({
      where: {
        policyId: policy.id,
        agencyId: authCtx.effectiveAgencyId,
      },
      orderBy: { uploadedAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      movements: movements.map(mapMovement),
    });
  } catch (error: any) {
    console.error("GET /api/cartera/policy-movements error:", error);
    return NextResponse.json(
      { error: "Error al cargar movimientos de póliza" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const contentType = request.headers.get("content-type") || "";
    let policyId = "";
    let movementType = "ENDOSO";
    let title = "";
    let notes: string | null = null;
    let rawDocDate = "";
    let documentDateSource: string | null = null;
    let fileName = "movimiento.pdf";
    let mimeType = "application/pdf";
    let fileUrl = "";
    let originalSizeBytes: number | null = null;
    let storedSizeBytes: number | null = null;
    let bufferForFallback: Buffer | null = null;

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      policyId = String(body?.policyId || "").trim();
      movementType = String(body?.movementType || "ENDOSO").toUpperCase();
      title = String(body?.title || "").trim();
      notes = String(body?.notes || "").trim() || null;
      rawDocDate = String(body?.documentDate || "").trim();
      documentDateSource = String(body?.documentDateSource || "").trim() || null;
      fileName = String(body?.fileName || "movimiento.pdf").trim();
      mimeType = String(body?.mimeType || "application/pdf").trim();
      fileUrl = String(body?.blobUrl || "").trim();
      originalSizeBytes = Number(body?.originalSizeBytes) || null;
      storedSizeBytes = Number(body?.storedSizeBytes) || null;

      if (!fileUrl.startsWith("https://")) {
        return NextResponse.json(
          { error: "URL de archivo inválida" },
          { status: 400 }
        );
      }
    } else {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      policyId = String(formData.get("policyId") || "").trim();
      movementType = String(
        formData.get("movementType") || "ENDOSO"
      ).toUpperCase();
      title = String(formData.get("title") || "").trim();
      notes = String(formData.get("notes") || "").trim() || null;
      rawDocDate = String(formData.get("documentDate") || "").trim();
      documentDateSource =
        String(formData.get("documentDateSource") || "").trim() || null;

      if (!file) {
        return NextResponse.json(
          { error: "Debes seleccionar el PDF del movimiento" },
          { status: 400 }
        );
      }

      fileName = file.name || "movimiento.pdf";
      mimeType = file.type || "application/pdf";
      const clientOrig = Number(formData.get("originalSizeBytes") || 0);
      const clientStored = Number(formData.get("storedSizeBytes") || 0);

      let buffer: Buffer = Buffer.from(await file.arrayBuffer());
      originalSizeBytes = clientOrig > 0 ? clientOrig : buffer.byteLength;
      storedSizeBytes = clientStored > 0 ? clientStored : buffer.byteLength;

      if (
        (mimeType === "application/pdf" ||
          fileName.toLowerCase().endsWith(".pdf")) &&
        storedSizeBytes >= originalSizeBytes
      ) {
        const opt = await optimizePdfBufferServer(buffer);
        buffer = opt.buffer;
        storedSizeBytes = opt.storedSizeBytes;
      }

      bufferForFallback = buffer;
      fileUrl = await uploadDocumentBufferToBlob({
        folder: "policy-movements",
        agencyId: authCtx.effectiveAgencyId,
        userId: authCtx.userId,
        fileName,
        mimeType,
        buffer,
      });
    }

    if (!policyId || !title) {
      return NextResponse.json(
        { error: "La póliza y el título del movimiento son obligatorios" },
        { status: 400 }
      );
    }

    if (!ALLOWED_MOVEMENT_TYPES.has(movementType)) {
      movementType = "OTRO";
    }

    const policy = await prisma.policy.findFirst({
      where: authCtx.isAdmin
        ? { id: policyId, agencyId: authCtx.effectiveAgencyId }
        : {
            id: policyId,
            agencyId: authCtx.effectiveAgencyId,
            OR: [
              { userId: authCtx.userId },
              { sharedWithUserId: authCtx.userId },
            ],
          },
      select: { id: true, userId: true, agencyId: true, clientId: true },
    });

    if (!policy) {
      return NextResponse.json(
        { error: "Póliza no encontrada o sin permiso" },
        { status: 404 }
      );
    }

    let documentDate = parseOptionalDateInput(rawDocDate);
    if (documentDate && !documentDateSource) {
      documentDateSource = "MANUAL";
    } else if (!documentDate && bufferForFallback) {
      const detected = await extractMovementPdfDateWithGemini(
        bufferForFallback,
        fileName
      ).catch(() => null);
      if (detected?.documentDate) {
        documentDate = parseOptionalDateInput(detected.documentDate);
        documentDateSource = detected.source || "AI";
      }
    }

    const created = await prisma.policyMovement.create({
      data: {
        policyId: policy.id,
        userId: authCtx.userId,
        agencyId: policy.agencyId || authCtx.effectiveAgencyId,
        movementType,
        title,
        notes,
        documentDate,
        documentDateSource,
        fileName,
        fileUrl,
        mimeType,
        originalSizeBytes,
        storedSizeBytes,
      },
    });

    revalidatePath("/cartera");
    revalidatePath("/cartera/clientes");
    if (policy.clientId) {
      revalidatePath(`/cartera/clientes/${policy.clientId}`);
    }

    return NextResponse.json({
      success: true,
      movement: mapMovement(created),
    });
  } catch (error: any) {
    console.error("POST /api/cartera/policy-movements error:", error);
    return NextResponse.json(
      { error: error?.message || "No se pudo guardar el movimiento" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = String(searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ error: "Falta id" }, { status: 400 });
    }

    const existing = await prisma.policyMovement.findFirst({
      where: authCtx.isAdmin
        ? { id, policy: { agencyId: authCtx.effectiveAgencyId } }
        : {
            id,
            policy: {
              agencyId: authCtx.effectiveAgencyId,
              OR: [
                { userId: authCtx.userId },
                { sharedWithUserId: authCtx.userId },
              ],
            },
          },
      select: {
        id: true,
        fileUrl: true,
        policy: { select: { clientId: true } },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Movimiento no encontrado o sin permiso" },
        { status: 404 }
      );
    }

    await prisma.policyMovement.delete({ where: { id: existing.id } });
    await safeDeleteBlob(existing.fileUrl);

    revalidatePath("/cartera");
    revalidatePath("/cartera/clientes");
    if (existing.policy?.clientId) {
      revalidatePath(`/cartera/clientes/${existing.policy.clientId}`);
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/cartera/policy-movements error:", error);
    return NextResponse.json(
      { error: "Error al eliminar el movimiento" },
      { status: 500 }
    );
  }
}
