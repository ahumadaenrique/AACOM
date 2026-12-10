"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import * as XLSX from "xlsx";
import confetti from "canvas-confetti";
import {
  Phone,
  MessageCircle,
  Calendar,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Upload,
  Download,
  Plus,
  Search,
  Filter,
  Sparkles,
  UserCheck,
  Users,
  UserX,
  TrendingUp,
  Clock,
  ShieldAlert,
  ArrowRight,
  ChevronRight,
  BarChart3,
  FileSpreadsheet,
  PhoneForwarded,
  PhoneOff,
  Award,
  Target,
  DollarSign,
  Briefcase,
  RefreshCw,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Trash2,
  Edit3,
  History,
  Crown,
  Check,
  Info,
  HelpCircle,
  Lock,
  Flame,
  Zap,
  Bell,
  FileText,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Loader2,
} from "lucide-react";
import {
  getProject200DashboardData,
  getProject200CrmContactsPage,
  getAdminProject200ContactsPage,
  getProject200ContactLogs,
  bulkImportProject200Contacts,
  createProject200Contact,
  updateProject200Contact,
  recordGuidedProspectingAction,
  addProject200ContactLogAndSchedule,
  deleteProject200Contact,
  getAdminProject200Analytics,
  toggleProject200AgentTracking,
} from "./actions";
import { sendSurveyReferralToProject200 } from "@/app/actions/satisfactionSurveys";
import ProspectProposalsPanel from "./ProspectProposalsPanel";

interface Proyecto200ClientProps {
  currentUser: {
    id: string;
    name: string;
    email: string;
    role: string;
    agencyId: string;
    agencyName: string;
  };
  initialData: any;
  initialAdminData: any;
  initialTab?: string;
}

const OBJECTION_GUIDES = [
  {
    id: "whatsapp",
    label: "📲 «Mándamelo por WhatsApp / Correo»",
    response:
      "«Te entiendo perfecto, justamente por respeto a tu tiempo no envío folletos genéricos porque las prioridades de una persona soltera no son iguales a las de alguien casado o con hijos. Mi trabajo es hacerte un diagnóstico financiero sin costo en 20 minutos para ver qué sí te funciona a ti. ¿Te queda mejor mañana martes a las 5:00 PM o el jueves a las 10:00 AM?»",
  },
  {
    id: "seguros",
    label: "🛡️ «¿Qué es? ¿Son seguros?»",
    response:
      "«Una parte de nuestro portafolio puede incluir blindaje patrimonial, pero no forzosamente. Manejamos una gama amplia de estrategias de optimización financiera, ahorro e inversión, y para saber si alguna te hace sentido primero hacemos una radiografía rápida de tus metas sin costo. ¿Prefieres que platiquemos el miércoles por la mañana o el jueves por la tarde?»",
  },
  {
    id: "tiempo",
    label: "⏳ «Ahorita no tengo tiempo / Estoy ocupado»",
    response:
      "«Precisamente porque sé que tienes la agenda a tope te llamo solo para agendar una sesión ejecutiva de 20 minutos por Zoom en un horario que no interfiera con tu trabajo. Somos como médicos de las finanzas: hacemos un chequeo rápido y tú decides. ¿Te acomoda más el martes a las 7:00 PM o el sábado a las 10:00 AM?»",
  },
  {
    id: "gastado",
    label: "💸 «Por el momento ando muy gastado»",
    response:
      "«Con mayor razón vale la pena que nos sentemos. La asesoría es 100% gratuita y sin ningún compromiso de contratar algo hoy; al contrario, te ayuda a poner orden en tu flujo financiero y detectar fugas de dinero para que tengas mayor liquidez. ¿Nos vemos este miércoles a las 6:00 PM o el viernes a las 11:00 AM?»",
  },
  {
    id: "diciembre",
    label: "🎄 «Ahorita no, búscame en Diciembre / Más adelante»",
    response:
      "«¡Excelente que ya tengas en mente revisar tus finanzas en esa fecha! Si quieres, podemos hacer hoy el diagnóstico gratuito de 15 minutos para que llegues a ese mes con el plan claro, o bien dime qué día exacto te marco para dejar agendado tu recordatorio prioritario desde ahorita.»",
  },
];

