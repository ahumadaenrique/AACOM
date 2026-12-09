"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ShieldCheck,
  Upload,
  Loader2,
  ExternalLink,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Building2,
  User,
  Clock,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  formatFileSize,
  optimizeDocumentFile,
  uploadOptimizedFileToBlobIfLarge,
} from "@/lib/documentUploadClient";

interface ComplianceDocItem {
  id: string;
  clientId: string;
  personType: string;
  category: string;
  title: string | null;
  notes: string | null;
  documentDate: string | null;
  fileName: string;
  mimeType: string;
  originalSizeBytes: number | null;
  storedSizeBytes: number | null;
  uploadedAt: string;
  viewUrl: string;
  downloadUrl: string;
}

interface CategoryDef {
  key: string;
  label: string;
  description: string;
  required: boolean;
}

const FISICA_CATEGORIES: CategoryDef[] = [
  {
    key: "ID_OFICIAL",
    label: "Identificación Oficial del Cliente",
    description: "INE / IFE vigente, Pasaporte o Cédula Profesional.",
    required: true,
  },
  {
    key: "COMPROBANTE_DOMICILIO",
    label: "Comprobante de Domicilio",
    description: "Luz, agua, teléfono o estado de cuenta (antigüedad <= 3 meses).",
    required: true,
  },
  {
    key: "CSF",
    label: "Constancia de Situación Fiscal (CSF)",
    description: "PDF actualizado emitido por el SAT.",
    required: true,
  },
  {
    key: "CURP",
    label: "CURP",
    description: "Clave Única de Registro de Población.",
    required: true,
  },
  {
    key: "RFC",
    label: "RFC",
    description: "Cédula de identificación fiscal / RFC.",
    required: true,
  },
  {
    key: "OTRO_492",
    label: "Otros Documentos Art. 492",
    description: "Anexos PLD, entrevistas KYC u otros documentos adicionales.",
    required: false,
  },
];

const MORAL_CATEGORIES: CategoryDef[] = [
  {
    key: "ACTA_CONSTITUTIVA",
    label: "Acta Constitutiva",
    description: "Escritura pública de constitución y datos de inscripción RPC.",
    required: true,
  },
  {
    key: "PODERES",
    label: "Poderes",
    description: "Escritura de poderes y facultades del representante legal.",
    required: true,
  },
  {
    key: "ID_REPRESENTANTE_LEGAL",
    label: "Identificación Oficial del Representante Legal",
    description: "INE / Pasaporte vigente del apoderado legal.",
    required: true,
  },
  {
    key: "CSF",
    label: "Constancia de Situación Fiscal (CSF)",
    description: "CSF de la Persona Moral emitida por el SAT.",
    required: true,
  },
  {
    key: "COMPROBANTE_DOMICILIO",
    label: "Comprobante de Domicilio Fiscal",
    description: "Recibo de servicio del domicilio fiscal de la empresa.",
    required: true,
  },
  {
    key: "RFC",
    label: "RFC",
    description: "Cédula de identificación fiscal de la empresa.",
    required: true,
  },
  {
    key: "OTRO_492",
    label: "Otros Documentos Art. 492",
    description: "Estructura accionaria, cuestionario PLD u otros soportes.",
    required: false,
  },
];

