import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveTenantAuth } from "@/lib/documentServerHelper";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authCtx = await resolveTenantAuth();
    if (!authCtx) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const scope = String(searchParams.get("scope") || "");
    const id = String(searchParams.get("id") || "");
    const disposition =
      searchParams.get("disposition") === "attachment"
        ? "attachment"
        : "inline";

    if (!scope || !id) {
      return NextResponse.json(
        { error: "Parámetros incompletos" },
        { status: 400 }
      );
    }

    let fileUrl: string | null = null;
    let fileName = "documento.pdf";
    let mimeType = "application/pdf";

    if (scope === "p200_proposal") {
      const record = await prisma.project200Proposal.findFirst({
        where: authCtx.isAdmin
          ? { id, agencyId: authCtx.effectiveAgencyId }
          : { id, agencyId: authCtx.effectiveAgencyId, userId: authCtx.userId },
        select: { fileUrl: true, fileName: true, mimeType: true },
      });
      if (!record) {
        return NextResponse.json(
          { error: "Propuesta no encontrada o sin acceso" },
          { status: 404 }
        );
      }
      fileUrl = record.fileUrl;
      fileName = record.fileName;
      mimeType = record.mimeType || "application/pdf";
    } else if (scope === "policy_movement") {
      const record = await prisma.policyMovement.findFirst({
        where: authCtx.isAdmin
          ? {
              id,
              policy: { agencyId: authCtx.effectiveAgencyId },
            }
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
        select: { fileUrl: true, fileName: true, mimeType: true },
      });
      if (!record) {
        return NextResponse.json(
          { error: "Movimiento no encontrado o sin acceso" },
          { status: 404 }
        );
      }
      fileUrl = record.fileUrl;
      fileName = record.fileName;
      mimeType = record.mimeType || "application/pdf";
    } else if (scope === "art492") {
      const record = await prisma.clientComplianceDocument.findFirst({
        where: authCtx.isAdmin
          ? {
              id,
              client: { agencyId: authCtx.effectiveAgencyId },
            }
          : {
              id,
              client: {
                agencyId: authCtx.effectiveAgencyId,
                userId: authCtx.userId,
              },
            },
        select: { fileUrl: true, fileName: true, mimeType: true },
      });
      if (!record) {
        return NextResponse.json(
          { error: "Documento Art. 492 no encontrado o sin acceso" },
          { status: 404 }
        );
      }
      fileUrl = record.fileUrl;
      fileName = record.fileName;
      mimeType = record.mimeType || "application/pdf";
    } else {
      return NextResponse.json(
        { error: "Tipo de documento no válido" },
        { status: 400 }
      );
    }

    const upstream = await fetch(fileUrl);
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: "No se pudo obtener el archivo almacenado" },
        { status: 502 }
      );
    }

    const safeAsciiName =
      fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "documento.pdf";

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `${disposition}; filename="${safeAsciiName}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: any) {
    console.error("Protected document download error:", error);
    return NextResponse.json(
      { error: "Error al descargar documento" },
      { status: 500 }
    );
  }
}
