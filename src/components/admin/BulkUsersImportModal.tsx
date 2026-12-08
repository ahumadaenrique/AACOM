"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  bulkCreateAgentUsers,
  type BulkCreateUserRowInput,
  type BulkCreateUserRowResult,
} from "@/app/actions";

interface BulkUsersImportModalProps {
  open: boolean;
  onClose: () => void;
  agency: {
    id: string;
    name?: string | null;
    slug?: string | null;
    maxAdmins?: number | null;
    purchasedSeats?: number | null;
    allowLiteAgents?: boolean | null;
  };
  existingUsers: Array<{
    email?: string | null;
    role?: string | null;
    active?: boolean | null;
  }>;
  onCompleted: () => void;
}

type BulkRole = "AGENTE" | "ADMIN" | "AGENTE_LITE";

interface ParsedDraftRow {
  rowId: string;
  name: string;
  email: string;
  role: BulkRole;
  phone: string;
}

const DOMAIN_TYPO_SUGGESTIONS: Record<string, string> = {
  "ocloud.com": "icloud.com",
  "icoud.com": "icloud.com",
  "icluod.com": "icloud.com",
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmil.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmil.com": "hotmail.com",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeRoleToken(token: string): BulkRole | null {
  const upper = token.trim().toUpperCase().replace(/\s+/g, "_");
  if (!upper) return null;
  if (["ADMIN", "ADMINISTRADOR", "ADMINISTRADORA", "ADM"].includes(upper)) {
    return "ADMIN";
  }
  if (["AGENTE_LITE", "LITE", "LIMITADO", "LIMITADA", "LITE_AGENTE"].includes(upper)) {
    return "AGENTE_LITE";
  }
  if (["AGENTE", "AGENT", "ASESOR", "ASESORA"].includes(upper)) {
    return "AGENTE";
  }
  return null;
}

