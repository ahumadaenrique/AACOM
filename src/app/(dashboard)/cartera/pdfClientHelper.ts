import { put as putClientBlob } from "@vercel/blob/client";

const SAFE_SERVERLESS_LIMIT_BYTES = 3.5 * 1024 * 1024; // 3.5 MB (por debajo del límite de 4.5 MB de Vercel)
const BLOB_TOKEN_TIMEOUT_MS = 12_000;
const BLOB_UPLOAD_TIMEOUT_MS = 25_000;
const API_EXTRACT_TIMEOUT_MS = 45_000;

function createAbortError(message = "Operación cancelada por el usuario."): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function linkAbortSignals(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { controller: AbortController; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? createAbortError());
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason ?? createAbortError());
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("La operación tardó demasiado. Intenta de nuevo."));
  }, timeoutMs);

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw createAbortError();
  }
  const { controller, cleanup, didTimeout } = linkAbortSignals(timeoutMs, externalSignal);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (externalSignal?.aborted) {
      throw createAbortError();
    }
    if (didTimeout() || err?.name === "AbortError") {
      throw new Error("La operación tardó demasiado. Intenta de nuevo.");
    }
    throw err;
  } finally {
    cleanup();
  }
}

/**
 * Sube un archivo PDF directamente desde el navegador a Vercel Blob (soportando hasta 100 MB
 * con subida multipart sin pasar por el límite de 4.5 MB de las funciones Serverless).
 */
export async function uploadPdfDirectToBlobClient(
  file: File,
  externalSignal?: AbortSignal
): Promise<string | null> {
  if (externalSignal?.aborted) {
    throw createAbortError();
  }

  try {
    const tokenRes = await fetchWithTimeout(
      "/api/cartera/blob-token",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name }),
      },
      BLOB_TOKEN_TIMEOUT_MS,
      externalSignal
    );
    const tokenData = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenData?.clientToken || !tokenData?.pathname) {
      return null;
    }

    const { controller, cleanup, didTimeout } = linkAbortSignals(
      BLOB_UPLOAD_TIMEOUT_MS,
      externalSignal
    );

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const uploadPromise = putClientBlob(tokenData.pathname, file, {
        access: "public",
        contentType: "application/pdf",
        token: tokenData.clientToken,
        multipart: file.size > 4 * 1024 * 1024,
        abortSignal: controller.signal,
      });

      const guardPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error("Tiempo de espera agotado al subir el PDF."));
        }, BLOB_UPLOAD_TIMEOUT_MS + 1000);
      });

      const blob = await Promise.race([uploadPromise, guardPromise]);
      return blob.url;
    } catch (err: any) {
      if (externalSignal?.aborted) {
        throw createAbortError();
      }
      if (didTimeout()) {
        console.warn("Direct client blob upload timed out, falling back.");
        return null;
      }
      throw err;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      cleanup();
    }
  } catch (err: any) {
    if (externalSignal?.aborted || err?.name === "AbortError") {
      throw err;
    }
    console.warn("Direct client blob upload fallback:", err);
    return null;
  }
}

/**
 * Si un PDF supera los 3.5 MB (por ejemplo, cuando incluye 40 páginas de Condiciones Generales),
 * extrae limpiamente las primeras 3 páginas (Carátula) usando pdf-lib como un PDF válido
 * para que la extracción por servidor jamás exceda el límite de 4.5 MB de Vercel.
 */
