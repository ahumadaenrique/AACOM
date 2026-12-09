import { put as putClientBlob } from "@vercel/blob/client";

export type DocumentUploadFolder =
  | "p200-proposals"
  | "policy-movements"
  | "art492";

export const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const SAFE_SERVERLESS_LIMIT_BYTES = 3.5 * 1024 * 1024; // 3.5 MB

export interface OptimizedFileResult {
  file: File;
  originalSizeBytes: number;
  storedSizeBytes: number;
  wasCompressed: boolean;
  savedPercent: number;
}

export function formatFileSize(bytes?: number | null): string {
  const val = Number(bytes || 0);
  if (!Number.isFinite(val) || val <= 0) return "0 KB";
  if (val < 1024) return `${val} B`;
  if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
  return `${(val / (1024 * 1024)).toFixed(2)} MB`;
}

async function compressPdfClient(file: File): Promise<File> {
  try {
    const { PDFDocument } = await import("pdf-lib");
    const rawBytes = await file.arrayBuffer();
    const pdfDoc = await PDFDocument.load(rawBytes, {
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
      optimizedBytes.byteLength < file.size
    ) {
      const normalized = new Uint8Array(optimizedBytes);
      return new File([normalized], file.name, {
        type: "application/pdf",
        lastModified: file.lastModified,
      });
    }
  } catch (err) {
    console.warn("PDF client optimization fallback (original preserved):", err);
  }
  return file;
}

async function compressImageClient(file: File): Promise<File> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const encode = (mime: string, quality: number) =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), mime, quality)
      );

    let outBlob = await encode("image/webp", 0.8);
    let outMime = "image/webp";
    let ext = "webp";

    if (!outBlob || outBlob.type !== "image/webp") {
      outBlob = await encode("image/jpeg", 0.82);
      outMime = "image/jpeg";
      ext = "jpg";
    }

    if (outBlob && outBlob.size > 0 && outBlob.size < file.size) {
      const baseName = file.name.replace(/\.[^/.]+$/, "") || "documento";
      return new File([outBlob], `${baseName}.${ext}`, {
        type: outMime,
        lastModified: file.lastModified,
      });
    }
  } catch (err) {
    console.warn("Image client compression fallback (original preserved):", err);
  }
  return file;
}

export async function optimizeDocumentFile(
  file: File
): Promise<OptimizedFileResult> {
  const originalSizeBytes = file.size;
  if (originalSizeBytes > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error(
      `El archivo "${file.name}" pesa ${formatFileSize(
        originalSizeBytes
      )} y excede el límite máximo de 25 MB.`
    );
  }

  let resultFile = file;
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");
  const isImage =
    file.type === "image/jpeg" ||
    file.type === "image/png" ||
    file.type === "image/webp";

  if (isPdf) {
    resultFile = await compressPdfClient(file);
  } else if (isImage) {
    resultFile = await compressImageClient(file);
  }

  const storedSizeBytes = resultFile.size;
  const wasCompressed = storedSizeBytes < originalSizeBytes;
  const savedPercent =
    wasCompressed && originalSizeBytes > 0
      ? Math.max(
          1,
          Math.round(
            ((originalSizeBytes - storedSizeBytes) / originalSizeBytes) * 100
          )
        )
      : 0;

  return {
    file: resultFile,
    originalSizeBytes,
    storedSizeBytes,
    wasCompressed,
    savedPercent,
  };
}

export async function uploadOptimizedFileToBlobIfLarge(
  file: File,
  folder: DocumentUploadFolder
): Promise<{ blobUrl: string; fileName: string; mimeType: string } | null> {
  if (file.size <= SAFE_SERVERLESS_LIMIT_BYTES) {
    return null;
  }

  try {
    const tokenRes = await fetch("/api/documents/blob-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        folder,
      }),
    });
    const tokenData = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenData?.clientToken || !tokenData?.pathname) {
      return null;
    }

    const blob = await putClientBlob(tokenData.pathname, file, {
      access: "public",
      token: tokenData.clientToken,
      multipart: file.size > 4 * 1024 * 1024,
    });

    return {
      blobUrl: blob.url,
      fileName: file.name,
      mimeType: file.type || "application/pdf",
    };
  } catch (err) {
    console.warn("Direct document blob upload fallback:", err);
    return null;
  }
}
