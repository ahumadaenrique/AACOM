import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const MAX_AGENCY_STORAGE_BYTES = 80 * 1024 * 1024; // 80 MB
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
];

export async function POST(request: Request) {
  try {
    const session = await auth();
    const user = session?.user?.email
      ? await prisma.user.findUnique({ where: { email: session.user.email } })
      : null;

    if (!session?.user?.id || !user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const effectiveAgencyId = (session.user.agencyId || user.agencyId) as string | null;
    const body = await request.json().catch(() => ({} as any));
    const urlParams = new URL(request.url).searchParams;

    const rawFilename = body?.filename || urlParams.get("filename") || "documento.pdf";
    const safeName =
      String(rawFilename).replace(/[^a-zA-Z0-9._-]/g, "_") || "documento.pdf";

    const fileType = typeof body?.fileType === "string" ? body.fileType.trim() : "";
    if (fileType && !ALLOWED_MIME_TYPES.includes(fileType)) {
      return NextResponse.json(
        { error: "Formato no permitido. Solo PDF, DOC, DOCX, TXT." },
        { status: 400 }
      );
    }

    const fileSize = Number(body?.fileSize || 0);
    const scope = body?.scope === "pack" ? "pack" : "agency";
    const packId = typeof body?.packId === "string" ? body.packId.trim() : "";

    let blobPathname = "";
    let maximumSizeInBytes = MAX_AGENCY_STORAGE_BYTES;

    if (scope === "pack") {
      if (user.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
      }
      if (!packId) {
        return NextResponse.json({ error: "Pack inválido" }, { status: 400 });
      }
      const pack = await prisma.documentPack.findUnique({ where: { id: packId } });
      if (!pack) {
        return NextResponse.json({ error: "El pack seleccionado no existe" }, { status: 404 });
      }
      if (Number.isFinite(fileSize) && fileSize > MAX_AGENCY_STORAGE_BYTES) {
        return NextResponse.json(
          { error: "El archivo excede el límite máximo permitido de 80 MB." },
          { status: 400 }
        );
      }
      blobPathname = `packs/${packId}/${Date.now()}_${safeName}`;
      maximumSizeInBytes = MAX_AGENCY_STORAGE_BYTES;
    } else {
      if (!effectiveAgencyId) {
        return NextResponse.json({ error: "Sin agencia asignada" }, { status: 403 });
      }

      const docs = await prisma.agencyDocument.findMany({
        where: { agencyId: effectiveAgencyId },
        select: { fileSize: true },
      });
      const usedBytes = docs.reduce((acc, doc) => acc + doc.fileSize, 0);
      const remainingBytes = MAX_AGENCY_STORAGE_BYTES - usedBytes;

      if (
        remainingBytes <= 0 ||
        (Number.isFinite(fileSize) && fileSize > 0 && usedBytes + fileSize > MAX_AGENCY_STORAGE_BYTES)
      ) {
        return NextResponse.json(
          { error: "Límite de almacenamiento de la agencia superado (Max: 80MB)." },
          { status: 400 }
        );
      }

      blobPathname = `agency_${effectiveAgencyId}/${Date.now()}_${safeName}`;
      maximumSizeInBytes = Math.max(1, remainingBytes);
    }

    const token =
      process.env.BLOB_BIBLIOTECA_READ_WRITE_TOKEN ||
      process.env.BLOB_READ_WRITE_TOKEN ||
      "vercel_blob_rw_lXYhGKKGWTXJIQp0_j4iwqKaJJEy88BVAadlj42H1HNYn92";

    const clientToken = await generateClientTokenFromReadWriteToken({
      pathname: blobPathname,
      token,
      maximumSizeInBytes,
      allowedContentTypes: ALLOWED_MIME_TYPES,
    });

    return NextResponse.json({ clientToken, pathname: blobPathname });
  } catch (error: any) {
    console.error("Upload Agency Doc API Error:", error);
    return NextResponse.json(
      { error: error.message || "Error al generar token de Vercel Blob" },
      { status: 500 }
    );
  }
}
