"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  FileStack,
  Upload,
  Loader2,
  ExternalLink,
  Download,
  Trash2,
  Sparkles,
  Calendar,
  Clock,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import {
  formatFileSize,
  optimizeDocumentFile,
  uploadOptimizedFileToBlobIfLarge,
} from "@/lib/documentUploadClient";

interface PolicyMovementItem {
  id: string;
  policyId: string;
  movementType: string;
  title: string;
  notes: string | null;
  documentDate: string | null;
  documentDateSource: string | null;
  fileName: string;
  originalSizeBytes: number | null;
  storedSizeBytes: number | null;
  uploadedAt: string;
  viewUrl: string;
  downloadUrl: string;
}

const MOVEMENT_TYPE_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  ENDOSO: {
    label: "Endoso",
    badgeClass: "bg-indigo-100 text-indigo-900 border-indigo-200",
  },
  PAGO_MENSUAL: {
    label: "Pago Mensual / Recibo",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-200",
  },
  MODIFICACION: {
    label: "Modificación",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-200",
  },
  REHABILITACION: {
    label: "Rehabilitación",
    badgeClass: "bg-sky-100 text-sky-900 border-sky-200",
  },
  CAMBIO_BENEFICIARIO: {
    label: "Cambio de Beneficiario",
    badgeClass: "bg-violet-100 text-violet-900 border-violet-200",
  },
  OTRO: {
    label: "Otro Movimiento",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-200",
  },
};

