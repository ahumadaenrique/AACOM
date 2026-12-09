"use client";

import React, { useEffect, useState } from "react";
import {
  FileText,
  Upload,
  Download,
  ExternalLink,
  Trash2,
  Loader2,
  Clock,
  Sparkles,
} from "lucide-react";
import {
  formatFileSize,
  optimizeDocumentFile,
  uploadOptimizedFileToBlobIfLarge,
} from "@/lib/documentUploadClient";

interface ProposalItem {
  id: string;
  contactId: string;
  title: string;
  proposalKind: string;
  notes: string | null;
  fileName: string;
  mimeType: string;
  originalSizeBytes: number | null;
  storedSizeBytes: number | null;
  uploadedAt: string;
  viewUrl: string;
  downloadUrl: string;
}

const KIND_LABELS: Record<string, { label: string; badgeClass: string }> = {
  SOLICITADA: {
    label: "Solicitada por cliente",
    badgeClass: "bg-sky-100 text-sky-900 border-sky-200",
  },
  PRESENTADA: {
    label: "Presentada",
    badgeClass: "bg-indigo-100 text-indigo-900 border-indigo-200",
  },
  AJUSTADA: {
    label: "Ajustada / Recotizada",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-200",
  },
  ACEPTADA: {
    label: "Aceptada",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-200",
  },
};

function formatDateTimeEs(value: string): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export default function ProspectProposalsPanel({
  contactId,
  contactName,
  onProposalAdded,
}: {
  contactId: string;
  contactName: string;
  onProposalAdded?: () => void;
}) {
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [proposalKind, setProposalKind] = useState("PRESENTADA");
  const [notes, setNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const fetchProposals = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/proyecto-200/proposals?contactId=${encodeURIComponent(contactId)}`
      );
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo cargar el historial");
      }
      setProposals(data.proposals || []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al consultar propuestas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProposals();
    setTitle("");
    setProposalKind("PRESENTADA");
    setNotes("");
    setSelectedFile(null);
    setStatusMsg(null);
  }, [contactId]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (!title.trim()) {
      setErrorMsg("Escribe un título para identificar la propuesta.");
      return;
    }
    if (!selectedFile) {
      setErrorMsg("Selecciona el archivo PDF o imagen de la propuesta.");
      return;
    }

    setUploading(true);
    try {
      const optimized = await optimizeDocumentFile(selectedFile);
      const largeUpload = await uploadOptimizedFileToBlobIfLarge(
        optimized.file,
        "p200-proposals"
      );

      let res: Response;
      if (largeUpload) {
        res = await fetch("/api/proyecto-200/proposals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contactId,
            title: title.trim(),
            proposalKind,
            notes: notes.trim() || null,
            blobUrl: largeUpload.blobUrl,
            fileName: largeUpload.fileName,
            mimeType: largeUpload.mimeType,
            originalSizeBytes: optimized.originalSizeBytes,
            storedSizeBytes: optimized.storedSizeBytes,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append("file", optimized.file);
        fd.append("contactId", contactId);
        fd.append("title", title.trim());
        fd.append("proposalKind", proposalKind);
        if (notes.trim()) fd.append("notes", notes.trim());
        fd.append("originalSizeBytes", String(optimized.originalSizeBytes));
        fd.append("storedSizeBytes", String(optimized.storedSizeBytes));
        res = await fetch("/api/proyecto-200/proposals", {
          method: "POST",
          body: fd,
        });
      }

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo subir la propuesta");
      }

      setProposals((prev) => [data.proposal, ...prev]);
      setTitle("");
      setNotes("");
      setSelectedFile(null);
      setStatusMsg(
        optimized.wasCompressed
          ? `Propuesta guardada y comprimida (-${optimized.savedPercent}%: ${formatFileSize(
              optimized.originalSizeBytes
            )} → ${formatFileSize(optimized.storedSizeBytes)}).`
          : "Propuesta guardada con sello de fecha y hora."
      );
      onProposalAdded?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al guardar la propuesta");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/proyecto-200/proposals?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo eliminar");
      }
      setProposals((prev) => prev.filter((p) => p.id !== id));
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al eliminar propuesta");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleUpload}
        className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
            <FileText className="h-4 w-4 text-indigo-600" />
            Subir Propuesta de {contactName}
          </div>
          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            Compresión automática + Sello fecha/hora
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Nombre / Detalle de la propuesta *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. VPL Retiro 65 - $4,500/mes"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Estatus de propuesta
            </label>
            <select
              value={proposalKind}
              onChange={(e) => setProposalKind(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="PRESENTADA">Presentada al prospecto</option>
              <option value="SOLICITADA">Solicitada por el prospecto</option>
              <option value="AJUSTADA">Ajustada / Nueva versión</option>
              <option value="ACEPTADA">Aceptada para emisión</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Archivo (PDF o imagen) *
            </label>
            <input
              type="file"
              accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-700 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold hover:file:bg-indigo-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Notas de seguimiento (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Comentó revisar prima anual vs UDI..."
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {statusMsg}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={uploading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider transition"
          >
            {uploading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Optimizando y
                Subiendo...
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5" /> Subir Propuesta
              </>
            )}
          </button>
        </div>
      </form>

      {/* Historial cronológico */}
      <div className="space-y-2">
        <div className="text-[11px] font-black uppercase tracking-wider text-slate-500">
          Historial de Propuestas ({proposals.length})
        </div>

        {loading ? (
          <div className="py-6 flex items-center justify-center text-xs text-slate-500 gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando propuestas...
          </div>
        ) : proposals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">
            Aún no has subido propuestas para {contactName}. Sube la primera
            arriba para conservar su historial con fecha y hora.
          </div>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {proposals.map((p) => {
              const kindCfg =
                KIND_LABELS[p.proposalKind] || KIND_LABELS.PRESENTADA;
              const savedPct =
                p.originalSizeBytes &&
                p.storedSizeBytes &&
                p.storedSizeBytes < p.originalSizeBytes
                  ? Math.round(
                      ((p.originalSizeBytes - p.storedSizeBytes) /
                        p.originalSizeBytes) *
                        100
                    )
                  : 0;

              return (
                <div
                  key={p.id}
                  className="rounded-xl bg-white border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${kindCfg.badgeClass}`}
                      >
                        {kindCfg.label}
                      </span>
                      <span className="text-xs font-black text-slate-900 truncate">
                        {p.title}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                        <Clock className="h-3 w-3 text-indigo-500" />
                        Subido: {formatDateTimeEs(p.uploadedAt)}
                      </span>
                      <span className="truncate max-w-[180px]">
                        📎 {p.fileName}
                      </span>
                      {p.storedSizeBytes && (
                        <span>
                          {formatFileSize(p.storedSizeBytes)}
                          {savedPct > 0 && (
                            <span className="ml-1 text-emerald-700 font-bold">
                              (-{savedPct}%)
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    {p.notes && (
                      <div className="text-[11px] text-slate-600 italic">
                        «{p.notes}»
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={p.viewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold transition"
                    >
                      <ExternalLink className="h-3 w-3" /> Ver
                    </a>
                    <a
                      href={p.downloadUrl}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold transition"
                    >
                      <Download className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      disabled={deletingId === p.id}
                      onClick={() => handleDelete(p.id)}
                      className="inline-flex items-center justify-center p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition disabled:opacity-50"
                      title="Eliminar propuesta"
                    >
                      {deletingId === p.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
