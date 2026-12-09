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

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const ALLOWED_ART492_CATEGORIES = new Set([
  "ID_OFICIAL",
  "COMPROBANTE_DOMICILIO",
  "CSF",
  "CURP",
  "RFC",
  "ACTA_CONSTITUTIVA",
  "PODERES",
  "ID_REPRESENTANTE_LEGAL",
  "OTRO_492",
]);

function mapArt492Doc(item: any) {
  const urls = buildProtectedDocumentUrls("art492", item.id);
  return {
    id: item.id,
    clientId: item.clientId,
    personType: item.personType,
    category: item.category,
    title: item.title,
    notes: item.notes,
    documentDate: item.documentDate,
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

async function findAuthorizedClient(clientId: string, authCtx: any) {
  return prisma.client.findFirst({
    where: authCtx.isAdmin
      ? { id: clientId, agencyId: authCtx.effectiveAgencyId }
      : {
          id: clientId,
          agencyId: authCtx.effectiveAgencyId,
          userId: authCtx.userId,
        },
    select: { id: true, userId: true, agencyId: true, personType: true },
  });
}

export async function GET(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const clientId = String(searchParams.get("clientId") || "").trim();
    if (!clientId) {
      return NextResponse.json({ error: "Falta clientId" }, { status: 400 });
    }

    const client = await findAuthorizedClient(clientId, authCtx);
    if (!client) {
      return NextResponse.json(
        { error: "Cliente no encontrado o sin acceso" },
        { status: 404 }
      );
    }

    const documents = await prisma.clientComplianceDocument.findMany({
      where: {
        clientId: client.id,
        agencyId: authCtx.effectiveAgencyId,
      },
      orderBy: { uploadedAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      personType: client.personType || "FISICA",
      documents: documents.map(mapArt492Doc),
    });
  } catch (error: any) {
    console.error("GET /api/cartera/client-art492 error:", error);
    return NextResponse.json(
      { error: "Error al cargar documentos del Art. 492" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const clientId = String(body?.clientId || "").trim();
    const personType =
      String(body?.personType || "").toUpperCase() === "MORAL"
        ? "MORAL"
        : "FISICA";

    if (!clientId) {
      return NextResponse.json({ error: "Falta clientId" }, { status: 400 });
    }

    const client = await findAuthorizedClient(clientId, authCtx);
    if (!client) {
      return NextResponse.json(
        { error: "Cliente no encontrado o sin permiso" },
        { status: 404 }
      );
    }

    await prisma.client.update({
      where: { id: client.id },
      data: { personType },
    });

    revalidatePath("/cartera/clientes");
    revalidatePath(`/cartera/clientes/${client.id}`);

    return NextResponse.json({ success: true, personType });
  } catch (error: any) {
    console.error("PATCH /api/cartera/client-art492 error:", error);
    return NextResponse.json(
      { error: "Error al actualizar régimen de persona" },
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
    let clientId = "";
    let personType = "FISICA";
    let category = "";
    let title: string | null = null;
    let notes: string | null = null;
    let rawDocDate = "";
    let fileName = "documento-492.pdf";
    let mimeType = "application/pdf";
    let fileUrl = "";
    let originalSizeBytes: number | null = null;
    let storedSizeBytes: number | null = null;

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      clientId = String(body?.clientId || "").trim();
      personType =
        String(body?.personType || "FISICA").toUpperCase() === "MORAL"
          ? "MORAL"
          : "FISICA";
      category = String(body?.category || "").toUpperCase();
      title = String(body?.title || "").trim() || null;
      notes = String(body?.notes || "").trim() || null;
      rawDocDate = String(body?.documentDate || "").trim();
      fileName = String(body?.fileName || "documento-492.pdf").trim();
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
      clientId = String(formData.get("clientId") || "").trim();
      personType =
        String(formData.get("personType") || "FISICA").toUpperCase() === "MORAL"
          ? "MORAL"
          : "FISICA";
      category = String(formData.get("category") || "").toUpperCase();
      title = String(formData.get("title") || "").trim() || null;
      notes = String(formData.get("notes") || "").trim() || null;
      rawDocDate = String(formData.get("documentDate") || "").trim();

      if (!file) {
        return NextResponse.json(
          { error: "Debes seleccionar un archivo PDF o imagen" },
          { status: 400 }
        );
      }

      fileName = file.name || "documento-492.pdf";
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
        folder: "art492",
        agencyId: authCtx.effectiveAgencyId,
        userId: authCtx.userId,
        fileName,
        mimeType,
        buffer,
      });
    }

    if (!clientId || !ALLOWED_ART492_CATEGORIES.has(category)) {
      return NextResponse.json(
        { error: "Cliente o categoría de documento Art. 492 inválida" },
        { status: 400 }
      );
    }

    const client = await findAuthorizedClient(clientId, authCtx);
    if (!client) {
      return NextResponse.json(
        { error: "Cliente no encontrado o sin permiso" },
        { status: 404 }
      );
    }

    const documentDate = parseOptionalDateInput(rawDocDate);

    const created = await prisma.clientComplianceDocument.create({
      data: {
        clientId: client.id,
        userId: authCtx.userId,
        agencyId: client.agencyId || authCtx.effectiveAgencyId,
        personType,
        category,
        title,
        notes,
        documentDate,
        fileName,
        fileUrl,
        mimeType,
        originalSizeBytes,
        storedSizeBytes,
      },
    });

    revalidatePath("/cartera/clientes");
    revalidatePath(`/cartera/clientes/${client.id}`);

    return NextResponse.json({
      success: true,
      document: mapArt492Doc(created),
    });
  } catch (error: any) {
    console.error("POST /api/cartera/client-art492 error:", error);
    return NextResponse.json(
      { error: error?.message || "No se pudo subir el documento Art. 492" },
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

    const existing = await prisma.clientComplianceDocument.findFirst({
      where: authCtx.isAdmin
        ? { id, client: { agencyId: authCtx.effectiveAgencyId } }
        : {
            id,
            client: {
              agencyId: authCtx.effectiveAgencyId,
              userId: authCtx.userId,
            },
          },
      select: { id: true, clientId: true, fileUrl: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Documento no encontrado o sin permiso" },
        { status: 404 }
      );
    }

    await prisma.clientComplianceDocument.delete({ where: { id: existing.id } });
    await safeDeleteBlob(existing.fileUrl);

    revalidatePath("/cartera/clientes");
    revalidatePath(`/cartera/clientes/${existing.clientId}`);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/cartera/client-art492 error:", error);
    return NextResponse.json(
      { error: "Error al eliminar el documento Art. 492" },
      { status: 500 }
    );
  }
}
