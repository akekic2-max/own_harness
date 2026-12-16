"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Provider } from "./api";

/** The AI providers with their sign-in state; checking them takes a few seconds. */
export function useProviders() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [checking, setChecking] = useState(true);

  const refresh = useCallback(async (force = false) => {
    setChecking(true);
    try {
      setProviders(await api.providers(force));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refresh().catch(() => setProviders([]));
  }, [refresh]);

  return { providers, checking, refresh };
}

export function modelLabel(providers: Provider[], provider: string, model: string): string {
  const entry = providers.find((p) => p.key === provider);
  const name = entry?.label ?? provider;
  if (!model) return `${name} · Standard`;
  const found = entry?.models.find((m) => m.id === model);
  return `${name} · ${found?.label ?? model}`;
}