async function createCaratulaPdfForOcr(file: File): Promise<File | null> {
  if (file.size <= SAFE_SERVERLESS_LIMIT_BYTES) {
    return file;
  }

  try {
    const { PDFDocument } = await import("pdf-lib");
    const rawBytes = await file.arrayBuffer();
    const srcDoc = await PDFDocument.load(rawBytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const totalPages = srcDoc.getPageCount();
    if (totalPages === 0) return null;

    const caps = Array.from(
      new Set(
        [5, 3, 2, 1]
          .map((c) => Math.min(c, totalPages))
          .filter((c) => c > 0)
      )
    ).sort((a, b) => b - a);

    for (const cap of caps) {
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(
        srcDoc,
        Array.from({ length: cap }, (_, idx) => idx)
      );
      copied.forEach((p) => outDoc.addPage(p));

      const optimizedBytes = await outDoc.save({
        useObjectStreams: true,
        addDefaultPage: false,
      });

      if (
        optimizedBytes.byteLength > 0 &&
        optimizedBytes.byteLength <= SAFE_SERVERLESS_LIMIT_BYTES
      ) {
        return new File([new Uint8Array(optimizedBytes)], file.name, {
          type: "application/pdf",
          lastModified: file.lastModified,
        });
      }
    }
  } catch (err) {
    console.warn("Caratula pdf-lib extraction fallback failed:", err);
  }

  return null;
}

/**
 * Sube cualquier PDF (incluso de 10 MB, 30 MB o 80 MB) y extrae sus datos con IA:
 * 1. Si el archivo pesa > 3.5 MB, primero lo sube directo a Vercel Blob (multipart hasta 100 MB).
 * 2. Luego pide la extracción de datos por URL (o enviando solo un PDF válido de Carátula <= 3.5 MB),
 *    eliminando el error 413 (4.5 MB) de Vercel y con timeouts estrictos para nunca colgar la UI.
 */
export async function uploadAndExtractPolicyPdfSmart(
  file: File,
  options?: {
    signal?: AbortSignal;
    onStage?: (stage: "uploading" | "extracting") => void;
  }
): Promise<{
  extracted: any;
  pdfUrl: string | null;
  wasOptimized: boolean;
}> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const isLargeFile = file.size > SAFE_SERVERLESS_LIMIT_BYTES;
  let directBlobUrl: string | null = null;

  if (isLargeFile) {
    options?.onStage?.("uploading");
    directBlobUrl = await uploadPdfDirectToBlobClient(file, signal);
    if (signal?.aborted) {
      throw createAbortError();
    }

    if (directBlobUrl) {
      options?.onStage?.("extracting");
      const response = await fetchWithTimeout(
        "/api/cartera/extract-pdf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pdfUrl: directBlobUrl,
            fileName: file.name,
          }),
        },
        API_EXTRACT_TIMEOUT_MS,
        signal
      );
      const res = await response.json().catch(() => null);
      if (response.ok && res?.extracted) {
        return {
          extracted: res.extracted,
          pdfUrl: res.pdfUrl || directBlobUrl,
          wasOptimized: true,
        };
      }
      if (response.status === 401) {
        throw new Error(
          res?.error || "Sesión expirada. Por favor recarga la página."
        );
      }
    }
  }

  options?.onStage?.("extracting");
  const safeFile = isLargeFile ? await createCaratulaPdfForOcr(file) : file;
  if (!safeFile) {
    throw new Error(
      "El PDF pesa más de 3.5 MB y no se pudo optimizar la carátula ni subir directo. Intenta comprimir el PDF o subir solo las primeras páginas."
    );
  }

  const fd = new FormData();
  fd.append("file", safeFile);
  fd.append("fileName", file.name);
  if (directBlobUrl) {
    fd.append("pdfUrl", directBlobUrl);
  }

  const response = await fetchWithTimeout(
    "/api/cartera/extract-pdf",
    {
      method: "POST",
      body: fd,
    },
    API_EXTRACT_TIMEOUT_MS,
    signal
  );
  const res = await response.json().catch(() => null);

  if (!response.ok || !res || res.error || !res.extracted) {
    throw new Error(
      res?.error || "No se pudo analizar el archivo PDF. Intenta de nuevo."
    );
  }

  return {
    extracted: res.extracted,
    pdfUrl: directBlobUrl || res.pdfUrl || null,
    wasOptimized: isLargeFile,
  };
}

/**
 * Sube y vincula un PDF a una póliza existente soportando archivos grandes (hasta 100 MB).
 */
export async function uploadPolicyPdfSmart(
  file: File,
  policyId: string
): Promise<{ url: string; wasOptimized: boolean }> {
  const isLargeFile = file.size > SAFE_SERVERLESS_LIMIT_BYTES;

  if (isLargeFile) {
    const directBlobUrl = await uploadPdfDirectToBlobClient(file);
    if (!directBlobUrl) {
      throw new Error(
        "El archivo supera 3.5 MB y no se pudo subir directamente. Verifica tu conexión o intenta de nuevo."
      );
    }

    const response = await fetchWithTimeout(
      "/api/cartera/upload-pdf",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          policyId,
          pdfUrl: directBlobUrl,
        }),
      },
      API_EXTRACT_TIMEOUT_MS
    );
    const res = await response.json().catch(() => null);
    if (!response.ok || !res?.url) {
      throw new Error(res?.error || "No se pudo vincular el PDF subido.");
    }
    return { url: res.url, wasOptimized: false };
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("policyId", policyId);

  const response = await fetchWithTimeout(
    "/api/cartera/upload-pdf",
    {
      method: "POST",
      body: formData,
    },
    API_EXTRACT_TIMEOUT_MS
  );
  const res = await response.json().catch(() => null);

  if (!response.ok || !res || res.error || !res.url) {
    throw new Error(res?.error || "No se pudo subir el archivo PDF.");
  }

  return {
    url: res.url,
    wasOptimized: false,
  };
}
