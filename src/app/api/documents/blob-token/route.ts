import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { getBlobToken, resolveTenantAuth } from "@/lib/documentServerHelper";

export const dynamic = "force-dynamic";

const ALLOWED_FOLDERS = new Set([
  "p200-proposals",
  "policy-movements",
  "art492",
]);

export async function POST(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const folder = String(body?.folder || "");
    if (!ALLOWED_FOLDERS.has(folder)) {
      return NextResponse.json(
        { error: "Carpeta de destino inválida" },
        { status: 400 }
      );
    }

    const safeName =
      String(body?.filename || "documento.pdf").replace(
        /[^a-zA-Z0-9._-]/g,
        "_"
      ) || "documento.pdf";

    const pathname = `${folder}/${authCtx.effectiveAgencyId}/${authCtx.userId}/${Date.now()}-${safeName}`;

    const clientToken = await generateClientTokenFromReadWriteToken({
      pathname,
      token: getBlobToken(),
      maximumSizeInBytes: 25 * 1024 * 1024,
      allowedContentTypes: [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
      ],
    });

    return NextResponse.json({ clientToken, pathname });
  } catch (error: any) {
    console.error("Error generating document blob token:", error);
    return NextResponse.json(
      { error: error?.message || "No se pudo generar token de subida" },
      { status: 500 }
    );
  }
}
