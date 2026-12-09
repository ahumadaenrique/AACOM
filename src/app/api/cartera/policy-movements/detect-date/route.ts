import { NextResponse } from "next/server";
import { resolveTenantAuth } from "@/lib/documentServerHelper";
import { extractMovementPdfDateWithGemini } from "@/app/(dashboard)/cartera/pdfExtractorAi";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const contentType = request.headers.get("content-type") || "";
    let buffer: Buffer;
    let fileName = "movimiento.pdf";

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      const blobUrl = String(body?.blobUrl || "").trim();
      fileName = String(body?.fileName || "movimiento.pdf").trim();
      if (!blobUrl.startsWith("https://")) {
        return NextResponse.json(
          { error: "URL de PDF inválida" },
          { status: 400 }
        );
      }
      const res = await fetch(blobUrl);
      if (!res.ok) {
        return NextResponse.json(
          { error: "No se pudo leer el PDF para detectar la fecha" },
          { status: 400 }
        );
      }
      buffer = Buffer.from(await res.arrayBuffer());
    } else {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return NextResponse.json(
          { error: "No se recibió el archivo PDF" },
          { status: 400 }
        );
      }
      fileName = file.name || "movimiento.pdf";
      buffer = Buffer.from(await file.arrayBuffer());
    }

    const result = await extractMovementPdfDateWithGemini(buffer, fileName);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error("POST /api/cartera/policy-movements/detect-date error:", error);
    return NextResponse.json(
      {
        success: false,
        documentDate: null,
        movementType: null,
        suggestedTitle: null,
        source: null,
      },
      { status: 200 }
    );
  }
}
