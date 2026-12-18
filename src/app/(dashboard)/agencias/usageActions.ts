"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  FUNCTIONAL_USAGE_MODULES,
  getMexicoDateStr,
  USAGE_MODULES,
} from "@/lib/usageModules";

export type UsagePeriodDays = 7 | 30 | 90;
export type RiskLevel = "ALTO" | "MEDIO" | "SALUDABLE";

export interface AgencyModuleCounts {
  puntos: number;
  cartera: number;
  cotizador: number;
  proyecto200: number;
  adn: number;
  roleplay: number;
  tips: number;
  asistente: number;
  biblioteca: number;
  academia: number;
  correo: number;
  visitas: number;
}

export interface AgencyUsageSummary {
  agencyId: string;
  name: string;
  slug: string;
  active: boolean;
  primaryColor: string | null;
  accountType: string;
  subscriptionPlan: string | null;
  subscriptionStatus: string | null;
  subscriptionEndDate: string | null;
  daysToRenewal: number | null;
  purchasedSeats: number;
  totalUsers: number;
  activeUsersInPeriod: number;
  adoptionRatePct: number;
  totalActions: number;
  totalVisits: number;
  modulesUsedCount: number;
  moduleCounts: AgencyModuleCounts;
  lastActivityAt: string | null;
  daysSinceLastActivity: number | null;
  healthScore: number;
  riskLevel: RiskLevel;
  riskReasons: string[];
}

export interface SuperAdminUsageOverview {
  days: UsagePeriodDays;
  generatedAt: string;
  totals: {
    totalAgencies: number;
    activeAgencies: number;
    highRiskCount: number;
    mediumRiskCount: number;
    healthyCount: number;
    totalActiveUsers: number;
    totalUsers: number;
  };
  agencies: AgencyUsageSummary[];
}

export interface AgencyDailyTrendPoint {
  dateStr: string;
  actions: number;
  visits: number;
  activeUsers: number;
}

export interface AgencyModuleBreakdownItem {
  key: string;
  label: string;
  actions: number;
  visits: number;
  uniqueUsers: number;
  adopted: boolean;
}

export interface AgencyUserUsageRow {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  lastActionAt: string | null;
  actionsCount: number;
  visitsCount: number;
  modulesUsed: string[];
  status: "ACTIVO" | "BAJO_USO" | "DORMIDO";
}

export interface AgencyUsageDetail {
  days: UsagePeriodDays;
  summary: AgencyUsageSummary;
  dailyTrend: AgencyDailyTrendPoint[];
  moduleBreakdown: AgencyModuleBreakdownItem[];
  unusedModules: string[];
  users: AgencyUserUsageRow[];
}

async function requireSuperAdmin() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("No autorizado");
  }
  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true },
  });
  if (dbUser?.role !== "SUPER_ADMIN") {
    throw new Error("Permisos insuficientes");
  }
  return dbUser;
}

function emptyModuleCounts(): AgencyModuleCounts {
  return {
    puntos: 0,
    cartera: 0,
    cotizador: 0,
    proyecto200: 0,
    adn: 0,
    roleplay: 0,
    tips: 0,
    asistente: 0,
    biblioteca: 0,
    academia: 0,
    correo: 0,
    visitas: 0,
  };
}

function isTrackedSeat(
  user: { role: string; active: boolean },
  agencyId: string
): boolean {
  if (!user.active) return false;
  if (user.role === "REFERIDOR") return false;
  if (agencyId !== "aacom" && user.role === "SUPER_ADMIN") return false;
  return true;
}

function diffDaysFromNow(date: Date | null): number | null {
  if (!date) return null;
  return Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
}