function splitLineColumns(line: string): string[] {
  if (line.includes("\t")) {
    return line.split("\t").map((c) => c.trim().replace(/^["']|["']$/g, ""));
  }
  if (line.includes(";")) {
    return line.split(";").map((c) => c.trim().replace(/^["']|["']$/g, ""));
  }
  if (line.includes("|")) {
    return line.split("|").map((c) => c.trim().replace(/^["']|["']$/g, ""));
  }
  return line.split(",").map((c) => c.trim().replace(/^["']|["']$/g, ""));
}

function parseBulkUsersText(raw: string): ParsedDraftRow[] {
  const lines = raw.split(/\r?\n/);
  const rows: ParsedDraftRow[] = [];

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    const cols = splitLineColumns(trimmed).filter((c) => c.length > 0);
    if (cols.length === 0) return;

    // Saltar encabezados típicos si no hay correo con @
    const lowerJoined = cols.join(" ").toLowerCase();
    if (
      !cols.some((c) => c.includes("@")) &&
      (lowerJoined.includes("nombre") ||
        lowerJoined.includes("correo") ||
        lowerJoined.includes("email"))
    ) {
      return;
    }

    // Quitar columna de índice inicial si existe (ej: "1", "01", "#1")
    const working =
      cols.length >= 3 && /^#?\d+$/.test(cols[0]) ? cols.slice(1) : [...cols];

    const emailIdx = working.findIndex((c) => c.includes("@"));
    let email = "";
    let name = "";
    let role: BulkRole = "AGENTE";
    let phone = "";

    if (emailIdx >= 0) {
      email = working[emailIdx].replace(/^mailto:/i, "").trim().toLowerCase();
      const others = working.filter((_, i) => i !== emailIdx);
      for (const tok of others) {
        const maybeRole = normalizeRoleToken(tok);
        if (maybeRole) {
          role = maybeRole;
        } else if (!phone && /^[+\d][\d\s()-]{6,}$/.test(tok)) {
          phone = tok.trim();
        } else if (!name) {
          name = tok.trim();
        } else {
          name = `${name} ${tok.trim()}`.trim();
        }
      }
    } else {
      name = working[0] || "";
      email = (working[1] || "").trim().toLowerCase();
      const maybeRole = working[2] ? normalizeRoleToken(working[2]) : null;
      if (maybeRole) role = maybeRole;
      if (working[3]) phone = working[3].trim();
    }

    rows.push({
      rowId: `row_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      email,
      role,
      phone,
    });
  });

  return rows;
}

export default function BulkUsersImportModal({
  open,
  onClose,
  agency,
  existingUsers,
  onCompleted,
}: BulkUsersImportModalProps) {
  const [rawText, setRawText] = useState("");
  const [rows, setRows] = useState<ParsedDraftRow[]>([]);
  const [defaultPassword, setDefaultPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [syncToAgent, setSyncToAgent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    agencyName: string;
    summary: { created: number; skipped: number; errors: number };
    results: BulkCreateUserRowResult[];
    usedPassword: string;
  } | null>(null);
  const [copiedInstructions, setCopiedInstructions] = useState(false);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setImportResult(null);
      setCopiedInstructions(false);
    }
  }, [open, agency.id]);

  const existingEmailSet = useMemo(() => {
    return new Set(
      (existingUsers || [])
        .map((u) => (u.email || "").trim().toLowerCase())
        .filter(Boolean)
    );
  }, [existingUsers]);

  const currentActiveAdmins = useMemo(() => {
    return (existingUsers || []).filter(
      (u) => u.active !== false && u.role === "ADMIN"
    ).length;
  }, [existingUsers]);

  const currentUsedSeats = useMemo(() => {
    const active = (existingUsers || []).filter((u) => u.active !== false);
    const premium = active.filter(
      (u) => u.role !== "AGENTE_LITE" && u.role !== "REFERIDOR"
    ).length;
    const lite = active.filter((u) => u.role === "AGENTE_LITE").length;
    return premium + lite * 0.2;
  }, [existingUsers]);

  const maxAllowedAdmins = agency.maxAdmins || 2;
  const isUnlimitedAgency = ["aacom", "aacomsoft"].includes(agency.slug || "");
  const seatLimit = isUnlimitedAgency
    ? Infinity
    : 20 + (agency.purchasedSeats || 0);
  const agencyDisplayName = agency.name || agency.slug || "Promotoría Activa";

  // Analizar duplicados, errores y typos en la tabla previa
  const rowDiagnostics = useMemo(() => {
    const seenBatchEmails = new Set<string>();
    return rows.map((r) => {
      const email = r.email.trim().toLowerCase();
      const nameOk = r.name.trim().length >= 2;
      const emailOk = EMAIL_RE.test(email);
      const isExisting = emailOk && existingEmailSet.has(email);
      const isBatchDup = emailOk && seenBatchEmails.has(email);
      if (emailOk) seenBatchEmails.add(email);

      const domain = email.includes("@") ? email.split("@")[1] : "";
      const suggestedDomain = DOMAIN_TYPO_SUGGESTIONS[domain] || null;
      const liteDisallowed = r.role === "AGENTE_LITE" && !agency.allowLiteAgents;

      let issue: string | null = null;
      if (!nameOk) issue = "Nombre inválido";
      else if (!emailOk) issue = "Correo inválido";
      else if (isExisting) issue = "Ya registrado en plataforma (se omitirá)";
      else if (isBatchDup) issue = "Correo repetido en la lista (se omitirá)";
      else if (liteDisallowed) issue = "Agente Limitado no habilitado en esta promotoría";

      const isCreatable =
        nameOk && emailOk && !isExisting && !isBatchDup && !liteDisallowed;

      return {
        isCreatable,
        isSkip: isExisting || isBatchDup,
        issue,
        suggestedDomain,
      };
    });
  }, [rows, existingEmailSet, agency.allowLiteAgents]);

  const batchSummary = useMemo(() => {
    let creatable = 0;
    let adminsInBatch = 0;
    let seatsInBatch = 0;
    let skips = 0;
    let invalids = 0;
    let typos = 0;

    rows.forEach((r, idx) => {
      const diag = rowDiagnostics[idx];
      if (diag?.suggestedDomain) typos += 1;
      if (diag?.isCreatable) {
        creatable += 1;
        if (r.role === "ADMIN") adminsInBatch += 1;
        seatsInBatch += r.role === "AGENTE_LITE" ? 0.2 : 1;
      } else if (diag?.isSkip) {
        skips += 1;
      } else {
        invalids += 1;
      }
    });

    const exceedsAdmins = currentActiveAdmins + adminsInBatch > maxAllowedAdmins;
    const exceedsSeats = currentUsedSeats + seatsInBatch > seatLimit;

    return {
      creatable,
      adminsInBatch,
      seatsInBatch,
      skips,
      invalids,
      typos,
      exceedsAdmins,
      exceedsSeats,
    };
  }, [
    rows,
    rowDiagnostics,
    currentActiveAdmins,
    maxAllowedAdmins,
    currentUsedSeats,
    seatLimit,
  ]);

  if (!open) return null;

  const handleRawTextChange = (text: string) => {
    setRawText(text);
    setRows(parseBulkUsersText(text));
    setErrorMsg(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      handleRawTextChange(content);
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  };

  const updateRow = (rowId: string, patch: Partial<ParsedDraftRow>) => {
    setRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r))
    );
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const fixEmailTypo = (row: ParsedDraftRow, suggestedDomain: string) => {
    const localPart = row.email.split("@")[0] || "";
    updateRow(row.rowId, { email: `${localPart}@${suggestedDomain}` });
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    const cleanPass = defaultPassword.trim();
    if (cleanPass.length < 6) {
      setErrorMsg("Define una contraseña temporal de al menos 6 caracteres.");
      return;
    }

    const payloadRows: BulkCreateUserRowInput[] = rows
      .filter((_, idx) => rowDiagnostics[idx]?.isCreatable)
      .map((r) => ({
        name: r.name.trim(),
        email: r.email.trim().toLowerCase(),
        role: r.role,
        phone: r.phone.trim() || undefined,
      }));

    if (payloadRows.length === 0) {
      setErrorMsg("No hay filas válidas nuevas para crear.");
      return;
    }

    if (
      !confirm(
        `¿Crear ${payloadRows.length} usuario(s) dentro de la promotoría "${agencyDisplayName}"?`
      )
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const res = await bulkCreateAgentUsers({
        expectedAgencyId: agency.id,
        defaultPassword: cleanPass,
        syncToAgent,
        users: payloadRows,
      });

      if (!res.success || !res.results || !res.summary) {
        setErrorMsg(res.message || "No se pudo completar el alta masiva.");
        return;
      }

      setImportResult({
        agencyName: res.agencyName || agencyDisplayName,
        summary: res.summary,
        results: res.results,
        usedPassword: cleanPass,
      });

      if (res.summary.created > 0) {
        onCompleted();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Error de conexión durante el alta masiva.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyAccessInstructions = () => {
    if (!importResult) return;
    const createdList = importResult.results.filter((r) => r.status === "CREATED");
    const loginUrl =
      typeof window !== "undefined" && window.location.hostname.includes("aacomsoft")
        ? `${window.location.origin}/login`
        : "https://app.aacomsoft.com/login";
    const lines = [
      `Accesos a aacomsoft — Promotoría ${importResult.agencyName}`,
      `Enlace de ingreso: ${loginUrl}`,
      `Contraseña temporal para primer ingreso: ${importResult.usedPassword}`,
      `(Al iniciar sesión por primera vez, el sistema pedirá cambiar la contraseña por una personal).`,
      "",
      ...createdList.map(
        (u) => `• ${u.name} (${u.role}) -> ${u.email}`
      ),
    ];
    navigator.clipboard.writeText(lines.join("\n"));
    setCopiedInstructions(true);
    setTimeout(() => setCopiedInstructions(false), 2500);
  };

  return (
    <div
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200"
      >
        {/* Cabecera */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold">
                Alta Masiva de Usuarios y Administradores
              </h3>
              <p className="text-xs text-slate-300">
                Pega tu lista desde Excel/CSV o carga un archivo. Cada cuenta pedirá cambiar contraseña al ingresar.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Banner Promotoría Destino (Anti-error multi-agencia) */}
        <div className="px-6 py-3 bg-indigo-50 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-5 h-5 text-indigo-700 shrink-0" />
            <div className="text-xs">
              <span className="text-indigo-700 font-bold uppercase tracking-wider mr-1.5">
                Promotoría destino:
              </span>
              <span className="font-black text-indigo-950 text-sm">
                {agencyDisplayName}
              </span>
              {agency.slug && (
                <span className="ml-2 font-mono text-[11px] bg-white px-2 py-0.5 rounded-md border border-indigo-200 text-indigo-700">
                  {agency.slug}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
            <span className="bg-white px-2.5 py-1 rounded-lg border border-indigo-200 text-slate-700 flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-indigo-600" />
              Asientos: {Number(currentUsedSeats.toFixed(1))} /{" "}
              {isUnlimitedAgency ? "Ilimitados" : seatLimit}
            </span>
            <span className="bg-white px-2.5 py-1 rounded-lg border border-indigo-200 text-slate-700">
              Admins activos: {currentActiveAdmins} / {maxAllowedAdmins}
            </span>
          </div>
        </div>

        {/* Cuerpo */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {importResult ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] font-bold uppercase text-emerald-700">
                    Cuentas Creadas
                  </div>
                  <div className="text-2xl font-black text-emerald-900">
                    {importResult.summary.created}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                  <div className="text-[11px] font-bold uppercase text-amber-700">
                    Omitidos (Ya existían)
                  </div>
                  <div className="text-2xl font-black text-amber-900">
                    {importResult.summary.skipped}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200">
                  <div className="text-[11px] font-bold uppercase text-rose-700">
                    Con Error
                  </div>
                  <div className="text-2xl font-black text-rose-900">
                    {importResult.summary.errors}
                  </div>
                </div>
              </div>

              {importResult.summary.created > 0 && (
                <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-indigo-950">
                    <strong>¡Listo!</strong> Copia las instrucciones con usuario, contraseña temporal y enlace de ingreso para enviárselas a{" "}
                    <strong>{importResult.agencyName}</strong>.
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleCopyAccessInstructions}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                  >
                    {copiedInstructions ? (
                      <>
                        <Check className="w-3.5 h-3.5 mr-1.5" />
                        Instrucciones Copiadas
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 mr-1.5" />
                        Copiar Instrucciones de Acceso
                      </>
                    )}
                  </Button>
                </div>
              )}

              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b text-[11px] uppercase font-bold text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3">Nombre</th>
                      <th className="py-2.5 px-3">Correo</th>
                      <th className="py-2.5 px-3">Rol</th>
                      <th className="py-2.5 px-3">Resultado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {importResult.results.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50/60">
                        <td className="py-2 px-3 font-bold text-slate-800">{r.name}</td>
                        <td className="py-2 px-3 font-mono text-slate-600">{r.email}</td>
                        <td className="py-2 px-3 font-bold">{r.role}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                              r.status === "CREATED"
                                ? "bg-emerald-100 text-emerald-800"
                                : r.status === "SKIPPED"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {r.status === "CREATED" && <CheckCircle2 className="w-3 h-3" />}
                            {r.message}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <>
              {/* Entrada: Archivo o Pegado directo */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div className="md:col-span-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-slate-700 uppercase">
                      Pega tu lista (Nombre, Correo, Rol opcional: AGENTE / ADMIN)
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Subir CSV / TXT
                      <input
                        type="file"
                        accept=".csv,.txt,text/csv,text/plain"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={5}
                    value={rawText}
                    onChange={(e) => handleRawTextChange(e.target.value)}
                    placeholder={`LISSETTE SARAI GUEVARA,sarai.guevara@hotmail.com,ADMIN\nJUAN ANTONIO DE ALBA MUZQUIZ,jadam01@gmail.com,ADMIN\nMONSERRAT RIVERA CASTILLO,amdseguros@outlook.com,AGENTE`}
                    className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono bg-slate-50/70 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Contraseña temporal y opciones */}
                <div className="space-y-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-700 uppercase flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                      Contraseña Temporal Única
                    </label>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={defaultPassword}
                        onChange={(e) => setDefaultPassword(e.target.value)}
                        placeholder="Ej. Acem2026!"
                        className="h-9 text-xs pr-9 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                        tabIndex={-1}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight">
                      Mínimo 6 caracteres. Cada usuario deberá cambiarla obligatoriamente en su primer inicio de sesión.
                    </p>
                  </div>

                  <label className="flex items-start gap-2 text-[11px] text-slate-700 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToAgent}
                      onChange={(e) => setSyncToAgent(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Registrar también en catálogo de Cotizador</span>
                  </label>
                </div>
              </div>

              {/* Alertas preventivas de límite */}
              {rows.length > 0 && (batchSummary.exceedsAdmins || batchSummary.exceedsSeats || batchSummary.typos > 0) && (
                <div className="space-y-2">
                  {batchSummary.exceedsAdmins && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Hay <strong>{batchSummary.adminsInBatch}</strong> administrador(es) nuevo(s) +{" "}
                        <strong>{currentActiveAdmins}</strong> activo(s), lo cual excede el tope actual{" "}
                        <strong>maxAdmins = {maxAllowedAdmins}</strong>. Amplíalo primero en{" "}
                        <strong>/agencias</strong> para que no fallen las cuentas ADMIN.
                      </span>
                    </div>
                  )}
                  {batchSummary.exceedsSeats && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        El lote requiere {batchSummary.seatsInBatch} lugar(es) y superaría el límite de{" "}
                        {seatLimit} asientos de la promotoría.
                      </span>
                    </div>
                  )}
                  {batchSummary.typos > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        Detectamos {batchSummary.typos} posible(s) error(es) de dominio en correo (ej. @ocloud.com / @gmial.com). Revisa la etiqueta ámbar en la tabla.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Tabla Previa Editable */}
              {rows.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-700">
                      Vista Previa ({rows.length} fila(s)):{" "}
                      <span className="text-emerald-700">{batchSummary.creatable} lista(s) para crear</span>
                      {batchSummary.skips > 0 && (
                        <span className="text-amber-700 ml-2">· {batchSummary.skips} omitida(s)</span>
                      )}
                      {batchSummary.invalids > 0 && (
                        <span className="text-rose-700 ml-2">· {batchSummary.invalids} con error</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRawTextChange("")}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 underline"
                    >
                      Limpiar lista
                    </button>
                  </div>

                  <div className="border border-slate-200 rounded-2xl overflow-x-auto max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b text-[10px] uppercase font-bold text-slate-500 sticky top-0">
                        <tr>
                          <th className="py-2 px-3">#</th>
                          <th className="py-2 px-3">Nombre</th>
                          <th className="py-2 px-3">Correo (Login)</th>
                          <th className="py-2 px-3">Rol</th>
                          <th className="py-2 px-3">Validación</th>
                          <th className="py-2 px-2 text-right">Quitar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {rows.map((r, idx) => {
                          const diag = rowDiagnostics[idx];
                          return (
                            <tr
                              key={r.rowId}
                              className={
                                !diag?.isCreatable
                                  ? diag?.isSkip
                                    ? "bg-amber-50/40"
                                    : "bg-rose-50/40"
                                  : "hover:bg-slate-50/60"
                              }
                            >
                              <td className="py-1.5 px-3 font-mono text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="py-1.5 px-3">
                                <input
                                  type="text"
                                  value={r.name}
                                  onChange={(e) =>
                                    updateRow(r.rowId, { name: e.target.value })
                                  }
                                  className="w-full min-w-[160px] bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-400 focus:bg-white rounded px-1.5 py-0.5 text-xs font-semibold"
                                />
                              </td>
                              <td className="py-1.5 px-3">
                                <div className="space-y-1">
                                  <input
                                    type="email"
                                    value={r.email}
                                    onChange={(e) =>
                                      updateRow(r.rowId, { email: e.target.value })
                                    }
                                    className="w-full min-w-[190px] bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-400 focus:bg-white rounded px-1.5 py-0.5 text-xs font-mono"
                                  />
                                  {diag?.suggestedDomain && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        fixEmailTypo(r, diag.suggestedDomain!)
                                      }
                                      className="text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded"
                                    >
                                      ¿Quisiste decir @{diag.suggestedDomain}? Corregir
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-1.5 px-3">
                                <select
                                  value={r.role}
                                  onChange={(e) =>
                                    updateRow(r.rowId, {
                                      role: e.target.value as BulkRole,
                                    })
                                  }
                                  className={`text-[11px] font-bold rounded border px-1.5 py-1 bg-white ${
                                    r.role === "ADMIN"
                                      ? "border-indigo-300 text-indigo-800 bg-indigo-50"
                                      : "border-slate-200 text-slate-700"
                                  }`}
                                >
                                  <option value="AGENTE">AGENTE</option>
                                  <option value="ADMIN">ADMIN</option>
                                  {agency.allowLiteAgents && (
                                    <option value="AGENTE_LITE">AGENTE_LITE</option>
                                  )}
                                </select>
                              </td>
                              <td className="py-1.5 px-3 whitespace-nowrap">
                                {diag?.isCreatable ? (
                                  <span className="text-[11px] font-bold text-emerald-700 inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Listo
                                  </span>
                                ) : (
                                  <span
                                    className={`text-[11px] font-semibold ${
                                      diag?.isSkip ? "text-amber-700" : "text-rose-700"
                                    }`}
                                  >
                                    {diag?.issue}
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeRow(r.rowId)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded"
                                  title="Quitar fila"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Aislamiento estricto por promotoría: todas las cuentas se crearán únicamente en{" "}
            <strong>{agencyDisplayName}</strong>.
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onClose}
              className="text-xs font-bold"
            >
              {importResult ? "Cerrar" : "Cancelar"}
            </Button>
            {importResult ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setImportResult(null);
                  handleRawTextChange("");
                }}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
              >
                Importar Otra Lista
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={submitting || batchSummary.creatable === 0}
                onClick={handleSubmit}
                className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Creando cuentas...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                    Crear {batchSummary.creatable} Usuario(s) en {agencyDisplayName}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
