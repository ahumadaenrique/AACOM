import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { getAndSyncTipsBalance, TIPS_PACKAGES, grantTipsCreditsPackage } from '@/lib/tips-credits';

function generateSessionCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function generateProjectorToken(): string {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = 'proj_';
  for (let i = 0; i < 20; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

async function resolveEffectiveAgencyId(
  req: Request,
  session: any,
  user: { role?: string | null; agencyId?: string | null },
  explicitAgencyId?: string | null
): Promise<string> {
  if (user.role === 'SUPER_ADMIN' && explicitAgencyId && explicitAgencyId !== 'ALL') {
    return explicitAgencyId;
  }
  const sessionAgencyId = session?.user?.agencyId;
  if (sessionAgencyId && sessionAgencyId !== 'ALL') {
    return sessionAgencyId;
  }
  if (user.role === 'SUPER_ADMIN') {
    const headerSlug = req.headers.get('x-agency-slug');
    if (headerSlug && headerSlug !== 'aacom') {
      const bySlug = await prisma.agency.findUnique({
        where: { slug: headerSlug },
        select: { id: true },
      });
      if (bySlug?.id) return bySlug.id;
    }
  }
  return user.agencyId || 'aacom';
}

/**
 * Limpieza idempotente de sesiones de prueba QA antiguas ("WW3NPM", "PRUEBA QA Grok - no usar",
 * "QA Prueba Interna - no usar", "Prueba Casa"), reembolso de créditos de prueba consumidos en ellas,
 * normalización de esperanza de vida (82.3) y cierre automático de sesiones inactivas > 7 días.
 */
async function cleanupLegacyQaSessionsAndNormalizeParams(agencyId: string) {
  try {
    // 1. Normalizar nombre de marca y esperanza de vida (85 -> 82.3) en la agencia
    const agency = await prisma.agency.findUnique({
      where: { id: agencyId },
      select: { id: true, name: true, tipsLifeExpectancy: true, tipsRealReturnRate: true, tipsInflationRate: true },
    });

    if (agency) {
      const agencyUpdates: Record<string, any> = {};
      if (agency.tipsLifeExpectancy === 85 || agency.tipsLifeExpectancy === null) {
        agencyUpdates.tipsLifeExpectancy = 82.3;
      }
      if (agency.tipsRealReturnRate === null) {
        agencyUpdates.tipsRealReturnRate = 4.0;
      }
      if (agency.tipsInflationRate === null) {
        agencyUpdates.tipsInflationRate = 4.5;
      }
      if (agency.id === 'aacom' && (/grupo\s*aacom/i.test(agency.name) || agency.name === 'AACOMSOFT')) {
        agencyUpdates.name = 'aacomsoft';
      }
      if (Object.keys(agencyUpdates).length > 0) {
        await prisma.agency.update({
          where: { id: agency.id },
          data: agencyUpdates,
        });
      }
    }

    // 2. Identificar y eliminar sesiones de prueba QA explícitas sin mandar prospectos ficticios a cartera
    const qaTestSessions = await prisma.tipsSession.findMany({
      where: {
        agencyId,
        OR: [
          { code: 'WW3NPM' },
          { title: { contains: 'no usar', mode: 'insensitive' } },
          { title: { contains: 'PRUEBA QA', mode: 'insensitive' } },
          { title: { equals: 'Prueba Casa', mode: 'insensitive' } },
        ],
      },
      include: {
        participants: {
          select: { id: true, creditConsumed: true, creditSource: true, fullName: true, nickname: true },
        },
      },
    });

    for (const qaSess of qaTestSessions) {
      const consumedParticipants = qaSess.participants.filter((p) => p.creditConsumed);
      for (const cp of consumedParticipants) {
        if (cp.creditSource === 'AGENCY' && qaSess.agencyId) {
          const latestLot = await prisma.tipsCreditPurchase.findFirst({
            where: { agencyId: qaSess.agencyId, expiresAt: { gt: new Date() } },
            orderBy: { expiresAt: 'desc' },
          });
          if (latestLot) {
            await prisma.tipsCreditPurchase.update({
              where: { id: latestLot.id },
              data: { creditsRemaining: { increment: 1 } },
            });
          }
          await prisma.agency.update({
            where: { id: qaSess.agencyId },
            data: { tipsCreditsBalance: { increment: 1 } },
          }).catch(() => {});
        } else {
          const latestLot = await prisma.tipsCreditPurchase.findFirst({
            where: { userId: qaSess.hostId, agencyId: null, expiresAt: { gt: new Date() } },
            orderBy: { expiresAt: 'desc' },
          });
          if (latestLot) {
            await prisma.tipsCreditPurchase.update({
              where: { id: latestLot.id },
              data: { creditsRemaining: { increment: 1 } },
            });
          }
          await prisma.user.update({
            where: { id: qaSess.hostId },
            data: { tipsCreditsBalance: { increment: 1 } },
          }).catch(() => {});
        }
      }

      // Borrar tareas de prueba asociadas si se generaron
      await prisma.task.deleteMany({
        where: {
          userId: qaSess.hostId,
          OR: [
            { title: { contains: 'Prueba QA', mode: 'insensitive' } },
            { description: { contains: qaSess.title, mode: 'insensitive' } },
          ],
        },
      }).catch(() => {});

      await prisma.tipsSession.delete({
        where: { id: qaSess.id },
      }).catch(() => {});
    }

    // 3. Limpiar salas en LOBBY vacías con más de 7 días de antigüedad y auto-cerrar sesiones ACTIVE de hace > 7 días
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const staleSessions = await prisma.tipsSession.findMany({
      where: {
        agencyId,
        status: { in: ['LOBBY', 'ACTIVE', 'PAUSED'] },
        createdAt: { lt: sevenDaysAgo },
      },
      include: {
        participants: { select: { id: true } },
      },
    });

    for (const stale of staleSessions) {
      if (stale.status === 'LOBBY' && stale.participants.length === 0) {
        await prisma.tipsSession.delete({ where: { id: stale.id } }).catch(() => {});
      } else {
        await prisma.tipsSession.update({
          where: { id: stale.id },
          data: { status: 'CLOSED', closedAt: new Date() },
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[TIPS_CLEANUP_WARN]', err);
  }
}

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { agency: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const requestedAgencyId = searchParams.get('agencyId');

    // Aislamiento estricto Multi-Tenant (Regla de Oro: jamás "ALL", respeta impersonación de Super Admin)
    const effectiveAgencyId = await resolveEffectiveAgencyId(
      req,
      session,
      user,
      requestedAgencyId
    );
    const effectiveRole = (session.user as any).role || user.role;

    await cleanupLegacyQaSessionsAndNormalizeParams(effectiveAgencyId);

    const creditStatus = await getAndSyncTipsBalance(user.id, effectiveAgencyId, effectiveRole);

    const isManager = effectiveRole === 'ADMIN' || effectiveRole === 'SUPER_ADMIN';
    const viewScope = searchParams.get('scope'); // 'agency' | 'mine'

    const whereClause =
      isManager && viewScope === 'agency'
        ? { agencyId: effectiveAgencyId }
        : {
            agencyId: effectiveAgencyId,
            OR: [
              { hostId: user.id },
              { sharedWithAgentIds: { has: user.id } },
            ],
          };

    const rawSessions = await prisma.tipsSession.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        host: {
          select: { id: true, name: true, email: true },
        },
        participants: {
          select: {
            id: true,
            nickname: true,
            fullName: true,
            phone: true,
            email: true,
            privacyAccepted: true,
            creditConsumed: true,
            currentStep: true,
            completedStep: true,
            status: true,
            leadScore: true,
            leadTier: true,
            linkedClientId: true,
            lastHeartbeatAt: true,
          },
        },
      },
    });

    const sessions = rawSessions.map((s) => {
      const isSharedWithMe =
        s.hostId !== user.id &&
        !isManager &&
        Array.isArray(s.sharedWithAgentIds) &&
        s.sharedWithAgentIds.includes(user.id);
      return {
        ...s,
        isSharedWithMe,
        canManageShare: isManager || s.hostId === user.id,
        participants: isSharedWithMe
          ? s.participants.map((p) => ({ ...p, linkedClientId: null }))
          : s.participants,
      };
    });

    const agencyConfig = effectiveAgencyId
      ? await prisma.agency.findUnique({
          where: { id: effectiveAgencyId },
          select: {
            id: true,
            name: true,
            logoUrl: true,
            primaryColor: true,
            allowTipsModule: true,
            tipsCreditsBalance: true,
            tipsShareAgencyCredits: true,
            tipsAllowedAgentIds: true,
            tipsPrivacyNotice: true,
            tipsRealReturnRate: true,
            tipsInflationRate: true,
            tipsLifeExpectancy: true,
          },
        })
      : null;

    // Lista de agentes activos de la promotoría (aislamiento estricto por agencyId) para créditos compartidos y compartir sesiones
    const agencyAgents = effectiveAgencyId
      ? await prisma.user.findMany({
          where: {
            agencyId: effectiveAgencyId,
            active: true,
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            ...(isManager ? { tipsCreditsBalance: true } : {}),
          },
          orderBy: { name: 'asc' },
        })
      : [];

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: effectiveRole,
        agencyId: effectiveAgencyId,
      },
      agencyConfig,
      agencyAgents,
      credits: creditStatus,
      packages: Object.values(TIPS_PACKAGES),
      sessions,
    });
  } catch (error) {
    console.error('[TIPS_SESSIONS_GET_ERROR]', error);
    return NextResponse.json({ error: 'Error al consultar sesiones TIPS' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { agency: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const {
      title,
      location = 'Presencial',
      expectedCapacity = 50,
      allowNicknames = true,
      inactiveThresholdSec = 180,
    } = body;

    if (!title || String(title).trim().length < 3) {
      return NextResponse.json(
        { error: 'Por favor ingresa un título para el taller (mínimo 3 caracteres).' },
        { status: 400 }
      );
    }

    const effectiveAgencyId = await resolveEffectiveAgencyId(req, session, user, body.agencyId);
    const effectiveRole = (session.user as any).role || user.role;
    const creditStatus = await getAndSyncTipsBalance(user.id, effectiveAgencyId, effectiveRole);

    if (creditStatus.totalAvailableForHost <= 0) {
      return NextResponse.json(
        {
          error: !creditStatus.agencySharesPool
            ? 'No cuentas con créditos TIPS propios ni autorización para usar la bolsa de la promotoría. Adquiere tu paquete de créditos individuales o pide autorización a tu promotor. (Si solo deseas explorar o practicar sin costo, usa el botón "Modo Demo / Práctica").'
            : 'No hay créditos TIPS disponibles en tu cuenta ni en la bolsa de la promotoría. Recarga créditos para abrir una sesión en vivo o utiliza el "Modo Demo / Práctica" sin costo.',
          noCredits: true,
        },
        { status: 402 }
      );
    }

    // Generar código único de 6 caracteres
    let code = generateSessionCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = await prisma.tipsSession.findUnique({ where: { code } });
      if (!exists) break;
      code = generateSessionCode();
    }

    const projectorToken = generateProjectorToken();

    const targetAgency =
      effectiveAgencyId === user.agencyId
        ? user.agency
        : await prisma.agency.findUnique({ where: { id: effectiveAgencyId } });

    const rawLifeExp = targetAgency?.tipsLifeExpectancy;
    const customParams = {
      realReturnRatePct: targetAgency?.tipsRealReturnRate ?? 4.0,
      inflationRatePct: targetAgency?.tipsInflationRate ?? 4.5,
      lifeExpectancy: !rawLifeExp || Number(rawLifeExp) === 85 ? 82.3 : Number(rawLifeExp),
    };

    const created = await prisma.tipsSession.create({
      data: {
        code,
        projectorToken,
        hostId: user.id,
        agencyId: effectiveAgencyId,
        title: String(title).trim(),
        location: String(location || 'Presencial').trim(),
        expectedCapacity: Math.max(5, Math.min(100, Number(expectedCapacity) || 50)),
        status: 'LOBBY',
        unlockedStep: 0,
        allowNicknames: false,
        showBoardOnProjector: true,
        inactiveThresholdSec: Math.max(60, Math.min(900, Number(inactiveThresholdSec) || 180)),
        customParams,
      },
    });

    return NextResponse.json({ session: created });
  } catch (error) {
    console.error('[TIPS_SESSIONS_POST_ERROR]', error);
    return NextResponse.json({ error: 'Error al crear la sesión TIPS' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const effectiveRole = (session.user as any).role || user.role;
    const effectiveAgencyId = await resolveEffectiveAgencyId(req, session, user, body.agencyId);
    const isManager =
      effectiveRole === 'ADMIN' ||
      effectiveRole === 'SUPER_ADMIN' ||
      user.role === 'SUPER_ADMIN' ||
      user.role === 'ADMIN';

    // Compartir acceso de solo lectura a los resultados/diagnósticos con agentes activos de la misma promotoría
    if (body.action === 'UPDATE_SHARED_AGENTS') {
      const targetSessionId = String(body.sessionId || '').trim();
      if (!targetSessionId || !Array.isArray(body.agentIds)) {
        return NextResponse.json(
          { error: 'Se requiere sessionId y la lista de agentIds.' },
          { status: 400 }
        );
      }

      const tipsSession = await prisma.tipsSession.findUnique({
        where: { id: targetSessionId },
        select: { id: true, hostId: true, agencyId: true },
      });

      if (!tipsSession) {
        return NextResponse.json({ error: 'Sesión no encontrada' }, { status: 404 });
      }

      const belongsToAgency =
        user.role === 'SUPER_ADMIN' || tipsSession.agencyId === effectiveAgencyId;
      const canManage = isManager || tipsSession.hostId === user.id;

      if (!belongsToAgency || !canManage) {
        return NextResponse.json(
          { error: 'No tienes permiso para compartir esta sesión.' },
          { status: 403 }
        );
      }

      const rawIds: string[] = Array.from(
        new Set<string>(
          (body.agentIds as unknown[]).map((x) => String(x).trim()).filter(Boolean)
        )
      ).filter((id) => id !== tipsSession.hostId);

      const targetAgencyId = tipsSession.agencyId || effectiveAgencyId;
      const validUsers =
        rawIds.length > 0 && targetAgencyId
          ? await prisma.user.findMany({
              where: {
                id: { in: rawIds },
                agencyId: targetAgencyId,
                active: true,
              },
              select: { id: true },
            })
          : [];
      const validIds = validUsers.map((u) => u.id);

      await prisma.tipsSession.update({
        where: { id: tipsSession.id },
        data: { sharedWithAgentIds: validIds },
      });

      return NextResponse.json({
        ok: true,
        sessionId: tipsSession.id,
        sharedWithAgentIds: validIds,
      });
    }

    if (!isManager) {
      return NextResponse.json({ error: 'Permisos insuficientes' }, { status: 403 });
    }

    // Si es SUPER_ADMIN y desea abonar créditos de cortesía / prueba
    if (body.action === 'GRANT_BONUS_CREDITS' && user.role === 'SUPER_ADMIN') {
      const credits = Math.max(1, Math.min(500, Number(body.credits) || 30));
      const target = body.target === 'agency' ? 'agency' : 'user';
      await grantTipsCreditsPackage({
        userId: user.id,
        agencyId: effectiveAgencyId,
        target,
        packageId: 'tips_bonus',
        creditsToAdd: credits,
        amountPaidMxn: 0,
      });
      const updatedCredits = await getAndSyncTipsBalance(user.id, effectiveAgencyId, effectiveRole);
      return NextResponse.json({ ok: true, credits: updatedCredits });
    }

    // Actualizar parámetros de la promotoría
    const updatedAgency = await prisma.agency.update({
      where: { id: effectiveAgencyId },
      data: {
        ...(typeof body.tipsShareAgencyCredits === 'boolean'
          ? { tipsShareAgencyCredits: body.tipsShareAgencyCredits }
          : {}),
        ...(Array.isArray(body.tipsAllowedAgentIds)
          ? { tipsAllowedAgentIds: JSON.stringify(body.tipsAllowedAgentIds) }
          : body.tipsAllowedAgentIds === null
          ? { tipsAllowedAgentIds: null }
          : {}),
        ...(typeof body.tipsRealReturnRate === 'number'
          ? { tipsRealReturnRate: body.tipsRealReturnRate }
          : {}),
        ...(typeof body.tipsInflationRate === 'number'
          ? { tipsInflationRate: body.tipsInflationRate }
          : {}),
        ...(typeof body.tipsLifeExpectancy === 'number'
          ? { tipsLifeExpectancy: body.tipsLifeExpectancy }
          : {}),
        ...(typeof body.tipsPrivacyNotice === 'string'
          ? { tipsPrivacyNotice: body.tipsPrivacyNotice }
          : {}),
      },
    });

    return NextResponse.json({ ok: true, agencyConfig: updatedAgency });
  } catch (error) {
    console.error('[TIPS_SESSIONS_PATCH_ERROR]', error);
    return NextResponse.json({ error: 'Error al actualizar configuración TIPS' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get('sessionId');
    if (!sessionId) {
      return NextResponse.json({ error: 'ID de sesión requerido' }, { status: 400 });
    }

    const effectiveAgencyId = await resolveEffectiveAgencyId(req, session, user, searchParams.get('agencyId'));
    const effectiveRole = (session.user as any).role || user.role;
    const isManager =
      effectiveRole === 'ADMIN' ||
      effectiveRole === 'SUPER_ADMIN' ||
      user.role === 'SUPER_ADMIN' ||
      user.role === 'ADMIN';

    const tipsSession = await prisma.tipsSession.findUnique({
      where: { id: sessionId },
      include: {
        participants: {
          select: { id: true, creditConsumed: true },
        },
      },
    });

    if (!tipsSession) {
      return NextResponse.json({ error: 'Sesión no encontrada' }, { status: 404 });
    }

    // Aislamiento Multi-Inquilino: El administrador de la promotoría solo puede borrar eventos de su propia agencia
    const belongsToAgency =
      user.role === 'SUPER_ADMIN' || tipsSession.agencyId === effectiveAgencyId;

    if (!belongsToAgency) {
      return NextResponse.json(
        { error: 'No tienes permiso para borrar eventos de otra promotoría.' },
        { status: 403 }
      );
    }

    const consumedCount = tipsSession.participants.filter((p) => p.creditConsumed).length;
    const isHostWithNoConsumed = tipsSession.hostId === user.id && consumedCount === 0;

    if (!isManager && !isHostWithNoConsumed) {
      return NextResponse.json(
        {
          error:
            'Solo el Administrador de la Promotoría puede eliminar eventos que ya cuentan con participantes registrados.',
        },
        { status: 403 }
      );
    }

    await prisma.tipsSession.delete({
      where: { id: tipsSession.id },
    });

    return NextResponse.json({
      ok: true,
      message: `El evento "${tipsSession.title}" (${tipsSession.code}) fue eliminado permanentemente.`,
    });
  } catch (error) {
    console.error('[TIPS_SESSIONS_DELETE_ERROR]', error);
    return NextResponse.json({ error: 'Error al eliminar la sesión TIPS' }, { status: 500 });
  }
}