function diffDaysUntil(date: Date | null): number | null {
  if (!date) return null;
  return Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

function computeAgencyHealth(params: {
  active: boolean;
  totalUsers: number;
  activeUsersInPeriod: number;
  totalActions: number;
  totalVisits: number;
  modulesUsedCount: number;
  daysSinceLastActivity: number | null;
  daysToRenewal: number | null;
  days: UsagePeriodDays;
}): { healthScore: number; riskLevel: RiskLevel; riskReasons: string[] } {
  const {
    active,
    totalUsers,
    activeUsersInPeriod,
    totalActions,
    totalVisits,
    modulesUsedCount,
    daysSinceLastActivity,
    daysToRenewal,
    days,
  } = params;

  const adoptionRatePct =
    totalUsers > 0
      ? Math.min(100, Math.round((activeUsersInPeriod / totalUsers) * 100))
      : activeUsersInPeriod > 0
        ? 100
        : 0;

  let recencyScore = 0;
  if (daysSinceLastActivity !== null) {
    if (daysSinceLastActivity <= 2) recencyScore = 30;
    else if (daysSinceLastActivity <= 5) recencyScore = 24;
    else if (daysSinceLastActivity <= 10) recencyScore = 18;
    else if (daysSinceLastActivity <= 15) recencyScore = 10;
    else if (daysSinceLastActivity <= 25) recencyScore = 4;
  }

  const adoptionScore = Math.min(
    30,
    Math.round((adoptionRatePct / 100) * 30)
  );

  const weightedUsage = totalActions + totalVisits * 0.5;
  const targetUsage = Math.max(8, Math.max(1, totalUsers) * 2 * (days / 30));
  const volumeScore = Math.min(
    25,
    Math.round((weightedUsage / targetUsage) * 25)
  );

  const breadthScore = Math.min(15, modulesUsedCount * 4);
  const healthScore = active
    ? Math.max(0, Math.min(100, recencyScore + adoptionScore + volumeScore + breadthScore))
    : 0;

  const riskReasons: string[] = [];
  if (!active) {
    riskReasons.push("Agencia inactiva / suspendida");
  }
  if (daysSinceLastActivity === null) {
    riskReasons.push(`Sin actividad registrada en ${days} días`);
  } else if (daysSinceLastActivity > 14) {
    riskReasons.push(`Sin actividad desde hace ${daysSinceLastActivity} días`);
  } else if (daysSinceLastActivity > 6) {
    riskReasons.push(`Última actividad hace ${daysSinceLastActivity} días`);
  }

  if (totalUsers === 0) {
    riskReasons.push("Sin usuarios activos configurados");
  } else if (adoptionRatePct < 45) {
    riskReasons.push(
      `Solo ${activeUsersInPeriod} de ${totalUsers} usuarios activos (${adoptionRatePct}%)`
    );
  }

  if (modulesUsedCount === 0) {
    riskReasons.push("Ningún módulo operativo usado en el periodo");
  } else if (modulesUsedCount <= 1) {
    riskReasons.push("Uso limitado a 1 solo módulo");
  }

  if (daysToRenewal !== null) {
    if (daysToRenewal < 0) {
      riskReasons.push(`Suscripción vencida hace ${Math.abs(daysToRenewal)} días`);
    } else if (daysToRenewal <= 30 && healthScore < 65) {
      riskReasons.push(`Renueva en ${daysToRenewal} días con adopción baja`);
    }
  }

  let riskLevel: RiskLevel = "SALUDABLE";
  if (
    !active ||
    daysSinceLastActivity === null ||
    daysSinceLastActivity > 14 ||
    healthScore < 40 ||
    (daysToRenewal !== null && daysToRenewal <= 21 && healthScore < 55)
  ) {
    riskLevel = "ALTO";
  } else if (
    healthScore < 70 ||
    daysSinceLastActivity > 6 ||
    adoptionRatePct < 40 ||
    modulesUsedCount <= 1
  ) {
    riskLevel = "MEDIO";
  }

  return {
    healthScore,
    riskLevel,
    riskReasons:
      riskReasons.length > 0 ? riskReasons : ["Adopción constante y saludable"],
  };
}

export async function getSuperAdminUsageOverview(
  days: UsagePeriodDays = 30
): Promise<SuperAdminUsageOverview> {
  await requireSuperAdmin();

  const validDays: UsagePeriodDays =
    days === 7 || days === 90 ? days : 30;
  const since = new Date(Date.now() - validDays * 24 * 60 * 60 * 1000);
  const sinceDateStr = getMexicoDateStr(since);

  const [
    agencies,
    users,
    dailyRecords,
    activityLogs,
    policies,
    clients,
    cotizaciones,
    p200Contacts,
    p200Logs,
    adnDiagnostics,
    roleplayCalls,
    tipsSessions,
    interactionLogs,
    agencyDocs,
    moduleUsages,
  ] = await Promise.all([
    prisma.agency.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        active: true,
        primaryColor: true,
        accountType: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
        subscriptionEndDate: true,
        purchasedSeats: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.findMany({
      select: {
        id: true,
        agencyId: true,
        role: true,
        active: true,
        lastLoginAt: true,
        lastActiveAt: true,
      },
    }),
    prisma.dailyRecord.findMany({
      where: {
        updatedAt: { gte: since },
        OR: [{ planned: { gt: 0 } }, { real: { gt: 0 } }],
      },
      select: { agencyId: true, userId: true, updatedAt: true },
    }),
    prisma.activityLog.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, userId: true, createdAt: true },
    }),
    prisma.policy.findMany({
      where: {
        updatedAt: { gte: since },
        isArchived: false,
        deletedAt: null,
      },
      select: { agencyId: true, userId: true, updatedAt: true },
    }),
    prisma.client.findMany({
      where: {
        createdAt: { gte: since },
        isArchived: false,
        deletedAt: null,
      },
      select: { agencyId: true, userId: true, createdAt: true },
    }),
    prisma.cotizacion.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, userId: true, createdAt: true },
    }),
    prisma.project200Contact.findMany({
      where: { updatedAt: { gte: since } },
      select: { agencyId: true, userId: true, updatedAt: true },
    }),
    prisma.project200Log.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, userId: true, createdAt: true },
    }),
    prisma.adnDiagnostic.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, userId: true, createdAt: true },
    }),
    prisma.roleplayCall.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, userId: true, createdAt: true },
    }),
    prisma.tipsSession.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, hostId: true, createdAt: true },
    }),
    prisma.interactionLog.findMany({
      where: { createdAt: { gte: since }, role: "user" },
      select: { userId: true, createdAt: true },
    }),
    prisma.agencyDocument.findMany({
      where: { createdAt: { gte: since } },
      select: { agencyId: true, createdAt: true },
    }),
    prisma.moduleUsageDaily
      .findMany({
        where: { dateStr: { gte: sinceDateStr } },
        select: {
          agencyId: true,
          userId: true,
          module: true,
          hits: true,
          lastHitAt: true,
        },
      })
      .catch(() => []),
  ]);

  const userAgencyMap = new Map<string, string>();
  const userObjMap = new Map<string, (typeof users)[number]>();
  for (const u of users) {
    userObjMap.set(u.id, u);
    if (u.agencyId) userAgencyMap.set(u.id, u.agencyId);
  }

  interface Bucket {
    moduleCounts: AgencyModuleCounts;
    activeUsers: Set<string>;
    visitedModules: Set<string>;
    totalActions: number;
    totalVisits: number;
    lastActivityAt: Date | null;
    totalUsers: number;
  }

  const buckets = new Map<string, Bucket>();
  for (const agency of agencies) {
    buckets.set(agency.id, {
      moduleCounts: emptyModuleCounts(),
      activeUsers: new Set<string>(),
      visitedModules: new Set<string>(),
      totalActions: 0,
      totalVisits: 0,
      lastActivityAt: null,
      totalUsers: 0,
    });
  }

  const touchLast = (bucket: Bucket, dt: Date | null | undefined) => {
    if (!dt) return;
    if (!bucket.lastActivityAt || dt > bucket.lastActivityAt) {
      bucket.lastActivityAt = dt;
    }
  };

  for (const u of users) {
    if (!u.agencyId) continue;
    const bucket = buckets.get(u.agencyId);
    if (!bucket) continue;
    if (!isTrackedSeat(u, u.agencyId)) continue;

    bucket.totalUsers += 1;
    const latestUserDt =
      u.lastActiveAt && u.lastLoginAt
        ? u.lastActiveAt > u.lastLoginAt
          ? u.lastActiveAt
          : u.lastLoginAt
        : u.lastActiveAt || u.lastLoginAt;

    if (latestUserDt) {
      touchLast(bucket, latestUserDt);
      if (latestUserDt >= since) {
        bucket.activeUsers.add(u.id);
      }
    }
  }

  const recordAction = (
    rawAgencyId: string | null | undefined,
    userId: string | null | undefined,
    mod: keyof Omit<AgencyModuleCounts, "visitas">,
    dt: Date
  ) => {
    const resolvedAgencyId =
      rawAgencyId || (userId ? userAgencyMap.get(userId) : undefined);
    if (!resolvedAgencyId) return;
    const bucket = buckets.get(resolvedAgencyId);
    if (!bucket) return;

    bucket.moduleCounts[mod] += 1;
    bucket.totalActions += 1;
    touchLast(bucket, dt);

    if (userId) {
      const u = userObjMap.get(userId);
      if (!u || isTrackedSeat(u, resolvedAgencyId)) {
        bucket.activeUsers.add(userId);
      }
    }
  };

  for (const r of dailyRecords) recordAction(r.agencyId, r.userId, "puntos", r.updatedAt);
  for (const r of activityLogs) recordAction(r.agencyId, r.userId, "puntos", r.createdAt);
  for (const r of policies) recordAction(r.agencyId, r.userId, "cartera", r.updatedAt);
  for (const r of clients) recordAction(r.agencyId, r.userId, "cartera", r.createdAt);
  for (const r of cotizaciones) recordAction(r.agencyId, r.userId, "cotizador", r.createdAt);
  for (const r of p200Contacts) recordAction(r.agencyId, r.userId, "proyecto200", r.updatedAt);
  for (const r of p200Logs) recordAction(r.agencyId, r.userId, "proyecto200", r.createdAt);
  for (const r of adnDiagnostics) recordAction(r.agencyId, r.userId, "adn", r.createdAt);
  for (const r of roleplayCalls) recordAction(r.agencyId, r.userId, "roleplay", r.createdAt);
  for (const r of tipsSessions) recordAction(r.agencyId, r.hostId, "tips", r.createdAt);
  for (const r of interactionLogs) recordAction(null, r.userId, "asistente", r.createdAt);
  for (const r of agencyDocs) recordAction(r.agencyId, null, "biblioteca", r.createdAt);

  for (const m of moduleUsages) {
    const bucket = buckets.get(m.agencyId);
    if (!bucket) continue;
    const u = userObjMap.get(m.userId);
    if (u && !isTrackedSeat(u, m.agencyId)) continue;

    bucket.moduleCounts.visitas += m.hits;
    bucket.totalVisits += m.hits;
    bucket.activeUsers.add(m.userId);
    if (
      FUNCTIONAL_USAGE_MODULES.some((fm) => fm.key === m.module)
    ) {
      bucket.visitedModules.add(m.module);
    }
    if (m.module === "academia") bucket.moduleCounts.academia += m.hits;
    if (m.module === "correo") bucket.moduleCounts.correo += m.hits;
    touchLast(bucket, m.lastHitAt);
  }

  let highRiskCount = 0;
  let mediumRiskCount = 0;
  let healthyCount = 0;
  let totalActiveUsers = 0;
  let totalUsersAll = 0;

  const summaries: AgencyUsageSummary[] = agencies.map((agency) => {
    const bucket = buckets.get(agency.id)!;
    const activeUsersInPeriod = bucket.activeUsers.size;
    const adoptionRatePct =
      bucket.totalUsers > 0
        ? Math.min(100, Math.round((activeUsersInPeriod / bucket.totalUsers) * 100))
        : activeUsersInPeriod > 0
          ? 100
          : 0;

    const usedModuleSet = new Set<string>(bucket.visitedModules);
    for (const fm of FUNCTIONAL_USAGE_MODULES) {
      const k = fm.key as keyof Omit<AgencyModuleCounts, "visitas">;
      if (bucket.moduleCounts[k] > 0) {
        usedModuleSet.add(fm.key);
      }
    }
    const modulesUsedCount = usedModuleSet.size;
    const daysSinceLastActivity = diffDaysFromNow(bucket.lastActivityAt);
    const daysToRenewal = diffDaysUntil(agency.subscriptionEndDate);

    const { healthScore, riskLevel, riskReasons } = computeAgencyHealth({
      active: agency.active,
      totalUsers: bucket.totalUsers,
      activeUsersInPeriod,
      totalActions: bucket.totalActions,
      totalVisits: bucket.totalVisits,
      modulesUsedCount,
      daysSinceLastActivity,
      daysToRenewal,
      days: validDays,
    });

    if (agency.active) {
      if (riskLevel === "ALTO") highRiskCount += 1;
      else if (riskLevel === "MEDIO") mediumRiskCount += 1;
      else healthyCount += 1;
    }

    totalActiveUsers += activeUsersInPeriod;
    totalUsersAll += bucket.totalUsers;

    return {
      agencyId: agency.id,
      name: agency.name,
      slug: agency.slug,
      active: agency.active,
      primaryColor: agency.primaryColor,
      accountType: agency.accountType,
      subscriptionPlan: agency.subscriptionPlan,
      subscriptionStatus: agency.subscriptionStatus,
      subscriptionEndDate: agency.subscriptionEndDate
        ? agency.subscriptionEndDate.toISOString()
        : null,
      daysToRenewal,
      purchasedSeats: agency.purchasedSeats,
      totalUsers: bucket.totalUsers,
      activeUsersInPeriod,
      adoptionRatePct,
      totalActions: bucket.totalActions,
      totalVisits: bucket.totalVisits,
      modulesUsedCount,
      moduleCounts: bucket.moduleCounts,
      lastActivityAt: bucket.lastActivityAt
        ? bucket.lastActivityAt.toISOString()
        : null,
      daysSinceLastActivity,
      healthScore,
      riskLevel,
      riskReasons,
    };
  });

  const riskRank: Record<RiskLevel, number> = {
    ALTO: 0,
    MEDIO: 1,
    SALUDABLE: 2,
  };
  summaries.sort((a, b) => {
    const rDiff = riskRank[a.riskLevel] - riskRank[b.riskLevel];
    if (rDiff !== 0) return rDiff;
    return a.healthScore - b.healthScore;
  });

  return {
    days: validDays,
    generatedAt: new Date().toISOString(),
    totals: {
      totalAgencies: agencies.length,
      activeAgencies: agencies.filter((a) => a.active).length,
      highRiskCount,
      mediumRiskCount,
      healthyCount,
      totalActiveUsers,
      totalUsers: totalUsersAll,
    },
    agencies: summaries,
  };
}

