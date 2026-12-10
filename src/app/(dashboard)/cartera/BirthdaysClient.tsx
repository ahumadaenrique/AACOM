"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Cake,
  MessageCircle,
  AlertTriangle,
  Phone,
  Sparkles,
  User,
  CheckCircle2,
  Bot,
  Edit3,
  Loader2,
  Target,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  formatDateSafe,
  isTipsOnlyProspect,
  resolveClientBirthdayInfo,
} from "./dateUtils";
import { saveClientBirthdayWhatsAppConfig } from "./actions";

function extractCleanPhoneDigits(phone?: string | null): string {
  return String(phone || "").replace(/\D/g, "");
}

function buildWhatsAppHref(cleanDigits: string, message: string): string {
  const waNumber =
    cleanDigits.length === 10 ? `52${cleanDigits}` : cleanDigits;
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
}

function buildDefaultBirthdayMessage(
  clientName: string,
  agentName?: string
): string {
  const firstName = clientName.trim().split(/\s+/)[0] || clientName;
  const senderFirst = (agentName || "").trim().split(/\s+/)[0];
  const signature = senderFirst ? ` Te saluda ${senderFirst}.` : "";
  return `¡Hola ${firstName}! 🎉🎂 Muchas felicidades en tu cumpleaños. Te deseo un año lleno de salud, bienestar y grandes momentos junto a los tuyos.${signature} ¡Que pases un excelente día!`;
}

