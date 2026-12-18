import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getMexicoDateStr, resolveModuleFromPath } from "@/lib/usageModules";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, agencyId: true, role: true },
    });

    if (!user?.agencyId) {
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    // Anti-impersonation guard: Super Admin inspecting another agency must not inflate its usage.
    if (
      user.role === "SUPER_ADMIN" &&
      session.user.agencyId &&
      session.user.agencyId !== user.agencyId
    ) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const body = await request.json().catch(() => ({} as any));
    const pathname = typeof body?.pathname === "string" ? body.pathname : "/";

    if (
      pathname.startsWith("/agencias") ||
      pathname.startsWith("/admin/system-status")
    ) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const moduleKey = resolveModuleFromPath(pathname);
    const now = new Date();
    const dateStr = getMexicoDateStr(now);

    await Promise.all([
      prisma.moduleUsageDaily.upsert({
        where: {
          userId_module_dateStr: {
            userId: user.id,
            module: moduleKey,
            dateStr,
          },
        },
        create: {
          agencyId: user.agencyId,
          userId: user.id,
          module: moduleKey,
          dateStr,
          hits: 1,
          lastHitAt: now,
        },
        update: {
          hits: { increment: 1 },
          lastHitAt: now,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { lastActiveAt: now },
      }),
    ]);

    return NextResponse.json({ ok: true, module: moduleKey });
  } catch (error) {
    console.warn("[telemetry/track] non-blocking error:", error);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