export async function getAgencyUsageDetail(
  agencyId: string,
  days: UsagePeriodDays = 30
): Promise<AgencyUsageDetail> {
  await requireSuperAdmin();
  if (!agencyId) throw new Error("Agencia requerida");

  const validDays: UsagePeriodDays =
    days === 7 || days === 90 ? days : 30;
  const since = new Date(Date.now() - validDays * 24 * 60 * 60 * 1000);
  const sinceDateStr = getMexicoDateStr(since);

  const agency = await prisma.agency.findUnique({
    where: { id: agencyId },
    select: {
      id: true,
      name: true,
      slug: true,
      active: true,
      primaryColor: true,
      accountType: true,
      subscriptionPlan: true,
      subscriptionStatus: true,
      subscriptionEndDate: true,
      purchasedSeats: true,
    },
  });
  if (!agency) throw new Error("Agencia no encontrada");

  const allAgencyUsers = await prisma.user.findMany({
    where: {
      agencyId,
      role: {
        notIn:
          agencyId === "aacom" ? ["REFERIDOR"] : ["REFERIDOR", "SUPER_ADMIN"],
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      active: true,
      lastLoginAt: true,
      lastActiveAt: true,
    },
  });

  const agencyUserIds = allAgencyUsers.map((u) => u.id);

  const [
    dailyRecords,
    activityLogs,
    policies,
    clients,
    cotizaciones,
    p200Contacts,
    p200Logs,
    adnDiagnostics,
    roleplayCalls,
    tipsSessions,
    interactionLogs,
    agencyDocs,
    moduleUsages,
  ] = await Promise.all([
    prisma.dailyRecord.findMany({
      where: {
        agencyId,
        updatedAt: { gte: since },
        OR: [{ planned: { gt: 0 } }, { real: { gt: 0 } }],
      },
      select: { userId: true, updatedAt: true },
    }),
    prisma.activityLog.findMany({
      where: { agencyId, createdAt: { gte: since } },
      select: { userId: true, createdAt: true },
    }),
    prisma.policy.findMany({
      where: {
        agencyId,
        updatedAt: { gte: since },
        isArchived: false,
        deletedAt: null,
      },
      select: { userId: true, updatedAt: true },
    }),
    prisma.client.findMany({
      where: {
        agencyId,
        createdAt: { gte: since },
        isArchived: false,
        deletedAt: null,
      },
      select: { userId: true, createdAt: true },
    }),
    prisma.cotizacion.findMany({
      where: { agencyId, createdAt: { gte: since } },
      select: { userId: true, createdAt: true },
    }),
    prisma.project200Contact.findMany({
      where: { agencyId, updatedAt: { gte: since } },
      select: { userId: true, updatedAt: true },
    }),
    prisma.project200Log.findMany({
      where: { agencyId, createdAt: { gte: since } },
      select: { userId: true, createdAt: true },
    }),
    prisma.adnDiagnostic.findMany({
      where: { agencyId, createdAt: { gte: since } },
      select: { userId: true, createdAt: true },
    }),
    agencyUserIds.length > 0
      ? prisma.roleplayCall.findMany({
          where: {
            OR: [{ agencyId }, { userId: { in: agencyUserIds } }],
            createdAt: { gte: since },
          },
          select: { userId: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.tipsSession.findMany({
      where: { agencyId, createdAt: { gte: since } },
      select: { hostId: true, createdAt: true },
    }),
    agencyUserIds.length > 0
      ? prisma.interactionLog.findMany({
          where: {
            userId: { in: agencyUserIds },
            createdAt: { gte: since },
            role: "user",
          },
          select: { userId: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.agencyDocument.findMany({
      where: { agencyId, createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    prisma.moduleUsageDaily
      .findMany({
        where: { agencyId, dateStr: { gte: sinceDateStr } },
        select: {
          userId: true,
          module: true,
          dateStr: true,
          hits: true,
          lastHitAt: true,
        },
      })
      .catch(() => []),
  ]);

  const moduleCounts = emptyModuleCounts();
  const activeAgencyUsers = new Set<string>();
  let totalActions = 0;
  let totalVisits = 0;
  let lastActivityAt: Date | null = null;

  const moduleActionStats = new Map<
    string,
    { actions: number; visits: number; users: Set<string> }
  >();
  for (const mod of USAGE_MODULES) {
    moduleActionStats.set(mod.key, {
      actions: 0,
      visits: 0,
      users: new Set<string>(),
    });
  }

  const trendDaysCount = Math.min(validDays, 30);
  const trendMap = new Map<
    string,
    { actions: number; visits: number; users: Set<string> }
  >();
  const trendDates: string[] = [];
  for (let i = trendDaysCount - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const ds = getMexicoDateStr(d);
    if (!trendMap.has(ds)) {
      trendMap.set(ds, { actions: 0, visits: 0, users: new Set<string>() });
      trendDates.push(ds);
    }
  }

  const userAccMap = new Map<
    string,
    {
      actionsCount: number;
      visitsCount: number;
      lastActionAt: Date | null;
      modules: Set<string>;
    }
  >();
  const trackedSeatIds = new Set<string>();
  for (const u of allAgencyUsers) {
    userAccMap.set(u.id, {
      actionsCount: 0,
      visitsCount: 0,
      lastActionAt: null,
      modules: new Set<string>(),
    });
    if (isTrackedSeat(u, agencyId)) {
      trackedSeatIds.add(u.id);
      const latestUserDt =
        u.lastActiveAt && u.lastLoginAt
          ? u.lastActiveAt > u.lastLoginAt
            ? u.lastActiveAt
            : u.lastLoginAt
          : u.lastActiveAt || u.lastLoginAt;
      if (latestUserDt) {
        if (!lastActivityAt || latestUserDt > lastActivityAt) {
          lastActivityAt = latestUserDt;
        }
        if (latestUserDt >= since) {
          activeAgencyUsers.add(u.id);
        }
      }
    }
  }

  const addAction = (
    userId: string | null | undefined,
    mod: keyof Omit<AgencyModuleCounts, "visitas">,
    dt: Date
  ) => {
    moduleCounts[mod] += 1;
    totalActions += 1;
    if (!lastActivityAt || dt > lastActivityAt) lastActivityAt = dt;

    const modStat = moduleActionStats.get(mod);
    if (modStat) {
      modStat.actions += 1;
      if (userId) modStat.users.add(userId);
    }

    const ds = getMexicoDateStr(dt);
    const dayBucket = trendMap.get(ds);
    if (dayBucket) {
      dayBucket.actions += 1;
      if (userId) dayBucket.users.add(userId);
    }

    if (userId) {
      if (trackedSeatIds.has(userId) || !userAccMap.has(userId)) {
        activeAgencyUsers.add(userId);
      }
      const ua = userAccMap.get(userId);
      if (ua) {
        ua.actionsCount += 1;
        ua.modules.add(mod);
        if (!ua.lastActionAt || dt > ua.lastActionAt) ua.lastActionAt = dt;
      }
    }
  };

  for (const r of dailyRecords) addAction(r.userId, "puntos", r.updatedAt);
  for (const r of activityLogs) addAction(r.userId, "puntos", r.createdAt);
  for (const r of policies) addAction(r.userId, "cartera", r.updatedAt);
  for (const r of clients) addAction(r.userId, "cartera", r.createdAt);
  for (const r of cotizaciones) addAction(r.userId, "cotizador", r.createdAt);
  for (const r of p200Contacts) addAction(r.userId, "proyecto200", r.updatedAt);
  for (const r of p200Logs) addAction(r.userId, "proyecto200", r.createdAt);
  for (const r of adnDiagnostics) addAction(r.userId, "adn", r.createdAt);
  for (const r of roleplayCalls) addAction(r.userId, "roleplay", r.createdAt);
  for (const r of tipsSessions) addAction(r.hostId, "tips", r.createdAt);
  for (const r of interactionLogs) addAction(r.userId, "asistente", r.createdAt);
  for (const r of agencyDocs) addAction(null, "biblioteca", r.createdAt);

  for (const m of moduleUsages) {
    if (!trackedSeatIds.has(m.userId) && userAccMap.has(m.userId)) continue;
    moduleCounts.visitas += m.hits;
    totalVisits += m.hits;
    activeAgencyUsers.add(m.userId);
    if (!lastActivityAt || m.lastHitAt > lastActivityAt) {
      lastActivityAt = m.lastHitAt;
    }

    if (m.module === "academia") moduleCounts.academia += m.hits;
    if (m.module === "correo") moduleCounts.correo += m.hits;

    const modStat = moduleActionStats.get(m.module);
    if (modStat) {
      modStat.visits += m.hits;
      modStat.users.add(m.userId);
    }

    const dayBucket = trendMap.get(m.dateStr);
    if (dayBucket) {
      dayBucket.visits += m.hits;
      dayBucket.users.add(m.userId);
    }

    const ua = userAccMap.get(m.userId);
    if (ua) {
      ua.visitsCount += m.hits;
      ua.modules.add(m.module);
      if (!ua.lastActionAt || m.lastHitAt > ua.lastActionAt) {
        ua.lastActionAt = m.lastHitAt;
      }
    }
  }

  const moduleBreakdown: AgencyModuleBreakdownItem[] = FUNCTIONAL_USAGE_MODULES.map(
    (meta) => {
      const stat = moduleActionStats.get(meta.key);
      const actions = stat?.actions || 0;
      const visits = stat?.visits || 0;
      const uniqueUsers = stat?.users.size || 0;
      return {
        key: meta.key,
        label: meta.label,
        actions,
        visits,
        uniqueUsers,
        adopted: actions > 0 || visits > 0,
      };
    }
  );

  const unusedModules = moduleBreakdown
    .filter((m) => !m.adopted)
    .map((m) => m.label);
  const modulesUsedCount = moduleBreakdown.filter((m) => m.adopted).length;

  const totalUsers = trackedSeatIds.size;
  const activeUsersInPeriod = activeAgencyUsers.size;
  const adoptionRatePct =
    totalUsers > 0
      ? Math.min(100, Math.round((activeUsersInPeriod / totalUsers) * 100))
      : activeUsersInPeriod > 0
        ? 100
        : 0;
  const daysSinceLastActivity = diffDaysFromNow(lastActivityAt);
  const daysToRenewal = diffDaysUntil(agency.subscriptionEndDate);

  const { healthScore, riskLevel, riskReasons } = computeAgencyHealth({
    active: agency.active,
    totalUsers,
    activeUsersInPeriod,
    totalActions,
    totalVisits,
    modulesUsedCount,
    daysSinceLastActivity,
    daysToRenewal,
    days: validDays,
  });

  const summary: AgencyUsageSummary = {
    agencyId: agency.id,
    name: agency.name,
    slug: agency.slug,
    active: agency.active,
    primaryColor: agency.primaryColor,
    accountType: agency.accountType,
    subscriptionPlan: agency.subscriptionPlan,
    subscriptionStatus: agency.subscriptionStatus,
    subscriptionEndDate: agency.subscriptionEndDate
      ? agency.subscriptionEndDate.toISOString()
      : null,
    daysToRenewal,
    purchasedSeats: agency.purchasedSeats,
    totalUsers,
    activeUsersInPeriod,
    adoptionRatePct,
    totalActions,
    totalVisits,
    modulesUsedCount,
    moduleCounts,
    lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
    daysSinceLastActivity,
    healthScore,
    riskLevel,
    riskReasons,
  };

  const dailyTrend: AgencyDailyTrendPoint[] = trendDates.map((ds) => {
    const b = trendMap.get(ds)!;
    return {
      dateStr: ds,
      actions: b.actions,
      visits: b.visits,
      activeUsers: b.users.size,
    };
  });

  const users: AgencyUserUsageRow[] = allAgencyUsers
    .map((u) => {
      const ua = userAccMap.get(u.id)!;
      const hasRecentAuthOrHeartbeat =
        (u.lastActiveAt && u.lastActiveAt >= since) ||
        (u.lastLoginAt && u.lastLoginAt >= since);

      let status: "ACTIVO" | "BAJO_USO" | "DORMIDO" = "DORMIDO";
      if (ua.actionsCount >= 3 || ua.visitsCount >= 3) {
        status = "ACTIVO";
      } else if (
        ua.actionsCount > 0 ||
        ua.visitsCount > 0 ||
        hasRecentAuthOrHeartbeat
      ) {
        status = "BAJO_USO";
      }

      return {
        id: u.id,
        name: u.name || u.email,
        email: u.email,
        role: u.role,
        active: u.active,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        lastActiveAt: u.lastActiveAt ? u.lastActiveAt.toISOString() : null,
        lastActionAt: ua.lastActionAt ? ua.lastActionAt.toISOString() : null,
        actionsCount: ua.actionsCount,
        visitsCount: ua.visitsCount,
        modulesUsed: Array.from(ua.modules),
        status,
      };
    })
    .sort((a, b) => {
      const scoreDiff =
        b.actionsCount + b.visitsCount - (a.actionsCount + a.visitsCount);
      if (scoreDiff !== 0) return scoreDiff;
      return a.name.localeCompare(b.name);
    });

  return {
    days: validDays,
    summary,
    dailyTrend,
    moduleBreakdown,
    unusedModules,
    users,
  };
}
