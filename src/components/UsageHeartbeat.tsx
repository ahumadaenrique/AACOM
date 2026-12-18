"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { resolveModuleFromPath } from "@/lib/usageModules";

const STORAGE_KEY = "aacomsoft_usage_ping_v1";
const THROTTLE_MS = 5 * 60 * 1000;

export function UsageHeartbeat() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const moduleKey = resolveModuleFromPath(pathname);
    const now = Date.now();

    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      const map: Record<string, number> = raw ? JSON.parse(raw) : {};
      const lastPing = map[moduleKey] || 0;
      if (now - lastPing < THROTTLE_MS) {
        return;
      }
      map[moduleKey] = now;
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage access failures in private browsing modes
    }

    fetch("/api/telemetry/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pathname }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  return null;
}
