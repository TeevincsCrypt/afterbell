"use client";

import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; issues?: { message: string; path: (string | number)[] }[] };
  if (!res.ok) {
    const detail = json.issues?.length ? `: ${json.issues.map((i) => i.message).join("; ")}` : "";
    throw new ApiError(res.status, (json.error ?? `Request failed (${res.status})`) + detail);
  }
  return json as T;
}

export function useApi<T>(key: unknown[], path: string | null, opts?: Partial<UseQueryOptions<T>>) {
  return useQuery<T>({
    queryKey: key,
    queryFn: () => api<T>(path!),
    enabled: path !== null,
    retry: (count, err) => !(err instanceof ApiError && (err.status === 401 || err.status === 404)) && count < 2,
    ...opts,
  });
}

export function useApiMutation<TIn, TOut>(fn: (input: TIn) => Promise<TOut>, invalidate: unknown[][] = []) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k }))),
  });
}
