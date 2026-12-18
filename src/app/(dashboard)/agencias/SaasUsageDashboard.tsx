"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  getAgencyUsageDetail,
  getSuperAdminUsageOverview,
  type AgencyUsageDetail,
  type AgencyUsageSummary,
  type RiskLevel,
  type SuperAdminUsageOverview,
  type UsagePeriodDays,
} from "./usageActions";
import { FUNCTIONAL_USAGE_MODULES, USAGE_MODULES } from "@/lib/usageModules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type RiskFilter = "ALL" | RiskLevel;
type SortMode = "RISK" | "RENEWAL" | "LEAST_USAGE" | "MOST_USAGE";
type UserStatusFilter = "ALL" | "ACTIVO" | "BAJO_USO" | "DORMIDO";

const MODULE_SHORT_MAP = new Map<string, string>(
  USAGE_MODULES.map((m) => [m.key, m.shortLabel])
);

function formatRelativeSpanish(iso: string | null, daysAgo: number | null): string {
  if (!iso || daysAgo === null) return "Sin registro";
  const dt = new Date(iso);
  const diffHours = Math.floor((Date.now() - dt.getTime()) / (1000 * 60 * 60));
  if (diffHours < 1) return "Hace < 1h";
  if (diffHours < 24) return `Hoy (${diffHours}h)`;
  if (daysAgo === 1) return "Ayer";
  return `Hace ${daysAgo} días`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-MX", {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatShortDateTime(iso: string | null): string {
  if (!iso) return "Sin registro";
  return new Date(iso).toLocaleString("es-MX", {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function RiskBadge({ level, score }: { level: RiskLevel; score: number }) {
  if (level === "ALTO") {
    return (
      <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border border-rose-200 font-bold gap-1">
        <ShieldAlert className="w-3.5 h-3.5" />
        Riesgo Alto · {score}
      </Badge>
    );
  }
  if (level === "MEDIO") {
    return (
      <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border border-amber-200 font-bold gap-1">
        <AlertTriangle className="w-3.5 h-3.5" />
        Riesgo Medio · {score}
      </Badge>
    );
  }
  return (
    <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 font-bold gap-1">
      <CheckCircle2 className="w-3.5 h-3.5" />
      Saludable · {score}
    </Badge>
  );
}

export function SaasUsageDashboard() {
  const [days, setDays] = useState<UsagePeriodDays>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<SuperAdminUsageOverview | null>(null);

  const [search, setSearch] = useState("");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("ALL");
  const [expiringOnly, setExpiringOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("RISK");

  // Detail modal state
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<AgencyUsageDetail | null>(null);
  const [userStatusFilter, setUserStatusFilter] =
    useState<UserStatusFilter>("ALL");

  const loadOverview = async (targetDays: UsagePeriodDays = days) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSuperAdminUsageOverview(targetDays);
      setOverview(res);
    } catch (err: any) {
      setError(err?.message || "Error al cargar el uso SaaS");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview(days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  const openAgencyDetail = async (agencyId: string) => {
    setSelectedAgencyId(agencyId);
    setDetail(null);
    setDetailError(null);
    setUserStatusFilter("ALL");
    setDetailLoading(true);
    try {
      const res = await getAgencyUsageDetail(agencyId, days);
      setDetail(res);
    } catch (err: any) {
      setDetailError(err?.message || "No se pudo cargar el detalle de la agencia");
    } finally {
      setDetailLoading(false);
    }
  };

  const filteredAgencies = useMemo(() => {
    if (!overview) return [];
    const q = search.trim().toLowerCase();

    const list = overview.agencies.filter((ag) => {
      if (q) {
        const hay = `${ag.name} ${ag.slug}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (riskFilter !== "ALL" && ag.riskLevel !== riskFilter) return false;
      if (
        expiringOnly &&
        (ag.daysToRenewal === null || ag.daysToRenewal > 45)
      ) {
        return false;
      }
      return true;
    });

    const riskOrder: Record<RiskLevel, number> = {
      ALTO: 0,
      MEDIO: 1,
      SALUDABLE: 2,
    };

    list.sort((a, b) => {
      if (sortMode === "RENEWAL") {
        const da = a.daysToRenewal ?? 99999;
        const db = b.daysToRenewal ?? 99999;
        return da - db;
      }
      if (sortMode === "LEAST_USAGE") {
        return a.totalActions + a.totalVisits - (b.totalActions + b.totalVisits);
      }
      if (sortMode === "MOST_USAGE") {
        return b.totalActions + b.totalVisits - (a.totalActions + a.totalVisits);
      }
      const rDiff = riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
      if (rDiff !== 0) return rDiff;
      return a.healthScore - b.healthScore;
    });

    return list;
  }, [overview, search, riskFilter, expiringOnly, sortMode]);

  const filteredDetailUsers = useMemo(() => {
    if (!detail) return [];
    if (userStatusFilter === "ALL") return detail.users;
    return detail.users.filter((u) => u.status === userStatusFilter);
  }, [detail, userStatusFilter]);

  const maxTrendActivity = useMemo(() => {
    if (!detail) return 1;
    let maxVal = 1;
    for (const p of detail.dailyTrend) {
      const total = p.actions + p.visits;
      if (total > maxVal) maxVal = total;
    }
    return maxVal;
  }, [detail]);

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card
          onClick={() => setRiskFilter("ALL")}
          className={`cursor-pointer transition-all hover:shadow-md ${
            riskFilter === "ALL" ? "ring-2 ring-indigo-500 border-indigo-200" : ""
          }`}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
              <span>Agencias y Usuarios Activos</span>
              <Building2 className="w-4 h-4 text-indigo-600" />
            </CardDescription>
            <CardTitle className="text-3xl font-extrabold text-slate-900">
              {overview ? overview.totals.activeAgencies : "—"}
              <span className="text-sm font-normal text-slate-500 ml-2">
                / {overview ? overview.totals.totalAgencies : "—"} totales
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-slate-600">
            <span className="font-bold text-indigo-700">
              {overview ? overview.totals.totalActiveUsers : 0}
            </span>{" "}
            de {overview ? overview.totals.totalUsers : 0} usuarios con uso en {days}d
          </CardContent>
        </Card>

        <Card
          onClick={() => setRiskFilter(riskFilter === "ALTO" ? "ALL" : "ALTO")}
          className={`cursor-pointer transition-all hover:shadow-md ${
            riskFilter === "ALTO" ? "ring-2 ring-rose-500 border-rose-200" : ""
          }`}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-rose-700">
              <span>Riesgo Alto (No Renovar)</span>
              <ShieldAlert className="w-4 h-4 text-rose-600" />
            </CardDescription>
            <CardTitle className="text-3xl font-extrabold text-rose-700">
              {overview ? overview.totals.highRiskCount : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-slate-600">
            Sin uso reciente (&gt;14d) o adopción muy baja
          </CardContent>
        </Card>

        <Card
          onClick={() => setRiskFilter(riskFilter === "MEDIO" ? "ALL" : "MEDIO")}
          className={`cursor-pointer transition-all hover:shadow-md ${
            riskFilter === "MEDIO" ? "ring-2 ring-amber-500 border-amber-200" : ""
          }`}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-amber-700">
              <span>Riesgo Medio (Capacitar)</span>
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-3xl font-extrabold text-amber-700">
              {overview ? overview.totals.mediumRiskCount : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-slate-600">
            Usan pocos módulos o menos del 40% de asientos
          </CardContent>
        </Card>

        <Card
          onClick={() =>
            setRiskFilter(riskFilter === "SALUDABLE" ? "ALL" : "SALUDABLE")
          }
          className={`cursor-pointer transition-all hover:shadow-md ${
            riskFilter === "SALUDABLE"
              ? "ring-2 ring-emerald-500 border-emerald-200"
              : ""
          }`}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-emerald-700">
              <span>Agencias Saludables</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-3xl font-extrabold text-emerald-700">
              {overview ? overview.totals.healthyCount : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-slate-600">
            Adopción constante en múltiples módulos
          </CardContent>
        </Card>
      </div>

      {/* Filtros */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[210px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar agencia o subdominio..."
                className="pl-9 bg-white"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              {(["ALL", "ALTO", "MEDIO", "SALUDABLE"] as RiskFilter[]).map((rf) => (
                <button
                  key={rf}
                  type="button"
                  onClick={() => setRiskFilter(rf)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    riskFilter === rf
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {rf === "ALL"
                    ? "Todas"
                    : rf === "ALTO"
                      ? "Riesgo Alto"
                      : rf === "MEDIO"
                        ? "Riesgo Medio"
                        : "Saludables"}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant={expiringOnly ? "default" : "outline"}
              size="sm"
              onClick={() => setExpiringOnly((v) => !v)}
              className={
                expiringOnly
                  ? "bg-amber-600 hover:bg-amber-700 text-white"
                  : "bg-white"
              }
            >
              <CalendarClock className="w-3.5 h-3.5 mr-1.5" />
              Por vencer (≤45d)
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(days)}
              onValueChange={(v) => setDays(Number(v) as UsagePeriodDays)}
            >
              <SelectTrigger className="w-[130px] bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Últimos 7 días</SelectItem>
                <SelectItem value="30">Últimos 30 días</SelectItem>
                <SelectItem value="90">Últimos 90 días</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={sortMode}
              onValueChange={(v) => setSortMode(v as SortMode)}
            >
              <SelectTrigger className="w-[180px] bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="RISK">Ordenar: Mayor riesgo</SelectItem>
                <SelectItem value="RENEWAL">Ordenar: Renovación próxima</SelectItem>
                <SelectItem value="LEAST_USAGE">Ordenar: Menor uso</SelectItem>
                <SelectItem value="MOST_USAGE">Ordenar: Mayor uso</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadOverview(days)}
              disabled={loading}
              className="bg-white"
            >
              <RefreshCw
                className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`}
              />
              Actualizar
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Nota informativa */}
      <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl px-4 py-3 text-xs text-indigo-900 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <p>
          <strong>Medición híbrida:</strong> las acciones operativas por módulo (25 Puntos, Cartera, Cotizador, Proyecto 200, ADN, Roleplay, TIPS, Agentes IA y Biblioteca) reflejan todo el historial real en base de datos, mientras que <strong>último login</strong> y <strong>visitas por pantalla</strong> comienzan a registrarse automáticamente a partir de hoy para cada agencia de <strong>aacomsoft</strong> (sin exponer datos de clientes finales ni mezclar usuarios entre promotorías).
        </p>
      </div>

      {/* Tabla principal */}
      {error ? (
        <Card className="border-rose-200 bg-rose-50/40">
          <CardContent className="p-6 text-sm text-rose-700 flex items-center justify-between">
            <span>{error}</span>
            <Button size="sm" variant="outline" onClick={() => loadOverview(days)}>
              Reintentar
            </Button>
          </CardContent>
        </Card>
      ) : loading && !overview ? (
        <Card>
          <CardContent className="p-12 flex flex-col items-center justify-center text-slate-500">
            <RefreshCw className="w-7 h-7 animate-spin text-indigo-600 mb-3" />
            <p className="text-sm font-medium">
              Analizando actividad y adopción por agencia...
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-bold">Agencia</th>
                  <th className="py-3 px-4 font-bold">Salud / Semáforo</th>
                  <th className="py-3 px-4 font-bold">Renovación</th>
                  <th className="py-3 px-4 font-bold">Adopción Equipo</th>
                  <th className="py-3 px-4 font-bold">Última Actividad</th>
                  <th className="py-3 px-4 font-bold">Uso por Módulo ({days}d)</th>
                  <th className="py-3 px-4 font-bold text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredAgencies.map((ag) => (
                  <tr
                    key={ag.agencyId}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="py-3.5 px-4 align-top">
                      <div className="flex items-start gap-2.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 border border-black/10"
                          style={{
                            backgroundColor: ag.primaryColor || "#4f46e5",
                          }}
                        />
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            {ag.name}
                            {!ag.active && (
                              <Badge
                                variant="destructive"
                                className="text-[10px] px-1.5 py-0"
                              >
                                Inactiva
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            {ag.slug}.aacomsoft.com
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Plan: {ag.subscriptionPlan || "—"} ·{" "}
                            {ag.subscriptionStatus || "—"}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <RiskBadge level={ag.riskLevel} score={ag.healthScore} />
                      <div className="text-[11px] text-slate-500 mt-1.5 max-w-[220px] leading-snug">
                        {ag.riskReasons[0]}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="font-medium text-slate-800 text-xs">
                        {formatShortDate(ag.subscriptionEndDate)}
                      </div>
                      {ag.daysToRenewal !== null ? (
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            ag.daysToRenewal < 0
                              ? "text-rose-600"
                              : ag.daysToRenewal <= 30
                                ? "text-amber-700"
                                : "text-slate-500"
                          }`}
                        >
                          {ag.daysToRenewal < 0
                            ? `Venció hace ${Math.abs(ag.daysToRenewal)}d`
                            : `En ${ag.daysToRenewal} días`}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Sin fecha fin
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top min-w-[155px]">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <span>
                          {ag.activeUsersInPeriod} / {ag.totalUsers} activos
                        </span>
                        <span>{ag.adoptionRatePct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                        <div
                          className={`h-full transition-all ${
                            ag.adoptionRatePct >= 60
                              ? "bg-emerald-500"
                              : ag.adoptionRatePct >= 30
                                ? "bg-amber-500"
                                : "bg-rose-500"
                          }`}
                          style={{ width: `${ag.adoptionRatePct}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1">
                        Asientos comprados: {ag.purchasedSeats || 0}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {formatRelativeSpanish(
                          ag.lastActivityAt,
                          ag.daysSinceLastActivity
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {ag.totalActions} acciones · {ag.totalVisits} visitas
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top max-w-[280px]">
                      <div className="flex flex-wrap gap-1">
                        {FUNCTIONAL_USAGE_MODULES.map((m) => {
                          const count =
                            ag.moduleCounts[
                              m.key as keyof typeof ag.moduleCounts
                            ] || 0;
                          if (count <= 0) return null;
                          return (
                            <span
                              key={m.key}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[10px] font-semibold"
                            >
                              {m.shortLabel}: {count}
                            </span>
                          );
                        })}
                        {ag.modulesUsedCount === 0 && (
                          <span className="text-[11px] text-slate-400 italic">
                            Sin uso en módulos
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1">
                        {ag.modulesUsedCount} / {FUNCTIONAL_USAGE_MODULES.length}{" "}
                        módulos activos
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openAgencyDetail(ag.agencyId)}
                        className="bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200"
                      >
                        <Eye className="w-3.5 h-3.5 mr-1.5" />
                        Ver detalle
                      </Button>
                    </td>
                  </tr>
                ))}

                {filteredAgencies.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-12 text-center text-sm text-slate-500"
                    >
                      No hay agencias que coincidan con los filtros seleccionados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Modal de detalle individual de una agencia */}
      <Dialog
        open={Boolean(selectedAgencyId)}
        onOpenChange={(open) => {
          if (!open) setSelectedAgencyId(null);
        }}
      >
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pr-6">
              <div>
                <DialogTitle className="text-xl font-extrabold flex items-center gap-2">
                  <Activity className="w-5 h-5 text-indigo-600" />
                  {detail ? detail.summary.name : "Cargando detalle de agencia..."}
                </DialogTitle>
                <DialogDescription>
                  {detail
                    ? `${detail.summary.slug}.aacomsoft.com · Radiografía de uso en los últimos ${detail.days} días (aislada estrictamente a esta agencia)`
                    : "Consultando métricas de módulos y usuarios de esta agencia..."}
                </DialogDescription>
              </div>
              {detail && (
                <RiskBadge
                  level={detail.summary.riskLevel}
                  score={detail.summary.healthScore}
                />
              )}
            </div>
          </DialogHeader>

          {detailLoading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-500">
              <RefreshCw className="w-7 h-7 animate-spin text-indigo-600 mb-3" />
              <p className="text-sm">Calculando actividad por usuario y módulo...</p>
            </div>
          ) : detailError ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {detailError}
            </div>
          ) : detail ? (
            <div className="space-y-6 pt-2">
              {/* Resumen ejecutivo y recomendación */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500 font-semibold">
                    Adopción de Equipo
                  </div>
                  <div className="text-xl font-extrabold text-slate-900 mt-0.5">
                    {detail.summary.activeUsersInPeriod} /{" "}
                    {detail.summary.totalUsers}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {detail.summary.adoptionRatePct}% activos ({detail.days}d)
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500 font-semibold">
                    Acciones / Visitas
                  </div>
                  <div className="text-xl font-extrabold text-indigo-700 mt-0.5">
                    {detail.summary.totalActions}
                    <span className="text-sm font-medium text-slate-500 ml-1">
                      / {detail.summary.totalVisits} vis.
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {detail.summary.modulesUsedCount} módulos activos
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500 font-semibold">
                    Último Movimiento
                  </div>
                  <div className="text-base font-bold text-slate-900 mt-1">
                    {formatRelativeSpanish(
                      detail.summary.lastActivityAt,
                      detail.summary.daysSinceLastActivity
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatShortDateTime(detail.summary.lastActivityAt)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[11px] text-slate-500 font-semibold">
                    Próxima Renovación
                  </div>
                  <div className="text-base font-bold text-slate-900 mt-1">
                    {formatShortDate(detail.summary.subscriptionEndDate)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {detail.summary.daysToRenewal !== null
                      ? detail.summary.daysToRenewal < 0
                        ? `Vencida hace ${Math.abs(detail.summary.daysToRenewal)}d`
                        : `Faltan ${detail.summary.daysToRenewal} días`
                      : "Sin fecha registrada"}
                  </div>
                </div>
              </div>

              {/* Diagnóstico accionable */}
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                  detail.summary.riskLevel === "ALTO"
                    ? "bg-rose-50/70 border-rose-200 text-rose-900"
                    : detail.summary.riskLevel === "MEDIO"
                      ? "bg-amber-50/70 border-amber-200 text-amber-900"
                      : "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Diagnóstico y Siguiente Paso Recomendado
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {detail.summary.riskReasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                  {detail.unusedModules.length > 0 && (
                    <li>
                      <strong>Módulos sin explotar (ideal para capacitación):</strong>{" "}
                      {detail.unusedModules.slice(0, 6).join(", ")}
                      {detail.unusedModules.length > 6
                        ? ` (+${detail.unusedModules.length - 6} más)`
                        : ""}
                    </li>
                  )}
                </ul>
              </div>

              {/* Tendencia diaria */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-indigo-600" />
                    Actividad Diaria (últimos {detail.dailyTrend.length} días)
                  </h4>
                  <span className="text-[11px] text-slate-400">
                    Acciones + visitas por día (CDMX)
                  </span>
                </div>
                <div className="h-24 flex items-end gap-1 pt-2">
                  {detail.dailyTrend.map((point) => {
                    const total = point.actions + point.visits;
                    const heightPct =
                      total > 0
                        ? Math.max(8, Math.round((total / maxTrendActivity) * 100))
                        : 3;
                    return (
                      <div
                        key={point.dateStr}
                        className="flex-1 h-full flex flex-col justify-end group relative"
                        title={`${point.dateStr}: ${point.actions} acciones, ${point.visits} visitas, ${point.activeUsers} usuarios`}
                      >
                        <div
                          className={`w-full rounded-t transition-all ${
                            total > 0
                              ? "bg-indigo-500 group-hover:bg-indigo-600"
                              : "bg-slate-100"
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[10px] text-slate-400 mt-1.5">
                  <span>{detail.dailyTrend[0]?.dateStr}</span>
                  <span>
                    {detail.dailyTrend[detail.dailyTrend.length - 1]?.dateStr}
                  </span>
                </div>
              </div>

              {/* Uso por módulo */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2.5">
                  Adopción por Módulo
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {detail.moduleBreakdown.map((m) => (
                    <div
                      key={m.key}
                      className={`p-3 rounded-xl border text-xs ${
                        m.adopted
                          ? "bg-emerald-50/50 border-emerald-200"
                          : "bg-slate-50 border-slate-200 opacity-75"
                      }`}
                    >
                      <div className="font-bold text-slate-800 line-clamp-1">
                        {m.label}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px]">
                        <span
                          className={
                            m.adopted
                              ? "text-emerald-700 font-semibold"
                              : "text-slate-400"
                          }
                        >
                          {m.actions} acc. · {m.visits} vis.
                        </span>
                        <span className="text-slate-500">
                          {m.uniqueUsers} usr
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tabla de usuarios de ESTA agencia */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-indigo-600" />
                    Actividad por Usuario de {detail.summary.name} (
                    {filteredDetailUsers.length})
                  </h4>
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg w-fit">
                    {(
                      ["ALL", "ACTIVO", "BAJO_USO", "DORMIDO"] as UserStatusFilter[]
                    ).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setUserStatusFilter(st)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          userStatusFilter === st
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {st === "ALL"
                          ? "Todos"
                          : st === "ACTIVO"
                            ? "Activos"
                            : st === "BAJO_USO"
                              ? "Bajo uso"
                              : "Dormidos"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-2.5 px-3 font-bold">Usuario</th>
                        <th className="py-2.5 px-3 font-bold">Estado</th>
                        <th className="py-2.5 px-3 font-bold">Último Login</th>
                        <th className="py-2.5 px-3 font-bold">Última Act.</th>
                        <th className="py-2.5 px-3 font-bold">Acciones / Visitas</th>
                        <th className="py-2.5 px-3 font-bold">Módulos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredDetailUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              {u.name}
                              {!u.active && (
                                <span className="text-[10px] text-rose-600 font-bold">
                                  (Suspendido)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {u.email} · {u.role}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {u.status === "ACTIVO" ? (
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-0 text-[10px]">
                                Activo
                              </Badge>
                            ) : u.status === "BAJO_USO" ? (
                              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-0 text-[10px]">
                                Bajo uso
                              </Badge>
                            ) : (
                              <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-0 text-[10px]">
                                Dormido
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                            {formatShortDateTime(u.lastLoginAt)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                            {formatShortDateTime(u.lastActiveAt || u.lastActionAt)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-slate-800">
                            {u.actionsCount} acc. · {u.visitsCount} vis.
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap gap-1 max-w-[200px]">
                              {u.modulesUsed.length > 0 ? (
                                u.modulesUsed.map((mk) => (
                                  <span
                                    key={mk}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium"
                                  >
                                    {MODULE_SHORT_MAP.get(mk) || mk}
                                  </span>
                                ))
                              ) : (
                                <span className="text-slate-400 italic">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredDetailUsers.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-8 text-center text-slate-400"
                          >
                            No hay usuarios en este filtro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelectedAgencyId(null)}
            >
              <X className="w-4 h-4 mr-1.5" />
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