function toLocalDateInputValue(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function toLocalTimeInputValue(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${min}`;
}

function buildLocalScheduledIso(
  dateStr?: string,
  timeStr?: string
): string | undefined {
  if (!dateStr) return undefined;
  const parsed = new Date(`${dateStr}T${timeStr || "10:00"}:00`);
  return isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function computePresetDateString(
  preset: "1W" | "15D" | "NEXT_MONTH" | "DEC"
): string {
  const now = new Date();
  if (preset === "1W") {
    const d = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    return toLocalDateInputValue(d);
  }
  if (preset === "15D") {
    const d = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);
    return toLocalDateInputValue(d);
  }
  if (preset === "NEXT_MONTH") {
    const d = new Date(now.getFullYear(), now.getMonth() + 1, 2, 12, 0, 0);
    return toLocalDateInputValue(d);
  }
  // DEC: 2 de diciembre del año en curso (o del siguiente si ya estamos en diciembre avanzado)
  const targetYear =
    now.getMonth() === 11 && now.getDate() >= 15
      ? now.getFullYear() + 1
      : now.getFullYear();
  const decDate = new Date(targetYear, 11, 2, 12, 0, 0);
  return toLocalDateInputValue(decDate);
}

const COMMON_DISQUALIFICATION_REASONS = [
  "Número telefónico inexistente o fuera de servicio definitivemente",
  "Sin capacidad de ahorro ni ingresos comprobables actualmente",
  "Solicitó explícitamente no volver a ser contactado",
  "Ya cuenta con asesor patrimonial directo en la misma firma",
  "Fallecimiento o condición médica que impide contratación",
  "Reside permanentemente fuera del país sin vínculos fiscales en México",
];

function formatCurrencyMXN(value: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function formatDateTime(dateInput?: string | Date | null) {
  if (!dateInput) return "Sin registro";
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return "Sin registro";
  return d.toLocaleString("es-MX", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildGoogleCalendarUrl(contact: any, agentName: string) {
  const rawDate = contact.scheduledMeetingAt || contact.nextActionAt;
  const start = rawDate ? new Date(rawDate) : new Date();
  if (isNaN(start.getTime())) return "#";
  const end = new Date(start.getTime() + 45 * 60 * 1000);
  const fmt = (d: Date) =>
    d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const title = encodeURIComponent(
    `Cita Diagnóstico Financiero — ${contact.fullName}`
  );
  const details = encodeURIComponent(
    `Prospecto Proyecto 200: ${contact.fullName}\nTeléfono: ${contact.phone}\nRelación: ${contact.relationship || ""}\nNotas: ${contact.notes || "Sin notas"}\nAsesor: ${agentName}`
  );
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${fmt(start)}/${fmt(end)}&details=${details}`;
}

function FastPaginationFooter({
  page,
  totalPages,
  totalCount,
  pageSize,
  loading = false,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  pageSize: number;
  loading?: boolean;
  onPageChange: (nextPage: number) => void;
}) {
  const startIdx = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = Math.min(totalCount, page * pageSize);

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const items: Array<number | "..."> = [1];
    const start = Math.max(2, page - 1);
    const end = Math.min(totalPages - 1, page + 1);
    if (start > 2) items.push("...");
    for (let p = start; p <= end; p++) items.push(p);
    if (end < totalPages - 1) items.push("...");
    items.push(totalPages);
    return items;
  }, [page, totalPages]);

  return (
    <div className="px-4 py-3 bg-slate-50/90 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 shrink-0" />}
        <span>
          Mostrando{" "}
          <strong className="text-slate-900">
            {startIdx}–{endIdx}
          </strong>{" "}
          de <strong className="text-slate-900">{totalCount}</strong> contactos{" "}
          <span className="text-slate-400">({pageSize} por página)</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(1)}
          disabled={loading || page <= 1}
          className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center justify-center transition"
          title="Primera página"
        >
          <ChevronsLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={loading || page <= 1}
          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1 text-xs font-bold transition"
          title="Página anterior"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Anterior</span>
        </button>

        <div className="flex items-center gap-1">
          {pageNumbers.map((item, idx) =>
            item === "..." ? (
              <span key={`ellipsis-${idx}`} className="px-1.5 text-xs font-bold text-slate-400 select-none">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={loading}
                onClick={() => onPageChange(item)}
                className={`h-8 min-w-[32px] px-2 rounded-lg text-xs font-black transition ${
                  item === page
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                }`}
              >
                {item}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={loading || page >= totalPages}
          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1 text-xs font-bold transition"
          title="Página siguiente"
        >
          <span className="hidden sm:inline">Siguiente</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onPageChange(totalPages)}
          disabled={loading || page >= totalPages}
          className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center justify-center transition"
          title="Última página"
        >
          <ChevronsRight className="h-3.5 w-3.5" />
        </button>

        {totalPages > 1 && (
          <select
            aria-label="Saltar a página"
            value={page}
            disabled={loading}
            onChange={(e) => onPageChange(Number(e.target.value))}
            className="h-8 ml-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <option key={p} value={p}>
                Pág. {p} / {totalPages}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

export default function Proyecto200Client({
  currentUser,
  initialData,
  initialAdminData,
  initialTab,
}: Proyecto200ClientProps) {
  const isAdmin =
    currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN";

  const [activeTab, setActiveTab] = useState<
    "piloto" | "agenda" | "crm" | "importador" | "estadisticas" | "admin"
  >(() => {
    if (initialTab === "admin" && isAdmin) return "admin";
    if (
      initialTab === "agenda" ||
      initialTab === "crm" ||
      initialTab === "importador" ||
      initialTab === "estadisticas"
    ) {
      return initialTab;
    }
    const total = initialData?.stats?.totalContacts || 0;
    return total > 0 ? "piloto" : "importador";
  });

  const [contacts, setContacts] = useState<any[]>(
    initialData?.contacts || []
  );
  const [unimportedReferrals, setUnimportedReferrals] = useState<any[]>(
    initialData?.unimportedReferrals || []
  );
  const [recentLogs, setRecentLogs] = useState<any[]>(
    initialData?.recentLogs || []
  );
  const [stats, setStats] = useState<any>(
    initialData?.stats || {
      totalContacts: 0,
      goalThreshold: 200,
      missingFor200: 200,
      hasReached200: false,
      progressPercentage: 0,
      prospectosCount: 0,
      referidoresCount: 0,
      descalificadosCount: 0,
      porContactarCount: 0,
      enSeguimientoCount: 0,
      citasAgendadasCount: 0,
      totalAttempts: 0,
      estimatedMarketValue: 0,
      estimatedMonthlySavingsPotential: 0,
    }
  );

  const [adminData, setAdminData] = useState<any>(initialAdminData);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Estado Piloto Automático Secuencial
  const [selectedQueueContactId, setSelectedQueueContactId] = useState<
    string | null
  >(null);
  const [activeObjectionId, setActiveObjectionId] = useState<string>("whatsapp");
  const [callSeconds, setCallSeconds] = useState<number>(0);
  const [actionNotes, setActionNotes] = useState<string>("");
  const [pilotoActionModal, setPilotoActionModal] = useState<
    null | "CITA" | "RECORDATORIO" | "NO_CONTESTO" | "DESCALIFICAR"
  >(null);
  const [scheduledDate, setScheduledDate] = useState<string>(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return toLocalDateInputValue(tomorrow);
  });
  const [scheduledTime, setScheduledTime] = useState<string>("17:00");
  const [appointmentNotesInput, setAppointmentNotesInput] = useState<string>("");
  const [reminderDate, setReminderDate] = useState<string>(() =>
    computePresetDateString("15D")
  );
  const [reminderTime, setReminderTime] = useState<string>("10:00");
  const [reminderReasonInput, setReminderReasonInput] = useState<string>("");
  const [disqReasonInput, setDisqReasonInput] = useState<string>("");
  const [disqPreset, setDisqPreset] = useState<string>("");
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  // Estado Vista Agenda de Citas y Recordatorios (Agente)
  const [agendaFilterType, setAgendaFilterType] = useState<
    "ALL" | "CITA_AGENDADA" | "RECORDATORIO_PROGRAMADO"
  >("ALL");
  const [agendaTimeframe, setAgendaTimeframe] = useState<
    "ALL" | "TODAY" | "WEEK" | "UPCOMING"
  >("ALL");

  // Estado Filtros & Paginación 50-en-50 CRM
  const CRM_PAGE_SIZE = 50;
  const crmTableTopRef = useRef<HTMLDivElement | null>(null);
  const crmReqIdRef = useRef(0);
  const crmPageRef = useRef(1);
  const crmMountedRef = useRef(false);
  const prevCrmFilterKeyRef = useRef("ALL|ALL|ALL|");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>("");
  const [filterClassification, setFilterClassification] =
    useState<string>("ALL");
  const [filterProbability, setFilterProbability] = useState<string>("ALL");
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [crmPage, setCrmPage] = useState<number>(1);
  const [crmPageContacts, setCrmPageContacts] = useState<any[]>(() =>
    (initialData?.contacts || []).slice(0, 50)
  );
  const [crmTotalCount, setCrmTotalCount] = useState<number>(
    () => (initialData?.contacts || []).length
  );
  const [crmTotalPages, setCrmTotalPages] = useState<number>(() =>
    Math.max(1, Math.ceil(((initialData?.contacts || []).length || 0) / 50))
  );
  const [loadingCrmPage, setLoadingCrmPage] = useState<boolean>(false);

  // Modal Nuevo / Editar Contacto o Importar Referido de Encuesta
  const [contactModalOpen, setContactModalOpen] = useState<boolean>(false);
  const [editingContact, setEditingContact] = useState<any | null>(null);
  const [formFullName, setFormFullName] = useState<string>("");
  const [formPhone, setFormPhone] = useState<string>("");
  const [formRelationship, setFormRelationship] = useState<string>("");
  const [formSalary, setFormSalary] = useState<string>("");
  const [formProbability, setFormProbability] = useState<string>("ALTA");
  const [formClassification, setFormClassification] =
    useState<string>("PROSPECTO");
  const [formDisqReason, setFormDisqReason] = useState<string>("");
  const [formNotes, setFormNotes] = useState<string>("");
  const [formSource, setFormSource] = useState<string>("MANUAL");
  const [formSurveyReferralId, setFormSurveyReferralId] = useState<
    string | undefined
  >(undefined);
  const [savingContact, setSavingContact] = useState<boolean>(false);
  const [quickSendingRefId, setQuickSendingRefId] = useState<string | null>(null);

  // Modal de Descalificación Obligatoria desde la tabla CRM
  const [crmDisqualifyContact, setCrmDisqualifyContact] = useState<any | null>(
    null
  );
  const [crmDisqReason, setCrmDisqReason] = useState<string>("");
  const [crmDisqPreset, setCrmDisqPreset] = useState<string>("");

  // Modal Expediente 360° y Bitácora Interactiva de Contacto
  const [historyContact, setHistoryContact] = useState<any | null>(null);
  const [drawerMode, setDrawerMode] = useState<
    "NOTA" | "RECORDATORIO" | "CITA" | "PROPUESTAS"
  >("NOTA");
  const [drawerNoteInput, setDrawerNoteInput] = useState<string>("");
  const [drawerScheduledDate, setDrawerScheduledDate] = useState<string>(() =>
    computePresetDateString("15D")
  );
  const [drawerScheduledTime, setDrawerScheduledTime] =
    useState<string>("10:00");
  const [savingDrawerAction, setSavingDrawerAction] = useState<boolean>(false);

  // Estado Importador Excel / CSV
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [applySmartDefaults, setApplySmartDefaults] = useState<boolean>(true);
  const [importReport, setImportReport] = useState<any | null>(null);
  const [editableExcludedRows, setEditableExcludedRows] = useState<any[]>([]);
  const [isRetryingExcluded, setIsRetryingExcluded] = useState<boolean>(false);

  // Estado Admin Drill-Down
  const [adminSelectedAgentId, setAdminSelectedAgentId] =
    useState<string>("ALL");
  const [adminSupervisorFilter, setAdminSupervisorFilter] =
    useState<string>("ALL");
  const [adminAgendaTimeframe, setAdminAgendaTimeframe] = useState<
    "ALL" | "TODAY" | "WEEK" | "UPCOMING"
  >("ALL");
  const adminContactsTableTopRef = useRef<HTMLDivElement | null>(null);
  const adminContactsReqIdRef = useRef(0);
  const adminContactsPageRef = useRef(1);
  const adminContactsMountedRef = useRef(false);
  const prevAdminFilterKeyRef = useRef("ALL|ALL|ALL|ALL|");
  const [adminSearch, setAdminSearch] = useState<string>("");
  const [debouncedAdminSearch, setDebouncedAdminSearch] = useState<string>("");
  const [adminFilterClass, setAdminFilterClass] = useState<string>("ALL");
  const [adminFilterStatus, setAdminFilterStatus] = useState<string>("ALL");
  const [adminContactsPage, setAdminContactsPage] = useState<number>(1);
  const [adminPageContacts, setAdminPageContacts] = useState<any[]>(() =>
    (initialAdminData?.allContacts || []).slice(0, 50)
  );
  const [adminContactsTotalCount, setAdminContactsTotalCount] = useState<number>(
    () => (initialAdminData?.allContacts || []).length
  );
  const [adminContactsTotalPages, setAdminContactsTotalPages] = useState<number>(() =>
    Math.max(1, Math.ceil(((initialAdminData?.allContacts || []).length || 0) / 50))
  );
  const [loadingAdminContactsPage, setLoadingAdminContactsPage] = useState<boolean>(false);
  const [adminSubView, setAdminSubView] = useState<
    "agentes" | "agenda" | "contactos" | "bitacora"
  >("agentes");
  const [hiddenAgentIds, setHiddenAgentIds] = useState<string[]>(
    initialAdminData?.hiddenAgentIds || []
  );
  const [showAgentVisibilityDrawer, setShowAgentVisibilityDrawer] =
    useState<boolean>(false);
  const [togglingAgentId, setTogglingAgentId] = useState<string | null>(null);

  // Estado Anti-WhatsApp en Piloto Automático: rastrea si el agente ya intentó llamar por teléfono al contacto actual
  const [dialedContactIds, setDialedContactIds] = useState<
    Record<string, boolean>
  >({});

  const showToast = (
    type: "success" | "error" | "info",
    message: string
  ) => {
    setFeedbackToast({ type, message });
    setTimeout(() => {
      setFeedbackToast((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  };

  const fetchCrmPage = async (targetPage: number, opts?: { silent?: boolean }) => {
    const reqId = ++crmReqIdRef.current;
    if (!opts?.silent) setLoadingCrmPage(true);
    try {
      const res = await getProject200CrmContactsPage({
        page: targetPage,
        pageSize: CRM_PAGE_SIZE,
        search: debouncedSearchQuery,
        classification: filterClassification,
        closingProbability: filterProbability,
        status: filterStatus,
      });
      if (reqId !== crmReqIdRef.current) return;
      if (res?.success) {
        setCrmPageContacts(res.contacts || []);
        setCrmTotalCount(res.totalCount ?? 0);
        setCrmTotalPages(res.totalPages ?? 1);
        if (res.page && res.page !== crmPageRef.current) {
          crmPageRef.current = res.page;
          setCrmPage(res.page);
        }
      }
    } catch (err) {
      console.error("Error fetching CRM page:", err);
    } finally {
      if (reqId === crmReqIdRef.current && !opts?.silent) {
        setLoadingCrmPage(false);
      }
    }
  };

  const fetchAdminContactsPage = async (targetPage: number, opts?: { silent?: boolean }) => {
    if (!isAdmin) return;
    const reqId = ++adminContactsReqIdRef.current;
    if (!opts?.silent) setLoadingAdminContactsPage(true);
    try {
      const res = await getAdminProject200ContactsPage({
        page: targetPage,
        pageSize: CRM_PAGE_SIZE,
        agentId: adminSelectedAgentId,
        supervisorId: adminSupervisorFilter,
        classification: adminFilterClass,
        status: adminFilterStatus,
        search: debouncedAdminSearch,
      });
      if (reqId !== adminContactsReqIdRef.current) return;
      if (res?.success) {
        setAdminPageContacts(res.contacts || []);
        setAdminContactsTotalCount(res.totalCount ?? 0);
        setAdminContactsTotalPages(res.totalPages ?? 1);
        if (res.page && res.page !== adminContactsPageRef.current) {
          adminContactsPageRef.current = res.page;
          setAdminContactsPage(res.page);
        }
      }
    } catch (err) {
      console.error("Error fetching admin contacts page:", err);
    } finally {
      if (reqId === adminContactsReqIdRef.current && !opts?.silent) {
        setLoadingAdminContactsPage(false);
      }
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedAdminSearch(adminSearch);
    }, 250);
    return () => clearTimeout(timer);
  }, [adminSearch]);

  useEffect(() => {
    crmPageRef.current = crmPage;
  }, [crmPage]);

  useEffect(() => {
    adminContactsPageRef.current = adminContactsPage;
  }, [adminContactsPage]);

  useEffect(() => {
    const filterKey = `${filterClassification}|${filterProbability}|${filterStatus}|${debouncedSearchQuery}`;
    const filtersChanged = prevCrmFilterKeyRef.current !== filterKey;
    prevCrmFilterKeyRef.current = filterKey;

    if (!crmMountedRef.current) {
      crmMountedRef.current = true;
      return;
    }

    if (filtersChanged && crmPage !== 1) {
      setCrmPage(1);
      return;
    }

    fetchCrmPage(crmPage);
  }, [crmPage, filterClassification, filterProbability, filterStatus, debouncedSearchQuery]);

  useEffect(() => {
    if (!isAdmin || activeTab !== "admin" || adminSubView !== "contactos") return;
    const filterKey = `${adminSelectedAgentId}|${adminSupervisorFilter}|${adminFilterClass}|${adminFilterStatus}|${debouncedAdminSearch}`;
    const filtersChanged = prevAdminFilterKeyRef.current !== filterKey;
    prevAdminFilterKeyRef.current = filterKey;

    if (!adminContactsMountedRef.current && adminContactsPage === 1 && !filtersChanged && hiddenAgentIds.length === 0) {
      adminContactsMountedRef.current = true;
      return;
    }
    adminContactsMountedRef.current = true;

    if (filtersChanged && adminContactsPage !== 1) {
      setAdminContactsPage(1);
      return;
    }

    fetchAdminContactsPage(adminContactsPage);
  }, [
    isAdmin,
    activeTab,
    adminSubView,
    adminContactsPage,
    adminSelectedAgentId,
    adminSupervisorFilter,
    adminFilterClass,
    adminFilterStatus,
    debouncedAdminSearch,
    hiddenAgentIds,
  ]);

  const refreshAllData = async () => {
    setIsRefreshing(true);
    try {
      const [dash, adm] = await Promise.all([
        getProject200DashboardData(),
        isAdmin ? getAdminProject200Analytics() : Promise.resolve(null),
      ]);
      if (dash?.success) {
        setContacts(dash.contacts || []);
        setUnimportedReferrals(dash.unimportedReferrals || []);
        setRecentLogs(dash.recentLogs || []);
        setStats(dash.stats);
      }
      if (adm?.success) {
        setAdminData(adm);
        if (Array.isArray(adm.hiddenAgentIds)) {
          setHiddenAgentIds(adm.hiddenAgentIds);
        }
      }
      await Promise.all([
        fetchCrmPage(crmPageRef.current, { silent: true }),
        isAdmin ? fetchAdminContactsPage(adminContactsPageRef.current, { silent: true }) : Promise.resolve(),
      ]);
    } catch (err) {
      console.error("Error refreshing Proyecto 200:", err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const REFERRAL_PRIORITY_SOURCES = useMemo(
    () =>
      new Set([
        "REFERIDO_25_PUNTOS",
        "ENCUESTA_SATISFACCION",
        "REFERIDO_DIRECTO",
      ]),
    []
  );

  const isFreshPriorityReferral = (c: any) => {
    if (!c) return false;
    if (c.classification === "DESCALIFICADO" || c.status === "DESCARTADO") {
      return false;
    }
    const src = (c.source || "").toUpperCase();
    return (
      REFERRAL_PRIORITY_SOURCES.has(src) &&
      c.status === "POR_CONTACTAR" &&
      (c.attemptsCount || 0) === 0
    );
  };

  const getReminderOverdueDays = (dateVal: any): number => {
    if (!dateVal) return 0;
    const target = new Date(dateVal);
    if (isNaN(target.getTime())) return 0;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const targetDayStart = new Date(target);
    targetDayStart.setHours(0, 0, 0, 0);
    const diffDays = Math.floor(
      (todayStart.getTime() - targetDayStart.getTime()) / (1000 * 60 * 60 * 24)
    );
    return Math.max(0, diffDays);
  };

  // Recordatorios programados cuya fecha ya llegó (hoy o vencidos), ordenados del más atrasado al más reciente
  const remindersDueToday = useMemo(() => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return contacts
      .filter(
        (c) =>
          c.classification !== "DESCALIFICADO" &&
          c.status === "RECORDATORIO_PROGRAMADO" &&
          c.nextActionAt &&
          new Date(c.nextActionAt) <= endOfToday
      )
      .sort(
        (a, b) =>
          new Date(a.nextActionAt).getTime() - new Date(b.nextActionAt).getTime()
      );
  }, [contacts]);

  // Cola priorizada para el Piloto Automático de Prospección
  const activeQueue = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    // Contactos elegibles hoy: excluye descalificados, citas agendadas y recordatorios futuros que aún no vencen
    const eligible = contacts.filter((c) => {
      if (
        c.classification === "DESCALIFICADO" ||
        c.status === "DESCARTADO" ||
        c.status === "CITA_AGENDADA"
      ) {
        return false;
      }
      if (c.status === "RECORDATORIO_PROGRAMADO") {
        // Solo entran a la cola hoy si su fecha de recordatorio ya llegó
        return Boolean(c.nextActionAt && new Date(c.nextActionAt) <= endOfToday);
      }
      return true;
    });

    const readyNow = eligible.filter(
      (c) =>
        isFreshPriorityReferral(c) ||
        c.status === "RECORDATORIO_PROGRAMADO" ||
        !c.nextActionAt ||
        new Date(c.nextActionAt) <= now
    );

    const listToSort = readyNow.length > 0 ? readyNow : eligible;

    return [...listToSort].sort((a, b) => {
      const tierA = isFreshPriorityReferral(a)
        ? 0
        : a.status === "RECORDATORIO_PROGRAMADO"
        ? 1
        : 2;
      const tierB = isFreshPriorityReferral(b)
        ? 0
        : b.status === "RECORDATORIO_PROGRAMADO"
        ? 1
        : 2;
      if (tierA !== tierB) {
        return tierA - tierB;
      }
      if (tierA === 1) {
        const timeA = a.nextActionAt
          ? new Date(a.nextActionAt).getTime()
          : Number.MAX_SAFE_INTEGER;
        const timeB = b.nextActionAt
          ? new Date(b.nextActionAt).getTime()
          : Number.MAX_SAFE_INTEGER;
        if (timeA !== timeB) {
          return timeA - timeB;
        }
      }
      if (b.priorityScore !== a.priorityScore) {
        return b.priorityScore - a.priorityScore;
      }
      const attDiff = (a.attemptsCount || 0) - (b.attemptsCount || 0);
      if (attDiff !== 0) return attDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [contacts, REFERRAL_PRIORITY_SOURCES]);

  // Anclaje automático de Contacto en Estación (Contact Lock):
  // En cuanto hay un contacto en la cola y ninguno está seleccionado, lo fija para que nunca salte solo en un re-render
  useEffect(() => {
    if (!selectedQueueContactId && activeQueue.length > 0) {
      setSelectedQueueContactId(activeQueue[0].id);
    }
  }, [selectedQueueContactId, activeQueue]);

  const currentPilotoContact = useMemo(() => {
    if (selectedQueueContactId) {
      const found =
        contacts.find((c) => c.id === selectedQueueContactId) ||
        activeQueue.find((c) => c.id === selectedQueueContactId);
      if (found) return found;
    }
    return activeQueue[0] || null;
  }, [activeQueue, contacts, selectedQueueContactId]);

  // Cronómetro en vivo por tarjeta en Piloto Automático
  useEffect(() => {
    setCallSeconds(0);
    setActionNotes("");
    setPilotoActionModal(null);
    setAppointmentNotesInput("");
    setReminderReasonInput("");
    setDisqReasonInput("");
    setDisqPreset("");
  }, [currentPilotoContact?.id]);

  useEffect(() => {
    if (activeTab !== "piloto" || !currentPilotoContact) return;
    const interval = setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [activeTab, currentPilotoContact?.id]);

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60)
      .toString()
      .padStart(2, "0");
    const rem = (secs % 60).toString().padStart(2, "0");
    return `${mins}:${rem}`;
  };

  // Descargar Plantilla Oficial Excel (.xlsx) o CSV (.csv)
  const handleDownloadTemplate = (format: "xlsx" | "csv" = "xlsx") => {
    const sampleRows = [
      {
        "Nombre Completo": "Alejandro Morales Méndez",
        Telefono: "5512345678",
        Relacion: "Amigo de la Universidad",
        "Sueldo Estimado": 65000,
        "Probabilidad Cierre": "Alta",
        Clasificacion: "Prospecto",
        Notas: "Casado, 1 hijo recién nacido, trabaja en corporativo",
      },
      {
        "Nombre Completo": "Dra. Mariana Gómez Torres",
        Telefono: "5587654321",
        Relacion: "Familiar / Prima",
        "Sueldo Estimado": 90000,
        "Probabilidad Cierre": "Alta",
        Clasificacion: "Prospecto",
        Notas: "Médico especialista con consultorio privado",
      },
      {
        "Nombre Completo": "Lic. Roberto Villarreal Soto",
        Telefono: "8112349876",
        Relacion: "Ex jefe / Mentor",
        "Sueldo Estimado": 110000,
        "Probabilidad Cierre": "Media",
        Clasificacion: "Referidor",
        Notas: "Excelente centro de influencia empresarial",
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(sampleRows);
    if (format === "csv") {
      const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
      // Agregar BOM UTF-8 para que Microsoft Excel en Windows abra acentos y ñ perfectamente
      const blob = new Blob(["\uFEFF" + csvOutput], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Plantilla_Oficial_Proyecto_200.csv";
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        "info",
        "Plantilla CSV descargada con codificación UTF-8 compatible con Excel."
      );
      return;
    }

    worksheet["!cols"] = [
      { wch: 30 },
      { wch: 16 },
      { wch: 26 },
      { wch: 18 },
      { wch: 20 },
      { wch: 16 },
      { wch: 42 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Proyecto_200");
    XLSX.writeFile(workbook, "Plantilla_Oficial_Proyecto_200.xlsx");
    showToast(
      "info",
      "Plantilla oficial Excel (.xlsx) descargada."
    );
  };

  // Decodificador universal de texto para CSV/TSV (UTF-8 con fallback automático a Windows-1252/Latin-1 de Excel en Español)
  const decodeCsvBufferUniversal = (arrayBuffer: ArrayBuffer): string => {
    const uint8 = new Uint8Array(arrayBuffer);
    let text = "";
    try {
      const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
      text = utf8Decoder.decode(uint8);
    } catch {
      const win1252Decoder = new TextDecoder("windows-1252");
      text = win1252Decoder.decode(uint8);
    }
    return text.replace(/^\uFEFF/, "");
  };

  // Parser RFC-4180 tolerante con autodetección de delimitador (, ; \t |)
  const parseCsvTextToMatrix = (rawText: string): any[][] => {
    const cleaned = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const lines = cleaned.split("\n");

    let startLineIdx = 0;
    let forcedDelimiter = "";
    if (lines[0] && /^sep=(.)\s*$/i.test(lines[0].trim())) {
      const m = lines[0].trim().match(/^sep=(.)\s*$/i);
      if (m) forcedDelimiter = m[1];
      startLineIdx = 1;
    }

    const sampleLines = lines
      .slice(startLineIdx, startLineIdx + 10)
      .filter((l) => l.trim().length > 0);

    const countDelimiterOutsideQuotes = (line: string, delim: string) => {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (!inQuotes && ch === delim) {
          count++;
        }
      }
      return count;
    };

    let delimiter = forcedDelimiter || ",";
    if (!forcedDelimiter && sampleLines.length > 0) {
      const candidates = [",", ";", "\t", "|"];
      let bestScore = -1;
      for (const cand of candidates) {
        const counts = sampleLines.map((l) => countDelimiterOutsideQuotes(l, cand));
        const total = counts.reduce((a, b) => a + b, 0);
        if (total > bestScore) {
          bestScore = total;
          delimiter = cand;
        }
      }
    }

    const bodyText = lines.slice(startLineIdx).join("\n");
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < bodyText.length; i++) {
      const ch = bodyText[i];
      const nextCh = bodyText[i + 1];

      if (inQuotes) {
        if (ch === '"' && nextCh === '"') {
          currentCell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          currentRow.push(currentCell.trim());
          currentCell = "";
        } else if (ch === "\n") {
          currentRow.push(currentCell.trim());
          if (currentRow.some((cell) => cell !== "")) {
            rows.push(currentRow);
          }
          currentRow = [];
          currentCell = "";
        } else {
          currentCell += ch;
        }
      }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== "")) {
        rows.push(currentRow);
      }
    }

    return rows;
  };

  const normalizeHeaderToken = (raw: any): string => {
    return String(raw ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/^\s*\d+[.):\-\s]+/, "") // Quita numeración inicial tipo "1. Nombre Completo"
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  };

  const looksLikePhoneCell = (val: any): boolean => {
    let str = String(val ?? "").trim();
    if (!str) return false;
    if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(str)) {
      const n = Number(str);
      if (Number.isFinite(n)) str = Math.round(n).toString();
    }
    str = str.replace(/\.0+$/, "");
    const digits = str.replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 13;
  };

  // Extrae y mapea inteligentemente filas de una matriz 2D (soporta encabezados en cualquier fila o sin encabezados)
  const extractMappedContactsFromMatrix = (matrix: any[][]) => {
    const nonEmptyRows = matrix
      .map((row, idx) => ({ row: Array.isArray(row) ? row : [], originalRowNumber: idx + 1 }))
      .filter((item) => item.row.some((c) => String(c ?? "").trim() !== ""));

    if (nonEmptyRows.length === 0) return [];

    // 1. Buscar la fila de encabezados en las primeras 20 filas no vacías
    let headerIndexInNonEmpty = -1;
    let bestHeaderScore = 0;

    const headerLimit = Math.min(20, nonEmptyRows.length);
    for (let i = 0; i < headerLimit; i++) {
      const cells = nonEmptyRows[i].row.map(normalizeHeaderToken);
      let score = 0;
      for (const c of cells) {
        if (!c) continue;
        if (
          /\b(nombre|nombres|prospecto|contacto|cliente|candidato|persona|apellido|apellidos|paterno|materno|name)\b/.test(
            c
          )
        ) {
          score += 3;
        }
        if (/\b(telefono|tel|celular|cel|whatsapp|wa|movil|numero|phone)\b/.test(c)) {
          score += 3;
        }
        if (/\b(relacion|parentesco|vinculo|origen|fuente|circulo|mercado|referid)\b/.test(c)) {
          score += 2;
        }
        if (/\b(sueldo|ingreso|ingresos|salario|percepcion|mensual|estimado)\b/.test(c)) {
          score += 2;
        }
        if (/\b(probabilidad|cierre|interes|potencial|prioridad|temperatura)\b/.test(c)) {
          score += 2;
        }
        if (/\b(clasificacion|tipo|categoria|notas|observaciones|comentarios)\b/.test(c)) {
          score += 1;
        }
      }
      if (score > bestHeaderScore && score >= 3) {
        bestHeaderScore = score;
        headerIndexInNonEmpty = i;
      }
    }

    let fullNameCols: number[] = [];
    let phoneCols: number[] = [];
    let relationshipCol = -1;
    let salaryCol = -1;
    let probabilityCol = -1;
    let classificationCol = -1;
    let disqReasonCol = -1;
    let notesCols: { colIdx: number; label: string }[] = [];
    let dataStartIndex = 0;

    if (headerIndexInNonEmpty >= 0) {
      dataStartIndex = headerIndexInNonEmpty + 1;
      const rawHeaders = nonEmptyRows[headerIndexInNonEmpty].row;
      const normHeaders = rawHeaders.map(normalizeHeaderToken);

      normHeaders.forEach((h, idx) => {
        if (!h) return;
        // Evitar confundir "referido por (nombre)" con el nombre del contacto
        const isReferredByHeader = h.includes("referido por") || h.includes("quien refiere");

        if (
          !isReferredByHeader &&
          (/^(nombre completo|nombre y apellido|nombre y apellidos|nombre del prospecto|nombre del contacto|nombre|nombres|prospecto|contacto|cliente|candidato|persona|full name|name)$/.test(
            h
          ) ||
            h.startsWith("nombre") ||
            h.includes("apellido") ||
            h === "paterno" ||
            h === "materno")
        ) {
          fullNameCols.push(idx);
          return;
        }

        if (
          h.includes("telefono") ||
          h.includes("celular") ||
          h.includes("whatsapp") ||
          h.includes("movil") ||
          h === "tel" ||
          h.startsWith("tel ") ||
          h.includes("numero") ||
          h.includes("phone") ||
          h === "cel"
        ) {
          phoneCols.push(idx);
          return;
        }

        if (
          relationshipCol === -1 &&
          (h.includes("relacion") ||
            h.includes("parentesco") ||
            h.includes("vinculo") ||
            h.includes("origen") ||
            h.includes("fuente") ||
            h.includes("circulo") ||
            h.includes("mercado") ||
            h.includes("como lo conoces") ||
            h.includes("de donde"))
        ) {
          relationshipCol = idx;
          return;
        }

        if (
          salaryCol === -1 &&
          (h.includes("sueldo") ||
            h.includes("ingreso") ||
            h.includes("salario") ||
            h.includes("percepcion") ||
            h.includes("ganancia") ||
            h.includes("capacidad"))
        ) {
          salaryCol = idx;
          return;
        }

        if (
          probabilityCol === -1 &&
          (h.includes("probabilidad") ||
            h.includes("cierre") ||
            h.includes("interes") ||
            h.includes("potencial") ||
            h.includes("prioridad") ||
            h.includes("temperatura"))
        ) {
          probabilityCol = idx;
          return;
        }

        if (
          classificationCol === -1 &&
          (h.includes("clasificacion") ||
            h.includes("categoria") ||
            h === "tipo" ||
            h === "perfil" ||
            h === "rol")
        ) {
          classificationCol = idx;
          return;
        }

        if (
          disqReasonCol === -1 &&
          (h.includes("motivo") || h.includes("razon") || h.includes("descalifica"))
        ) {
          disqReasonCol = idx;
          return;
        }

        if (
          h.includes("nota") ||
          h.includes("observacion") ||
          h.includes("comentario") ||
          h.includes("ocupacion") ||
          h.includes("profesion") ||
          h.includes("empresa") ||
          h.includes("puesto") ||
          h.includes("edad") ||
          h.includes("estado civil") ||
          h.includes("hijos") ||
          isReferredByHeader
        ) {
          notesCols.push({
            colIdx: idx,
            label: String(rawHeaders[idx] || "").trim(),
          });
        }
      });
    } else {
      // El archivo no tiene encabezados reconocibles: inferir columnas por contenido
      dataStartIndex = 0;
      const sampleRows = nonEmptyRows.slice(0, 15).map((r) => r.row);
      const maxCols = Math.max(...sampleRows.map((r) => r.length), 0);

      for (let col = 0; col < maxCols; col++) {
        const phoneHits = sampleRows.filter((r) => looksLikePhoneCell(r[col])).length;
        if (phoneHits >= Math.max(1, Math.floor(sampleRows.length * 0.3))) {
          phoneCols.push(col);
        }
      }

      if (phoneCols.length === 0 && maxCols >= 2) {
        phoneCols = [1];
        fullNameCols = [0];
      } else if (phoneCols.length > 0) {
        const firstPhoneCol = phoneCols[0];
        fullNameCols = firstPhoneCol > 0 ? [0] : [1];
      }
      if (maxCols >= 3 && relationshipCol === -1) relationshipCol = 2;
      if (maxCols >= 4 && salaryCol === -1) salaryCol = 3;
      if (maxCols >= 5 && probabilityCol === -1) probabilityCol = 4;
      if (maxCols >= 6 && classificationCol === -1) classificationCol = 5;
      if (maxCols >= 7) notesCols.push({ colIdx: 6, label: "Notas" });
    }

    const dataRows = nonEmptyRows.slice(dataStartIndex);

    return dataRows
      .map(({ row, originalRowNumber }) => {
        // 1. Construir Nombre Completo (uniendo Nombre + Apellido Paterno + Materno si vienen separados)
        let fullName = fullNameCols
          .map((idx) => String(row[idx] ?? "").trim())
          .filter(Boolean)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();

        // Fallback si la columna de nombre estaba vacía pero la primera columna tiene un nombre válido
        if (!fullName && fullNameCols.length === 0 && row[0] && !looksLikePhoneCell(row[0])) {
          fullName = String(row[0]).trim();
        }

        // 2. Extraer Teléfono de las columnas telefónicas (o rescatarlo de otra celda si se desplazó)
        let phone = "";
        for (const pIdx of phoneCols) {
          const val = String(row[pIdx] ?? "").trim();
          if (val && looksLikePhoneCell(val)) {
            phone = val;
            break;
          }
          if (!phone && val) {
            phone = val;
          }
        }

        if (!looksLikePhoneCell(phone)) {
          // Buscar si en alguna otra columna de la fila viene un teléfono de 10 dígitos
          for (let cIdx = 0; cIdx < row.length; cIdx++) {
            if (cIdx === salaryCol || fullNameCols.includes(cIdx)) continue;
            const candidate = String(row[cIdx] ?? "").trim();
            if (looksLikePhoneCell(candidate)) {
              phone = candidate;
              break;
            }
          }
        }

        const relationship =
          relationshipCol >= 0 ? String(row[relationshipCol] ?? "").trim() : "";
        const estimatedSalary =
          salaryCol >= 0 ? row[salaryCol] ?? "" : "";
        const closingProbability =
          probabilityCol >= 0 ? String(row[probabilityCol] ?? "").trim() : "";
        const classification =
          classificationCol >= 0
            ? String(row[classificationCol] ?? "PROSPECTO").trim()
            : "PROSPECTO";
        const disqualificationReason =
          disqReasonCol >= 0 ? String(row[disqReasonCol] ?? "").trim() : "";

        const noteParts: string[] = [];
        for (const nCol of notesCols) {
          const val = String(row[nCol.colIdx] ?? "").trim();
          if (!val) continue;
          const normLabel = normalizeHeaderToken(nCol.label);
          if (
            normLabel.includes("nota") ||
            normLabel.includes("observacion") ||
            normLabel.includes("comentario")
          ) {
            noteParts.push(val);
          } else {
            noteParts.push(`${nCol.label}: ${val}`);
          }
        }

        return {
          rowNumber: originalRowNumber,
          fullName,
          phone,
          relationship,
          estimatedSalary,
          closingProbability,
          classification,
          disqualificationReason,
          notes: noteParts.join(" | "),
        };
      })
      .filter((r) => {
        // Ignorar filas vacías o filas repetidas de encabezados intermedios
        const normName = normalizeHeaderToken(r.fullName);
        if (
          normName === "nombre completo" ||
          normName === "nombre" ||
          normName === "prospecto"
        ) {
          return false;
        }
        return Boolean(
          r.fullName ||
            r.phone ||
            r.relationship ||
            String(r.estimatedSalary).trim()
        );
      });
  };

  // Procesar archivo Excel (.xlsx / .xls) o CSV (.csv / .tsv / .txt)
  const processUploadedFileObject = async (file: File) => {
    setIsUploadingFile(true);
    setImportReport(null);
    setEditableExcludedRows([]);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const fileNameLower = file.name.toLowerCase();
      const isCsvOrText =
        fileNameLower.endsWith(".csv") ||
        fileNameLower.endsWith(".tsv") ||
        fileNameLower.endsWith(".txt") ||
        file.type === "text/csv" ||
        file.type === "text/plain";

      let mappedRows: any[] = [];

      if (isCsvOrText) {
        const decodedText = decodeCsvBufferUniversal(arrayBuffer);
        const matrix = parseCsvTextToMatrix(decodedText);
        mappedRows = extractMappedContactsFromMatrix(matrix);
      } else {
        const workbook = XLSX.read(arrayBuffer, {
          type: "array",
          codepage: 65001,
          cellDates: true,
        });

        // Evaluar todas las hojas del libro y elegir la que contenga más contactos válidos
        let bestSheetRows: any[] = [];
        for (const sheetName of workbook.SheetNames) {
          const worksheet = workbook.Sheets[sheetName];
          if (!worksheet) continue;
          const matrix: any[][] = XLSX.utils.sheet_to_json(worksheet, {
            header: 1,
            defval: "",
            blankrows: false,
          });
          const candidateRows = extractMappedContactsFromMatrix(matrix);
          if (candidateRows.length > bestSheetRows.length) {
            bestSheetRows = candidateRows;
          }
        }
        mappedRows = bestSheetRows;
      }

      if (!mappedRows || mappedRows.length === 0) {
        showToast(
          "error",
          "El archivo seleccionado está vacío o no se encontraron filas con contactos."
        );
        setIsUploadingFile(false);
        return;
      }

      const response = await bulkImportProject200Contacts(mappedRows, {
        applySmartDefaults,
      });

      if (!response.success) {
        showToast(
          "error",
          response.error || "Error al validar el archivo Excel/CSV."
        );
      } else {
        setImportReport(response);
        if (Array.isArray(response.excludedRows)) {
          setEditableExcludedRows(
            response.excludedRows.map((ex: any) => ({
              rowNumber: ex.rowNumber,
              reasons: ex.reasons || [],
              fullName: ex.rawRow?.fullName ?? ex.fullName ?? "",
              phone: ex.rawRow?.phone ?? ex.phone ?? "",
              relationship: ex.rawRow?.relationship || "Conocido / Red Personal",
              estimatedSalary: ex.rawRow?.estimatedSalary || 35000,
              closingProbability: ex.rawRow?.closingProbability || "MEDIA",
              classification: ex.rawRow?.classification || "PROSPECTO",
              disqualificationReason: ex.rawRow?.disqualificationReason || "",
              notes: ex.rawRow?.notes || "",
            }))
          );
        }
        await refreshAllData();
        if (response.hasReached200) {
          confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        }
        showToast("success", response.message || "Archivo procesado con éxito.");
      }
    } catch (error: any) {
      console.error("Error parsing file:", error);
      showToast(
        "error",
        "No se pudo leer el archivo. Asegúrate de subir un archivo .xlsx, .xls o .csv válido."
      );
    } finally {
      setIsUploadingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processUploadedFileObject(file);
  };

  const handleFileDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processUploadedFileObject(file);
  };

  const handleRetryExcludedRows = async () => {
    if (editableExcludedRows.length === 0) return;
    setIsRetryingExcluded(true);
    try {
      const response = await bulkImportProject200Contacts(editableExcludedRows, {
        applySmartDefaults: true,
      });
      if (!response.success) {
        showToast("error", response.error || "No se pudieron importar las filas corregidas.");
        return;
      }
      setImportReport(response);
      setEditableExcludedRows(
        (response.excludedRows || []).map((ex: any) => ({
          rowNumber: ex.rowNumber,
          reasons: ex.reasons || [],
          fullName: ex.rawRow?.fullName ?? ex.fullName ?? "",
          phone: ex.rawRow?.phone ?? ex.phone ?? "",
          relationship: ex.rawRow?.relationship || "Conocido / Red Personal",
          estimatedSalary: ex.rawRow?.estimatedSalary || 35000,
          closingProbability: ex.rawRow?.closingProbability || "MEDIA",
          classification: ex.rawRow?.classification || "PROSPECTO",
          disqualificationReason: ex.rawRow?.disqualificationReason || "",
          notes: ex.rawRow?.notes || "",
        }))
      );
      await refreshAllData();
      if (response.hasReached200) {
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      }
      showToast("success", response.message || "Filas corregidas importadas.");
    } finally {
      setIsRetryingExcluded(false);
    }
  };

  // Abrir modal para crear contacto nuevo o importar referido de encuesta
  const openNewContactModal = (prefill?: {
    fullName?: string;
    phone?: string;
    relationship?: string;
    notes?: string;
    source?: string;
    surveyReferralId?: string;
    referredByContactId?: string;
  }) => {
    setEditingContact(null);
    setFormFullName(prefill?.fullName || "");
    setFormPhone(prefill?.phone || "");
    setFormRelationship(prefill?.relationship || "");
    setFormSalary("");
    setFormProbability("ALTA");
    setFormClassification("PROSPECTO");
    setFormDisqReason("");
    setFormNotes(prefill?.notes || "");
    setFormSource(prefill?.source || "MANUAL");
    setFormSurveyReferralId(prefill?.surveyReferralId);
    setContactModalOpen(true);
  };

  const openEditContactModal = (contact: any) => {
    setEditingContact(contact);
    setFormFullName(contact.fullName || "");
    setFormPhone(contact.phone || "");
    setFormRelationship(contact.relationship || "");
    setFormSalary(String(contact.estimatedSalary || ""));
    setFormProbability(contact.closingProbability || "ALTA");
    setFormClassification(contact.classification || "PROSPECTO");
    setFormDisqReason(contact.disqualificationReason || "");
    setFormNotes(contact.notes || "");
    setFormSource(contact.source || "MANUAL");
    setFormSurveyReferralId(undefined);
    setContactModalOpen(true);
  };

  const handleSaveContactModal = async (e: React.FormEvent) => {
    e.preventDefault();

    if (
      formClassification === "DESCALIFICADO" &&
      formDisqReason.trim().length < 3
    ) {
      showToast(
        "error",
        "Es obligatorio indicar por qué se descalifica al candidato."
      );
      return;
    }

    setSavingContact(true);
    try {
      if (editingContact) {
        const res = await updateProject200Contact(editingContact.id, {
          fullName: formFullName,
          phone: formPhone,
          relationship: formRelationship,
          estimatedSalary: Number(formSalary),
          closingProbability: formProbability,
          classification: formClassification,
          disqualificationReason:
            formClassification === "DESCALIFICADO" ? formDisqReason : "",
          notes: formNotes,
        });
        if (!res.success) {
          showToast("error", res.error || "No se pudo actualizar.");
          return;
        }
        showToast("success", "Contacto actualizado correctamente.");
      } else {
        const res = await createProject200Contact({
          fullName: formFullName,
          phone: formPhone,
          relationship: formRelationship,
          estimatedSalary: Number(formSalary),
          closingProbability: formProbability,
          classification: formClassification,
          disqualificationReason:
            formClassification === "DESCALIFICADO" ? formDisqReason : "",
          notes: formNotes,
          source: formSource,
          surveyReferralId: formSurveyReferralId,
        });
        if (!res.success) {
          showToast("error", res.error || "No se pudo registrar el contacto.");
          return;
        }
        showToast(
          "success",
          "Contacto agregado e integrado a tu cola de prioridad."
        );
      }

      setContactModalOpen(false);
      await refreshAllData();
    } finally {
      setSavingContact(false);
    }
  };

  // Cambiar clasificación y guion en vivo durante la llamada SIN saltar al siguiente contacto
  const handleInCallClassificationToggle = async (
    targetClassification: "PROSPECTO" | "REFERIDOR"
  ) => {
    if (!currentPilotoContact) return;
    if (currentPilotoContact.classification === targetClassification) return;

    const contactId = currentPilotoContact.id;
    // Fijar el contacto para garantizar que no se mueva
    setSelectedQueueContactId(contactId);

    // Actualización optimista inmediata del guion en pantalla
    setContacts((prev) =>
      prev.map((c) =>
        c.id === contactId ? { ...c, classification: targetClassification } : c
      )
    );

    const res = await updateProject200Contact(contactId, {
      classification: targetClassification,
    });

    if (!res.success) {
      showToast("error", res.error || "No se pudo cambiar la clasificación.");
      await refreshAllData();
      return;
    }

    if (res.contact) {
      setContacts((prev) =>
        prev.map((c) => (c.id === contactId ? res.contact : c))
      );
    }

    showToast(
      "info",
      targetClassification === "REFERIDOR"
        ? `🤝 Guion cambiado a Centro de Influencia / Referidor. Continúa tu llamada con ${currentPilotoContact.fullName}.`
        : `🎯 Guion cambiado a Prospecto Directo. Continúa tu llamada con ${currentPilotoContact.fullName}.`
    );
  };

  // Ejecutar acción en el Piloto Automático de Prospección
  const handlePilotoOutcome = async (
    actionType:
      | "CITA_AGENDADA"
      | "RECORDATORIO_PROGRAMADO"
      | "NO_CONTESTO"
      | "DOBLE_TOQUE_RESCATE"
      | "SEGUIMIENTO_WHATSAPP"
      | "CONVERTIR_REFERIDOR"
      | "DESCALIFICAR"
  ) => {
    if (!currentPilotoContact) return;

    const hasAttemptedCall =
      (currentPilotoContact.attemptsCount || 0) >= 1 ||
      Boolean(dialedContactIds[currentPilotoContact.id]);

    if (actionType === "SEGUIMIENTO_WHATSAPP" && !hasAttemptedCall) {
      showToast(
        "error",
        "Regla Teléfono Primero: En el 1er contacto debes marcar por teléfono antes de enviarlo a seguimiento por WhatsApp."
      );
      return;
    }

    const finalDisqReason =
      disqPreset === "OTRO"
        ? disqReasonInput.trim()
        : disqPreset || disqReasonInput.trim();

    if (actionType === "DESCALIFICAR" && finalDisqReason.length < 3) {
      showToast(
        "error",
        "Es obligatorio escribir o seleccionar el motivo por el cual descalificas al candidato."
      );
      return;
    }

    const combinedNotesForReminder =
      reminderReasonInput.trim() || actionNotes.trim();
    const combinedNotesForAppointment =
      appointmentNotesInput.trim() || actionNotes.trim();

    if (
      actionType === "RECORDATORIO_PROGRAMADO" &&
      combinedNotesForReminder.length < 3
    ) {
      showToast(
        "error",
        "Es obligatorio escribir qué te comentó el prospecto y por qué pidió que le llames en esa fecha (ej. 'Búscame en diciembre con el aguinaldo')."
      );
      return;
    }

    // Si es Doble Toque (Llamada no contestada + Rescate por WhatsApp), abrir WhatsApp con el mensaje prellenado
    if (actionType === "DOBLE_TOQUE_RESCATE") {
      const waText = `¡Hola ${
        currentPilotoContact.fullName.split(" ")[0]
      }! Te escribe ${
        currentUser.name.split(" ")[0]
      }. Te marqué hace un momento por teléfono y no logré localizarte. No quiero quitarte tiempo por mensaje, ¿a qué hora del día de hoy o mañana te puedo marcar 2 minutos?`;
      const waUrl = `https://wa.me/52${
        currentPilotoContact.phone
      }?text=${encodeURIComponent(waText)}`;
      window.open(waUrl, "_blank", "noopener,noreferrer");
    }

    const completedContactId = currentPilotoContact.id;
    const nextCandidate = activeQueue.find((c) => c.id !== completedContactId);

    setSubmittingAction(true);
    try {
      const targetDate =
        actionType === "CITA_AGENDADA"
          ? scheduledDate
          : actionType === "RECORDATORIO_PROGRAMADO"
          ? reminderDate
          : undefined;
      const targetTime =
        actionType === "CITA_AGENDADA"
          ? scheduledTime
          : actionType === "RECORDATORIO_PROGRAMADO"
          ? reminderTime
          : undefined;
      const res = await recordGuidedProspectingAction({
        contactId: completedContactId,
        actionType,
        scheduledDate: targetDate,
        scheduledTime: targetTime,
        scheduledAtIso: buildLocalScheduledIso(targetDate, targetTime),
        disqualificationReason:
          actionType === "DESCALIFICAR" ? finalDisqReason : undefined,
        notes:
          actionType === "RECORDATORIO_PROGRAMADO"
            ? combinedNotesForReminder
            : actionType === "CITA_AGENDADA"
            ? combinedNotesForAppointment || undefined
            : actionNotes.trim() || undefined,
      });

      if (!res.success) {
        showToast("error", res.error || "No se pudo registrar la actividad.");
        return;
      }

      if (actionType === "CITA_AGENDADA") {
        confetti({ particleCount: 80, spread: 65, origin: { y: 0.65 } });
        showToast(
          "success",
          `¡Excelente! Cita agendada con ${currentPilotoContact.fullName}. Puedes consultarla en la pestaña «📅 Mi Agenda de Citas».`
        );
      } else if (actionType === "RECORDATORIO_PROGRAMADO") {
        showToast(
          "success",
          `⏰ Recordatorio programado para ${currentPilotoContact.fullName} el ${reminderDate}. El sistema te avisará puntualmente ese día.`
        );
      } else if (actionType === "NO_CONTESTO") {
        showToast(
          "info",
          `📵 Intento registrado para ${currentPilotoContact.fullName}. Reprogramado en 4 hrs y avanzando al siguiente contacto.`
        );
      } else if (actionType === "DOBLE_TOQUE_RESCATE") {
        showToast(
          "success",
          `📞+💬 Doble Toque registrado para ${currentPilotoContact.fullName}. WhatsApp de rescate abierto y avanzando al siguiente contacto.`
        );
      } else if (actionType === "SEGUIMIENTO_WHATSAPP") {
        showToast(
          "info",
          `Seguimiento registrado con ${currentPilotoContact.fullName}. Avanzando al siguiente contacto prioritario.`
        );
      } else if (actionType === "CONVERTIR_REFERIDOR") {
        showToast(
          "success",
          `${currentPilotoContact.fullName} quedó registrado en seguimiento como Centro de Influencia / Referidor.`
        );
      } else if (actionType === "DESCALIFICAR") {
        showToast(
          "info",
          `Candidato descalificado con motivo registrado. Avanzando al siguiente contacto.`
        );
      }

      setSelectedQueueContactId(nextCandidate?.id || null);
      setPilotoActionModal(null);
      setReminderReasonInput("");
      await refreshAllData();
    } finally {
      setSubmittingAction(false);
    }
  };

  // Abrir Expediente 360° y Bitácora Interactiva de cualquier prospecto
  const openContactHistoryModal = (
    contact: any,
    initialMode: "NOTA" | "RECORDATORIO" | "CITA" | "PROPUESTAS" = "NOTA"
  ) => {
    setHistoryContact(contact);
    setDrawerMode(initialMode);
    setDrawerNoteInput("");
    if (contact.nextActionAt) {
      const d = new Date(contact.nextActionAt);
      if (!isNaN(d.getTime()) && d > new Date()) {
        setDrawerScheduledDate(toLocalDateInputValue(d));
        setDrawerScheduledTime(toLocalTimeInputValue(d));
      } else {
        setDrawerScheduledDate(computePresetDateString("15D"));
        setDrawerScheduledTime("10:00");
      }
    } else {
      setDrawerScheduledDate(computePresetDateString("15D"));
      setDrawerScheduledTime("10:00");
    }

    if ((contact._count?.logs ?? 0) > (contact.logs?.length ?? 0)) {
      getProject200ContactLogs(contact.id)
        .then((res) => {
          if (res?.success && Array.isArray(res.logs)) {
            setHistoryContact((prev: any) =>
              prev && prev.id === contact.id ? { ...prev, logs: res.logs } : prev
            );
          }
        })
        .catch(() => {});
    }
  };

  // Guardar nota, recordatorio o cita directamente desde el Expediente 360° en el CRM
  const handleSaveDrawerAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!historyContact || drawerMode === "PROPUESTAS") return;

    setSavingDrawerAction(true);
    try {
      const isScheduleMode =
        drawerMode === "RECORDATORIO" || drawerMode === "CITA";
      const res = await addProject200ContactLogAndSchedule({
        contactId: historyContact.id,
        mode: drawerMode,
        notes: drawerNoteInput,
        scheduledDate: isScheduleMode ? drawerScheduledDate : undefined,
        scheduledTime: isScheduleMode ? drawerScheduledTime : undefined,
        scheduledAtIso: isScheduleMode
          ? buildLocalScheduledIso(drawerScheduledDate, drawerScheduledTime)
          : undefined,
      });

      if (!res.success) {
        showToast(
          "error",
          res.error || "No se pudo guardar en la bitácora del prospecto."
        );
        return;
      }

      if (res.contact) {
        setHistoryContact(res.contact);
      }
      setDrawerNoteInput("");

      if (drawerMode === "RECORDATORIO") {
        showToast(
          "success",
          `⏰ Recordatorio agendado para ${historyContact.fullName} el ${drawerScheduledDate} (${drawerScheduledTime} hrs).`
        );
      } else if (drawerMode === "CITA") {
        confetti({ particleCount: 65, spread: 60, origin: { y: 0.65 } });
        showToast(
          "success",
          `📅 Cita agendada con ${historyContact.fullName} el ${drawerScheduledDate} a las ${drawerScheduledTime}.`
        );
      } else {
        showToast(
          "success",
          `📝 Comentario guardado en la bitácora de ${historyContact.fullName}.`
        );
      }

      await refreshAllData();
    } finally {
      setSavingDrawerAction(false);
    }
  };

  // Reclasificación rápida en el CRM
  const handleQuickClassificationChange = async (
    contact: any,
    targetClassification: "PROSPECTO" | "REFERIDOR" | "DESCALIFICADO"
  ) => {
    if (targetClassification === "DESCALIFICADO") {
      setCrmDisqualifyContact(contact);
      setCrmDisqReason(contact.disqualificationReason || "");
      setCrmDisqPreset("");
      return;
    }

    const res = await updateProject200Contact(contact.id, {
      classification: targetClassification,
    });
    if (!res.success) {
      showToast("error", res.error || "Error al reclasificar.");
      return;
    }
    showToast(
      "success",
      `${contact.fullName} clasificado como ${targetClassification}.`
    );
    await refreshAllData();
  };

  const handleConfirmCrmDisqualify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crmDisqualifyContact) return;

    const finalReason =
      crmDisqPreset === "OTRO"
        ? crmDisqReason.trim()
        : crmDisqPreset || crmDisqReason.trim();

    if (finalReason.length < 3) {
      showToast(
        "error",
        "Debes especificar obligatoriamente el motivo de descalificación."
      );
      return;
    }

    setSavingContact(true);
    try {
      const res = await updateProject200Contact(crmDisqualifyContact.id, {
        classification: "DESCALIFICADO",
        disqualificationReason: finalReason,
      });
      if (!res.success) {
        showToast("error", res.error || "No se pudo descalificar.");
        return;
      }
      showToast(
        "info",
        `${crmDisqualifyContact.fullName} fue marcado como Descalificado.`
      );
      setCrmDisqualifyContact(null);
      await refreshAllData();
    } finally {
      setSavingContact(false);
    }
  };

  const handleDeleteContact = async (contact: any) => {
    if (
      !window.confirm(
        `¿Estás seguro de eliminar a ${contact.fullName} de tu Proyecto 200?`
      )
    ) {
      return;
    }
    const res = await deleteProject200Contact(contact.id);
    if (res.success) {
      showToast("info", "Contacto eliminado.");
      await refreshAllData();
    } else {
      showToast("error", res.error || "No se pudo eliminar.");
    }
  };

  // Agenda Cronológica del Agente (Citas Agendadas + Recordatorios Programados)
  const agentAgendaItems = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endOf7Days = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);
    endOf7Days.setHours(23, 59, 59, 999);

    return contacts
      .filter((c) => {
        if (c.classification === "DESCALIFICADO") return false;
        const isCita = c.status === "CITA_AGENDADA";
        const isRecordatorio = c.status === "RECORDATORIO_PROGRAMADO";
        if (!isCita && !isRecordatorio) return false;

        if (agendaFilterType !== "ALL" && c.status !== agendaFilterType) {
          return false;
        }

        const rawDate = c.scheduledMeetingAt || c.nextActionAt;
        const dt = rawDate ? new Date(rawDate) : null;
        if (!dt || isNaN(dt.getTime())) return agendaTimeframe === "ALL";

        if (agendaTimeframe === "TODAY") {
          return dt >= startOfToday && dt <= endOfToday;
        }
        if (agendaTimeframe === "WEEK") {
          return dt >= startOfToday && dt <= endOf7Days;
        }
        if (agendaTimeframe === "UPCOMING") {
          return dt >= startOfToday;
        }
        return true;
      })
      .sort((a, b) => {
        const da = new Date(a.scheduledMeetingAt || a.nextActionAt || 0).getTime();
        const db = new Date(b.scheduledMeetingAt || b.nextActionAt || 0).getTime();
        return da - db;
      });
  }, [contacts, agendaFilterType, agendaTimeframe]);

  // Lista de Desarrolladores / Supervisores disponibles en la promotoría
  const supervisorsList = useMemo(() => {
    const all = adminData?.agentSummaries || [];
    const map = new Map<string, string>();
    for (const ag of all) {
      if (ag.reportsToId && ag.reportsToName) {
        map.set(ag.reportsToId, ag.reportsToName);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [adminData]);

  const visibleAgentSummaries = useMemo(() => {
    const all = adminData?.agentSummaries || [];
    return all.filter((ag: any) => {
      if (hiddenAgentIds.includes(ag.agentId)) return false;
      if (
        adminSupervisorFilter !== "ALL" &&
        ag.reportsToId !== adminSupervisorFilter &&
        ag.agentId !== adminSupervisorFilter
      ) {
        return false;
      }
      return true;
    });
  }, [adminData, hiddenAgentIds, adminSupervisorFilter]);

  const visibleAgentIdSet = useMemo(() => {
    return new Set(visibleAgentSummaries.map((a: any) => a.agentId));
  }, [visibleAgentSummaries]);

  // Agenda Cronológica del Equipo para el Desarrollador / Líder (Admin)
  const adminAgendaItems = useMemo(() => {
    const all = adminData?.allContacts || [];
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endOf7Days = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);
    endOf7Days.setHours(23, 59, 59, 999);

    return all
      .filter((c: any) => {
        if (c.status !== "CITA_AGENDADA" && c.status !== "RECORDATORIO_PROGRAMADO") {
          return false;
        }
        if (
          adminSelectedAgentId !== "ALL" &&
          c.userId !== adminSelectedAgentId
        ) {
          return false;
        }
        if (
          adminSupervisorFilter !== "ALL" &&
          !visibleAgentIdSet.has(c.userId)
        ) {
          return false;
        }

        const rawDate = c.scheduledMeetingAt || c.nextActionAt;
        const dt = rawDate ? new Date(rawDate) : null;
        if (!dt || isNaN(dt.getTime())) return adminAgendaTimeframe === "ALL";

        if (adminAgendaTimeframe === "TODAY") {
          return dt >= startOfToday && dt <= endOfToday;
        }
        if (adminAgendaTimeframe === "WEEK") {
          return dt >= startOfToday && dt <= endOf7Days;
        }
        if (adminAgendaTimeframe === "UPCOMING") {
          return dt >= startOfToday;
        }
        return true;
      })
      .sort((a: any, b: any) => {
        // Citas Agendadas primero y por orden cronológico
        const aIsCita = a.status === "CITA_AGENDADA" ? 0 : 1;
        const bIsCita = b.status === "CITA_AGENDADA" ? 0 : 1;
        if (aIsCita !== bIsCita) return aIsCita - bIsCita;
        const da = new Date(a.scheduledMeetingAt || a.nextActionAt || 0).getTime();
        const db = new Date(b.scheduledMeetingAt || b.nextActionAt || 0).getTime();
        return da - db;
      });
  }, [
    adminData,
    adminSelectedAgentId,
    adminSupervisorFilter,
    visibleAgentIdSet,
    adminAgendaTimeframe,
  ]);

  // Filtrado de contactos en el Panel Ejecutivo de Admin
  const filteredAdminContacts = useMemo(() => {
    const all = adminData?.allContacts || [];
    return all.filter((c: any) => {
      if (
        adminSelectedAgentId !== "ALL" &&
        c.userId !== adminSelectedAgentId
      ) {
        return false;
      }
      if (
        adminSupervisorFilter !== "ALL" &&
        !visibleAgentIdSet.has(c.userId)
      ) {
        return false;
      }
      if (
        adminFilterClass !== "ALL" &&
        c.classification !== adminFilterClass
      ) {
        return false;
      }
      if (adminFilterStatus !== "ALL" && c.status !== adminFilterStatus) {
        return false;
      }
      if (adminSearch.trim()) {
        const q = adminSearch.toLowerCase();
        const matchName = (c.fullName || "").toLowerCase().includes(q);
        const matchPhone = (c.phone || "").includes(q);
        const matchAgent = (c.user?.name || c.user?.email || "")
          .toLowerCase()
          .includes(q);
        const matchRel = (c.relationship || "").toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchAgent && !matchRel) return false;
      }
      return true;
    });
  }, [
    adminData,
    adminSelectedAgentId,
    adminSupervisorFilter,
    visibleAgentIdSet,
    adminFilterClass,
    adminFilterStatus,
    adminSearch,
  ]);

  const filteredAdminLogs = useMemo(() => {
    const logs = adminData?.recentLogs || [];
    return logs.filter((l: any) => {
      if (adminSelectedAgentId !== "ALL" && l.userId !== adminSelectedAgentId) {
        return false;
      }
      if (adminSupervisorFilter !== "ALL" && !visibleAgentIdSet.has(l.userId)) {
        return false;
      }
      return true;
    });
  }, [adminData, adminSelectedAgentId, adminSupervisorFilter, visibleAgentIdSet]);

  const handleToggleAgentTracking = async (
    targetAgentId: string,
    hideFromDashboard: boolean
  ) => {
    setTogglingAgentId(targetAgentId);
    // Actualización optimista inmediata
    setHiddenAgentIds((prev) =>
      hideFromDashboard
        ? Array.from(new Set([...prev, targetAgentId]))
        : prev.filter((id) => id !== targetAgentId)
    );
    try {
      const res = await toggleProject200AgentTracking(
        targetAgentId,
        hideFromDashboard
      );
      if (res.success && Array.isArray(res.hiddenAgentIds)) {
        setHiddenAgentIds(res.hiddenAgentIds);
        showToast(
          "info",
          hideFromDashboard
            ? `${res.agentName || "Agente"} fue ocultado del tablero de seguimiento (su cuenta sigue activa).`
            : `${res.agentName || "Agente"} fue activado nuevamente en el tablero de Tanques de Gasolina.`
        );
      } else if (!res.success) {
        showToast("error", res.error || "No se pudo actualizar visibilidad.");
      }
    } finally {
      setTogglingAgentId(null);
    }
  };

  const adminExecutiveKpis = useMemo(() => {
    const summaries = visibleAgentSummaries;
    const totalAgents = summaries.length;
    const agentsAt200 = summaries.filter((a: any) => a.hasReached200).length;
    const agentsOptimalFuel = summaries.filter(
      (a: any) =>
        (a.qualifiedCount ?? a.prospectosCount + a.referidoresCount) >= 100
    ).length;
    const agentsLowFuel = summaries.filter(
      (a: any) =>
        (a.qualifiedCount ?? a.prospectosCount + a.referidoresCount) < 65
    ).length;
    const totalContacts = summaries.reduce(
      (acc: number, a: any) => acc + a.totalContacts,
      0
    );
    const totalQualified = summaries.reduce(
      (acc: number, a: any) =>
        acc + (a.qualifiedCount ?? a.prospectosCount + a.referidoresCount),
      0
    );
    const totalReferralsOrigin = summaries.reduce(
      (acc: number, a: any) => acc + (a.referralsOriginCount ?? a.referidoresCount),
      0
    );
    const totalCitas = summaries.reduce(
      (acc: number, a: any) => acc + a.citasAgendadasCount,
      0
    );
    const totalTouches = summaries.reduce(
      (acc: number, a: any) => acc + a.totalAttempts,
      0
    );
    const totalDescalificados = summaries.reduce(
      (acc: number, a: any) => acc + a.descalificadosCount,
      0
    );
    const totalMarketSalary = summaries.reduce(
      (acc: number, a: any) => acc + a.estimatedMarketSalarySum,
      0
    );

    return {
      totalAgents,
      agentsAt200,
      agentsOptimalFuel,
      agentsLowFuel,
      totalContacts,
      totalQualified,
      totalReferralsOrigin,
      totalCitas,
      totalTouches,
      totalDescalificados,
      totalMarketSalary,
    };
  }, [adminData]);

  return (
    <div className="space-y-6 pb-16">
      {/* Toast flotante de retroalimentación */}
      {feedbackToast && (
        <div
          className={`fixed bottom-6 right-6 z-50 max-w-md rounded-2xl border p-4 shadow-2xl transition-all duration-300 flex items-start gap-3 ${
            feedbackToast.type === "success"
              ? "bg-emerald-950/95 border-emerald-500 text-emerald-100"
              : feedbackToast.type === "error"
              ? "bg-rose-950/95 border-rose-500 text-rose-100"
              : "bg-slate-900/95 border-indigo-500 text-indigo-100"
          }`}
        >
          {feedbackToast.type === "success" ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : feedbackToast.type === "error" ? (
            <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
          ) : (
            <Sparkles className="h-5 w-5 text-indigo-400 shrink-0 mt-0.5" />
          )}
          <div className="text-sm font-medium leading-relaxed">
            {feedbackToast.message}
          </div>
        </div>
      )}

      {/* Encabezado Principal + Termómetro Meta 200 Contactos */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-6 md:p-8 shadow-xl border border-indigo-500/20">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              Sistema Vivo de Prospección y Ejecución Secuencial
            </div>
            <h1 className="text-2xl md:text-3xl font-black tracking-tight">
              Proyecto 200 — CRM & Piloto Automático de Prospección
            </h1>
            <p className="text-slate-300 text-sm md:text-base leading-relaxed">
              Construye tu inventario inicial de 200 contactos calificados,
              prioriza por capacidad económica y probabilidad de cierre, y deja
              que el sistema te indique exactamente tu siguiente llamada.
            </p>
          </div>

          {/* Tarjetas Duales: Inventario 200 + Tanque de Gasolina (100 Calificados Activos) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full lg:w-auto lg:min-w-[620px]">
            {/* Tarjeta 1: Meta 200 Contactos */}
            <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-200">
                  1. Inventario Total (Meta 200)
                </span>
                {stats.hasReached200 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                    <CheckCircle2 className="h-3 w-3" /> ¡Meta 200!
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                    <AlertTriangle className="h-3 w-3" /> Faltan{" "}
                    {stats.missingFor200}
                  </span>
                )}
              </div>

              <div className="flex items-baseline justify-between mb-2">
                <div className="text-2xl font-black text-white">
                  {stats.totalContacts}{" "}
                  <span className="text-xs font-semibold text-slate-300">
                    / 200 registrados
                  </span>
                </div>
                <span className="text-xs font-bold text-indigo-300">
                  {stats.progressPercentage}%
                </span>
              </div>

              <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden mb-2">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    stats.hasReached200
                      ? "bg-gradient-to-r from-emerald-400 to-teal-500"
                      : "bg-gradient-to-r from-amber-400 via-orange-500 to-indigo-500"
                  }`}
                  style={{ width: `${stats.progressPercentage}%` }}
                />
              </div>

              <p className="text-[11px] text-slate-300 leading-snug">
                Descalificados:{" "}
                <strong className="text-rose-300">
                  {stats.descalificadosCount}
                </strong>{" "}
                · Citas:{" "}
                <strong className="text-emerald-300">
                  {stats.citasAgendadasCount}
                </strong>{" "}
                · Posicionados a futuro:{" "}
                <strong className="text-amber-300">
                  {stats.recordatoriosProgramadosCount || 0}
                </strong>
              </p>
            </div>

            {/* Tarjeta 2: Mi Tanque de Gasolina Comercial (Mínimo 100 Calificados No Descalificados) */}
            {(() => {
              const qualifiedCount =
                stats.qualifiedCount ??
                stats.prospectosCount + stats.referidoresCount;
              const fuelPct = Math.min(100, Math.round((qualifiedCount / 100) * 100));
              const referralsCount =
                stats.referralsOriginCount ?? stats.referidoresCount;
              const baseCount = Math.max(0, qualifiedCount - referralsCount);
              const isOptimal = qualifiedCount >= 100;
              const isMedium = qualifiedCount >= 65 && qualifiedCount < 100;
              const isReserve = qualifiedCount >= 35 && qualifiedCount < 65;

              const badgeStyle = isOptimal
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40"
                : isMedium
                ? "bg-amber-500/20 text-amber-300 border-amber-400/40"
                : isReserve
                ? "bg-orange-500/25 text-orange-300 border-orange-400/40"
                : "bg-rose-500/30 text-rose-200 border-rose-400/50 animate-pulse";

              const barStyle = isOptimal
                ? "bg-gradient-to-r from-emerald-400 via-teal-400 to-emerald-500"
                : isMedium
                ? "bg-gradient-to-r from-amber-400 to-yellow-500"
                : isReserve
                ? "bg-gradient-to-r from-orange-500 to-amber-500"
                : "bg-gradient-to-r from-rose-600 to-orange-500";

              const statusLabel = isOptimal
                ? "🟢 Tanque Lleno · Ritmo Óptimo"
                : isMedium
                ? "🟡 Medio Tanque · Recargar"
                : isReserve
                ? "🟠 En Reserva (< 10 días)"
                : "🔴 ¡Peligro de Paro!";

              return (
                <div className="bg-slate-950/55 backdrop-blur-md border border-indigo-400/30 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      <Flame className="h-3.5 w-3.5 text-amber-400" />
                      2. Tanque de Gasolina (Calificados)
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${badgeStyle}`}
                    >
                      {statusLabel}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between mb-2">
                    <div className="text-2xl font-black text-white">
                      {qualifiedCount}{" "}
                      <span className="text-xs font-semibold text-slate-300">
                        / 100 calificados vivos
                      </span>
                    </div>
                    <span className="text-xs font-black text-amber-300">
                      {fuelPct}%
                    </span>
                  </div>

                  <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden mb-2">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barStyle}`}
                      style={{ width: `${fuelPct}%` }}
                    />
                  </div>

                  <p className="text-[11px] text-slate-300 leading-snug">
                    Base:{" "}
                    <strong className="text-indigo-200">{baseCount}</strong> ·
                    Referidos/COI:{" "}
                    <strong className="text-amber-300">{referralsCount}</strong>{" "}
                    {qualifiedCount < 100 && (
                      <span className="text-amber-200 font-bold">
                        (Suma +{100 - qualifiedCount} calificados)
                      </span>
                    )}
                  </p>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Puente Automático con Encuesta de Satisfacción (Sugerencias de Referidos) */}
      {unimportedReferrals.length > 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-amber-50 via-orange-50/70 to-amber-50 border border-amber-200/80 p-4 md:p-5 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-3">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500 text-white shadow-sm shrink-0">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm md:text-base font-bold text-slate-900">
                  ¡Tienes {unimportedReferrals.length} referido(s) obtenidos en
                  Encuestas de Satisfacción listos para sumarse a tu Proyecto
                  200!
                </h3>
                <p className="text-xs text-slate-600">
                  Haz clic en «Calificar e Integrar» para asignarles sueldo
                  estimado y probabilidad de cierre e inyectarlos en el tope de
                  tu cola de llamadas.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {unimportedReferrals.slice(0, 6).map((ref: any) => (
              <div
                key={ref.id}
                className="bg-white rounded-xl p-3.5 border border-amber-200/90 shadow-xs flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 truncate">
                    {ref.fullName}
                  </div>
                  <div className="text-xs text-slate-600 font-medium">
                    📞 {ref.phone}
                  </div>
                  <div className="text-[11px] text-amber-700 font-medium truncate">
                    Referido por:{" "}
                    {ref.survey?.intervieweeName || "Encuesta de Satisfacción"}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={quickSendingRefId === ref.id}
                    onClick={async () => {
                      setQuickSendingRefId(ref.id);
                      try {
                        const res = await sendSurveyReferralToProject200(ref.id);
                        if (res.success) {
                          showToast("success", res.message || "Referido integrado automáticamente.");
                          await refreshAllData();
                        } else {
                          showToast("error", res.message || "No se pudo integrar el referido.");
                        }
                      } finally {
                        setQuickSendingRefId(null);
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-black shrink-0 transition shadow-xs"
                  >
                    {quickSendingRefId === ref.id ? "Pasando..." : "⚡ Pasar Automático"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openNewContactModal({
                        fullName: ref.fullName,
                        phone: ref.phone,
                        relationship: `Referido por ${
                          ref.survey?.intervieweeName || "Cliente"
                        }`,
                        notes: ref.notes || "Obtenido en Encuesta de Satisfacción",
                        source: "ENCUESTA_SATISFACCION",
                        surveyReferralId: ref.id,
                      })
                    }
                    className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold shrink-0 transition shadow-xs"
                  >
                    + Calificar e Integrar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Radar Automático de Recordatorios Programados para Hoy / Vencidos */}
      {remindersDueToday.length > 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 text-white border border-amber-400/50 p-4 md:p-5 shadow-md space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-400 text-slate-950 shadow-sm shrink-0">
                <Bell className="h-5 w-5 animate-bounce" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[10px] font-black uppercase tracking-wider mb-1">
                  Radar de Seguimiento Puntual Proyecto 200
                </div>
                <h3 className="text-sm md:text-base font-black text-white">
                  ¡Hoy toca contactar a {remindersDueToday.length} prospecto(s)
                  que te pidieron buscarlos en esta fecha!
                </h3>
                <p className="text-xs text-slate-300">
                  Estos prospectos ya fueron colocados automáticamente hasta
                  arriba de tu Piloto Automático con la nota exacta que dejaste
                  en su bitácora.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedQueueContactId(remindersDueToday[0].id);
                setActiveTab("piloto");
              }}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black shrink-0 transition shadow-sm"
            >
              📞 Atender Recordatorios Ahora
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {remindersDueToday.slice(0, 6).map((rem: any) => {
              const overdueDays = getReminderOverdueDays(rem.nextActionAt);
              return (
              <div
                key={rem.id}
                className="bg-white/10 backdrop-blur-xs rounded-xl p-3 border border-white/15 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="font-bold text-xs text-white truncate">
                    {rem.fullName}{" "}
                    <span className="text-amber-300 font-mono">
                      ({rem.phone})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-amber-200 font-semibold mt-0.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                        overdueDays > 0
                          ? "bg-rose-500 text-white"
                          : "bg-amber-400 text-slate-950"
                      }`}
                    >
                      {overdueDays > 0
                        ? `Vencido hace ${overdueDays} día${overdueDays === 1 ? "" : "s"}`
                        : "Recordatorio HOY"}
                    </span>
                    <span>⏰ {formatDateTime(rem.nextActionAt)}</span>
                  </div>
                  {rem.notes && (
                    <div className="text-[11px] text-slate-300 italic truncate mt-0.5">
                      «{rem.notes}»
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openContactHistoryModal(rem, "NOTA")}
                    className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition"
                    title="Abrir Bitácora 360°"
                  >
                    📋 Bitácora
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedQueueContactId(rem.id);
                      setActiveTab("piloto");
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-black transition"
                  >
                    Llamar
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Barra de Navegación del Módulo */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("piloto")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === "piloto"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            <PhoneForwarded className="h-4 w-4" />
            Piloto Automático (Siguiente Acción)
            {activeQueue.length > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-xs ${
                  activeTab === "piloto"
                    ? "bg-white/20 text-white"
                    : "bg-indigo-100 text-indigo-700"
                }`}
              >
                {activeQueue.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("agenda")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === "agenda"
                ? "bg-emerald-600 text-white shadow-md shadow-emerald-500/20"
                : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            <Calendar className="h-4 w-4" />
            Mi Agenda de Citas
            <span
              className={`px-2 py-0.5 rounded-full text-xs ${
                activeTab === "agenda"
                  ? "bg-white/20 text-white"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {(stats.citasAgendadasCount || 0) +
                (stats.recordatoriosProgramadosCount || 0)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("crm")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === "crm"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            <Users className="h-4 w-4" />
            Mi CRM Proyecto 200 ({stats.totalContacts})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("importador")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === "importador"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Importador Excel / CSV
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("estadisticas")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === "estadisticas"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Mis Estadísticas
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("admin")}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                activeTab === "admin"
                  ? "bg-slate-900 text-amber-400 shadow-md border border-amber-400/40"
                  : "bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-300"
              }`}
            >
              <Crown className="h-4 w-4 text-amber-500" />
              Dashboard Ejecutivo Promotoría
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openNewContactModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs md:text-sm font-bold shadow-xs transition"
          >
            <Plus className="h-4 w-4" /> Nuevo Contacto / Referido
          </button>
          <button
            type="button"
            onClick={refreshAllData}
            disabled={isRefreshing}
            className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
            title="Actualizar datos"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>

      {/* =====================================================================
          TAB 1: PILOTO AUTOMÁTICO DE PROSPECCIÓN (SIGUIENTE ACCIÓN INTELIGENTE)
      ===================================================================== */}
      {activeTab === "piloto" && (
        <div className="space-y-6">
          {!currentPilotoContact ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center max-w-2xl mx-auto space-y-4 shadow-xs">
              <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <PhoneForwarded className="h-8 w-8" />
              </div>
              <h2 className="text-xl font-black text-slate-900">
                Tu Cola de Piloto Automático está vacía por ahora
              </h2>
              <p className="text-slate-600 text-sm leading-relaxed">
                {stats.totalContacts === 0
                  ? "Aún no has cargado contactos a tu Proyecto 200. Sube tu plantilla de Excel o agrega tus primeros prospectos para activar la ejecución secuencial."
                  : "Todos tus contactos activos ya tienen cita agendada o han sido descalificados."}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("importador")}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition"
                >
                  Subir Excel / CSV de Proyecto 200
                </button>
                <button
                  type="button"
                  onClick={() => openNewContactModal()}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition"
                >
                  + Agregar Contacto Manualmente
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Columna Izquierda (7 cols): Tarjeta de Enfoque Único y Script Dinámico */}
              <div className="lg:col-span-7 space-y-5">
                {/* Tarjeta del Contacto Actual */}
                <div className="bg-white rounded-3xl border-2 border-indigo-500/80 shadow-lg overflow-hidden">
                  <div className="bg-gradient-to-r from-indigo-600 to-slate-900 px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider">
                        Prioridad #{activeQueue.indexOf(currentPilotoContact) + 1} ({currentPilotoContact.priorityScore} pts)
                      </span>
                      {isFreshPriorityReferral(currentPilotoContact) && (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-500 text-white text-xs font-black uppercase tracking-wider">
                          🔥 Referido Recién Llegado #1
                        </span>
                      )}
                      <span className="text-xs font-semibold text-indigo-100">
                        Siguiente Acción Inteligente Asignada
                      </span>
                    </div>
                    <div className="flex items-center gap-2 bg-white/10 px-3 py-1 rounded-full text-xs font-mono font-bold">
                      <Clock className="h-3.5 w-3.5 text-amber-300 animate-pulse" />
                      Tiempo en estación: {formatTimer(callSeconds)}
                    </div>
                  </div>

                  <div className="p-6 space-y-6">
                    {currentPilotoContact.status === "RECORDATORIO_PROGRAMADO" && (() => {
                      const overdueDays = getReminderOverdueDays(currentPilotoContact.nextActionAt);
                      return (
                      <div
                        className={`rounded-2xl border-2 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          overdueDays > 0
                            ? "bg-rose-50 border-rose-400"
                            : "bg-amber-50 border-amber-400"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <Bell
                            className={`h-5 w-5 shrink-0 mt-0.5 ${
                              overdueDays > 0 ? "text-rose-600" : "text-amber-600"
                            }`}
                          />
                          <div className={`text-xs ${overdueDays > 0 ? "text-rose-950" : "text-amber-950"}`}>
                            <strong className="font-black block">
                              {overdueDays > 0
                                ? `🔴 RECORDATORIO VENCIDO HACE ${overdueDays} DÍA${overdueDays === 1 ? "" : "S"} (${formatDateTime(currentPilotoContact.nextActionAt)})`
                                : `🔔 RECORDATORIO PROGRAMADO PARA HOY (${formatDateTime(currentPilotoContact.nextActionAt)})`}
                            </strong>
                            <span>
                              Este prospecto te pidió que lo volvieras a buscar
                              en esta fecha. Revisa su bitácora abajo antes de
                              marcarle.
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openContactHistoryModal(
                              currentPilotoContact,
                              "NOTA"
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-white text-xs font-black shrink-0 transition ${
                            overdueDays > 0
                              ? "bg-rose-600 hover:bg-rose-700"
                              : "bg-amber-600 hover:bg-amber-700"
                          }`}
                        >
                          📋 Ver Bitácora ({currentPilotoContact._count?.logs ?? currentPilotoContact.logs?.length ?? 0})
                        </button>
                      </div>
                      );
                    })()}

                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                              currentPilotoContact.classification ===
                              "REFERIDOR"
                                ? "bg-purple-100 text-purple-800 border border-purple-200"
                                : "bg-indigo-100 text-indigo-800 border border-indigo-200"
                            }`}
                          >
                            {currentPilotoContact.classification === "REFERIDOR"
                              ? "🤝 Centro de Influencia / Referidor"
                              : "🎯 Prospecto Directo"}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                              currentPilotoContact.closingProbability === "ALTA"
                                ? "bg-emerald-100 text-emerald-800"
                                : currentPilotoContact.closingProbability ===
                                  "MEDIA"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            Probabilidad{" "}
                            {currentPilotoContact.closingProbability}
                          </span>
                          {currentPilotoContact.source ===
                            "ENCUESTA_SATISFACCION" && (
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900">
                              ⭐ Referido Encuesta
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openContactHistoryModal(
                                currentPilotoContact,
                                "NOTA"
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-900 border border-slate-300 transition"
                          >
                            <History className="h-3 w-3" /> Bitácora 360° (
                            {currentPilotoContact._count?.logs ?? currentPilotoContact.logs?.length ?? 0})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openContactHistoryModal(
                                currentPilotoContact,
                                "PROPUESTAS"
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition"
                          >
                            <FileText className="h-3 w-3" /> Propuestas
                          </button>
                        </div>

                        <h2 className="text-2xl md:text-3xl font-black text-slate-900">
                          {currentPilotoContact.fullName}
                        </h2>
                        <p className="text-sm text-slate-600 font-medium">
                          Relación / Vínculo:{" "}
                          <strong className="text-slate-900">
                            {currentPilotoContact.relationship}
                          </strong>
                        </p>
                      </div>

                      {/* Botones de Acción Telefónica Directa (Metodología Teléfono Primero / Contacto Fijado) */}
                      <div className="flex flex-col items-end gap-1.5">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <a
                            href={`tel:${currentPilotoContact.phone}`}
                            onClick={() => {
                              setSelectedQueueContactId(
                                currentPilotoContact.id
                              );
                              setDialedContactIds((prev) => ({
                                ...prev,
                                [currentPilotoContact.id]: true,
                              }));
                            }}
                            className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md shadow-emerald-600/20 transition"
                          >
                            <Phone className="h-4 w-4" />
                            Llamar Ahora ({currentPilotoContact.phone})
                          </a>

                          {dialedContactIds[currentPilotoContact.id] ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-indigo-50 text-indigo-900 border border-indigo-300 font-black text-xs shadow-2xs">
                              <Lock className="h-3.5 w-3.5 text-indigo-600" />
                              Contacto fijado en llamada — Registra el resultado a la derecha →
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-slate-100 text-slate-600 border border-slate-200 font-bold text-xs">
                              <Lock className="h-3.5 w-3.5 text-slate-500" />
                              Contacto fijo en estación (No cambiará hasta guardar respuesta)
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-slate-500">
                          📞 Regla de Oro: Marca primero por teléfono. Si no te contesta, usa el botón «No Contestó» a la derecha para enviar el WhatsApp de Rescate.
                        </span>
                      </div>
                    </div>

                    {/* Métricas Financieras del Prospecto */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
                      <div>
                        <div className="text-[11px] font-bold uppercase text-slate-400">
                          Sueldo Estimado
                        </div>
                        <div className="text-base font-black text-slate-900">
                          {formatCurrencyMXN(
                            currentPilotoContact.estimatedSalary
                          )}
                          /mes
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-bold uppercase text-slate-400">
                          Capacidad Ahorro (10%)
                        </div>
                        <div className="text-base font-black text-emerald-700">
                          {formatCurrencyMXN(
                            Math.round(
                              currentPilotoContact.estimatedSalary * 0.1
                            )
                          )}
                          /mes
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-bold uppercase text-slate-400">
                          Intentos Previos
                        </div>
                        <div className="text-base font-black text-slate-900">
                          {currentPilotoContact.attemptsCount} toques
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-bold uppercase text-slate-400">
                          Último Contacto
                        </div>
                        <div className="text-xs font-bold text-slate-700 mt-1">
                          {formatDateTime(currentPilotoContact.lastAttemptAt)}
                        </div>
                      </div>
                    </div>

                    {currentPilotoContact.notes && (
                      <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-4 py-3 text-xs text-amber-950">
                        <strong className="font-bold">
                          Notas de Contexto:{" "}
                        </strong>
                        {currentPilotoContact.notes}
                      </div>
                    )}

                    {/* Guion Dinámico en Pantalla */}
                    <div className="space-y-4 border-t border-slate-200 pt-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-black uppercase tracking-wider text-indigo-950 flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-indigo-600" />
                          {currentPilotoContact.classification === "REFERIDOR"
                            ? "Guion Oficial para Centro de Influencia / Referidor"
                            : "Guion Oficial de los 5 Pilares para Agendar Cita"}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleInCallClassificationToggle(
                                currentPilotoContact.classification ===
                                  "REFERIDOR"
                                  ? "PROSPECTO"
                                  : "REFERIDOR"
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs font-bold text-purple-800 hover:text-purple-950 bg-purple-50 hover:bg-purple-100 px-3 py-1.5 rounded-lg border border-purple-200 transition"
                            title="Cambia el guion en pantalla sin cerrar la llamada ni saltar al siguiente contacto"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            {currentPilotoContact.classification === "REFERIDOR"
                              ? "Ver Guion Prospecto Directo"
                              : "Cambiar Guion a Referidor (Sin saltar)"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openNewContactModal({
                                relationship: `Referido por ${currentPilotoContact.fullName}`,
                                source: "REFERIDO_DIRECTO",
                                notes: `Obtenido durante llamada con ${currentPilotoContact.fullName}`,
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg border border-emerald-200 transition"
                          >
                            <Plus className="h-3.5 w-3.5" /> Capturar Referido en
                            Llamada
                          </button>
                        </div>
                      </div>

                      {currentPilotoContact.classification === "REFERIDOR" ? (
                        <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-4 space-y-2.5 text-sm text-slate-800 leading-relaxed">
                          <p>
                            <strong>1. Saludo y Reconocimiento:</strong> «¡Hola{" "}
                            <strong>
                              {currentPilotoContact.fullName.split(" ")[0]}
                            </strong>
                            ! Te saluda <strong>{currentUser.name}</strong> de{" "}
                            <strong>{currentUser.agencyName}</strong>. Te llamo
                            porque valoro mucho tu criterio profesional y la
                            relación que tenemos ({currentPilotoContact.relationship}).»
                          </p>
                          <p>
                            <strong>2. Explicación de Valor:</strong> «Estoy
                            expandiendo mi práctica de consultoría financiera y
                            diagnóstico patrimonial sin costo para profesionales
                            y familias que buscan blindar y optimizar su
                            dinero.»
                          </p>
                          <p>
                            <strong>3. Petición de Referidos o Cita:</strong>{" "}
                            «¿Conoces a 2 o 3 personas de tu círculo cercano a
                            quienes les sería valioso un diagnóstico financiero
                            gratuito, o te gustaría que primero lo hagamos
                            contigo esta semana: te queda mejor miércoles a las
                            5:00 PM o viernes a las 11:00 AM?»
                          </p>
                        </div>
                      ) : (
                        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5 text-sm text-slate-800 leading-relaxed">
                          <p>
                            <span className="inline-block px-2 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-bold mr-2">
                              Pilar 1, 2 y 3
                            </span>
                            «¡Hola{" "}
                            <strong>
                              {currentPilotoContact.fullName.split(" ")[0]}
                            </strong>
                            ! Te saluda <strong>{currentUser.name}</strong> de{" "}
                            <strong>{currentUser.agencyName}</strong>. Te marco
                            por nuestra relación de{" "}
                            <strong>{currentPilotoContact.relationship}</strong>
                            .»
                          </p>
                          <p>
                            <span className="inline-block px-2 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-bold mr-2">
                              Pilar 4 (Valor)
                            </span>
                            «Nuestra labor es actuar como{" "}
                            <strong>médicos de las finanzas</strong>: realizamos
                            un diagnóstico de salud financiera 100% gratuito y
                            personalizado de 20 minutos para ayudarte a
                            optimizar tu flujo, proteger tu patrimonio y
                            alcanzar metas sin compromiso.»
                          </p>
                          <p>
                            <span className="inline-block px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-bold mr-2">
                              Pilar 5 (2 Horarios)
                            </span>
                            «Para platicar brevemente por Zoom o en persona,
                            ¿te queda mejor{" "}
                            <strong>mañana a las 6:00 PM</strong> o prefieres{" "}
                            <strong>el jueves a las 11:00 AM</strong>?»
                          </p>
                        </div>
                      )}

                      {/* Escudo Anti-Objeciones en Vivo */}
                      <div className="space-y-2">
                        <div className="text-xs font-bold uppercase text-slate-500">
                          Escudo Anti-Objeciones en Tiempo Real (Clic para ver
                          respuesta exacta + doble alternativa):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {OBJECTION_GUIDES.map((obj) => (
                            <button
                              key={obj.id}
                              type="button"
                              onClick={() => setActiveObjectionId(obj.id)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                                activeObjectionId === obj.id
                                  ? "bg-slate-900 text-white shadow-xs"
                                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                              }`}
                            >
                              {obj.label}
                            </button>
                          ))}
                        </div>
                        <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs md:text-sm text-indigo-950 font-medium leading-relaxed">
                          {
                            OBJECTION_GUIDES.find(
                              (o) => o.id === activeObjectionId
                            )?.response
                          }
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Columna Derecha (5 cols): Candado de Resolución Obligatoria y Siguientes en Cola */}
              <div className="lg:col-span-5 space-y-5">
                <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
                  <div>
                    <h3 className="text-base font-black text-slate-900">
                      Registra el Resultado para Avanzar al Siguiente
                    </h3>
                    <p className="text-xs text-slate-500">
                      El sistema cargará inmediatamente a tu siguiente contacto
                      mejor calificado en cuanto registres qué ocurrió en este
                      toque.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nota rápida de la llamada (opcional):
                    </label>
                    <input
                      type="text"
                      value={actionNotes}
                      onChange={(e) => setActionNotes(e.target.value)}
                      placeholder="Ej. Me pidió marcarle saliendo de junta / Muy receptivo..."
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  {/* Botones de Resolución Secuencial */}
                  <div className="grid grid-cols-1 gap-2.5">
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() =>
                        setPilotoActionModal(
                          pilotoActionModal === "CITA" ? null : "CITA"
                        )
                      }
                      className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md shadow-emerald-600/20 transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <Calendar className="h-5 w-5" />
                        ¡Cita de Diagnóstico Agendada!
                      </span>
                      <ChevronRight className="h-4 w-4" />
                    </button>

                    {/* Sub-panel para confirmar fecha y hora de la cita */}
                    {pilotoActionModal === "CITA" && (
                      <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
                        <div className="text-xs font-bold text-emerald-950">
                          Selecciona el día y horario acordado con{" "}
                          {currentPilotoContact.fullName}:
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                              Fecha de la Cita
                            </label>
                            <input
                              type="date"
                              value={scheduledDate}
                              onChange={(e) => setScheduledDate(e.target.value)}
                              className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                              Hora
                            </label>
                            <input
                              type="time"
                              value={scheduledTime}
                              onChange={(e) => setScheduledTime(e.target.value)}
                              className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                            Notas y acuerdos de la sesión (opcional — texto libre):
                          </label>
                          <textarea
                            rows={3}
                            value={appointmentNotesInput}
                            onChange={(e) =>
                              setAppointmentNotesInput(e.target.value)
                            }
                            placeholder="Ej. Comentó que tiene 2 hijos pequeños; presentarle un VPL educativo o plan de retiro y revisar presupuesto familiar..."
                            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={() => handlePilotoOutcome("CITA_AGENDADA")}
                          className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider transition"
                        >
                          {submittingAction
                            ? "Guardando..."
                            : "Confirmar Cita y Pasar al Siguiente Contacto →"}
                        </button>
                      </div>
                    )}

                    {/* Botón: Posponer / Agendar Recordatorio Futuro ("Ahorita no, pero en Diciembre / X fecha") */}
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() =>
                        setPilotoActionModal(
                          pilotoActionModal === "RECORDATORIO"
                            ? null
                            : "RECORDATORIO"
                        )
                      }
                      className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm shadow-sm shadow-indigo-500/20 transition"
                    >
                      <span className="flex items-center gap-2.5 text-left">
                        <Bell className="h-4 w-4 text-amber-300 shrink-0" />
                        <span>
                          ⏰ Posponer / Agendar Recordatorio («En Diciembre / Otra
                          Fecha»)
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </button>

                    {/* Sub-panel para programar Recordatorio Futuro con Atajos de 1 Clic */}
                    {pilotoActionModal === "RECORDATORIO" && (
                      <div className="p-4 rounded-2xl bg-indigo-50 border-2 border-indigo-300 space-y-3">
                        <div className="text-xs font-black text-indigo-950">
                          ¿Cuándo te pidió {currentPilotoContact.fullName} que lo
                          vuelvas a buscar?
                        </div>

                        {/* Atajos rápidos de 1 clic */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setReminderDate(computePresetDateString("1W"));
                              if (!reminderReasonInput) {
                                setReminderReasonInput(
                                  "Pidió que le llame la próxima semana."
                                );
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-bold text-indigo-900 transition text-left"
                          >
                            📅 En 1 semana
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReminderDate(computePresetDateString("15D"));
                              if (!reminderReasonInput) {
                                setReminderReasonInput(
                                  "Pidió que lo contacte en 15 días (quincena)."
                                );
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-bold text-indigo-900 transition text-left"
                          >
                            📆 En 15 días
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReminderDate(
                                computePresetDateString("NEXT_MONTH")
                              );
                              if (!reminderReasonInput) {
                                setReminderReasonInput(
                                  "Pidió hablar a inicios del próximo mes."
                                );
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-bold text-indigo-900 transition text-left"
                          >
                            🗓️ Inicio próx. mes
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReminderDate(computePresetDateString("DEC"));
                              if (!reminderReasonInput) {
                                setReminderReasonInput(
                                  "Me dijo «Ahorita no, búscame en diciembre con el aguinaldo»."
                                );
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-[11px] font-black text-amber-950 transition text-left"
                          >
                            🎄 En Diciembre (Aguinaldo)
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                              Fecha Exacta del Recordatorio *
                            </label>
                            <input
                              type="date"
                              value={reminderDate}
                              onChange={(e) => setReminderDate(e.target.value)}
                              className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                              Hora sugerida
                            </label>
                            <input
                              type="time"
                              value={reminderTime}
                              onChange={(e) => setReminderTime(e.target.value)}
                              className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-black text-indigo-950 mb-1">
                            ¿Qué sucedió y qué debes recordar ese día? (Obligatorio
                            en Bitácora) *
                          </label>
                          <textarea
                            rows={2}
                            value={reminderReasonInput}
                            onChange={(e) =>
                              setReminderReasonInput(e.target.value)
                            }
                            placeholder="Ej. Me comentó que ahorita está pagando colegiaturas pero en diciembre recibe su aguinaldo y quiere revisar ahorro..."
                            className="w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs text-slate-900"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={() =>
                            handlePilotoOutcome("RECORDATORIO_PROGRAMADO")
                          }
                          className="w-full py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-black uppercase tracking-wider transition"
                        >
                          {submittingAction
                            ? "Guardando Recordatorio..."
                            : "Guardar Recordatorio en Bitácora y Pasar al Siguiente →"}
                        </button>
                      </div>
                    )}

                    {/* Flujo Unificado de "No Contestó + Rescate por WhatsApp" */}
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() =>
                        setPilotoActionModal(
                          pilotoActionModal === "NO_CONTESTO"
                            ? null
                            : "NO_CONTESTO"
                        )
                      }
                      className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-black text-sm transition shadow-xs"
                    >
                      <span className="flex items-center gap-2.5 text-left">
                        <PhoneOff className="h-4 w-4 shrink-0" />
                        <span>
                          📵 No Contestó la Llamada / Buzón (Elegir Rescate WA o
                          Reprogramar)
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </button>

                    {pilotoActionModal === "NO_CONTESTO" && (
                      <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-3">
                        <div className="text-xs font-black text-amber-950">
                          ¿Cómo deseas dar seguimiento a{" "}
                          {currentPilotoContact.fullName} tras no contestar tu
                          llamada?
                        </div>
                        <p className="text-[11px] text-amber-900 leading-relaxed">
                          💡 <strong>Recomendación Metodológica (Doble Toque):</strong>{" "}
                          Envíale ahora mismo un WhatsApp corto de rescate para
                          acordar a qué hora te puede tomar 2 minutos de llamada.
                          Se registrará como <strong>Llamada + Rescate WA</strong>{" "}
                          (sin penalizar tu indicador telefónico).
                        </p>

                        <div className="space-y-2 pt-1">
                          <button
                            type="button"
                            disabled={submittingAction}
                            onClick={() =>
                              handlePilotoOutcome("DOBLE_TOQUE_RESCATE")
                            }
                            className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-black transition shadow-sm"
                          >
                            <span className="flex items-center gap-2 text-left">
                              <MessageCircle className="h-4 w-4 text-teal-200 shrink-0" />
                              <span>
                                💬 Enviar WhatsApp de Rescate + Guardar Intento y
                                Pasar al Siguiente →
                              </span>
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={submittingAction}
                            onClick={() => handlePilotoOutcome("NO_CONTESTO")}
                            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white hover:bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold transition"
                          >
                            <span className="flex items-center gap-2 text-left">
                              <Clock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                              <span>
                                ⏭️ Solo Reprogramar Llamada (+4 hrs, sin
                                WhatsApp) y Pasar al Siguiente →
                              </span>
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() => handlePilotoOutcome("CONVERTIR_REFERIDOR")}
                      className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 font-bold text-sm transition"
                    >
                      <span className="flex items-center gap-2.5 text-left">
                        <Users className="h-4 w-4 text-purple-600 shrink-0" />
                        <span>
                          🤝 Cerrar Llamada como Referidor Activo y Pasar al
                          Siguiente
                        </span>
                      </span>
                      <ArrowRight className="h-4 w-4 text-purple-600 shrink-0" />
                    </button>

                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() =>
                        setPilotoActionModal(
                          pilotoActionModal === "DESCALIFICAR"
                            ? null
                            : "DESCALIFICAR"
                        )
                      }
                      className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-sm transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <UserX className="h-4 w-4 text-rose-600" />
                        Descalificar Candidato (Motivo Obligatorio)
                      </span>
                      <ChevronRight className="h-4 w-4 text-rose-600" />
                    </button>

                    {/* Sub-panel Candado Obligatorio de Descalificación */}
                    {pilotoActionModal === "DESCALIFICAR" && (
                      <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 space-y-3">
                        <div className="flex items-start gap-2 text-xs font-bold text-rose-900">
                          <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            Candado de Calidad Proyecto 200: Es forzoso registrar
                            el motivo exacto por el cual descalificas a este
                            candidato.
                          </span>
                        </div>

                        <select
                          value={disqPreset}
                          onChange={(e) => setDisqPreset(e.target.value)}
                          className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                        >
                          <option value="">
                            -- Selecciona una causa o escribe abajo --
                          </option>
                          {COMMON_DISQUALIFICATION_REASONS.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                          <option value="OTRO">
                            Otro motivo específico (especificar abajo)
                          </option>
                        </select>

                        <textarea
                          rows={2}
                          value={disqReasonInput}
                          onChange={(e) => setDisqReasonInput(e.target.value)}
                          placeholder="Escribe el motivo detallado de la descalificación..."
                          className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs text-slate-900"
                        />

                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={() => handlePilotoOutcome("DESCALIFICAR")}
                          className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider transition"
                        >
                          {submittingAction
                            ? "Procesando..."
                            : "Confirmar Descalificación y Pasar al Siguiente →"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Siguientes en la Cola de Prioridad */}
                <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                      Siguientes Contactos en Cola por Prioridad
                    </h4>
                    <span className="text-xs font-bold text-indigo-600">
                      {activeQueue.length} activos
                    </span>
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {activeQueue.slice(0, 6).map((item, idx) => {
                      const isCurrent = item.id === currentPilotoContact.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (isCurrent) return;
                            if (dialedContactIds[currentPilotoContact.id]) {
                              const ok = window.confirm(
                                `Tienes una llamada iniciada con ${currentPilotoContact.fullName}. ¿Seguro que deseas cambiar de contacto sin registrar primero el resultado de esta llamada?`
                              );
                              if (!ok) return;
                            }
                            setSelectedQueueContactId(item.id);
                          }}
                          className={`w-full text-left p-3 rounded-2xl border transition flex items-center justify-between gap-3 ${
                            isCurrent
                              ? "bg-indigo-50/90 border-indigo-400 shadow-xs"
                              : "bg-slate-50/60 hover:bg-slate-100 border-slate-200/80"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-indigo-700">
                                #{idx + 1}
                              </span>
                              <span className="text-sm font-bold text-slate-900 truncate">
                                {item.fullName}
                              </span>
                              {isCurrent && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-black">
                                  🔒 En estación
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {item.relationship} •{" "}
                              {formatCurrencyMXN(item.estimatedSalary)} • Prob.{" "}
                              {item.closingProbability}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-bold">
                              {item.priorityScore} pts
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 1.5: MI AGENDA DE CITAS Y RECORDATORIOS (VISTA CRONOLÓGICA AGENTE)
      ===================================================================== */}
      {activeTab === "agenda" && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-black uppercase tracking-wider mb-1">
                  <Calendar className="h-3.5 w-3.5 text-emerald-700" />
                  Agenda Oficial Proyecto 200
                </div>
                <h2 className="text-xl font-black text-slate-900">
                  📅 Mi Agenda de Citas de Diagnóstico y Recordatorios
                </h2>
                <p className="text-xs text-slate-600">
                  Aquí se concentran todas las citas exitosas agendadas desde el
                  Piloto Automático y los recordatorios programados a futuro,
                  ordenados por fecha y hora para que nunca pierdas una sesión.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setAgendaFilterType("ALL")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      agendaFilterType === "ALL"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Todos ({(stats.citasAgendadasCount || 0) + (stats.recordatoriosProgramadosCount || 0)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAgendaFilterType("CITA_AGENDADA")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      agendaFilterType === "CITA_AGENDADA"
                        ? "bg-emerald-600 text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    📅 Citas ({stats.citasAgendadasCount || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAgendaFilterType("RECORDATORIO_PROGRAMADO")
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      agendaFilterType === "RECORDATORIO_PROGRAMADO"
                        ? "bg-indigo-600 text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    ⏰ Recordatorios ({stats.recordatoriosProgramadosCount || 0})
                  </button>
                </div>

                <select
                  value={agendaTimeframe}
                  onChange={(e) =>
                    setAgendaTimeframe(e.target.value as any)
                  }
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                >
                  <option value="ALL">🗓️ Todas las fechas</option>
                  <option value="TODAY">🔥 Solo para Hoy</option>
                  <option value="WEEK">📆 Próximos 7 días</option>
                  <option value="UPCOMING">🚀 Próximas vigentes</option>
                </select>
              </div>
            </div>

            {agentAgendaItems.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                  <Calendar className="h-7 w-7" />
                </div>
                <h3 className="text-base font-black text-slate-900">
                  No tienes citas ni recordatorios en este filtro
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Cuando agendes una cita exitosa o un recordatorio desde el
                  Piloto Automático o la Bitácora 360°, aparecerá aquí ordenada
                  por día y hora.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("piloto")}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
                >
                  Ir al Piloto Automático a Prospectar →
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {agentAgendaItems.map((item: any) => {
                  const isCita = item.status === "CITA_AGENDADA";
                  const eventDateRaw =
                    item.scheduledMeetingAt || item.nextActionAt;
                  const eventDate = eventDateRaw
                    ? new Date(eventDateRaw)
                    : null;
                  const now = new Date();
                  const startOfToday = new Date();
                  startOfToday.setHours(0, 0, 0, 0);
                  const endOfToday = new Date();
                  endOfToday.setHours(23, 59, 59, 999);

                  const isToday =
                    eventDate &&
                    eventDate >= startOfToday &&
                    eventDate <= endOfToday;
                  const isPast = eventDate && eventDate < now && !isToday;

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-4 shadow-2xs flex flex-col justify-between gap-3.5 transition ${
                        isCita
                          ? "bg-gradient-to-br from-emerald-50/50 via-white to-white border-emerald-300"
                          : "bg-gradient-to-br from-indigo-50/40 via-white to-white border-indigo-200"
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black ${
                              isCita
                                ? "bg-emerald-600 text-white"
                                : "bg-indigo-600 text-white"
                            }`}
                          >
                            {isCita ? (
                              <>
                                <Calendar className="h-3.5 w-3.5" /> Cita
                                Diagnóstico: {formatDateTime(eventDateRaw)}
                              </>
                            ) : (
                              <>
                                <Bell className="h-3.5 w-3.5" /> Recordatorio:{" "}
                                {formatDateTime(eventDateRaw)}
                              </>
                            )}
                          </span>

                          <div className="flex items-center gap-1.5">
                            {isToday && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase">
                                🔥 HOY
                              </span>
                            )}
                            {isPast && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black">
                                {!isCita && getReminderOverdueDays(eventDateRaw) > 0
                                  ? `⚠️ Vencido hace ${getReminderOverdueDays(eventDateRaw)} día${getReminderOverdueDays(eventDateRaw) === 1 ? "" : "s"}`
                                  : "⚠️ Fecha pasada"}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-start justify-between gap-2 pt-1">
                          <div>
                            <h3 className="text-base font-black text-slate-900">
                              {item.fullName}
                            </h3>
                            <p className="text-xs text-slate-600">
                              📞{" "}
                              <strong className="font-mono">{item.phone}</strong>{" "}
                              · {item.relationship} ·{" "}
                              <strong className="text-emerald-700">
                                {formatCurrencyMXN(item.estimatedSalary)}/mes
                              </strong>
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-bold shrink-0">
                            {item.priorityScore} pts
                          </span>
                        </div>

                        {item.notes && (
                          <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-3 py-2 text-xs text-amber-950 whitespace-pre-line">
                            <strong className="block mb-0.5">Notas / Acuerdos de Sesión:</strong>
                            {item.notes}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <a
                            href={`tel:${item.phone}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                          >
                            <Phone className="h-3.5 w-3.5" /> Llamar
                          </a>
                          <a
                            href={`https://wa.me/52${
                              item.phone
                            }?text=${encodeURIComponent(
                              isCita
                                ? `¡Hola ${
                                    item.fullName.split(" ")[0]
                                  }! Te saluda ${
                                    currentUser.name.split(" ")[0]
                                  } para confirmar nuestra sesión de Diagnóstico Financiero agendada (${formatDateTime(
                                    eventDateRaw
                                  )}). ¡Nos vemos pronto!`
                                : `¡Hola ${
                                    item.fullName.split(" ")[0]
                                  }! Te saluda ${
                                    currentUser.name.split(" ")[0]
                                  }, ¿cómo estás? Como acordamos, te busco en esta fecha.`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-300 text-xs font-bold transition"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-teal-600" />{" "}
                            Confirmar WA
                          </a>
                          <a
                            href={buildGoogleCalendarUrl(
                              item,
                              currentUser.name
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition"
                            title="Agregar a tu Google Calendar"
                          >
                            🗓️ + Google Cal
                          </a>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {isCita && (
                            <a
                              href="/adn"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition"
                            >
                              🩺 Iniciar ADN
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openContactHistoryModal(item, "NOTA")
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black transition"
                          >
                            📝 Notas de Sesión
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openContactHistoryModal(item, "PROPUESTAS")
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-xs font-bold transition"
                          >
                            📄 Propuestas
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openContactHistoryModal(
                                item,
                                isCita ? "CITA" : "RECORDATORIO"
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
                          >
                            <History className="h-3.5 w-3.5" /> Bitácora /
                            Reprogramar
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: MI CRM PROYECTO 200 (INVENTARIO, CALIFICACIÓN Y SEGUIMIENTO)
      ===================================================================== */}
      {activeTab === "crm" && (
        <div className="space-y-5">
          {/* Barra de Filtros y Búsqueda */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre, teléfono de 10 dígitos o relación..."
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterClassification}
                onChange={(e) => setFilterClassification(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50"
              >
                <option value="ALL">Todas las Clasificaciones</option>
                <option value="PROSPECTO">🎯 Prospectos</option>
                <option value="REFERIDOR">🤝 Referidores</option>
                <option value="DESCALIFICADO">🚫 Descalificados</option>
              </select>

              <select
                value={filterProbability}
                onChange={(e) => setFilterProbability(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50"
              >
                <option value="ALL">Cualquier Probabilidad</option>
                <option value="ALTA">🔥 Probabilidad Alta</option>
                <option value="MEDIA">⚡ Probabilidad Media</option>
                <option value="BAJA">❄️ Probabilidad Baja</option>
              </select>

              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50"
              >
                <option value="ALL">Todos los Estatus</option>
                <option value="POR_CONTACTAR">🆕 Por Contactar</option>
                <option value="EN_SEGUIMIENTO">⏳ En Seguimiento</option>
                <option value="RECORDATORIO_PROGRAMADO">
                  ⏰ Recordatorio Programado
                </option>
                <option value="CITA_AGENDADA">📅 Cita Agendada</option>
                <option value="DESCARTADO">🚫 Descartado</option>
              </select>
            </div>
          </div>

          {/* Tabla Viva CRM */}
          <div ref={crmTableTopRef} className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden relative">
            {loadingCrmPage && (
              <div className="px-4 py-2 bg-indigo-50/90 border-b border-indigo-100 flex items-center gap-2 text-xs font-bold text-indigo-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>Cargando página {crmPage} (50 por página)...</span>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 px-4">Prioridad</th>
                    <th className="py-3.5 px-4">Contacto y Teléfono</th>
                    <th className="py-3.5 px-4">Relación / Origen</th>
                    <th className="py-3.5 px-4">Sueldo Est.</th>
                    <th className="py-3.5 px-4">Probabilidad</th>
                    <th className="py-3.5 px-4">
                      Calificación en Proyecto 200
                    </th>
                    <th className="py-3.5 px-4">Estatus / Seguimiento</th>
                    <th className="py-3.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {crmPageContacts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-12 text-center text-slate-500 text-sm"
                      >
                        No se encontraron contactos con los filtros actuales.
                      </td>
                    </tr>
                  ) : (
                    crmPageContacts.map((contact) => (
                      <tr
                        key={contact.id}
                        className="hover:bg-slate-50/80 transition"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-black">
                              {contact.priorityScore} pts
                            </span>
                            {isFreshPriorityReferral(contact) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black">
                                🔥 Referido #1
                              </span>
                            )}
                            {contact.status === "RECORDATORIO_PROGRAMADO" &&
                              contact.nextActionAt &&
                              new Date(contact.nextActionAt) <= new Date(new Date().setHours(23, 59, 59, 999)) && (() => {
                                const overdueDays = getReminderOverdueDays(contact.nextActionAt);
                                return (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black">
                                    ⏰ {overdueDays > 0 ? `Vencido (${overdueDays}d)` : "Recordatorio HOY"}
                                  </span>
                                );
                              })()}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() =>
                              openContactHistoryModal(contact, "NOTA")
                            }
                            className="text-left group focus:outline-none"
                            title="Haz clic para abrir el Expediente 360°, revisar su bitácora o agendar un recordatorio"
                          >
                            <div className="font-bold text-slate-900 group-hover:text-indigo-600 transition flex items-center gap-1.5">
                              <span className="underline decoration-slate-300 group-hover:decoration-indigo-500 underline-offset-2">
                                {contact.fullName}
                              </span>
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-black">
                                📋 {contact._count?.logs ?? contact.logs?.length ?? 0}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 font-mono flex items-center gap-2 mt-0.5">
                              <span>📞 {contact.phone}</span>
                              <span className="text-[10px] font-sans font-bold text-indigo-600 opacity-80 group-hover:opacity-100">
                                Ver bitácora / Agendar →
                              </span>
                            </div>
                            {contact.notes && (
                              <div className="mt-1 text-[11px] text-slate-600 bg-amber-50/70 border border-amber-200/70 rounded-lg px-2 py-0.5 max-w-xs truncate italic">
                                💬 «{contact.notes}»
                              </div>
                            )}
                          </button>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="text-xs font-semibold text-slate-800">
                            {contact.relationship}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {contact.source === "ENCUESTA_SATISFACCION"
                              ? "⭐ Encuesta Satisfacción"
                              : contact.source === "REFERIDO_25_PUNTOS"
                              ? "🎯 Referido (25 Puntos)"
                              : contact.source === "EXCEL"
                              ? "📥 Plantilla Excel"
                              : "✍️ Registro Directo"}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {formatCurrencyMXN(contact.estimatedSalary)}
                          </div>
                          <div className="text-[11px] text-emerald-700 font-semibold">
                            Ahorro 10%:{" "}
                            {formatCurrencyMXN(
                              Math.round(contact.estimatedSalary * 0.1)
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                              contact.closingProbability === "ALTA"
                                ? "bg-emerald-100 text-emerald-800"
                                : contact.closingProbability === "MEDIA"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {contact.closingProbability}
                          </span>
                        </td>

                        {/* Calificación Interactiva con Candado en Descalificado */}
                        <td className="py-3.5 px-4">
                          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickClassificationChange(
                                  contact,
                                  "PROSPECTO"
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                contact.classification === "PROSPECTO"
                                  ? "bg-indigo-600 text-white shadow-xs"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Prospecto
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickClassificationChange(
                                  contact,
                                  "REFERIDOR"
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                contact.classification === "REFERIDOR"
                                  ? "bg-purple-600 text-white shadow-xs"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Referidor
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickClassificationChange(
                                  contact,
                                  "DESCALIFICADO"
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                contact.classification === "DESCALIFICADO"
                                  ? "bg-rose-600 text-white shadow-xs"
                                  : "text-slate-600 hover:text-rose-700"
                              }`}
                            >
                              Descalificado
                            </button>
                          </div>
                          {contact.classification === "DESCALIFICADO" &&
                            contact.disqualificationReason && (
                              <div className="mt-1.5 text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1 max-w-xs">
                                <strong>Motivo:</strong>{" "}
                                {contact.disqualificationReason}
                              </div>
                            )}
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                              contact.status === "CITA_AGENDADA"
                                ? "bg-emerald-100 text-emerald-800"
                                : contact.status === "RECORDATORIO_PROGRAMADO"
                                ? "bg-indigo-100 text-indigo-900 border border-indigo-300"
                                : contact.status === "EN_SEGUIMIENTO"
                                ? "bg-amber-100 text-amber-800"
                                : contact.status === "DESCARTADO"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {contact.status === "CITA_AGENDADA"
                              ? "📅 Cita Agendada"
                              : contact.status === "RECORDATORIO_PROGRAMADO"
                              ? "⏰ Recordatorio Programado"
                              : contact.status === "EN_SEGUIMIENTO"
                              ? "⏳ En Seguimiento"
                              : contact.status === "DESCARTADO"
                              ? "🚫 Descartado"
                              : "🆕 Por Contactar"}
                          </span>
                          <div className="text-[11px] text-slate-500 mt-1">
                            {contact.attemptsCount} toques •{" "}
                            {contact.status === "CITA_AGENDADA" &&
                            contact.scheduledMeetingAt
                              ? `Cita: ${formatDateTime(
                                  contact.scheduledMeetingAt
                                )}`
                              : contact.status === "RECORDATORIO_PROGRAMADO" &&
                                contact.nextActionAt
                              ? `🔔 Toca llamar: ${formatDateTime(
                                  contact.nextActionAt
                                )}`
                              : formatDateTime(contact.lastAttemptAt)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {contact.classification !== "DESCALIFICADO" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedQueueContactId(contact.id);
                                  setActiveTab("piloto");
                                }}
                                className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition"
                                title="Atender ahora en Piloto Automático"
                              >
                                <PhoneForwarded className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openContactHistoryModal(contact, "RECORDATORIO")
                              }
                              className="p-1.5 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 transition"
                              title="Agendar recordatorio futuro (ej. Búscame en diciembre)"
                            >
                              <Bell className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openContactHistoryModal(contact, "NOTA")
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-indigo-700 text-xs font-bold inline-flex items-center gap-1 transition"
                              title="Abrir Expediente 360° y Bitácora de comentarios"
                            >
                              <History className="h-3.5 w-3.5" /> Bitácora
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditContactModal(contact)}
                              className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
                              title="Editar contacto"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteContact(contact)}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition"
                              title="Eliminar contacto"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <FastPaginationFooter
              page={crmPage}
              totalPages={crmTotalPages}
              totalCount={crmTotalCount}
              pageSize={CRM_PAGE_SIZE}
              loading={loadingCrmPage}
              onPageChange={(nextPage) => {
                setCrmPage(nextPage);
                crmTableTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            />
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: IMPORTADOR Y VALIDADOR INTELIGENTE EXCEL / CSV
      ===================================================================== */}
      {activeTab === "importador" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Instrucciones de Layout Flexible e Inteligente */}
            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">
                <FileSpreadsheet className="h-4 w-4" />
                Motor Inteligente de Importación Excel / CSV
              </div>
              <h2 className="text-xl font-black text-slate-900">
                Layout Oficial para tus 200 Contactos
              </h2>
              <p className="text-xs md:text-sm text-slate-600 leading-relaxed">
                Nuestro lector universal detecta automáticamente archivos{" "}
                <strong className="text-slate-900">
                  Excel (.xlsx, .xls) y CSV (.csv separados por coma o punto y coma)
                </strong>
                , une columnas de <em>Nombre + Apellidos</em> si vienen separadas y limpia prefijos telefónicos (<code>+52</code>, <code>521</code>, guiones o espacios).
              </p>

              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900">
                    1. Nombre Completo (Obligatorio)
                  </div>
                  <div className="text-slate-600">
                    Acepta una sola columna (<em>Nombre Completo</em>) o columnas separadas (<em>Nombre</em> + <em>Apellidos</em>).
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900">
                    2. Teléfono Celular a 10 Dígitos (Obligatorio)
                  </div>
                  <div className="text-slate-600">
                    Limpia automáticamente espacios, paréntesis, guiones y lada <code>+52</code> para dejar los 10 dígitos.
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900">
                    3. Relación con el Agente
                  </div>
                  <div className="text-slate-600">
                    Ej. Amigo de universidad, Familiar, Ex compañero de trabajo, Referido, Vecino.
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900">
                    4. Sueldo Mensual Estimado
                  </div>
                  <div className="text-slate-600">
                    Acepta números (<code>45000</code>), moneda (<code>$45,000.00</code>), miles (<code>45 mil</code> / <code>45k</code>) o rangos (<code>30,000 - 50,000</code>).
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900">
                    5. Probabilidad de Cierre
                  </div>
                  <div className="text-slate-600">
                    Acepta <strong>Alta</strong>, <strong>Media</strong> o <strong>Baja</strong> (o porcentajes como <code>80%</code>).
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate("xlsx")}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-sm transition"
                >
                  <Download className="h-4 w-4 shrink-0" />
                  Plantilla Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate("csv")}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-xs transition"
                >
                  <FileText className="h-4 w-4 shrink-0" />
                  Plantilla CSV (.csv)
                </button>
              </div>
            </div>

            {/* Zona de Carga (con Drag & Drop) y Reporte de Auditoría */}
            <div className="lg:col-span-7 space-y-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!isDraggingFile) setIsDraggingFile(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingFile(false);
                }}
                onDrop={handleFileDrop}
                className={`bg-white rounded-3xl border-2 border-dashed p-8 text-center transition space-y-4 ${
                  isDraggingFile
                    ? "border-indigo-600 bg-indigo-50/50 scale-[1.01]"
                    : "border-indigo-300 hover:border-indigo-500"
                }`}
              >
                <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                  <Upload className="h-8 w-8" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-lg font-black text-slate-900">
                    Arrastra y suelta tu archivo Excel (.xlsx, .xls) o CSV (.csv)
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Puedes subir tu archivo en una sola carga o en varias entregas hasta alcanzar y superar tus 200 contactos válidos.
                  </p>
                </div>

                {/* Toggle Auto-Completado Inteligente */}
                <div className="max-w-lg mx-auto bg-slate-50 border border-slate-200 rounded-2xl p-3 text-left flex items-start gap-3">
                  <input
                    id="smart-defaults-toggle"
                    type="checkbox"
                    checked={applySmartDefaults}
                    onChange={(e) => setApplySmartDefaults(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <label
                    htmlFor="smart-defaults-toggle"
                    className="text-xs text-slate-700 cursor-pointer leading-relaxed"
                  >
                    <strong className="text-slate-900 block">
                      Auto-completar datos secundarios faltantes (Recomendado)
                    </strong>
                    Si una fila tiene <strong>Nombre</strong> y <strong>Teléfono de 10 dígitos</strong> pero dejaste vacío el Sueldo, la Relación o la Probabilidad, se asignarán valores base editables (<code>$35,000</code>, <code>Conocido / Red Personal</code>, <code>Media</code>) para no rechazar tus contactos.
                  </label>
                </div>

                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                    onChange={handleFileUpload}
                    className="hidden"
                    id="proyecto200-file-upload"
                  />
                  <label
                    htmlFor="proyecto200-file-upload"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm cursor-pointer shadow-md shadow-indigo-500/20 transition"
                  >
                    <Upload className="h-4 w-4" />
                    {isUploadingFile
                      ? "Analizando columnas y validando teléfonos..."
                      : "Seleccionar Archivo Excel / CSV"}
                  </label>
                </div>
              </div>

              {/* Resultado del Validador Inteligente */}
              {importReport && (
                <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <h3 className="text-lg font-black text-slate-900">
                        Dictamen del Validador Inteligente
                      </h3>
                      <p className="text-xs text-slate-600">
                        {importReport.message}
                      </p>
                    </div>
                    {importReport.hasReached200 ? (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-black">
                        ✅ Meta de 200 Contactos Completada (
                        {importReport.totalValidContactsInDb}/200)
                      </span>
                    ) : (
                      <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-black">
                        ⚠️ Te faltan {importReport.missingFor200} contactos para
                        los 200
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                      <div className="text-xs font-bold text-emerald-800">
                        Importados Válidos
                      </div>
                      <div className="text-2xl font-black text-emerald-950">
                        {importReport.importedCount}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200">
                      <div className="text-xs font-bold text-rose-800">
                        Filas Excluidas
                      </div>
                      <div className="text-2xl font-black text-rose-950">
                        {importReport.excludedCount}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200">
                      <div className="text-xs font-bold text-indigo-800">
                        Acumulado Válido
                      </div>
                      <div className="text-2xl font-black text-indigo-950">
                        {importReport.totalValidContactsInDb} / 200
                      </div>
                    </div>
                  </div>

                  {!importReport.hasReached200 && (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-3">
                      <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong className="font-black block mb-0.5">
                          Aún no alcanzas los 200 contactos obligatorios para
                          iniciar el programa:
                        </strong>
                        Actualmente cuentas con{" "}
                        <strong>
                          {importReport.totalValidContactsInDb} contactos
                          válidos
                        </strong>
                        . Te faltan{" "}
                        <strong className="underline">
                          {importReport.missingFor200} contactos completos
                        </strong>
                        . Puedes corregir las filas excluidas aquí mismo abajo sin salir de la plataforma.
                      </div>
                    </div>
                  )}

                  {editableExcludedRows.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-black uppercase tracking-wider text-rose-700">
                            Corrección Rápida en Línea de Filas Excluidas ({editableExcludedRows.length})
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Corrige el nombre o teléfono a 10 dígitos directamente aquí y presiona{" "}
                            <strong>Importar Filas Corregidas</strong>.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleRetryExcludedRows}
                          disabled={isRetryingExcluded}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black shadow-xs transition"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {isRetryingExcluded
                            ? "Importando corregidas..."
                            : "Guardar e Importar Filas Corregidas"}
                        </button>
                      </div>

                      <div className="max-h-80 overflow-y-auto rounded-2xl border border-rose-200 divide-y divide-rose-100">
                        {editableExcludedRows.map((ex: any, idx: number) => (
                          <div
                            key={idx}
                            className="p-3 bg-rose-50/40 text-xs space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-black text-rose-900">
                                Fila #{ex.rowNumber}
                              </span>
                              <span className="text-rose-700 font-semibold">
                                Motivo: <strong>{(ex.reasons || []).join(" | ")}</strong>
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <div className="sm:col-span-5">
                                <input
                                  type="text"
                                  value={ex.fullName}
                                  placeholder="Nombre completo"
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setEditableExcludedRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, fullName: val } : item
                                      )
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs font-medium"
                                />
                              </div>
                              <div className="sm:col-span-4">
                                <input
                                  type="text"
                                  value={ex.phone}
                                  placeholder="Teléfono (10 dígitos)"
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setEditableExcludedRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, phone: val } : item
                                      )
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs font-mono"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <input
                                  type="text"
                                  value={ex.relationship}
                                  placeholder="Relación"
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setEditableExcludedRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, relationship: val } : item
                                      )
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: MIS ESTADÍSTICAS Y EMBUDO DE CONVERSIÓN
      ===================================================================== */}
      {activeTab === "estadisticas" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-xs font-bold uppercase text-slate-400">
                Valor de Mercado (Sueldos)
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {formatCurrencyMXN(stats.estimatedMarketValue)}
              </div>
              <div className="text-xs text-emerald-700 font-bold mt-1">
                Potencial de ahorro (10%):{" "}
                {formatCurrencyMXN(stats.estimatedMonthlySavingsPotential)}/mes
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-xs font-bold uppercase text-slate-400">
                Composición del Inventario
              </div>
              <div className="text-2xl font-black text-indigo-700 mt-1">
                {stats.prospectosCount} Prospectos
              </div>
              <div className="text-xs text-slate-600 font-semibold mt-1">
                {stats.referidoresCount} Referidores •{" "}
                {stats.descalificadosCount} Descalificados
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-xs font-bold uppercase text-slate-400">
                Citas Agendadas
              </div>
              <div className="text-2xl font-black text-emerald-600 mt-1">
                {stats.citasAgendadasCount} Citas
              </div>
              <div className="text-xs text-slate-600 font-semibold mt-1">
                {stats.enSeguimientoCount} en seguimiento activo
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-xs font-bold uppercase text-slate-400">
                Actividad Telefónica
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {stats.totalAttempts} Toques
              </div>
              <div className="text-xs text-slate-600 font-semibold mt-1">
                {stats.porContactarCount} pendientes por primer toque
              </div>
            </div>
          </div>

          {/* Bitácora Reciente del Agente */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h3 className="text-base font-black text-slate-900">
              Mi Bitácora Reciente de Ejecución en Proyecto 200
            </h3>
            {recentLogs.length === 0 ? (
              <p className="text-sm text-slate-500">
                Aún no hay actividad registrada. Inicia tu sesión en Piloto
                Automático.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentLogs.map((log: any) => (
                  <div
                    key={log.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">
                        {log.contact?.fullName || "Contacto"}
                      </span>{" "}
                      —{" "}
                      <span className="text-slate-700 font-medium">
                        {log.outcome}
                      </span>
                      {log.notes && (
                        <span className="text-slate-500 italic ml-2">
                          «{log.notes}»
                        </span>
                      )}
                    </div>
                    <span className="text-slate-400 font-mono">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: DASHBOARD EJECUTIVO DE PROMOTORÍA (ADMIN / SUPER_ADMIN)
      ===================================================================== */}
      {activeTab === "admin" && isAdmin && (
        <div className="space-y-6">
          {/* Banner Ejecutivo */}
          <div className="rounded-3xl bg-slate-900 text-white p-6 border border-amber-400/30 shadow-lg space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-amber-400 text-xs font-black uppercase tracking-wider mb-1">
                  <Crown className="h-4 w-4" />
                  Torre de Control Ejecutiva — {currentUser.agencyName}
                </div>
                <h2 className="text-xl md:text-2xl font-black">
                  Auditoría Integral de Proyecto 200 por Agente y Contacto
                </h2>
                <p className="text-xs text-slate-300">
                  Supervisa cuántos agentes ya completaron sus 200 contactos,
                  audita el estatus de cada prospecto y revisa los motivos de
                  descalificación en tiempo real.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {supervisorsList.length > 0 && (
                  <select
                    value={adminSupervisorFilter}
                    onChange={(e) => setAdminSupervisorFilter(e.target.value)}
                    className="rounded-xl bg-slate-800 border border-amber-400/40 text-amber-200 px-3 py-2 text-xs font-bold"
                    title="Filtrar por Desarrollador / Líder responsable"
                  >
                    <option value="ALL">👑 Todos los Desarrolladores</option>
                    {supervisorsList.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        Equipo de: {sup.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setAdminSubView("agentes")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    adminSubView === "agentes"
                      ? "bg-amber-400 text-slate-950"
                      : "bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  Resumen por Agente
                </button>
                <button
                  type="button"
                  onClick={() => setAdminSubView("agenda")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    adminSubView === "agenda"
                      ? "bg-emerald-400 text-slate-950"
                      : "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 border border-emerald-400/30"
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Agenda de Citas ({adminExecutiveKpis.totalCitas})
                </button>
                <button
                  type="button"
                  onClick={() => setAdminSubView("contactos")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    adminSubView === "contactos"
                      ? "bg-amber-400 text-slate-950"
                      : "bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  Detalle de Contactos (
                  {adminSubView === "contactos"
                    ? adminContactsTotalCount
                    : filteredAdminContacts.length}
                  )
                </button>
                <button
                  type="button"
                  onClick={() => setAdminSubView("bitacora")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    adminSubView === "bitacora"
                      ? "bg-amber-400 text-slate-950"
                      : "bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  Bitácora en Vivo
                </button>
              </div>
            </div>

            {/* KPIs Ejecutivos de la Promotoría */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
              <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
                <div className="text-[11px] text-slate-400 font-bold uppercase">
                  Agentes Activos
                </div>
                <div className="text-2xl font-black text-white mt-0.5">
                  {adminExecutiveKpis.totalAgents}
                </div>
              </div>
              <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
                <div className="text-[11px] text-amber-300 font-bold uppercase">
                  Inventario 200 Listo
                </div>
                <div className="text-2xl font-black text-emerald-400 mt-0.5">
                  {adminExecutiveKpis.agentsAt200} /{" "}
                  {adminExecutiveKpis.totalAgents}
                </div>
              </div>
              <div className="bg-emerald-500/10 border border-emerald-400/30 rounded-2xl p-3.5">
                <div className="text-[11px] text-emerald-300 font-bold uppercase">
                  ⛽ Tanque Lleno (≥100 Calif.)
                </div>
                <div className="text-2xl font-black text-emerald-400 mt-0.5">
                  {adminExecutiveKpis.agentsOptimalFuel} /{" "}
                  {adminExecutiveKpis.totalAgents}
                </div>
              </div>
              <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
                <div className="text-[11px] text-indigo-300 font-bold uppercase">
                  Calificados Vivos / Total
                </div>
                <div className="text-2xl font-black text-white mt-0.5">
                  {adminExecutiveKpis.totalQualified}{" "}
                  <span className="text-xs font-semibold text-slate-400">
                    / {adminExecutiveKpis.totalContacts}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminSubView("agenda")}
                className="bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 rounded-2xl p-3.5 text-left transition"
                title="Clic para abrir la Agenda de Citas del Equipo"
              >
                <div className="text-[11px] text-emerald-300 font-bold uppercase flex items-center justify-between">
                  <span>📅 Citas Agendadas</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </div>
                <div className="text-2xl font-black text-emerald-400 mt-0.5">
                  {adminExecutiveKpis.totalCitas}
                </div>
              </button>
              <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
                <div className="text-[11px] text-rose-300 font-bold uppercase">
                  Quemados / Descalif.
                </div>
                <div className="text-2xl font-black text-rose-400 mt-0.5">
                  {adminExecutiveKpis.totalDescalificados}
                </div>
              </div>
            </div>
          </div>

          {/* Subvista 1: Tablero de Tanques de Gasolina + Tabla Ejecutiva por Agente */}
          {adminSubView === "agentes" && (
            <div className="space-y-6">
              {/* TABLERO VISUAL DE TANQUES DE GASOLINA COMERCIAL POR ASESOR */}
              <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 md:p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black uppercase tracking-wider">
                      <Flame className="h-3.5 w-3.5 text-amber-600" />
                      Metodología LIMRA / MDRT 200 Totales · 100 Calificados Vivos
                    </div>
                    <h3 className="text-lg font-black text-slate-900">
                      ⛽ Tanques de Gasolina Comercial por Asesor (Ritmo y Combustible Activo)
                    </h3>
                    <p className="text-xs text-slate-600 max-w-3xl">
                      Todo asesor debe tener <strong>200 prospectos registrados</strong>, pero su ritmo real depende de mantener siempre al menos{" "}
                      <strong className="text-emerald-700">100 prospectos calificados (no descalificados)</strong> combinando{" "}
                      <span className="font-bold text-indigo-700">Contactos Base</span> +{" "}
                      <span className="font-bold text-amber-700">Referidos (Octanaje Premium)</span>. Si el tanque baja de 65 calificados, debe recargar pidiendo referidos de inmediato.
                    </p>
                  </div>

                  {/* Leyenda de Semáforo de Gasolina + Botón Gestionar Agentes Visibles */}
                  <div className="flex flex-col items-start lg:items-end gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setShowAgentVisibilityDrawer((prev) => !prev)
                      }
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black border transition shadow-xs ${
                        showAgentVisibilityDrawer
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border-indigo-200"
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Gestionar Agentes Visibles ({visibleAgentSummaries.length} en seguimiento
                      {hiddenAgentIds.length > 0
                        ? ` · ${hiddenAgentIds.length} ocultos`
                        : ""}
                      )
                    </button>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                        ≥100 Óptimo (4-5 sem)
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200">
                        <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                        65–99 Medio (Recargar)
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-orange-50 text-orange-800 border border-orange-200">
                        <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                        35–64 Reserva (&lt;10 días)
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 text-rose-800 border border-rose-200">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                        &lt;35 Peligro de Paro
                      </span>
                    </div>
                  </div>
                </div>

                {/* Gaveta Desplegable para Activar / Desactivar Agentes del Tablero de Seguimiento */}
                {showAgentVisibilityDrawer && (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                          Selector de Agentes en Seguimiento Cercano (Proyecto 200)
                        </h4>
                        <p className="text-xs text-slate-600">
                          Los agentes desactivados aquí <strong>conservan su cuenta activa</strong> en la plataforma, pero se ocultan del Tablero de Tanques de Gasolina y no alteran los KPIs de tu promotoría hasta que decidas volver a activarlos.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAgentVisibilityDrawer(false)}
                        className="text-xs font-bold text-slate-500 hover:text-slate-900 self-end sm:self-center"
                      >
                        Cerrar panel ✕
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                      {(adminData?.agentSummaries || []).map((ag: any) => {
                        const isHidden = hiddenAgentIds.includes(ag.agentId);
                        const isBusy = togglingAgentId === ag.agentId;
                        return (
                          <div
                            key={ag.agentId}
                            className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition ${
                              isHidden
                                ? "bg-slate-100/80 border-slate-200 opacity-75"
                                : "bg-white border-emerald-200 shadow-2xs"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {ag.name}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {ag.totalContacts}/200 contactos ·{" "}
                                {ag.qualifiedCount ??
                                  ag.prospectosCount + ag.referidoresCount}{" "}
                                calificados
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleToggleAgentTracking(ag.agentId, !isHidden)
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black transition shrink-0 ${
                                isHidden
                                  ? "bg-slate-200 hover:bg-emerald-600 text-slate-700 hover:text-white"
                                  : "bg-emerald-100 hover:bg-rose-100 text-emerald-900 hover:text-rose-800 border border-emerald-300"
                              }`}
                            >
                              {isHidden ? (
                                <>
                                  <Eye className="h-3 w-3" /> Activar
                                </>
                              ) : (
                                <>
                                  <EyeOff className="h-3 w-3" /> Ocultar
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Grid de Tanques por Asesor */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {visibleAgentSummaries.map((ag: any) => {
                    const qualifiedCount =
                      ag.qualifiedCount ??
                      ag.prospectosCount + ag.referidoresCount;
                    const referralsCount =
                      ag.referralsOriginCount ?? ag.referidoresCount;
                    const baseCount =
                      ag.baseContactsCount ??
                      Math.max(0, qualifiedCount - referralsCount);
                    const disqualifiedCount = ag.descalificadosCount || 0;
                    const fuelPct = Math.min(
                      100,
                      Math.round((qualifiedCount / 100) * 100)
                    );

                    const isOptimal = qualifiedCount >= 100;
                    const isMedium =
                      qualifiedCount >= 65 && qualifiedCount < 100;
                    const isReserve =
                      qualifiedCount >= 35 && qualifiedCount < 65;

                    const cardBorder = isOptimal
                      ? "border-emerald-200 bg-gradient-to-br from-emerald-50/40 via-white to-white"
                      : isMedium
                      ? "border-amber-200 bg-gradient-to-br from-amber-50/40 via-white to-white"
                      : isReserve
                      ? "border-orange-300 bg-gradient-to-br from-orange-50/50 via-white to-white"
                      : "border-rose-300 bg-gradient-to-br from-rose-50/60 via-white to-white";

                    const tankFillStyle = isOptimal
                      ? "bg-gradient-to-t from-emerald-600 via-emerald-500 to-teal-400"
                      : isMedium
                      ? "bg-gradient-to-t from-amber-600 via-amber-500 to-yellow-400"
                      : isReserve
                      ? "bg-gradient-to-t from-orange-600 via-orange-500 to-amber-400"
                      : "bg-gradient-to-t from-rose-700 via-rose-600 to-orange-500";

                    const badgeStyle = isOptimal
                      ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                      : isMedium
                      ? "bg-amber-100 text-amber-900 border-amber-300"
                      : isReserve
                      ? "bg-orange-100 text-orange-900 border-orange-300"
                      : "bg-rose-100 text-rose-900 border-rose-300 animate-pulse";

                    const statusText = isOptimal
                      ? "🟢 Tanque Lleno · Ritmo Sano (4–5 sem)"
                      : isMedium
                      ? `🟡 Medio Tanque · Faltan ${100 - qualifiedCount} calif.`
                      : isReserve
                      ? `🟠 En Reserva (<10 días) · Urgente +${100 - qualifiedCount} ref.`
                      : `🔴 ¡Peligro de Paro! Solo ${qualifiedCount} calificados`;

                    // Porcentajes sobre la meta de 200 (o inventario real si supera 200) para la barra de composición
                    const barDenom = Math.max(200, ag.totalContacts || 0);
                    const baseBarPct = Math.min(
                      100,
                      Math.round((baseCount / barDenom) * 100)
                    );
                    const refBarPct = Math.min(
                      100 - baseBarPct,
                      Math.round((referralsCount / barDenom) * 100)
                    );
                    const disqBarPct = Math.min(
                      100 - baseBarPct - refBarPct,
                      Math.round((disqualifiedCount / barDenom) * 100)
                    );

                    const totalLoggedTouches =
                      (ag.phoneTouchesCount || 0) +
                      (ag.whatsappTouchesCount || 0);
                    const waRatio = ag.whatsappRatioPct || 0;
                    const phoneRatio =
                      totalLoggedTouches > 0 ? 100 - waRatio : 100;
                    const hasExcessWhatsapp =
                      totalLoggedTouches >= 3 && waRatio > 30;

                    return (
                      <div
                        key={ag.agentId}
                        className={`rounded-2xl border p-4 shadow-xs transition hover:shadow-md flex flex-col justify-between gap-3.5 ${cardBorder}`}
                      >
                        {/* Encabezado de Asesor + Tanque Vertical Visual */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h4 className="text-sm font-black text-slate-900 truncate">
                                {ag.name}
                              </h4>
                              {ag.hasReached200 && (
                                <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                  {ag.totalContacts}/200
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {ag.email}
                            </p>
                            <div className="mt-2">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${badgeStyle}`}
                              >
                                {statusText}
                              </span>
                            </div>
                          </div>

                          {/* Cilindro Visual de Tanque de Gasolina */}
                          <div className="flex flex-col items-center shrink-0">
                            <div className="w-5 h-1.5 bg-slate-300 rounded-t-sm" />
                            <div className="relative w-12 h-20 rounded-xl border-2 border-slate-700 bg-slate-900 overflow-hidden flex flex-col justify-end shadow-inner">
                              {/* Marcas de medición del tanque (Full, 3/4, 1/2, R) */}
                              <div className="absolute inset-x-0 top-[25%] border-t border-dashed border-white/20 z-10" />
                              <div className="absolute inset-x-0 top-[50%] border-t border-dashed border-white/25 z-10" />
                              <div className="absolute inset-x-0 top-[75%] border-t border-dashed border-rose-400/40 z-10" />
                              <div
                                className={`w-full transition-all duration-700 ${tankFillStyle}`}
                                style={{ height: `${Math.max(6, fuelPct)}%` }}
                              />
                              <div className="absolute inset-0 flex flex-col items-center justify-center z-20 pointer-events-none">
                                <span className="text-xs font-black text-white drop-shadow">
                                  {fuelPct}%
                                </span>
                                <span className="text-[9px] font-bold text-white/80 uppercase">
                                  {qualifiedCount}/100
                                </span>
                              </div>
                            </div>
                            <span className="text-[10px] font-bold text-slate-500 mt-1">
                              Calificados
                            </span>
                          </div>
                        </div>

                        {/* Barra de Composición: Contactos Base vs Referidos vs Descalificados (sobre 200) */}
                        <div className="space-y-1.5 bg-white/90 rounded-xl p-3 border border-slate-200/80">
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className="text-slate-700">
                              Composición de Inventario ({ag.totalContacts} / 200)
                            </span>
                            <span className="text-emerald-700 font-black">
                              {qualifiedCount} Vivos · {disqualifiedCount} Quemados
                            </span>
                          </div>

                          {/* Barra apilada de Contactos + Referidos + Quemados */}
                          <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex">
                            {baseBarPct > 0 && (
                              <div
                                className="h-full bg-indigo-600 transition-all"
                                style={{ width: `${baseBarPct}%` }}
                                title={`Contactos Base Calificados: ${baseCount}`}
                              />
                            )}
                            {refBarPct > 0 && (
                              <div
                                className="h-full bg-amber-500 transition-all"
                                style={{ width: `${refBarPct}%` }}
                                title={`Referidos y Centros de Influencia: ${referralsCount}`}
                              />
                            )}
                            {disqBarPct > 0 && (
                              <div
                                className="h-full bg-rose-400 transition-all"
                                style={{ width: `${disqBarPct}%` }}
                                title={`Descalificados (Quemados): ${disqualifiedCount}`}
                              />
                            )}
                          </div>

                          <div className="grid grid-cols-4 gap-1 pt-1 text-[10px] font-bold">
                            <div className="flex items-center gap-1 text-indigo-900">
                              <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" />
                              Base: <strong>{baseCount}</strong>
                            </div>
                            <div className="flex items-center gap-1 text-amber-900">
                              <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
                              Ref.: <strong>{referralsCount}</strong>
                            </div>
                            <div className="flex items-center gap-1 text-purple-900">
                              <span className="h-2 w-2 rounded-full bg-purple-500 shrink-0" />
                              Futuro:{" "}
                              <strong>
                                {ag.recordatoriosProgramadosCount || 0}
                              </strong>
                            </div>
                            <div className="flex items-center gap-1 text-rose-800">
                              <span className="h-2 w-2 rounded-full bg-rose-400 shrink-0" />
                              Descalif.: <strong>{disqualifiedCount}</strong>
                            </div>
                          </div>
                        </div>

                        {/* Pie de Tarjeta: Ratio Teléfono vs WhatsApp + Actividad Hoy/7d + Botón Auditar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 font-bold">
                              ⚡ Hoy: {ag.touchesTodayCount || 0} · 7d:{" "}
                              {ag.touchesWeekCount || 0}
                            </span>
                            {totalLoggedTouches > 0 ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-bold ${
                                  hasExcessWhatsapp
                                    ? "bg-rose-100 text-rose-800 border border-rose-200"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                📞 {phoneRatio}% Tel · 💬 {waRatio}% WA
                                {hasExcessWhatsapp && " ⚠️ Exceso WA"}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-semibold">
                                Sin llamadas aún
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {ag.citasAgendadasCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdminSelectedAgentId(ag.agentId);
                                  setAdminSubView("agenda");
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black transition"
                                title="Ver la Agenda de Citas de este asesor"
                              >
                                <Calendar className="h-3 w-3" />{" "}
                                {ag.citasAgendadasCount} citas
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleAgentTracking(ag.agentId, true)
                              }
                              title="Ocultar asesor de este tablero de seguimiento (conserva su cuenta activa)"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-800 text-[11px] font-bold transition"
                            >
                              <EyeOff className="h-3 w-3" /> Ocultar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdminSelectedAgentId(ag.agentId);
                                setAdminSubView("contactos");
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-indigo-600 text-white text-[11px] font-bold transition"
                            >
                              <Eye className="h-3 w-3" /> Auditar
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tabla Ejecutiva Detallada */}
              <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Rendimiento y Avance hacia los 200 Contactos por Agente
                  </h3>
                  <p className="text-xs text-slate-500">
                    Haz clic en «Auditar Contactos» o en las citas de cualquier
                    agente para inspeccionar su agenda, prospectos, estatus y
                    motivos de descalificación.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-3.5 px-4">Agente</th>
                      <th className="py-3.5 px-4">Progreso Meta 200</th>
                      <th className="py-3.5 px-4">Prospectos</th>
                      <th className="py-3.5 px-4">Referidores</th>
                      <th className="py-3.5 px-4">Descalificados</th>
                      <th className="py-3.5 px-4">Citas Agendadas</th>
                      <th className="py-3.5 px-4">Toques (Hoy / 7d / Total)</th>
                      <th className="py-3.5 px-4">Última Actividad</th>
                      <th className="py-3.5 px-4 text-right">Nivel Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {visibleAgentSummaries.map((ag: any) => {
                      const pct = Math.min(
                        100,
                        Math.round((ag.totalContacts / 200) * 100)
                      );
                      return (
                        <tr
                          key={ag.agentId}
                          className="hover:bg-slate-50/80 transition"
                        >
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">
                              {ag.name}
                            </div>
                            <div className="text-xs text-slate-500">
                              {ag.email}
                            </div>
                            {ag.reportsToName && (
                              <div className="text-[10px] font-bold text-indigo-700 mt-0.5">
                                👑 Desarrollador: {ag.reportsToName}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 min-w-[200px]">
                            <div className="flex items-center justify-between text-xs font-bold mb-1">
                              <span>{ag.totalContacts} / 200</span>
                              {ag.hasReached200 ? (
                                <span className="text-emerald-600">
                                  ¡Completo!
                                </span>
                              ) : (
                                <span className="text-amber-600">
                                  Faltan {ag.missingFor200}
                                </span>
                              )}
                            </div>
                            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  ag.hasReached200
                                    ? "bg-emerald-500"
                                    : "bg-indigo-600"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-indigo-700">
                            {ag.prospectosCount}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-purple-700">
                            {ag.referidoresCount}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-rose-600">
                            {ag.descalificadosCount}
                          </td>
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => {
                                setAdminSelectedAgentId(ag.agentId);
                                setAdminSubView("agenda");
                              }}
                              className="px-2.5 py-1 rounded-full bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-xs font-black transition"
                              title="Clic para ver la agenda de citas de este agente"
                            >
                              📅 {ag.citasAgendadasCount} citas
                            </button>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">
                              Hoy: {ag.touchesTodayCount || 0} · 7d:{" "}
                              {ag.touchesWeekCount || 0}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Histórico: {ag.totalAttempts} toques
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-500">
                            {formatDateTime(ag.lastActivityAt)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleAgentTracking(ag.agentId, true)
                                }
                                title="Ocultar del seguimiento (mantiene su cuenta activa)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-800 text-xs font-bold transition"
                              >
                                <EyeOff className="h-3.5 w-3.5" /> Ocultar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdminSelectedAgentId(ag.agentId);
                                  setAdminSubView("contactos");
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-indigo-600 text-white text-xs font-bold transition"
                              >
                                <Eye className="h-3.5 w-3.5" /> Auditar Contactos
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </div>
            </div>
          )}

          {/* Subvista 1.5: Agenda de Citas y Recordatorios del Equipo (Para Desarrolladores y Promotores) */}
          {adminSubView === "agenda" && (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl border border-slate-200 p-5 md:p-6 shadow-xs space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-black uppercase tracking-wider mb-1">
                      <Calendar className="h-3.5 w-3.5 text-emerald-700" />
                      Agenda de Acompañamiento y Supervisión
                    </div>
                    <h3 className="text-lg font-black text-slate-900">
                      📅 Agenda Cronológica de Citas y Recordatorios del Equipo
                    </h3>
                    <p className="text-xs text-slate-600">
                      Consulta día y hora exacta de las citas agendadas por tus
                      asesores para acompañarlos a sesión de diagnóstico o dar
                      seguimiento puntual en su Bitácora 360°.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={adminSelectedAgentId}
                      onChange={(e) => setAdminSelectedAgentId(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 bg-amber-50/60"
                    >
                      <option value="ALL">
                        👥 Todos los Agentes en Seguimiento
                      </option>
                      {visibleAgentSummaries.map((ag: any) => (
                        <option key={ag.agentId} value={ag.agentId}>
                          {ag.name} ({ag.citasAgendadasCount} citas)
                        </option>
                      ))}
                    </select>

                    <select
                      value={adminAgendaTimeframe}
                      onChange={(e) =>
                        setAdminAgendaTimeframe(e.target.value as any)
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                    >
                      <option value="ALL">🗓️ Todas las fechas</option>
                      <option value="TODAY">🔥 Citas de Hoy</option>
                      <option value="WEEK">📆 Próximos 7 días</option>
                      <option value="UPCOMING">🚀 Próximas vigentes</option>
                    </select>
                  </div>
                </div>

                {adminAgendaItems.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-sm">
                    No hay citas ni recordatorios programados para este filtro.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {adminAgendaItems.map((c: any) => {
                      const isCita = c.status === "CITA_AGENDADA";
                      const rawDate = c.scheduledMeetingAt || c.nextActionAt;
                      const dt = rawDate ? new Date(rawDate) : null;
                      const startOfToday = new Date();
                      startOfToday.setHours(0, 0, 0, 0);
                      const endOfToday = new Date();
                      endOfToday.setHours(23, 59, 59, 999);
                      const isToday =
                        dt && dt >= startOfToday && dt <= endOfToday;

                      return (
                        <div
                          key={c.id}
                          className={`rounded-2xl border p-4 shadow-2xs flex flex-col justify-between gap-3 ${
                            isCita
                              ? "bg-gradient-to-br from-emerald-50/50 via-white to-white border-emerald-300"
                              : "bg-slate-50/50 border-slate-200"
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black ${
                                  isCita
                                    ? "bg-emerald-600 text-white"
                                    : "bg-indigo-600 text-white"
                                }`}
                              >
                                {isCita
                                  ? `📅 Cita: ${formatDateTime(rawDate)}`
                                  : `⏰ Recordatorio: ${formatDateTime(rawDate)}`}
                              </span>

                              <div className="flex items-center gap-1.5">
                                {isToday && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                                    🔥 HOY
                                  </span>
                                )}
                                <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-amber-300 text-[11px] font-bold">
                                  👤 {c.user?.name || c.user?.email || "Agente"}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-start justify-between gap-2 pt-1">
                              <div>
                                <h4 className="text-base font-black text-slate-900">
                                  {c.fullName}
                                </h4>
                                <p className="text-xs text-slate-600">
                                  📞{" "}
                                  <strong className="font-mono">
                                    {c.phone}
                                  </strong>{" "}
                                  · {c.relationship} ·{" "}
                                  <strong className="text-emerald-700">
                                    {formatCurrencyMXN(c.estimatedSalary)}/mes
                                  </strong>
                                </p>
                              </div>
                              <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[11px] font-bold">
                                {c.priorityScore} pts
                              </span>
                            </div>

                            {c.notes && (
                              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-950">
                                <strong>Notas en bitácora:</strong> {c.notes}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            <a
                              href={buildGoogleCalendarUrl(
                                c,
                                c.user?.name || "Agente"
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition"
                            >
                              🗓️ + Agregar a mi Google Calendar
                            </a>

                            <button
                              type="button"
                              onClick={() => openContactHistoryModal(c, "NOTA")}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-indigo-600 text-white text-xs font-bold transition"
                            >
                              <History className="h-3.5 w-3.5" /> Abrir
                              Expediente 360° / Nota Coaching (
                              {c._count?.logs ?? c.logs?.length ?? 0})
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Subvista 2: Nivel de Detalle Granular de Todos los Contactos */}
          {adminSubView === "contactos" && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={adminSelectedAgentId}
                    onChange={(e) => setAdminSelectedAgentId(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 bg-amber-50/60"
                  >
                    <option value="ALL">
                      👥 Todos los Agentes de la Promotoría
                    </option>
                    {(adminData?.agentSummaries || []).map((ag: any) => (
                      <option key={ag.agentId} value={ag.agentId}>
                        {ag.name} ({ag.totalContacts}/200 contactos)
                      </option>
                    ))}
                  </select>

                  <select
                    value={adminFilterClass}
                    onChange={(e) => setAdminFilterClass(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
                  >
                    <option value="ALL">Todas las Clasificaciones</option>
                    <option value="PROSPECTO">Prospectos</option>
                    <option value="REFERIDOR">Referidores</option>
                    <option value="DESCALIFICADO">Descalificados</option>
                  </select>

                  <select
                    value={adminFilterStatus}
                    onChange={(e) => setAdminFilterStatus(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
                  >
                    <option value="ALL">Todos los Estatus</option>
                    <option value="POR_CONTACTAR">🆕 Por Contactar</option>
                    <option value="EN_SEGUIMIENTO">⏳ En Seguimiento</option>
                    <option value="RECORDATORIO_PROGRAMADO">
                      ⏰ Recordatorio Programado
                    </option>
                    <option value="CITA_AGENDADA">📅 Cita Agendada</option>
                    <option value="DESCARTADO">🚫 Descartado</option>
                  </select>
                </div>

                <div className="relative min-w-[260px]">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={adminSearch}
                    onChange={(e) => setAdminSearch(e.target.value)}
                    placeholder="Buscar contacto, teléfono o agente..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div ref={adminContactsTableTopRef} className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
                {loadingAdminContactsPage && (
                  <div className="px-4 py-2 bg-indigo-50/90 border-b border-indigo-100 flex items-center gap-2 text-xs font-bold text-indigo-700">
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    <span>Cargando página {adminContactsPage} (50 por página)...</span>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                        <th className="py-3.5 px-4">Agente Propietario</th>
                        <th className="py-3.5 px-4">Contacto y Teléfono</th>
                        <th className="py-3.5 px-4">Relación / Sueldo Est.</th>
                        <th className="py-3.5 px-4">Probabilidad / Prioridad</th>
                        <th className="py-3.5 px-4">
                          Clasificación y Motivo Descalificación
                        </th>
                        <th className="py-3.5 px-4">Estatus y Toques</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {adminPageContacts.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-12 text-center text-slate-500 text-sm"
                          >
                            No hay contactos registrados para este filtro.
                          </td>
                        </tr>
                      ) : (
                        adminPageContacts.map((c: any) => (
                          <tr
                            key={c.id}
                            className="hover:bg-slate-50/80 transition"
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-900 text-xs">
                                {c.user?.name || c.user?.email || "Agente"}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => openContactHistoryModal(c, "NOTA")}
                                className="text-left group focus:outline-none"
                                title="Haz clic para abrir el Expediente 360° y Bitácora de este contacto"
                              >
                                <div className="font-bold text-slate-900 group-hover:text-indigo-600 transition flex items-center gap-1.5">
                                  <span className="underline decoration-slate-300 group-hover:decoration-indigo-500 underline-offset-2">
                                    {c.fullName}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-black">
                                    📋 {c._count?.logs ?? c.logs?.length ?? 0}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 font-mono">
                                  📞 {c.phone}
                                </div>
                                {c.notes && (
                                  <div className="mt-1 text-[11px] text-slate-600 bg-amber-50/70 border border-amber-200/70 rounded-lg px-2 py-0.5 max-w-xs truncate italic">
                                    💬 «{c.notes}»
                                  </div>
                                )}
                              </button>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs font-semibold text-slate-800">
                                {c.relationship}
                              </div>
                              <div className="text-xs font-bold text-emerald-700">
                                {formatCurrencyMXN(c.estimatedSalary)}/mes
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-bold mr-1.5">
                                {c.priorityScore} pts
                              </span>
                              <span className="text-xs font-bold text-slate-700">
                                Prob. {c.closingProbability}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  c.classification === "DESCALIFICADO"
                                    ? "bg-rose-100 text-rose-800"
                                    : c.classification === "REFERIDOR"
                                    ? "bg-purple-100 text-purple-800"
                                    : "bg-indigo-100 text-indigo-800"
                                }`}
                              >
                                {c.classification}
                              </span>
                              {c.classification === "DESCALIFICADO" &&
                                c.disqualificationReason && (
                                  <div className="mt-1 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
                                    <strong>Por qué se descalificó:</strong>{" "}
                                    {c.disqualificationReason}
                                  </div>
                                )}
                            </td>
                            <td className="py-3.5 px-4">
                              {c.status === "CITA_AGENDADA" ? (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-black mb-1">
                                  📅 Cita:{" "}
                                  {formatDateTime(
                                    c.scheduledMeetingAt || c.nextActionAt
                                  )}
                                </div>
                              ) : (
                                <div className="text-xs font-bold text-slate-900">
                                  {c.status === "RECORDATORIO_PROGRAMADO"
                                    ? "⏰ Recordatorio Programado"
                                    : c.status}
                                </div>
                              )}
                              <div className="text-[11px] text-slate-500">
                                {c.attemptsCount} intentos •{" "}
                                {c.status === "RECORDATORIO_PROGRAMADO" &&
                                c.nextActionAt
                                  ? `🔔 Toca llamar: ${formatDateTime(
                                      c.nextActionAt
                                    )}`
                                  : `Último: ${formatDateTime(c.lastAttemptAt)}`}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <FastPaginationFooter
                  page={adminContactsPage}
                  totalPages={adminContactsTotalPages}
                  totalCount={adminContactsTotalCount}
                  pageSize={CRM_PAGE_SIZE}
                  loading={loadingAdminContactsPage}
                  onPageChange={(nextPage) => {
                    setAdminContactsPage(nextPage);
                    adminContactsTableTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                />
              </div>
            </div>
          )}

          {/* Subvista 3: Bitácora Cronológica de Actividad de todos los Agentes */}
          {adminSubView === "bitacora" && (
            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-base font-black text-slate-900">
                  Bitácora de Actividad en Tiempo Real (Llamadas, Citas y
                  Descalificaciones)
                </h3>
                <select
                  value={adminSelectedAgentId}
                  onChange={(e) => setAdminSelectedAgentId(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-900"
                >
                  <option value="ALL">Todos los Agentes</option>
                  {(adminData?.agentSummaries || []).map((ag: any) => (
                    <option key={ag.agentId} value={ag.agentId}>
                      {ag.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-slate-100">
                {filteredAdminLogs.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Sin registros de actividad para este filtro.
                  </p>
                ) : (
                  filteredAdminLogs.map((log: any) => (
                    <div
                      key={log.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-bold mr-2">
                            {log.user?.name || log.user?.email}
                          </span>
                          <span className="font-black text-slate-900">
                            {log.contact?.fullName || "Contacto"}
                          </span>{" "}
                          <span className="text-slate-400 font-mono">
                            ({log.contact?.phone})
                          </span>
                        </div>
                        <div className="text-slate-700 font-medium">
                          {log.outcome}
                          {log.notes && (
                            <span className="text-slate-500 italic ml-2">
                              — Nota: «{log.notes}»
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-slate-400 font-mono shrink-0">
                        {formatDateTime(log.createdAt)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          MODAL: NUEVO / EDITAR CONTACTO O INTEGRAR REFERIDO DE ENCUESTA
      ===================================================================== */}
      {contactModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900">
                {editingContact
                  ? "Editar Contacto de Proyecto 200"
                  : formSurveyReferralId
                  ? "Calificar e Integrar Referido de Encuesta"
                  : "Nuevo Contacto / Referido para Proyecto 200"}
              </h3>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <XCircle className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={handleSaveContactModal} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nombre Completo *
                </label>
                <input
                  type="text"
                  required
                  value={formFullName}
                  onChange={(e) => setFormFullName(e.target.value)}
                  placeholder="Ej. Ing. Carlos Mendoza Ruiz"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Teléfono Celular (10 dígitos forzoso) *
                  </label>
                  <input
                    type="tel"
                    required
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="5512345678"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Relación con el Agente *
                  </label>
                  <input
                    type="text"
                    required
                    value={formRelationship}
                    onChange={(e) => setFormRelationship(e.target.value)}
                    placeholder="Ej. Amigo, Familiar, Referido..."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Sueldo Mensual Estimado (MXN) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formSalary}
                    onChange={(e) => setFormSalary(e.target.value)}
                    placeholder="Ej. 55000"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Probabilidad de Cierre *
                  </label>
                  <select
                    value={formProbability}
                    onChange={(e) => setFormProbability(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold"
                  >
                    <option value="ALTA">🔥 Alta</option>
                    <option value="MEDIA">⚡ Media</option>
                    <option value="BAJA">❄️ Baja</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Clasificación en Proyecto 200 *
                </label>
                <select
                  value={formClassification}
                  onChange={(e) => setFormClassification(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold"
                >
                  <option value="PROSPECTO">🎯 Prospecto</option>
                  <option value="REFERIDOR">
                    🤝 Centro de Influencia / Referidor
                  </option>
                  <option value="DESCALIFICADO">
                    🚫 Descalificado (Requiere motivo forzoso)
                  </option>
                </select>
              </div>

              {formClassification === "DESCALIFICADO" && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 space-y-2">
                  <label className="block text-xs font-black text-rose-900">
                    Motivo de Descalificación (Obligatorio) *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={formDisqReason}
                    onChange={(e) => setFormDisqReason(e.target.value)}
                    placeholder="Explica por qué se descalifica a este candidato..."
                    className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Notas de Contexto (Opcional)
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Ocupación, hijos, metas o mejor horario para localizarlo..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setContactModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingContact}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider"
                >
                  {savingContact ? "Guardando..." : "Guardar en Proyecto 200"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: CANDADO FORZOSO AL DESCALIFICAR DESDE LA TABLA CRM
      ===================================================================== */}
      {crmDisqualifyContact && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border-2 border-rose-300 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <ShieldAlert className="h-6 w-6 shrink-0" />
                <h3 className="text-base font-black">
                  Motivo Obligatorio de Descalificación
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCrmDisqualifyContact(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Para marcar a{" "}
              <strong className="text-slate-900">
                {crmDisqualifyContact.fullName}
              </strong>{" "}
              como <strong>Descalificado</strong> en tu Proyecto 200, es forzoso
              registrar la razón para estadísticas y auditoría de tu promotoría:
            </p>

            <form onSubmit={handleConfirmCrmDisqualify} className="space-y-3">
              <select
                value={crmDisqPreset}
                onChange={(e) => setCrmDisqPreset(e.target.value)}
                className="w-full rounded-xl border border-rose-300 bg-rose-50/40 px-3 py-2 text-xs font-bold text-slate-800"
              >
                <option value="">-- Selecciona un motivo frecuente --</option>
                {COMMON_DISQUALIFICATION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
                <option value="OTRO">Otro motivo (especificar abajo)</option>
              </select>

              <textarea
                rows={3}
                value={crmDisqReason}
                onChange={(e) => setCrmDisqReason(e.target.value)}
                placeholder="Detalla el motivo por el cual se descalifica al candidato..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCrmDisqualifyContact(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingContact}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black"
                >
                  {savingContact
                    ? "Guardando..."
                    : "Confirmar Descalificación"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL EXPEDIENTE 360° Y BITÁCORA VIVA DEL PROSPECTO
      ===================================================================== */}
      {historyContact && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            {/* Encabezado 360° del Prospecto */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 md:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-[10px] font-black uppercase tracking-wider">
                      Expediente 360° y Bitácora Viva
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                      {historyContact.priorityScore} pts · Prob.{" "}
                      {historyContact.closingProbability}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white/15 text-white text-[10px] font-bold">
                      {historyContact.classification}
                    </span>
                  </div>
                  <h3 className="text-xl font-black text-white">
                    {historyContact.fullName}
                  </h3>
                  <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <a
                      href={`tel:${historyContact.phone}`}
                      className="font-mono font-bold text-emerald-300 hover:underline"
                    >
                      📞 {historyContact.phone}
                    </a>
                    <span>• {historyContact.relationship}</span>
                    <span>
                      • Sueldo est.:{" "}
                      <strong className="text-white">
                        {formatCurrencyMXN(historyContact.estimatedSalary)}/mes
                      </strong>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setHistoryContact(null)}
                  className="text-slate-400 hover:text-white transition"
                >
                  <XCircle className="h-6 w-6" />
                </button>
              </div>

              {/* Cinta de Estatus Actual / Fecha de Recordatorio o Cita + Acciones Rápidas */}
              <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  {historyContact.status === "RECORDATORIO_PROGRAMADO" &&
                  historyContact.nextActionAt ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-200 font-bold">
                      <Bell className="h-3.5 w-3.5 text-amber-300" />⏰
                      Recordatorio Programado:{" "}
                      {formatDateTime(historyContact.nextActionAt)}
                    </span>
                  ) : historyContact.status === "CITA_AGENDADA" &&
                    historyContact.scheduledMeetingAt ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold">
                      <Calendar className="h-3.5 w-3.5 text-emerald-300" />📅
                      Cita Agendada:{" "}
                      {formatDateTime(historyContact.scheduledMeetingAt)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 text-slate-200 font-semibold">
                      Estatus: <strong>{historyContact.status}</strong> ·{" "}
                      {historyContact.attemptsCount || 0} toques
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {historyContact.classification !== "DESCALIFICADO" && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedQueueContactId(historyContact.id);
                        setHistoryContact(null);
                        setActiveTab("piloto");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black transition"
                    >
                      <PhoneForwarded className="h-3.5 w-3.5" /> Atender en
                      Piloto
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = historyContact;
                      setHistoryContact(null);
                      openEditContactModal(target);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Editar Datos
                  </button>
                </div>
              </div>
            </div>

            {/* Cuerpo scrollable del Expediente 360° */}
            <div className="p-5 md:p-6 overflow-y-auto space-y-5 flex-1">
              {/* Bloque Interactivo: Registrar Comentario, Agendar Recordatorio Futuro o Cita */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                    ¿Qué deseas registrar o programar para este prospecto?
                  </span>
                  <div className="inline-flex rounded-xl bg-slate-200/80 p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => setDrawerMode("NOTA")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                        drawerMode === "NOTA"
                          ? "bg-slate-900 text-white shadow-2xs"
                          : "text-slate-700 hover:text-slate-900"
                      }`}
                    >
                      📝 Anotar Comentario
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerMode("RECORDATORIO")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                        drawerMode === "RECORDATORIO"
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "text-slate-700 hover:text-indigo-900"
                      }`}
                    >
                      ⏰ Agendar Recordatorio
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerMode("CITA")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                        drawerMode === "CITA"
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "text-slate-700 hover:text-emerald-900"
                      }`}
                    >
                      📅 Agendar Cita
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerMode("PROPUESTAS")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                        drawerMode === "PROPUESTAS"
                          ? "bg-violet-600 text-white shadow-2xs"
                          : "text-slate-700 hover:text-violet-900"
                      }`}
                    >
                      📄 Propuestas
                    </button>
                  </div>
                </div>

                {drawerMode === "PROPUESTAS" ? (
                  <ProspectProposalsPanel
                    contactId={historyContact.id}
                    contactName={historyContact.fullName}
                    onProposalAdded={() => refreshAllData()}
                  />
                ) : (
                <form onSubmit={handleSaveDrawerAction} className="space-y-3">
                  {drawerMode === "RECORDATORIO" && (
                    <div className="space-y-2.5 p-3 rounded-xl bg-indigo-50/80 border border-indigo-200">
                      <div className="text-[11px] font-bold text-indigo-950">
                        Atajos rápidos («Ahorita no, búscame en...»):
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerScheduledDate(computePresetDateString("1W"));
                            if (!drawerNoteInput) {
                              setDrawerNoteInput(
                                "Pidió que lo contacte en 1 semana."
                              );
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-bold text-indigo-900 transition"
                        >
                          📅 En 1 semana
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerScheduledDate(
                              computePresetDateString("15D")
                            );
                            if (!drawerNoteInput) {
                              setDrawerNoteInput(
                                "Pidió que le marque en 15 días (quincena)."
                              );
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-bold text-indigo-900 transition"
                        >
                          📆 En 15 días
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerScheduledDate(
                              computePresetDateString("NEXT_MONTH")
                            );
                            if (!drawerNoteInput) {
                              setDrawerNoteInput(
                                "Pidió hablar a inicios del próximo mes."
                              );
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-bold text-indigo-900 transition"
                        >
                          🗓️ Próx. mes
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerScheduledDate(computePresetDateString("DEC"));
                            if (!drawerNoteInput) {
                              setDrawerNoteInput(
                                "Me dijo «Ahorita no, búscame en diciembre con el aguinaldo»."
                              );
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-[11px] font-black text-amber-950 transition"
                        >
                          🎄 En Diciembre
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                            Fecha para Contactarlo *
                          </label>
                          <input
                            type="date"
                            required
                            value={drawerScheduledDate}
                            onChange={(e) =>
                              setDrawerScheduledDate(e.target.value)
                            }
                            className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                            Hora del Recordatorio
                          </label>
                          <input
                            type="time"
                            value={drawerScheduledTime}
                            onChange={(e) =>
                              setDrawerScheduledTime(e.target.value)
                            }
                            className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {drawerMode === "CITA" && (
                    <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div>
                        <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                          Fecha de la Cita *
                        </label>
                        <input
                          type="date"
                          required
                          value={drawerScheduledDate}
                          onChange={(e) =>
                            setDrawerScheduledDate(e.target.value)
                          }
                          className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                          Hora Acordada *
                        </label>
                        <input
                          type="time"
                          required
                          value={drawerScheduledTime}
                          onChange={(e) =>
                            setDrawerScheduledTime(e.target.value)
                          }
                          className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {drawerMode === "RECORDATORIO"
                        ? "¿Por qué pidió que lo busques en esa fecha y qué debes recordar? *"
                        : drawerMode === "CITA"
                        ? "Notas y acuerdos específicos de la sesión (opcional — ej. hijos, VPL a presentar):"
                        : "Notas de sesión o comentario en bitácora (ej. hijos, producto VPL, acuerdos): *"}
                    </label>
                    <textarea
                      rows={3}
                      value={drawerNoteInput}
                      onChange={(e) => setDrawerNoteInput(e.target.value)}
                      placeholder={
                        drawerMode === "RECORDATORIO"
                          ? "Ej. Me pidió llamarle en diciembre cuando reciba su aguinaldo y fondo de ahorro..."
                          : drawerMode === "CITA"
                          ? "Ej. Tiene 2 hijos pequeños, quiere conocer un VPL educativo y revisar protección familiar..."
                          : "Ej. En la sesión comentó que tiene hijos / le presentaré un VPL / revisar presupuesto la siguiente semana..."
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingDrawerAction}
                      className={`px-4 py-2 rounded-xl text-white text-xs font-black uppercase tracking-wider transition shadow-xs ${
                        drawerMode === "RECORDATORIO"
                          ? "bg-indigo-600 hover:bg-indigo-700"
                          : drawerMode === "CITA"
                          ? "bg-emerald-600 hover:bg-emerald-700"
                          : "bg-slate-900 hover:bg-slate-800"
                      }`}
                    >
                      {savingDrawerAction
                        ? "Guardando..."
                        : drawerMode === "RECORDATORIO"
                        ? "⏰ Guardar Recordatorio en Bitácora"
                        : drawerMode === "CITA"
                        ? "📅 Confirmar Cita Agendada"
                        : "📝 Guardar Comentario en Bitácora"}
                    </button>
                  </div>
                </form>
                )}
              </div>

              {/* Resumen de Notas Acumuladas */}
              {historyContact.notes && (
                <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <div className="font-black uppercase tracking-wider text-[10px] text-amber-800">
                    Resumen de Notas y Contexto del Prospecto:
                  </div>
                  <div className="leading-relaxed font-medium">
                    {historyContact.notes}
                  </div>
                </div>
              )}

              {/* Línea de Tiempo Cronológica — Bitácora Histórica Completa */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Línea de Tiempo Cronológica ({historyContact.logs?.length || 0}{" "}
                    registros en bitácora)
                  </div>
                </div>

                {!historyContact.logs || historyContact.logs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    Aún no se han registrado llamadas ni notas en la bitácora de
                    este prospecto. Usa el panel superior para anotar un
                    comentario o programar un recordatorio.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {historyContact.logs.map((l: any) => {
                      const isReminder =
                        l.actionType === "RECORDATORIO_PROGRAMADO";
                      const isCita = l.actionType === "CITA_AGENDADA";
                      const isNote = l.actionType === "NOTA_BITACORA";
                      const isDisq = l.actionType === "DESCALIFICAR";

                      const badgeClass = isCita
                        ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                        : isReminder
                        ? "bg-indigo-100 text-indigo-900 border-indigo-300"
                        : isNote
                        ? "bg-amber-100 text-amber-900 border-amber-300"
                        : isDisq
                        ? "bg-rose-100 text-rose-900 border-rose-300"
                        : "bg-slate-100 text-slate-800 border-slate-200";

                      return (
                        <div
                          key={l.id}
                          className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${badgeClass}`}
                            >
                              {l.actionType}
                            </span>
                            <span className="text-slate-400 font-mono text-[11px]">
                              {formatDateTime(l.createdAt)}
                            </span>
                          </div>
                          <div className="font-semibold text-slate-800">
                            {l.outcome}
                          </div>
                          {l.notes && (
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-700 italic">
                              «{l.notes}»
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