function formatDateTimeEs(val?: string | null): string {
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

export default function ClientArt492Panel({
  clientId,
  clientName,
  initialPersonType,
}: {
  clientId: string;
  clientName: string;
  initialPersonType?: string | null;
}) {
  const [personType, setPersonType] = useState<"FISICA" | "MORAL">(
    initialPersonType === "MORAL" ? "MORAL" : "FISICA"
  );
  const [documents, setDocuments] = useState<ComplianceDocItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingType, setSwitchingType] = useState(false);
  const [uploadingCategory, setUploadingCategory] = useState<string | null>(
    null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notesByCat, setNotesByCat] = useState<Record<string, string>>({});
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  const { toast } = useToast();

  const loadDocuments = async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/cartera/client-art492?clientId=${encodeURIComponent(clientId)}`
      );
      const data = await res.json();
      if (res.ok && data?.success) {
        setPersonType(data.personType === "MORAL" ? "MORAL" : "FISICA");
        setDocuments(data.documents || []);
      }
    } catch (err) {
      console.error("Error loading Art. 492 docs:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocuments();
  }, [clientId]);

  const handleSwitchPersonType = async (nextType: "FISICA" | "MORAL") => {
    if (nextType === personType) return;
    setSwitchingType(true);
    try {
      const res = await fetch("/api/cartera/client-art492", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, personType: nextType }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo cambiar el tipo de persona");
      }
      setPersonType(nextType);
      toast({
        title:
          nextType === "MORAL"
            ? "Expediente configurado para Persona Moral"
            : "Expediente configurado para Persona Física",
      });
    } catch (err: any) {
      toast({
        title: "Error",
        description: err?.message || "Intenta de nuevo",
        variant: "destructive",
      });
    } finally {
      setSwitchingType(false);
    }
  };

  const handleUploadForCategory = async (categoryKey: string, file: File) => {
    setUploadingCategory(categoryKey);
    try {
      const optimized = await optimizeDocumentFile(file);
      const largeUpload = await uploadOptimizedFileToBlobIfLarge(
        optimized.file,
        "art492"
      );
      const customNote = (notesByCat[categoryKey] || "").trim() || null;

      let res: Response;
      if (largeUpload) {
        res = await fetch("/api/cartera/client-art492", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientId,
            personType,
            category: categoryKey,
            notes: customNote,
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
        fd.append("clientId", clientId);
        fd.append("personType", personType);
        fd.append("category", categoryKey);
        if (customNote) fd.append("notes", customNote);
        fd.append("originalSizeBytes", String(optimized.originalSizeBytes));
        fd.append("storedSizeBytes", String(optimized.storedSizeBytes));
        res = await fetch("/api/cartera/client-art492", {
          method: "POST",
          body: fd,
        });
      }

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo subir el documento");
      }

      setDocuments((prev) => [data.document, ...prev]);
      setNotesByCat((prev) => ({ ...prev, [categoryKey]: "" }));
      toast({
        title: "Documento Art. 492 resguardado",
        description: optimized.wasCompressed
          ? `Archivo optimizado (-${optimized.savedPercent}%: ${formatFileSize(
              optimized.originalSizeBytes
            )} → ${formatFileSize(optimized.storedSizeBytes)}).`
          : "Guardado con descarga protegida por sesión y promotoría.",
      });
    } catch (err: any) {
      toast({
        title: "Error al subir documento",
        description: err?.message || "Intenta nuevamente",
        variant: "destructive",
      });
    } finally {
      setUploadingCategory(null);
      if (fileInputsRef.current[categoryKey]) {
        fileInputsRef.current[categoryKey]!.value = "";
      }
    }
  };

  const handleDelete = async (docId: string) => {
    setDeletingId(docId);
    try {
      const res = await fetch(
        `/api/cartera/client-art492?id=${encodeURIComponent(docId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "No se pudo eliminar");
      }
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      toast({ title: "Documento eliminado del expediente" });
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

  const categories =
    personType === "MORAL" ? MORAL_CATEGORIES : FISICA_CATEGORIES;

  const requiredCats = categories.filter((c) => c.required);
  const completedRequiredCount = useMemo(
    () =>
      requiredCats.filter((c) =>
        documents.some((d) => d.category === c.key)
      ).length,
    [requiredCats, documents]
  );

  return (
    <Card className="border-indigo-500/20 shadow-xs">
      <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b bg-slate-50/60 dark:bg-slate-900/30">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              Documentos del Artículo 492
            </CardTitle>
            <Badge
              variant="outline"
              className={
                completedRequiredCount === requiredCats.length
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }
            >
              {completedRequiredCount}/{requiredCats.length} obligatorios cargados
            </Badge>
          </div>
          <CardDescription>
            Repositorio seguro de identificación para {clientName} (PDFs e
            imágenes comprimidos automáticamente con acceso protegido por
            promotoría).
          </CardDescription>
        </div>

        <div className="inline-flex rounded-xl border bg-background p-1 gap-1 shrink-0">
          <button
            type="button"
            disabled={switchingType}
            onClick={() => handleSwitchPersonType("FISICA")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              personType === "FISICA"
                ? "bg-indigo-600 text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <User className="h-3.5 w-3.5" /> Persona Física
          </button>
          <button
            type="button"
            disabled={switchingType}
            onClick={() => handleSwitchPersonType("MORAL")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              personType === "MORAL"
                ? "bg-indigo-600 text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" /> Persona Moral
          </button>
        </div>
      </CardHeader>

      <CardContent className="p-4 md:p-6">
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando repositorio
            Art. 492...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {categories.map((cat) => {
              const catDocs = documents.filter((d) => d.category === cat.key);
              const hasDocs = catDocs.length > 0;
              const isUploadingHere = uploadingCategory === cat.key;

              return (
                <div
                  key={cat.key}
                  className={`rounded-2xl border p-4 space-y-3 transition ${
                    hasDocs
                      ? "border-emerald-500/30 bg-emerald-50/20 dark:bg-emerald-950/10"
                      : "border-border bg-card"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {hasDocs ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
                        )}
                        <h4 className="text-sm font-semibold">{cat.label}</h4>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {cat.description}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[10px] shrink-0 ${
                        hasDocs
                          ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                          : cat.required
                          ? "bg-amber-100 text-amber-800 border-amber-200"
                          : "bg-slate-100 text-slate-700 border-slate-200"
                      }`}
                    >
                      {hasDocs
                        ? `${catDocs.length} archivo(s)`
                        : cat.required
                        ? "Pendiente"
                        : "Opcional"}
                    </Badge>
                  </div>

                  {/* Archivos cargados en esta categoría */}
                  {catDocs.length > 0 && (
                    <div className="space-y-1.5">
                      {catDocs.map((doc) => (
                        <div
                          key={doc.id}
                          className="rounded-xl border bg-background px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">
                              {doc.fileName}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {formatDateTimeEs(doc.uploadedAt)}
                              </span>
                              {doc.storedSizeBytes && (
                                <span>{formatFileSize(doc.storedSizeBytes)}</span>
                              )}
                            </div>
                            {doc.notes && (
                              <div className="text-[11px] text-muted-foreground italic truncate">
                                {doc.notes}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <a
                              href={doc.viewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                            >
                              <ExternalLink className="h-3 w-3" /> Ver
                            </a>
                            <a
                              href={doc.downloadUrl}
                              className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 transition"
                              title="Descargar documento"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                            <button
                              type="button"
                              disabled={deletingId === doc.id}
                              onClick={() => handleDelete(doc.id)}
                              className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 transition disabled:opacity-50"
                              title="Eliminar"
                            >
                              {deletingId === doc.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Carga rápida por categoría */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={notesByCat[cat.key] || ""}
                      onChange={(e) =>
                        setNotesByCat((prev) => ({
                          ...prev,
                          [cat.key]: e.target.value,
                        }))
                      }
                      placeholder="Nota opcional (ej. vigencia, folio)..."
                      className="flex-1 min-w-0 rounded-lg border bg-background px-2.5 py-1.5 text-xs"
                    />
                    <input
                      ref={(el) => {
                        fileInputsRef.current[cat.key] = el;
                      }}
                      type="file"
                      accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadForCategory(cat.key, f);
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant={hasDocs ? "outline" : "default"}
                      disabled={isUploadingHere}
                      onClick={() => fileInputsRef.current[cat.key]?.click()}
                      className="shrink-0 text-xs"
                    >
                      {isUploadingHere ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                          Subiendo...
                        </>
                      ) : (
                        <>
                          <Upload className="h-3.5 w-3.5 mr-1" />
                          {hasDocs ? "Agregar otro" : "Subir archivo"}
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
