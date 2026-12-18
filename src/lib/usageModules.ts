export type UsageModuleKey =
  | "puntos"
  | "cartera"
  | "cotizador"
  | "proyecto200"
  | "adn"
  | "roleplay"
  | "tips"
  | "asistente"
  | "biblioteca"
  | "academia"
  | "correo"
  | "inicio"
  | "otros";

export interface UsageModuleMeta {
  key: UsageModuleKey;
  label: string;
  shortLabel: string;
}

export const FUNCTIONAL_USAGE_MODULES: UsageModuleMeta[] = [
  { key: "puntos", label: "25 Puntos y Ranking", shortLabel: "25 Pts" },
  { key: "cartera", label: "Mi Cartera", shortLabel: "Cartera" },
  { key: "cotizador", label: "Cotizador Modular", shortLabel: "Cotizador" },
  { key: "proyecto200", label: "Proyecto 200 (CRM)", shortLabel: "P200" },
  { key: "adn", label: "ADN Financiero", shortLabel: "ADN" },
  { key: "roleplay", label: "Simulador Roleplay IA", shortLabel: "Roleplay" },
  { key: "tips", label: "TIPS", shortLabel: "TIPS" },
  { key: "asistente", label: "Asistente y Agentes IA", shortLabel: "IA" },
  { key: "biblioteca", label: "Biblioteca", shortLabel: "Biblioteca" },
  { key: "academia", label: "Academia y Plan Arranque", shortLabel: "Academia" },
  { key: "correo", label: "Correo Corporativo", shortLabel: "Correo" },
];

export const USAGE_MODULES: UsageModuleMeta[] = [
  ...FUNCTIONAL_USAGE_MODULES,
  { key: "inicio", label: "Inicio", shortLabel: "Inicio" },
  { key: "otros", label: "Otros", shortLabel: "Otros" },
];

export function resolveModuleFromPath(pathname: string): UsageModuleKey {
  const path = (pathname || "/").split("?")[0].toLowerCase();

  if (path.startsWith("/activity") || path.startsWith("/ranking")) return "puntos";
  if (path.startsWith("/cartera") || path.startsWith("/policies")) return "cartera";
  if (path.startsWith("/cotizador")) return "cotizador";
  if (path.startsWith("/proyecto-200")) return "proyecto200";
  if (path.startsWith("/adn")) return "adn";
  if (path.startsWith("/academia/simulador")) return "roleplay";
  if (
    path.startsWith("/academia") ||
    path.startsWith("/plan-arranque") ||
    path.startsWith("/pea-prp")
  ) {
    return "academia";
  }
  if (path.startsWith("/tips")) return "tips";
  if (path.startsWith("/assistant") || path.startsWith("/agents")) return "asistente";
  if (path.startsWith("/documentacion")) return "biblioteca";
  if (
    path.startsWith("/mi-correo") ||
    path.startsWith("/correo-corporativo") ||
    path.startsWith("/correos-corporativos")
  ) {
    return "correo";
  }
  if (path === "/" || path.startsWith("/inicio")) return "inicio";

  return "otros";
}

export function getMexicoDateStr(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