export default function BirthdaysClient({
  clients,
  isAdmin,
  currentUserName,
}: {
  clients: any[];
  isAdmin: boolean;
  currentUserName?: string;
}) {
  const [localClients, setLocalClients] = useState<any[]>(clients);
  const [daysHorizon, setDaysHorizon] = useState<number>(30);
  const [includeTipsProspects, setIncludeTipsProspects] =
    useState<boolean>(false);
  const [onlyMissingPhone, setOnlyMissingPhone] = useState<boolean>(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Modal de captura rápida de teléfono / configuración de mensaje
  const [modalClient, setModalClient] = useState<any | null>(null);
  const [modalPendingAction, setModalPendingAction] = useState<
    "SEND_WHATSAPP" | "ENABLE_AUTO" | "EDIT_ONLY"
  >("EDIT_ONLY");
  const [modalReasonMissingPhone, setModalReasonMissingPhone] =
    useState<boolean>(false);
  const [phoneInput, setPhoneInput] = useState<string>("");
  const [customMessageInput, setCustomMessageInput] = useState<string>("");
  const [autoEnableChecked, setAutoEnableChecked] = useState<boolean>(false);
  const [submittingModal, setSubmittingModal] = useState<boolean>(false);

  const { toast } = useToast();
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    setLocalClients(clients);
  }, [clients]);

  const allUpcomingInHorizon = useMemo(() => {
    const items: Array<{
      client: any;
      birthday: NonNullable<ReturnType<typeof resolveClientBirthdayInfo>>;
      cleanDigits: string;
      isTipsProspect: boolean;
    }> = [];

    for (const c of localClients) {
      const birthday = resolveClientBirthdayInfo(c);
      if (!birthday) continue;
      if (birthday.daysUntilBirthday > daysHorizon) continue;
      const cleanDigits = extractCleanPhoneDigits(c.phone);
      items.push({
        client: c,
        birthday,
        cleanDigits,
        isTipsProspect: isTipsOnlyProspect(c),
      });
    }

    items.sort((a, b) => {
      if (a.birthday.daysUntilBirthday !== b.birthday.daysUntilBirthday) {
        return a.birthday.daysUntilBirthday - b.birthday.daysUntilBirthday;
      }
      return String(a.client.name || "").localeCompare(
        String(b.client.name || "")
      );
    });

    return items;
  }, [localClients, daysHorizon]);

  const tipsInHorizonCount = useMemo(
    () => allUpcomingInHorizon.filter((x) => x.isTipsProspect).length,
    [allUpcomingInHorizon]
  );

  const upcomingBirthdays = useMemo(
    () =>
      includeTipsProspects
        ? allUpcomingInHorizon
        : allUpcomingInHorizon.filter((x) => !x.isTipsProspect),
    [allUpcomingInHorizon, includeTipsProspects]
  );

  const missingPhoneCount = useMemo(
    () => upcomingBirthdays.filter((x) => x.cleanDigits.length < 10).length,
    [upcomingBirthdays]
  );

  const displayedBirthdays = useMemo(
    () =>
      onlyMissingPhone
        ? upcomingBirthdays.filter((x) => x.cleanDigits.length < 10)
        : upcomingBirthdays,
    [upcomingBirthdays, onlyMissingPhone]
  );

  const openQuickModal = (
    client: any,
    pendingAction: "SEND_WHATSAPP" | "ENABLE_AUTO" | "EDIT_ONLY",
    missingPhoneWarning: boolean
  ) => {
    setModalClient(client);
    setModalPendingAction(pendingAction);
    setModalReasonMissingPhone(missingPhoneWarning);
    setPhoneInput(client.phone || "");
    setCustomMessageInput(client.birthdayCustomMessage || "");
    setAutoEnableChecked(
      pendingAction === "ENABLE_AUTO"
        ? true
        : Boolean(client.birthdayAutoWhatsApp)
    );
  };

  const handleGreetClick = async (client: any) => {
    const cleanDigits = extractCleanPhoneDigits(client.phone);
    if (cleanDigits.length < 10) {
      toast({
        title: "Teléfono faltante",
        description: `Este cliente no tiene un número de WhatsApp válido (10 dígitos). Captúralo ahora para poder enviarle su felicitación.`,
        variant: "destructive",
      });
      openQuickModal(client, "SEND_WHATSAPP", true);
      return;
    }

    const message =
      (client.birthdayCustomMessage || "").trim() ||
      buildDefaultBirthdayMessage(client.name, currentUserName);

    window.open(
      buildWhatsAppHref(cleanDigits, message),
      "_blank",
      "noopener,noreferrer"
    );

    if (client.lastBirthdayGreetingYear !== currentYear) {
      try {
        const res = await saveClientBirthdayWhatsAppConfig({
          clientId: client.id,
          lastBirthdayGreetingYear: currentYear,
        });
        if (res.success) {
          setLocalClients((prev) =>
            prev.map((item) =>
              item.id === client.id
                ? { ...item, lastBirthdayGreetingYear: currentYear }
                : item
            )
          );
        }
      } catch {
        // Non-blocking audit update
      }
    }
  };

  const handleToggleAutoWhatsApp = async (client: any) => {
    const nextValue = !Boolean(client.birthdayAutoWhatsApp);
    const cleanDigits = extractCleanPhoneDigits(client.phone);

    if (nextValue && cleanDigits.length < 10) {
      toast({
        title: "Se requiere teléfono para automatizar",
        description: `Captura primero el número de WhatsApp de ${client.name} para dejarlo programado para envíos automáticos futuros.`,
        variant: "destructive",
      });
      openQuickModal(client, "ENABLE_AUTO", true);
      return;
    }

    setSavingId(client.id);
    try {
      const res = await saveClientBirthdayWhatsAppConfig({
        clientId: client.id,
        birthdayAutoWhatsApp: nextValue,
      });
      if (!res.success) {
        if (res.code === "MISSING_PHONE") {
          openQuickModal(client, "ENABLE_AUTO", true);
        }
        toast({
          title: "No se pudo actualizar",
          description: res.error,
          variant: "destructive",
        });
        return;
      }

      setLocalClients((prev) =>
        prev.map((item) =>
          item.id === client.id
            ? { ...item, birthdayAutoWhatsApp: nextValue }
            : item
        )
      );
      toast({
        title: nextValue
          ? "Auto-WhatsApp activado para este cliente"
          : "Auto-WhatsApp desactivado",
        description: nextValue
          ? "El cliente queda verificado y listo para futuras felicitaciones automáticas por WhatsApp."
          : undefined,
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalClient) return;

    const cleanDigits = extractCleanPhoneDigits(phoneInput);
    if (
      (modalPendingAction === "SEND_WHATSAPP" ||
        modalPendingAction === "ENABLE_AUTO" ||
        autoEnableChecked) &&
      cleanDigits.length < 10
    ) {
      toast({
        title: "Número de WhatsApp inválido",
        description:
          "Ingresa al menos 10 dígitos para poder felicitar o automatizar por WhatsApp.",
        variant: "destructive",
      });
      return;
    }

    setSubmittingModal(true);
    try {
      const markGreetedYear =
        modalPendingAction === "SEND_WHATSAPP"
          ? currentYear
          : modalClient.lastBirthdayGreetingYear;

      const res = await saveClientBirthdayWhatsAppConfig({
        clientId: modalClient.id,
        phone: phoneInput.trim() || null,
        birthdayCustomMessage: customMessageInput.trim() || null,
        birthdayAutoWhatsApp: autoEnableChecked,
        lastBirthdayGreetingYear: markGreetedYear,
      });

      if (!res.success) {
        toast({
          title: "No se pudo guardar",
          description: res.error,
          variant: "destructive",
        });
        return;
      }

      const updatedFields = {
        phone: phoneInput.trim() || null,
        birthdayCustomMessage: customMessageInput.trim() || null,
        birthdayAutoWhatsApp: autoEnableChecked,
        lastBirthdayGreetingYear: markGreetedYear,
      };

      setLocalClients((prev) =>
        prev.map((item) =>
          item.id === modalClient.id ? { ...item, ...updatedFields } : item
        )
      );

      if (modalPendingAction === "SEND_WHATSAPP" && cleanDigits.length >= 10) {
        const message =
          customMessageInput.trim() ||
          buildDefaultBirthdayMessage(modalClient.name, currentUserName);
        window.open(
          buildWhatsAppHref(cleanDigits, message),
          "_blank",
          "noopener,noreferrer"
        );
      }

      toast({
        title: "Datos guardados",
        description:
          modalPendingAction === "SEND_WHATSAPP"
            ? "Número guardado y felicitación lista en WhatsApp."
            : autoEnableChecked
            ? "Teléfono y automatización de cumpleaños listos para envíos futuros."
            : "Teléfono y mensaje de cumpleaños actualizados.",
      });

      setModalClient(null);
    } finally {
      setSubmittingModal(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <Cake className="w-5 h-5 text-pink-500" />
            Próximos Cumpleaños de Clientes
          </h2>
          <p className="text-xs text-muted-foreground">
            Felicita en 1 clic por WhatsApp hoy y marca qué clientes quedan
            verificados con <strong>Auto-WhatsApp</strong> para automatizar sus
            felicitaciones en el futuro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={includeTipsProspects ? "default" : "outline"}
            onClick={() => setIncludeTipsProspects((v) => !v)}
            className={
              includeTipsProspects
                ? "h-8 text-xs gap-1.5 bg-violet-600 hover:bg-violet-700 text-white"
                : "h-8 text-xs gap-1.5 text-muted-foreground"
            }
            title="Los participantes de TIPS sin póliza aparecen apagados por defecto para no mezclarlos con tus clientes reales."
          >
            <Target className="w-3.5 h-3.5" />
            {includeTipsProspects
              ? `Prospectos TIPS encendidos (${tipsInHorizonCount})`
              : `Prospectos TIPS apagados (${tipsInHorizonCount})`}
          </Button>
          {missingPhoneCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant={onlyMissingPhone ? "destructive" : "outline"}
              onClick={() => setOnlyMissingPhone((v) => !v)}
              className="h-8 text-xs gap-1.5 border-amber-500/40 text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Sin teléfono ({missingPhoneCount})
            </Button>
          )}
          <div className="flex space-x-1 border rounded-md p-1 bg-muted/20 w-fit">
            {[30, 45, 60, 90].map((d) => (
              <Badge
                key={d}
                variant={daysHorizon === d ? "default" : "outline"}
                onClick={() => setDaysHorizon(d)}
                className="cursor-pointer"
              >
                {d} días
              </Badge>
            ))}
          </div>
        </div>
      </div>

      {missingPhoneCount > 0 && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Tienes <strong>{missingPhoneCount} cliente(s)</strong> con
              cumpleaños en los próximos {daysHorizon} días que{" "}
              <strong>no tienen número de WhatsApp registrado</strong>. Captura
              su teléfono para felicitarlos y habilitar su automatización futura.
            </span>
          </div>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {displayedBirthdays.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground flex flex-col items-center">
              <Cake className="w-12 h-12 mb-3 text-muted/30" />
              <p>
                {onlyMissingPhone
                  ? "Todos los clientes con cumpleaños próximo ya tienen número registrado."
                  : `No hay clientes reales cumpliendo años en los próximos ${daysHorizon} días.`}
              </p>
              {!onlyMissingPhone && !includeTipsProspects && tipsInHorizonCount > 0 ? (
                <div className="mt-2 flex flex-col items-center gap-2">
                  <p className="text-xs">
                    Hay <strong>{tipsInHorizonCount} prospecto(s) de TIPS</strong> ocultos en este rango.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIncludeTipsProspects(true)}
                    className="h-8 text-xs gap-1.5"
                  >
                    <Target className="w-3.5 h-3.5" />
                    Encender prospectos TIPS
                  </Button>
                </div>
              ) : (
                !onlyMissingPhone && (
                  <p className="text-xs mt-1">
                    Selecciona 60 o 90 días arriba o verifica que tus clientes
                    tengan fecha de nacimiento o RFC capturado.
                  </p>
                )
              )}
            </div>
          ) : (
            <div className="divide-y">
              {displayedBirthdays.map(
                ({ client, birthday, cleanDigits, isTipsProspect }) => {
                const hasPhone = cleanDigits.length >= 10;
                const greetedThisYear =
                  client.lastBirthdayGreetingYear === currentYear;
                const isAuto = Boolean(client.birthdayAutoWhatsApp);
                const daysLeft = birthday.daysUntilBirthday;

                return (
                  <div
                    key={client.id}
                    className="flex flex-col md:flex-row items-start md:items-center justify-between p-4 hover:bg-muted/50 transition-colors gap-3"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/cartera/clientes/${client.id}`}
                          className="font-semibold text-base hover:underline text-primary"
                        >
                          {client.name}
                        </Link>
                        {isTipsProspect && (
                          <Badge
                            variant="outline"
                            className="bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30 text-[11px] gap-1"
                          >
                            <Target className="w-3 h-3" />
                            Prospecto TIPS
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className="bg-pink-500/10 text-pink-700 dark:text-pink-300 border-pink-500/30 text-xs"
                        >
                          <Sparkles className="w-3 h-3 mr-1" />
                          Cumple {birthday.ageTurning} años
                        </Badge>
                        {birthday.source === "RFC" && (
                          <Badge
                            variant="outline"
                            className="text-[10px] text-muted-foreground"
                            title="Fecha calculada automáticamente a partir de su RFC"
                          >
                            vía RFC
                          </Badge>
                        )}
                        {greetedThisYear && (
                          <Badge
                            variant="outline"
                            className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[11px] gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Felicitado {currentYear}
                          </Badge>
                        )}
                        {isAdmin && client.user?.name && (
                          <Badge
                            variant="outline"
                            className="text-xs font-normal gap-1 text-muted-foreground"
                          >
                            <User className="w-3 h-3 text-indigo-500" />
                            {client.user.name}
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        {hasPhone ? (
                          <span className="inline-flex items-center gap-1 text-muted-foreground font-mono">
                            <Phone className="w-3 h-3 text-emerald-600" />
                            {client.phone}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            Sin teléfono registrado (requerido para WhatsApp)
                          </span>
                        )}
                        {client.birthdayCustomMessage && (
                          <span className="text-muted-foreground italic truncate max-w-md">
                            «{client.birthdayCustomMessage}»
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 self-end md:self-center shrink-0">
                      <div className="flex flex-col items-end text-right mr-1">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              daysLeft === 0
                                ? "destructive"
                                : daysLeft <= 7
                                ? "destructive"
                                : "secondary"
                            }
                            className="text-xs"
                          >
                            {daysLeft === 0
                              ? "🎉 ¡HOY!"
                              : daysLeft === 1
                              ? "Mañana"
                              : `En ${daysLeft} días`}
                          </Badge>
                          <span className="font-bold text-sm text-pink-600 dark:text-pink-400">
                            {formatDateSafe(
                              birthday.nextBirthdayDate,
                              "dd MMM yyyy"
                            )}
                          </span>
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant={isAuto ? "default" : "outline"}
                        disabled={savingId === client.id}
                        onClick={() => handleToggleAutoWhatsApp(client)}
                        className={
                          isAuto
                            ? "bg-indigo-600 hover:bg-indigo-700 text-white text-xs gap-1.5"
                            : "text-xs gap-1.5"
                        }
                        title={
                          isAuto
                            ? "Cliente marcado para automatización futura de WhatsApp"
                            : "Activar para dejar listo este cliente para envío automático futuro"
                        }
                      >
                        {savingId === client.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Bot className="w-3.5 h-3.5" />
                        )}
                        {isAuto ? "Auto-WA Activo" : "Auto-WA (Futuro)"}
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          openQuickModal(client, "EDIT_ONLY", !hasPhone)
                        }
                        className="h-9 px-2.5 text-xs"
                        title="Editar teléfono o personalizar mensaje de cumpleaños"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant={hasPhone ? "outline" : "destructive"}
                        onClick={() => handleGreetClick(client)}
                        className={
                          hasPhone
                            ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 gap-1.5"
                            : "gap-1.5"
                        }
                      >
                        {hasPhone ? (
                          <>
                            <MessageCircle className="w-4 h-4" />
                            Felicitar por WhatsApp
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-4 h-4" />
                            Capturar Teléfono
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

      {/* Modal Rápido de Teléfono y Mensaje para WhatsApp */}
      <Dialog
        open={Boolean(modalClient)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setModalClient(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cake className="w-5 h-5 text-pink-500" />
              {modalClient?.name}
            </DialogTitle>
            <DialogDescription>
              Captura o actualiza su número de WhatsApp y personaliza su mensaje
              de felicitación.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveModal} className="space-y-4">
            {modalReasonMissingPhone && (
              <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Este cliente aún no tiene teléfono registrado. Captura su
                  número de WhatsApp (10 dígitos) para poder felicitarlo y
                  dejarlo listo para automatización futura.
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">
                Teléfono WhatsApp (10 dígitos) *
              </label>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="Ej. 5512345678"
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Mensaje de felicitación personalizado (opcional)
              </label>
              <textarea
                rows={3}
                value={customMessageInput}
                onChange={(e) => setCustomMessageInput(e.target.value)}
                placeholder={
                  modalClient
                    ? buildDefaultBirthdayMessage(
                        modalClient.name,
                        currentUserName
                      )
                    : ""
                }
                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Si lo dejas vacío, se enviará la plantilla cálida predeterminada
                con su nombre.
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-2.5 rounded-lg border bg-muted/30 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={autoEnableChecked}
                onChange={(e) => setAutoEnableChecked(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong className="block">
                  Dejar activado para envío automático futuro (Auto-WhatsApp)
                </strong>
                <span className="text-muted-foreground">
                  Prepara este cliente con teléfono validado para que reciba su
                  felicitación automática en su próximo cumpleaños.
                </span>
              </span>
            </label>

            <DialogFooter className="gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalClient(null)}
                disabled={submittingModal}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={submittingModal}>
                {submittingModal && (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                )}
                {modalPendingAction === "SEND_WHATSAPP"
                  ? "Guardar y Felicitar por WhatsApp"
                  : "Guardar Configuración"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