function formatDateTimeLocal(val?: string | null): string {
  if (!val) return "—";
  const d = new Date(val);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function formatDocumentDateUtc(val?: string | null): string {
  if (!val) return "Sin fecha detectada";
  const d = new Date(val);
  if (isNaN(d.getTime())) return "Sin fecha";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export default function PolicyMovementsDialog({ policy }: { policy: any }) {
  const [open, setOpen] = useState(false);
  const [movements, setMovements] = useState<PolicyMovementItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [detectingDate, setDetectingDate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [optimizedInfo, setOptimizedInfo] = useState<{
    file: File;
    originalSizeBytes: number;
    storedSizeBytes: number;
    wasCompressed: boolean;
    savedPercent: number;
  } | null>(null);

  const [movementType, setMovementType] = useState("ENDOSO");
  const [title, setTitle] = useState("");
  const [documentDate, setDocumentDate] = useState("");
  const [documentDateSource, setDocumentDateSource] = useState<string | null>(
    null
  );
  const [notes, setNotes] = useState("");

  const router = useRouter();
  const { toast } = useToast();

  const initialCount = policy?._count?.movements ?? 0;

  const loadMovements = async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/cartera/policy-movements?policyId=${encodeURIComponent(
          policy.id
        )}`
      );
      const data = await res.json();
      if (res.ok && data?.success) {
        setMovements(data.movements || []);
      }
    } catch (err) {
      console.error("Error loading movements:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadMovements();
    }
  }, [open, policy.id]);

  const handleFileChange = async (file: File | null) => {
    setSelectedFile(file);
    setOptimizedInfo(null);
    setDocumentDateSource(null);
    if (!file) return;

    try {
      const opt = await optimizeDocumentFile(file);
      setOptimizedInfo(opt);

      if (!title.trim()) {
        const cleanBase = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");
        setTitle(cleanBase.slice(0, 60));
      }

      if (
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
      ) {
        setDetectingDate(true);
        try {
          const fd = new FormData();
          fd.append("file", opt.file.slice(0, 3.2 * 1024 * 1024, "application/pdf"));
          const res = await fetch("/api/cartera/policy-movements/detect-date", {
            method: "POST",
            body: fd,
          });
          const aiData = await res.json().catch(() => null);
          if (aiData?.documentDate) {
            setDocumentDate(aiData.documentDate);
            setDocumentDateSource(aiData.source || "AI");
          }
          if (aiData?.movementType && MOVEMENT_TYPE_META[aiData.movementType]) {
            setMovementType(aiData.movementType);
          }
          if (aiData?.suggestedTitle) {
            setTitle(aiData.suggestedTitle);
          }
        } finally {
          setDetectingDate(false);
        }
      }
    } catch (err: any) {
      toast({
        title: "Archivo no válido",
        description: err?.message || "Verifica el archivo seleccionado",
        variant: "destructive",
      });
      setSelectedFile(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !optimizedInfo) {
      toast({
        title: "Falta el PDF",
        description: "Selecciona el documento PDF de confirmación de la aseguradora.",
        variant: "destructive",
      });
      return;
    }
    if (!title.trim()) {
      toast({
        title: "Falta el título",
        description: "Indica un nombre breve del movimiento (ej. Endoso cambio forma de pago).",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const largeUpload = await uploadOptimizedFileToBlobIfLarge(
        optimizedInfo.file,
        "policy-movements"
      );

      let res: Response;
      if (largeUpload) {
        res = await fetch("/api/cartera/policy-movements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            policyId: policy.id,
            movementType,
            title: title.trim(),
            notes: notes.trim() || null,
            documentDate: documentDate || null,
            documentDateSource: documentDate ? documentDateSource || "MANUAL" : null,
            blobUrl: largeUpload.blobUrl,
            fileName: largeUpload.fileName,
            mimeType: largeUpload.mimeType,
            originalSizeBytes: optimizedInfo.originalSizeBytes,
            storedSizeBytes: optimizedInfo.storedSizeBytes,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append("file", optimizedInfo.file);
        fd.append("policyId", policy.id);
        fd.append("movementType", movementType);
        fd.append("title", title.trim());
        if (notes.trim()) fd.append("notes", notes.trim());
        if (documentDate) {
          fd.append("documentDate", documentDate);
          fd.append("documentDateSource", documentDateSource || "MANUAL");
        }
        fd.append("originalSizeBytes", String(optimizedInfo.originalSizeBytes));
        fd.append("storedSizeBytes", String(optimizedInfo.storedSizeBytes));
        res = await fetch("/api/cartera/policy-movements", {
          method: "POST",
          body: fd,
        });
      }

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo guardar el movimiento");
      }

      setMovements((prev) => [data.movement, ...prev]);
      setSelectedFile(null);
      setOptimizedInfo(null);
      setTitle("");
      setDocumentDate("");
      setDocumentDateSource(null);
      setNotes("");

      toast({
        title: "Movimiento registrado",
        description: optimizedInfo.wasCompressed
          ? `Guardado con compresión (-${optimizedInfo.savedPercent}%).`
          : "Guardado con sello de fecha de carga.",
      });
      router.refresh();
    } catch (err: any) {
      toast({
        title: "Error al guardar",
        description: err?.message || "Intenta de nuevo",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(
        `/api/cartera/policy-movements?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo eliminar");
      }
      setMovements((prev) => prev.filter((m) => m.id !== id));
      toast({ title: "Movimiento eliminado" });
      router.refresh();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err?.message || "No se pudo eliminar",
        variant: "destructive",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const displayCount = open ? movements.length : initialCount;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-8 w-8 text-indigo-600 hover:text-indigo-700"
          title="Movimientos intervigencia (Endosos, pagos mensuales, modificaciones)"
        >
          <FileStack className="w-4 h-4" />
          {displayCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-indigo-600 text-white text-[9px] font-bold flex items-center justify-center">
              {displayCount}
            </span>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileStack className="w-5 h-5 text-indigo-600" />
            Movimientos Intervigencia — Póliza {policy?.policyNumber}
          </DialogTitle>
          <DialogDescription>
            Resguarda endosos, confirmaciones de pago mensual, modificaciones u
            otros PDFs emitidos durante la vigencia. Se conserva la carátula
            principal intacta y se registra la fecha de carga y la fecha del PDF.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="rounded-xl border bg-slate-50/70 dark:bg-slate-900/40 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Subir nuevo movimiento PDF
            </span>
            {optimizedInfo?.wasCompressed && (
              <Badge
                variant="outline"
                className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200"
              >
                Optimizado -{optimizedInfo.savedPercent}% (
                {formatFileSize(optimizedInfo.originalSizeBytes)} →{" "}
                {formatFileSize(optimizedInfo.storedSizeBytes)})
              </Badge>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              PDF de confirmación de la aseguradora *
            </label>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:font-semibold hover:file:bg-indigo-700"
            />
            {detectingDate && (
              <div className="mt-1.5 text-[11px] text-indigo-700 font-semibold flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analizando fecha y tipo del documento con IA ligera...
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Tipo de movimiento
              </label>
              <select
                value={movementType}
                onChange={(e) => setMovementType(e.target.value)}
                className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ENDOSO">Endoso</option>
                <option value="PAGO_MENSUAL">Pago Mensual / Comprobante</option>
                <option value="MODIFICACION">Modificación</option>
                <option value="REHABILITACION">Rehabilitación</option>
                <option value="CAMBIO_BENEFICIARIO">
                  Cambio de Beneficiario
                </option>
                <option value="OTRO">Otro Movimiento</option>
              </select>
            </div>

            <div>
              <label className="flex items-center justify-between text-xs font-semibold mb-1">
                <span>Fecha del documento PDF (opcional)</span>
                {documentDateSource === "AI" && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-indigo-700 font-bold">
                    <Sparkles className="h-3 w-3" /> Detectada IA
                  </span>
                )}
                {documentDateSource === "PDF_TEXT" && (
                  <span className="text-[10px] text-emerald-700 font-bold">
                    Detectada PDF
                  </span>
                )}
              </label>
              <input
                type="date"
                value={documentDate}
                onChange={(e) => {
                  setDocumentDate(e.target.value);
                  setDocumentDateSource("MANUAL");
                }}
                className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Título / Descripción breve *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Endoso cambio domiciliación bancaria"
                className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Notas adicionales (opcional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej. Folio de atención 98412"
                className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={submitting || detectingDate}>
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5 mr-1.5" />
                  Guardar Movimiento
                </>
              )}
            </Button>
          </div>
        </form>

        <div className="space-y-2 pt-1">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Historial de Movimientos ({movements.length})
          </div>

          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Cargando
              movimientos...
            </div>
          ) : movements.length === 0 ? (
            <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
              No hay movimientos intervigencia registrados todavía en esta
              póliza.
            </div>
          ) : (
            <div className="space-y-2">
              {movements.map((m) => {
                const meta =
                  MOVEMENT_TYPE_META[m.movementType] || MOVEMENT_TYPE_META.OTRO;
                return (
                  <div
                    key={m.id}
                    className="rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-background"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </Badge>
                        <span className="text-sm font-semibold truncate">
                          {m.title}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-medium text-foreground">
                          <Clock className="h-3 w-3 text-indigo-600" />
                          Subido: {formatDateTimeLocal(m.uploadedAt)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-emerald-600" />
                          Fecha PDF: {formatDocumentDateUtc(m.documentDate)}
                          {m.documentDateSource === "AI" && (
                            <span className="text-[10px] text-indigo-600 font-semibold">
                              (IA)
                            </span>
                          )}
                        </span>
                        {m.storedSizeBytes && (
                          <span>{formatFileSize(m.storedSizeBytes)}</span>
                        )}
                      </div>

                      {m.notes && (
                        <div className="text-xs text-muted-foreground italic">
                          {m.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={m.viewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold transition"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Ver
                      </a>
                      <a
                        href={m.downloadUrl}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition"
                        title="Descargar PDF"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        disabled={deletingId === m.id}
                        onClick={() => handleDelete(m.id)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition disabled:opacity-50"
                        title="Eliminar movimiento"
                      >
                        {deletingId === m.id ? (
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
      </DialogContent>
    </Dialog>
  );
}
