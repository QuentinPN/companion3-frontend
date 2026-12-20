import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";

export type CompanionPoolId = "plan" | "build" | "review" | "quick" | "explore";

export const COMPANION_POOL_IDS: readonly CompanionPoolId[] = [
  "plan",
  "build",
  "review",
  "quick",
  "explore",
];

export interface CompanionPoolEntry {
  providerInstanceId?: string;
  modelPattern: string;
}

export interface CompanionRedactedConfig {
  serverUrl: string;
  hasT3Token: boolean;
  httpPort: number;
  ntfy: {
    enabled: boolean;
    serverUrl: string;
    topic: string;
    hasToken: boolean;
    deepLinkScheme: string;
  };
  memory: {
    enabled: boolean;
    autoCapture: boolean;
    captureCommand: string;
    maxBriefBytes: number;
  };
  dream: {
    enabled: boolean;
    autoSchedule: boolean;
    minRuns: number;
    quietMinutes: number;
    cooldownHours: number;
    reviewerCommand: string;
  };
  routing: {
    enabled: boolean;
    minAllowancePct: number;
    allowPayPerToken: Record<CompanionPoolId, boolean>;
    excludedAccounts: string[];
    pools: Record<CompanionPoolId, CompanionPoolEntry[]>;
  };
}

export interface CompanionT3Status {
  connected: boolean;
  origin: string | null;
  environmentId: string | null;
  projectCount: number;
  threadCount: number;
  lastError: string | null;
}

export interface CompanionHealthResponse {
  ok: boolean;
  version: string;
  t3: CompanionT3Status;
}

export interface CompanionMemoryRecord {
  id: string;
  scope: "main" | "project" | "personal";
  projectId: string | null;
  title: string;
  body: string;
  status: "active" | "code_changed" | "archived" | "forgotten";
  sourceKind: "manual" | "auto" | "dream";
  sourceThreadId: string | null;
  sourceExcerpt: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface CompanionDreamProposal {
  id: string;
  reviewId: string;
  action: "add" | "update" | "archive" | "edit_file";
  targetMemoryId: string | null;
  targetFile: string | null;
  title: string;
  body: string;
  rationale: string;
  status: "pending" | "accepted" | "dismissed" | "undone";
  branchThreadId: string | null;
}

export interface CompanionDreamReview {
  id: string;
  scope: "main" | "project";
  projectId: string | null;
  status: "running" | "completed" | "failed";
  summary: string | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  proposals: CompanionDreamProposal[];
}

export interface CompanionRoutingStatus {
  providers: Array<{
    id: string;
    status: string;
    billingMode: string;
    modelCount: number;
    windows: Array<{
      id: string;
      label: string;
      kind: string;
      usedPercent: number;
      remainingPercent: number;
    }>;
  }>;
  log: Array<{
    id: number;
    pool: string;
    providerInstanceId: string;
    model: string;
    reason: string;
    attempt: number;
    escalatedFrom: string | null;
    status: string;
    createdAt: string;
  }>;
}

const URL_STORAGE_KEY = "companion3:url:v1";
export const DEFAULT_COMPANION_URL = "http://127.0.0.1:47831";

export function getCompanionUrl(): string {
  const value = readLocalStorageValue(URL_STORAGE_KEY, DEFAULT_COMPANION_URL, Schema.String);
  return value.trim().replace(/\/+$/, "") || DEFAULT_COMPANION_URL;
}

export function setCompanionUrl(url: string): void {
  const normalized = url.trim().replace(/\/+$/, "") || DEFAULT_COMPANION_URL;
  writeLocalStorageValue(URL_STORAGE_KEY, () => normalized, DEFAULT_COMPANION_URL, Schema.String);
}

export function useCompanionUrl(): string {
  return useSyncExternalStore(
    (onChange) => subscribeLocalStorageKey(URL_STORAGE_KEY, onChange),
    getCompanionUrl,
    () => DEFAULT_COMPANION_URL,
  );
}

async function companionFetch<T>(
  baseUrl: string,
  pathname: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}${pathname}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(4_000),
  });
  const body = (await response.json()) as unknown;
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body
        ? String((body as { error: unknown }).error)
        : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return body as T;
}

export function fetchCompanionHealth(baseUrl: string): Promise<CompanionHealthResponse> {
  return companionFetch(baseUrl, "/health");
}

export function fetchCompanionConfig(
  baseUrl: string,
): Promise<{ config: CompanionRedactedConfig; t3: CompanionT3Status }> {
  return companionFetch(baseUrl, "/api/config");
}

export function patchCompanionConfig(
  baseUrl: string,
  patch: Record<string, unknown>,
): Promise<{ config: CompanionRedactedConfig }> {
  return companionFetch(baseUrl, "/api/config", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function testCompanionNtfy(
  baseUrl: string,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  return companionFetch(baseUrl, "/api/ntfy/test", { method: "POST" });
}

export function fetchCompanionMemories(
  baseUrl: string,
  query?: { scope?: string; search?: string },
): Promise<{ memories: CompanionMemoryRecord[] }> {
  const params = new URLSearchParams();
  if (query?.scope && query.scope !== "all") params.set("scope", query.scope);
  if (query?.search?.trim()) params.set("query", query.search.trim());
  const suffix = params.toString() ? `?${params}` : "";
  return companionFetch(baseUrl, `/api/memories${suffix}`);
}

export function createCompanionMemory(
  baseUrl: string,
  input: {
    scope: "main" | "project" | "personal";
    projectId?: string | null;
    title: string;
    body: string;
  },
): Promise<{ memory: CompanionMemoryRecord }> {
  return companionFetch(baseUrl, "/api/memories", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteCompanionMemory(
  baseUrl: string,
  id: string,
  archive = false,
): Promise<unknown> {
  return companionFetch(
    baseUrl,
    `/api/memories/${encodeURIComponent(id)}${archive ? "?archive=1" : ""}`,
    { method: "DELETE" },
  );
}

export function undoCompanionMemory(baseUrl: string, id: string): Promise<unknown> {
  return companionFetch(baseUrl, `/api/memories/${encodeURIComponent(id)}/undo`, {
    method: "POST",
  });
}

export function fetchCompanionDreams(
  baseUrl: string,
): Promise<{ reviews: CompanionDreamReview[] }> {
  return companionFetch(baseUrl, "/api/dreams");
}

export function startCompanionDream(
  baseUrl: string,
  input: { scope: "main" | "project"; projectId?: string | null },
): Promise<{ review: CompanionDreamReview }> {
  return companionFetch(baseUrl, "/api/dreams/start", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function decideCompanionDreamProposal(
  baseUrl: string,
  proposalId: string,
  decision: "accept" | "dismiss" | "undo",
): Promise<{ proposal: CompanionDreamProposal }> {
  return companionFetch(baseUrl, `/api/dreams/proposals/${encodeURIComponent(proposalId)}/decide`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
}

export function fetchCompanionRoutingStatus(baseUrl: string): Promise<CompanionRoutingStatus> {
  return companionFetch(baseUrl, "/api/routing/status");
}
