import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  buildProtectedDocumentUrls,
  optimizePdfBufferServer,
  resolveTenantAuth,
  safeDeleteBlob,
  uploadDocumentBufferToBlob,
} from "@/lib/documentServerHelper";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const ALLOWED_KINDS = new Set([
  "SOLICITADA",
  "PRESENTADA",
  "AJUSTADA",
  "ACEPTADA",
]);

function mapProposal(item: any) {
  const urls = buildProtectedDocumentUrls("p200_proposal", item.id);
  return {
    id: item.id,
    contactId: item.contactId,
    title: item.title,
    proposalKind: item.proposalKind,
    notes: item.notes,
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
    const contactId = String(searchParams.get("contactId") || "").trim();
    if (!contactId) {
      return NextResponse.json(
        { error: "Falta contactId" },
        { status: 400 }
      );
    }

    const contact = await prisma.project200Contact.findFirst({
      where: authCtx.isAdmin
        ? { id: contactId, agencyId: authCtx.effectiveAgencyId }
        : {
            id: contactId,
            agencyId: authCtx.effectiveAgencyId,
            userId: authCtx.userId,
          },
      select: { id: true },
    });

    if (!contact) {
      return NextResponse.json(
        { error: "Prospecto no encontrado o sin acceso" },
        { status: 404 }
      );
    }

    const proposals = await prisma.project200Proposal.findMany({
      where: {
        contactId: contact.id,
        agencyId: authCtx.effectiveAgencyId,
      },
      orderBy: { uploadedAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      proposals: proposals.map(mapProposal),
    });
  } catch (error: any) {
    console.error("GET /api/proyecto-200/proposals error:", error);
    return NextResponse.json(
      { error: "Error al cargar historial de propuestas" },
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
    let contactId = "";
    let title = "";
    let proposalKind = "PRESENTADA";
    let notes: string | null = null;
    let fileName = "propuesta.pdf";
    let mimeType = "application/pdf";
    let fileUrl = "";
    let originalSizeBytes: number | null = null;
    let storedSizeBytes: number | null = null;

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      contactId = String(body?.contactId || "").trim();
      title = String(body?.title || "").trim();
      proposalKind = String(body?.proposalKind || "PRESENTADA").toUpperCase();
      notes = String(body?.notes || "").trim() || null;
      fileName = String(body?.fileName || "propuesta.pdf").trim();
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
      contactId = String(formData.get("contactId") || "").trim();
      title = String(formData.get("title") || "").trim();
      proposalKind = String(
        formData.get("proposalKind") || "PRESENTADA"
      ).toUpperCase();
      notes = String(formData.get("notes") || "").trim() || null;

      if (!file) {
        return NextResponse.json(
          { error: "Debes seleccionar un archivo de propuesta" },
          { status: 400 }
        );
      }

      fileName = file.name || "propuesta.pdf";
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

      fileUrl = await uploadDocumentBufferToBlob({
        folder: "p200-proposals",
        agencyId: authCtx.effectiveAgencyId,
        userId: authCtx.userId,
        fileName,
        mimeType,
        buffer,
      });
    }

    if (!contactId || !title) {
      return NextResponse.json(
        { error: "El contacto y el título de la propuesta son obligatorios" },
        { status: 400 }
      );
    }

    if (!ALLOWED_KINDS.has(proposalKind)) {
      proposalKind = "PRESENTADA";
    }

    const contact = await prisma.project200Contact.findFirst({
      where: authCtx.isAdmin
        ? { id: contactId, agencyId: authCtx.effectiveAgencyId }
        : {
            id: contactId,
            agencyId: authCtx.effectiveAgencyId,
            userId: authCtx.userId,
          },
      select: { id: true, userId: true, agencyId: true },
    });

    if (!contact) {
      return NextResponse.json(
        { error: "Prospecto no encontrado o sin permiso" },
        { status: 404 }
      );
    }

    const created = await prisma.project200Proposal.create({
      data: {
        contactId: contact.id,
        userId: contact.userId,
        agencyId: contact.agencyId || authCtx.effectiveAgencyId,
        title,
        proposalKind,
        notes,
        fileName,
        fileUrl,
        mimeType,
        originalSizeBytes,
        storedSizeBytes,
      },
    });

    await prisma.project200Log.create({
      data: {
        contactId: contact.id,
        userId: authCtx.userId,
        agencyId: contact.agencyId || authCtx.effectiveAgencyId,
        actionType: "PROPUESTA_SUBIDA",
        outcome: `📄 Propuesta registrada (${proposalKind}): ${title}`,
        notes: notes || fileName,
      },
    });

    revalidatePath("/proyecto-200");

    return NextResponse.json({
      success: true,
      proposal: mapProposal(created),
    });
  } catch (error: any) {
    console.error("POST /api/proyecto-200/proposals error:", error);
    return NextResponse.json(
      { error: error?.message || "No se pudo guardar la propuesta" },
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

    const existing = await prisma.project200Proposal.findFirst({
      where: authCtx.isAdmin
        ? { id, agencyId: authCtx.effectiveAgencyId }
        : { id, agencyId: authCtx.effectiveAgencyId, userId: authCtx.userId },
      select: { id: true, fileUrl: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Propuesta no encontrada o sin permiso" },
        { status: 404 }
      );
    }

    await prisma.project200Proposal.delete({ where: { id: existing.id } });
    await safeDeleteBlob(existing.fileUrl);
    revalidatePath("/proyecto-200");

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/proyecto-200/proposals error:", error);
    return NextResponse.json(
      { error: "Error al eliminar la propuesta" },
      { status: 500 }
    );
  }
}
