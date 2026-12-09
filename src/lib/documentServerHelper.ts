import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { del, put } from "@vercel/blob";
import { PDFDocument } from "pdf-lib";

export interface TenantAuthContext {
  userId: string;
  userName: string;
  role: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  effectiveAgencyId: string;
}

export function getBlobToken(): string {
  return (
    process.env.BLOB_READ_WRITE_TOKEN ||
    process.env.BLOB_BIBLIOTECA_READ_WRITE_TOKEN ||
    "vercel_blob_rw_lXYhGKKGWTXJIQp0_j4iwqKaJJEy88BVAadlj42H1HNYn92"
  );
}

export async function resolveTenantAuth(): Promise<TenantAuthContext | null> {
  const session = await auth();
  if (!session?.user?.id) {
    return null;
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, role: true, agencyId: true },
  });

  if (!dbUser) {
    return null;
  }

  const isSuperAdmin = dbUser.role === "SUPER_ADMIN";
  const isAdmin = dbUser.role === "ADMIN" || isSuperAdmin;
  const impersonateAgencyId = isSuperAdmin
    ? cookies().get("impersonateAgencyId")?.value
    : undefined;

  const rawAgency =
    impersonateAgencyId ||
    session.user.agencyId ||
    dbUser.agencyId ||
    "aacom";

  const effectiveAgencyId =
    rawAgency === "ALL" ? dbUser.agencyId || "aacom" : rawAgency;

  return {
    userId: dbUser.id,
    userName: dbUser.name || "Asesor",
    role: dbUser.role,
    isAdmin,
    isSuperAdmin,
    effectiveAgencyId,
  };
}

export async function optimizePdfBufferServer(buffer: Buffer): Promise<{
  buffer: Buffer;
  originalSizeBytes: number;
  storedSizeBytes: number;
}> {
  const originalSizeBytes = buffer.byteLength;
  try {
    const pdfDoc = await PDFDocument.load(buffer, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const optimizedBytes = await pdfDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      objectsPerTick: 100,
    });
    if (
      optimizedBytes.byteLength > 0 &&
      optimizedBytes.byteLength < originalSizeBytes
    ) {
      const out = Buffer.from(optimizedBytes);
      return {
        buffer: out,
        originalSizeBytes,
        storedSizeBytes: out.byteLength,
      };
    }
  } catch (err) {
    console.warn("Server PDF optimization fallback (original preserved):", err);
  }
  return {
    buffer,
    originalSizeBytes,
    storedSizeBytes: originalSizeBytes,
  };
}

export async function uploadDocumentBufferToBlob(params: {
  folder: string;
  agencyId: string;
  userId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<string> {
  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "documento.pdf";
  const pathname = `${params.folder}/${params.agencyId}/${params.userId}/${Date.now()}-${safeName}`;
  const blob = await put(pathname, params.buffer, {
    access: "public",
    token: getBlobToken(),
    contentType: params.mimeType || "application/pdf",
  });
  return blob.url;
}

export async function safeDeleteBlob(fileUrl?: string | null): Promise<void> {
  if (!fileUrl) return;
  try {
    await del(fileUrl, { token: getBlobToken() });
  } catch (err) {
    console.warn("Blob delete warning (non-fatal):", err);
  }
}

export function parseOptionalDateInput(raw?: string | null): Date | null {
  const str = String(raw || "").trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const parsed = new Date(`${str}T12:00:00.000Z`);
    return isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function buildProtectedDocumentUrls(
  scope: "p200_proposal" | "policy_movement" | "art492",
  id: string
) {
  const base = `/api/documents/download?scope=${encodeURIComponent(
    scope
  )}&id=${encodeURIComponent(id)}`;
  return {
    viewUrl: `${base}&disposition=inline`,
    downloadUrl: `${base}&disposition=attachment`,
  };
}
