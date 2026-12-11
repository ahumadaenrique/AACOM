"use client";

import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Receipt,
  CheckCircle2,
  AlertTriangle,
  CalendarClock,
  MessageCircle,
  Loader2,
  RotateCcw,
  TrendingUp,
  User,
  Search,
  Clock,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import {
  computeReceiptLiveStatus,
  formatDateSafe,
  toDateInputValue,
} from "./dateUtils";
import { classifyPolicyRamo } from "@/lib/ramosCatalog";
import { markReceiptAsPaid, updateReceiptStatus } from "./actions";

export default function CobranzaReceiptsClient({
  policies,
  isAdmin,
}: {
  policies: any[];
  isAdmin: boolean;
}) {
  const [userSelectedTab, setUserSelectedTab] = useState<
    "GRACIA" | "CONFIRMAR" | "PROXIMOS" | "PAGADOS" | null
  >(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [insurerFilter, setInsurerFilter] = useState<string>("ALL");
  const [agentFilter, setAgentFilter] = useState<string>("ALL");
  const [selectedReceipt, setSelectedReceipt] = useState<any | null>(null);
  const [paidDate, setPaidDate] = useState<string>(() => toDateInputValue(new Date()));
  const [paidAmountInput, setPaidAmountInput] = useState<string>("");
  const [paymentNotes, setPaymentNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const router = useRouter();
  const { toast } = useToast();

  // Aplanar todos los recibos de las pólizas activas con su estado en vivo
  const allReceipts = useMemo(() => {
    const list: any[] = [];
    for (const policy of policies) {
      if (policy.isArchived || policy.status === "CANCELADA" || policy.status === "TERMINADA") {
        continue;
      }
      const receipts = policy.receipts || [];
      let maxConfirmedYear = 0;
      const maxConfirmedByYear = new Map<number, number>();
      for (const r of receipts) {
        if (
          r.status === "PAGADO" &&
          !(r.paymentNotes || "").includes("[HISTORICO_PRE_CORTE]") &&
          r.receiptNumber >= 1 &&
          r.receiptNumber <= r.totalInstallments
        ) {
          if (r.policyYear > maxConfirmedYear) maxConfirmedYear = r.policyYear;
          const prevMax = maxConfirmedByYear.get(r.policyYear) || 0;
          if (r.receiptNumber > prevMax) {
            maxConfirmedByYear.set(r.policyYear, r.receiptNumber);
          }
        }
      }

      for (const r of receipts) {
        const live = computeReceiptLiveStatus(r);
        const hasLaterPaidReceipt =
          r.status !== "PAGADO" &&
          r.receiptNumber >= 1 &&
          r.receiptNumber <= r.totalInstallments &&
          maxConfirmedYear > 0 &&
          (r.policyYear < maxConfirmedYear ||
            r.receiptNumber < (maxConfirmedByYear.get(r.policyYear) || 0));

        list.push({
          ...r,
          policy,
          live,
          hasLaterPaidReceipt,
        });
      }
    }
    return list;
  }, [policies]);

  const insurerOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of allReceipts) {
      const comp = (r.policy?.insuranceCompany || "").trim();
      if (comp) set.add(comp);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "es"));
  }, [allReceipts]);

  const agentOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of allReceipts) {
      const ag = (r.policy?.user?.name || "").trim();
      if (ag) set.add(ag);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "es"));
  }, [allReceipts]);

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allReceipts.filter((r) => {
      if (insurerFilter !== "ALL") {
        const comp = (r.policy?.insuranceCompany || "").trim();
        if (comp !== insurerFilter) return false;
      }
      if (isAdmin && agentFilter !== "ALL") {
        const ag = (r.policy?.user?.name || "").trim();
        if (ag !== agentFilter) return false;
      }
      if (q) {
        const clientName = (
          r.policy?.contractor ||
          r.policy?.client?.name ||
          ""
        ).toLowerCase();
        const polNum = (r.policy?.policyNumber || "").toLowerCase();
        if (!clientName.includes(q) && !polNum.includes(q)) return false;
      }
      return true;
    });
  }, [allReceipts, insurerFilter, agentFilter, isAdmin, searchQuery]);

  const graceReceipts = useMemo(
    () =>
      filteredReceipts
        .filter((r) => r.live.liveStatus === "EN_GRACIA")
        .sort(
          (a, b) =>
            (a.live.daysLeftInGrace ?? 30) - (b.live.daysLeftInGrace ?? 30)
        ),
    [filteredReceipts]
  );

  const toConfirmReceipts = useMemo(
    () =>
      filteredReceipts
        .filter((r) => r.live.liveStatus === "POR_CONFIRMAR")
        .sort((a, b) => a.live.daysSinceDue - b.live.daysSinceDue),
    [filteredReceipts]
  );

  const upcomingReceipts = useMemo(
    () =>
      filteredReceipts
        .filter((r) => r.live.liveStatus === "PROXIMO")
        .sort((a, b) => a.live.daysUntilDue - b.live.daysUntilDue),
    [filteredReceipts]
  );

  const paidReceipts = useMemo(
    () =>
      filteredReceipts
        .filter((r) => r.live.liveStatus === "PAGADO")
        .sort((a, b) => {
          const tA = a.paidAt ? new Date(a.paidAt).getTime() : 0;
          const tB = b.paidAt ? new Date(b.paidAt).getTime() : 0;
          return tB - tA;
        })
        .slice(0, 30),
    [filteredReceipts]
  );

  // Seleccionar automáticamente la primera pestaña prioritaria con pendientes si el asesor no ha hecho clic
  const activeTab: "GRACIA" | "CONFIRMAR" | "PROXIMOS" | "PAGADOS" =
    userSelectedTab ??
    (graceReceipts.length > 0
      ? "GRACIA"
      : upcomingReceipts.length > 0
      ? "PROXIMOS"
      : toConfirmReceipts.length > 0
      ? "CONFIRMAR"
      : "GRACIA");

  const setActiveTab = (
    tab: "GRACIA" | "CONFIRMAR" | "PROXIMOS" | "PAGADOS"
  ) => {
    setUserSelectedTab(tab);
  };

  const currentList =
    activeTab === "GRACIA"
      ? graceReceipts
      : activeTab === "CONFIRMAR"
      ? toConfirmReceipts
      : activeTab === "PROXIMOS"
      ? upcomingReceipts
      : paidReceipts;

  const totalGraceAmount = graceReceipts.reduce(
    (acc, r) => acc + (r.amount || 0),
    0
  );

  const totalConfirmAmount = toConfirmReceipts.reduce(
    (acc, r) => acc + (r.amount || 0),
    0
  );

  const totalUpcomingAmount = upcomingReceipts.reduce(
    (acc, r) => acc + (r.amount || 0),
    0
  );

  const openPayDialog = (receipt: any) => {
    setSelectedReceipt(receipt);
    setPaidDate(toDateInputValue(new Date()));
    const defaultAmt = Number(receipt?.paidAmount ?? receipt?.amount ?? 0);
    setPaidAmountInput(defaultAmt > 0 ? String(Number(defaultAmt.toFixed(2))) : "0");
    setPaymentNotes("");
  };

  const handleConfirmPayment = async () => {
    if (!selectedReceipt) return;
    setIsSubmitting(true);
    try {
      const parsedAmt = Number(paidAmountInput);
      const res = await markReceiptAsPaid({
        receiptId: selectedReceipt.id,
        paidDate,
        paidAmount:
          paidAmountInput !== "" && Number.isFinite(parsedAmt) && parsedAmt >= 0
            ? parsedAmt
            : undefined,
        paymentNotes,
      });

      toast({
        title: "✅ Recibo registrado como Pagado",
        description: res.syncedToProduction
          ? "La prima pagada se sincronizó automáticamente con el módulo de Producción."
          : "El estado de conservación de la póliza está al corriente.",
      });
      setSelectedReceipt(null);
      router.refresh();
    } catch (e: any) {
      toast({
        title: "Error al registrar pago",
        description: e.message,
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevertPayment = async (receiptId: string) => {
    setRevertingId(receiptId);
    try {
      await updateReceiptStatus({
        receiptId,
        status: "PENDIENTE",
      });
      toast({
        title: "Pago revertido",
        description: "El recibo volvió a estado pendiente.",
      });
      router.refresh();
    } catch (e: any) {
      toast({
        title: "Error al revertir",
        description: e.message,
        variant: "destructive",
      });
    } finally {
      setRevertingId(null);
    }
  };

  return (
    <Card className="border-indigo-500/20 shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <CardTitle className="text-xl flex items-center gap-2">
              <Receipt className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Bandeja de Cobranza y Control de Recibos
            </CardTitle>
            <CardDescription>
              Seguimiento de recibos fraccionados (mensuales, trimestrales, semestrales y anuales), control de los 30 días de periodo de gracia y sincronización automática con Producción.
            </CardDescription>
          </div>

          <div className="flex flex-wrap gap-1.5 bg-muted/40 p-1 rounded-lg border w-fit">
            <Button
              size="sm"
              variant={activeTab === "GRACIA" ? "default" : "ghost"}
              onClick={() => setActiveTab("GRACIA")}
              className="text-xs h-8 gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              En Gracia Hoy (0–30d)
              <Badge
                variant={activeTab === "GRACIA" ? "secondary" : "outline"}
                className="ml-1 px-1.5 py-0 text-[10px]"
              >
                {graceReceipts.length}
              </Badge>
            </Button>

            <Button
              size="sm"
              variant={activeTab === "CONFIRMAR" ? "default" : "ghost"}
              onClick={() => setActiveTab("CONFIRMAR")}
              className="text-xs h-8 gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-orange-500" />
              Por Confirmar (+30d)
              <Badge
                variant={activeTab === "CONFIRMAR" ? "secondary" : "outline"}
                className="ml-1 px-1.5 py-0 text-[10px]"
              >
                {toConfirmReceipts.length}
              </Badge>
            </Button>

            <Button
              size="sm"
              variant={activeTab === "PROXIMOS" ? "default" : "ghost"}
              onClick={() => setActiveTab("PROXIMOS")}
              className="text-xs h-8 gap-1.5"
            >
              <CalendarClock className="w-3.5 h-3.5 text-blue-500" />
              Próximos 30 días
              <Badge
                variant={activeTab === "PROXIMOS" ? "secondary" : "outline"}
                className="ml-1 px-1.5 py-0 text-[10px]"
              >
                {upcomingReceipts.length}
              </Badge>
            </Button>

            <Button
              size="sm"
              variant={activeTab === "PAGADOS" ? "default" : "ghost"}
              onClick={() => setActiveTab("PAGADOS")}
              className="text-xs h-8 gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              Pagados
              <Badge
                variant={activeTab === "PAGADOS" ? "secondary" : "outline"}
                className="ml-1 px-1.5 py-0 text-[10px]"
              >
                {paidReceipts.length}
              </Badge>
            </Button>
          </div>
        </div>

        {/* Filtros rápidos + Resumen monetario de la bandeja */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cliente o póliza..."
                className="h-8 text-xs pl-8 w-[190px]"
              />
            </div>
            <select
              value={insurerFilter}
              onChange={(e) => setInsurerFilter(e.target.value)}
              className="h-8 text-xs rounded-md border bg-background px-2.5"
            >
              <option value="ALL">Todas las aseguradoras</option>
              {insurerOptions.map((comp) => (
                <option key={comp} value={comp}>
                  {comp}
                </option>
              ))}
            </select>
            {isAdmin && agentOptions.length > 1 && (
              <select
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                className="h-8 text-xs rounded-md border bg-background px-2.5 max-w-[210px]"
              >
                <option value="ALL">Todos los agentes</option>
                {agentOptions.map((ag) => (
                  <option key={ag} value={ag}>
                    {ag}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>
              En Gracia (0–30d):{" "}
              <strong className="text-amber-600 dark:text-amber-400">
                {new Intl.NumberFormat("es-MX", {
                  style: "currency",
                  currency: "MXN",
                }).format(totalGraceAmount)}
              </strong>
            </span>
            <span>•</span>
            <span>
              Por Confirmar (+30d):{" "}
              <strong className="text-orange-600 dark:text-orange-400">
                {new Intl.NumberFormat("es-MX", {
                  style: "currency",
                  currency: "MXN",
                }).format(totalConfirmAmount)}
              </strong>
            </span>
            <span>•</span>
            <span>
              Próximos 30d:{" "}
              <strong className="text-blue-600 dark:text-blue-400">
                {new Intl.NumberFormat("es-MX", {
                  style: "currency",
                  currency: "MXN",
                }).format(totalUpcomingAmount)}
              </strong>
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0 border-t">
        {currentList.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground flex flex-col items-center">
            <CheckCircle2 className="w-10 h-10 mb-2 text-emerald-500/40" />
            {activeTab === "GRACIA" && (
              <p className="text-sm">
                ¡Excelente! No tienes recibos dentro de su periodo de gracia hoy (0–30 días).
              </p>
            )}
            {activeTab === "CONFIRMAR" && (
              <p className="text-sm">
                No tienes recibos vencidos (+30 días) pendientes de confirmación.
              </p>
            )}
            {activeTab === "PROXIMOS" && (
              <p className="text-sm">
                No hay recibos programados para vencer en los próximos 30 días.
              </p>
            )}
            {activeTab === "PAGADOS" && (
              <p className="text-sm">Aún no hay recibos marcados como pagados.</p>
            )}
          </div>
        ) : (
          <div className="divide-y max-h-[420px] overflow-y-auto">
            {currentList.map((r) => {
              const policy = r.policy;
              const clientName =
                policy.contractor || policy.client?.name || "Cliente";
              const cleanPhone = (policy.client?.phone || "").replace(/\D/g, "");
              const dueFormatted = formatDateSafe(r.dueDate, "dd 'de' MMM yyyy");
              const graceFormatted = formatDateSafe(
                r.graceEndDate,
                "dd 'de' MMM yyyy"
              );
              const effectiveAmount = r.paidAmount ?? r.amount ?? 0;
              const amountFormatted = new Intl.NumberFormat("es-MX", {
                style: "currency",
                currency: "MXN",
              }).format(effectiveAmount);

              const waText =
                r.live.liveStatus === "EN_GRACIA" ||
                r.live.liveStatus === "POR_CONFIRMAR"
                  ? `Hola ${clientName}, espero que estés muy bien. Te escribo para recordarte que el recibo ${r.receiptNumber}/${r.totalInstallments} de tu póliza ${policy.policyNumber} (${policy.product || policy.insuranceCompany || ""}) por ${amountFormatted} inició vigencia el ${dueFormatted} y se encuentra dentro de su periodo de gracia (fecha límite: ${graceFormatted}). ¿Me confirmas si ya quedó aplicado o si te apoyo con tu línea de pago para mantener tu cobertura intacta?`
                  : `Hola ${clientName}, te saludo con gusto. Te recuerdo que el próximo ${dueFormatted} corresponde el pago del recibo ${r.receiptNumber}/${r.totalInstallments} de tu póliza ${policy.policyNumber} (${policy.product || policy.insuranceCompany || ""}) por ${amountFormatted}. Quedo atento por si necesitas tu ficha o cargo domiciliado.`;

              const ramoInfo = classifyPolicyRamo(policy);
              const isComputable =
                r.policyYear <= 1 ||
                ramoInfo.subRamoKey !== "VIDA_INDIVIDUAL";

              return (
                <div
                  key={r.id}
                  className="flex flex-col md:flex-row items-start md:items-center justify-between p-4 hover:bg-muted/40 transition-colors gap-3"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        href={
                          policy.clientId
                            ? `/cartera/clientes/${policy.clientId}`
                            : "/cartera/clientes"
                        }
                        className="font-semibold text-sm hover:underline text-primary"
                      >
                        {clientName}
                      </Link>
                      <Badge variant="outline" className="text-[11px] font-mono">
                        Recibo {r.receiptNumber}/{r.totalInstallments} • Año Póliza{" "}
                        {r.policyYear}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[11px] ${r.live.badgeClass}`}
                      >
                        {r.live.label}
                      </Badge>
                      {r.hasLaterPaidReceipt && (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/30"
                          title="Ya existe un recibo posterior confirmado como pagado en esta misma póliza"
                        >
                          Posiblemente cubierto (recibo posterior pagado)
                        </Badge>
                      )}
                      {isComputable && r.live.liveStatus !== "PAGADO" && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] gap-1 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                          title="Al marcar como pagado suma automáticamente a tu meta de Producción"
                        >
                          <TrendingUp className="w-3 h-3" />
                          Computa a Producción
                        </Badge>
                      )}
                      {r.syncedEmissionId && r.live.liveStatus === "PAGADO" && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] gap-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        >
                          <TrendingUp className="w-3 h-3" />
                          Sincronizado en Producción
                        </Badge>
                      )}
                      {isAdmin && policy.user?.name && (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-normal gap-1 text-muted-foreground"
                        >
                          <User className="w-3 h-3 text-indigo-500" />
                          {policy.user.name}
                        </Badge>
                      )}
                    </div>

                    <span className="text-xs text-muted-foreground">
                      Póliza <strong className="text-foreground">{policy.policyNumber}</strong> •{" "}
                      {policy.product || "Plan"} ({policy.insuranceCompany}) •{" "}
                      {ramoInfo.fullLabel} •{" "}
                      Fecha de pago: <strong>{formatDateSafe(r.dueDate, "dd/MM/yyyy")}</strong>{" "}
                      (Fecha límite para pagar:{" "}
                      <strong>{formatDateSafe(r.graceEndDate, "dd/MM/yyyy")}</strong>)
                    </span>
                  </div>

                  <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                    <div className="text-right mr-2">
                      <div className="font-bold text-sm">{amountFormatted}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {policy.paymentMethod || "Anual"}
                      </div>
                    </div>

                    {cleanPhone.length >= 10 && r.live.liveStatus !== "PAGADO" && (
                      <a
                        href={`https://wa.me/${
                          cleanPhone.length === 10 ? "52" + cleanPhone : cleanPhone
                        }?text=${encodeURIComponent(waText)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
                        >
                          <MessageCircle className="w-3.5 h-3.5 mr-1" />
                          WhatsApp
                        </Button>
                      </a>
                    )}

                    {r.live.liveStatus !== "PAGADO" ? (
                      <Button
                        size="sm"
                        onClick={() => openPayDialog(r)}
                        className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                        Marcar Pagado
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={revertingId === r.id}
                        onClick={() => handleRevertPayment(r.id)}
                        className="h-8 text-xs text-muted-foreground hover:text-foreground"
                        title="Revertir a pendiente"
                      >
                        {revertingId === r.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <RotateCcw className="w-3.5 h-3.5 mr-1" />
                            Deshacer
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      {/* Modal para confirmar fecha contable de pago */}
      <Dialog
        open={!!selectedReceipt}
        onOpenChange={(val) => !val && setSelectedReceipt(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Registrar Pago de Recibo {selectedReceipt?.receiptNumber}/
              {selectedReceipt?.totalInstallments}
            </DialogTitle>
            <DialogDescription>
              Póliza <strong>{selectedReceipt?.policy?.policyNumber}</strong> de{" "}
              <strong>
                {selectedReceipt?.policy?.contractor ||
                  selectedReceipt?.policy?.client?.name}
              </strong>{" "}
              por{" "}
              <strong>
                {new Intl.NumberFormat("es-MX", {
                  style: "currency",
                  currency: "MXN",
                }).format(selectedReceipt?.amount || 0)}
              </strong>
              .
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Fecha de Aplicación / Pago Contable</Label>
                <Input
                  type="date"
                  value={paidDate}
                  onChange={(e) => setPaidDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Monto Real Cobrado en Pesos (MXN)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={paidAmountInput}
                  onChange={(e) => setPaidAmountInput(e.target.value)}
                  placeholder="Ej. 3837.37"
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Puedes ajustar el monto exacto en MXN si hubo variación por tipo de cambio UDI/USD. Se reflejará automáticamente en Producción y Ranking del periodo de la fecha contable.
            </p>

            <div className="space-y-1.5">
              <Label>Referencia o Nota de Pago (Opcional)</Label>
              <Input
                placeholder="Ej. Cargo automático tarjeta terminación 4421"
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="flex gap-2 sm:justify-end">
            <Button
              variant="outline"
              onClick={() => setSelectedReceipt(null)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleConfirmPayment}
              disabled={isSubmitting}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 mr-2" />
              )}
              Confirmar Pago
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
