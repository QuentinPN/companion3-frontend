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

export interface CompanionServerConfigEntry {
  id: string;
  label: string;
  serverUrl: string;
  hasT3Token: boolean;
  enabled: boolean;
}

export interface CompanionServerStatus {
  id: string;
  label: string;
  enabled: boolean;
  connected: boolean;
  origin: string | null;
  environmentId: string | null;
  projectCount: number;
  threadCount: number;
  lastError: string | null;
}

export interface CompanionRedactedConfig {
  serverUrl: string;
  hasT3Token: boolean;
  httpHost?: string;
  httpPort: number;
  hasApiToken?: boolean;
  servers?: CompanionServerConfigEntry[];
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
  servers?: CompanionServerStatus[];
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
const TOKEN_STORAGE_KEY = "companion3:token:v1";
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

export function getCompanionToken(): string {
  return readLocalStorageValue(TOKEN_STORAGE_KEY, "", Schema.String).trim();
}

export function setCompanionToken(token: string): void {
  const normalized = token.trim();
  writeLocalStorageValue(TOKEN_STORAGE_KEY, () => normalized, "", Schema.String);
}

export function useCompanionToken(): string {
  return useSyncExternalStore(
    (onChange) => subscribeLocalStorageKey(TOKEN_STORAGE_KEY, onChange),
    getCompanionToken,
    () => "",
  );
}

async function companionFetch<T>(
  baseUrl: string,
  pathname: string,
  init?: RequestInit,
  token?: string,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  const effectiveToken = (token ?? getCompanionToken()).trim();
  if (effectiveToken && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${effectiveToken}`);
  }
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

export function fetchCompanionHealth(
  baseUrl: string,
  token?: string,
): Promise<CompanionHealthResponse> {
  return companionFetch(baseUrl, "/health", undefined, token);
}

export function fetchCompanionConfig(
  baseUrl: string,
  token?: string,
): Promise<{ config: CompanionRedactedConfig; t3: CompanionT3Status }> {
  return companionFetch(baseUrl, "/api/config", undefined, token);
}

export function patchCompanionConfig(
  baseUrl: string,
  patch: Record<string, unknown>,
  token?: string,
): Promise<{ config: CompanionRedactedConfig; t3?: CompanionT3Status }> {
  return companionFetch(
    baseUrl,
    "/api/config",
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
    token,
  );
}

export function testCompanionNtfy(
  baseUrl: string,
  token?: string,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  return companionFetch(baseUrl, "/api/ntfy/test", { method: "POST" }, token);
}

export function fetchCompanionMemories(
  baseUrl: string,
  query?: { scope?: string; search?: string },
  token?: string,
): Promise<{ memories: CompanionMemoryRecord[] }> {
  const params = new URLSearchParams();
  if (query?.scope && query?.scope !== "all") params.set("scope", query.scope);
  if (query?.search?.trim()) params.set("query", query.search.trim());
  const suffix = params.toString() ? `?${params}` : "";
  return companionFetch(baseUrl, `/api/memories${suffix}`, undefined, token);
}

export function createCompanionMemory(
  baseUrl: string,
  input: {
    scope: "main" | "project" | "personal";
    projectId?: string | null;
    title: string;
    body: string;
  },
  token?: string,
): Promise<{ memory: CompanionMemoryRecord }> {
  return companionFetch(
    baseUrl,
    "/api/memories",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export function deleteCompanionMemory(
  baseUrl: string,
  id: string,
  archive = false,
  token?: string,
): Promise<unknown> {
  return companionFetch(
    baseUrl,
    `/api/memories/${encodeURIComponent(id)}${archive ? "?archive=1" : ""}`,
    { method: "DELETE" },
    token,
  );
}

export function undoCompanionMemory(baseUrl: string, id: string, token?: string): Promise<unknown> {
  return companionFetch(
    baseUrl,
    `/api/memories/${encodeURIComponent(id)}/undo`,
    { method: "POST" },
    token,
  );
}

export function fetchCompanionDreams(
  baseUrl: string,
  token?: string,
): Promise<{ reviews: CompanionDreamReview[] }> {
  return companionFetch(baseUrl, "/api/dreams", undefined, token);
}

export function startCompanionDream(
  baseUrl: string,
  input: { scope: "main" | "project"; projectId?: string | null },
  token?: string,
): Promise<{ review: CompanionDreamReview }> {
  return companionFetch(
    baseUrl,
    "/api/dreams/start",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export function decideCompanionDreamProposal(
  baseUrl: string,
  proposalId: string,
  decision: "accept" | "dismiss" | "undo",
  token?: string,
): Promise<{ proposal: CompanionDreamProposal }> {
  return companionFetch(
    baseUrl,
    `/api/dreams/proposals/${encodeURIComponent(proposalId)}/decide`,
    {
      method: "POST",
      body: JSON.stringify({ decision }),
    },
    token,
  );
}

export function fetchCompanionRoutingStatus(
  baseUrl: string,
  token?: string,
): Promise<CompanionRoutingStatus> {
  return companionFetch(baseUrl, "/api/routing/status", undefined, token);
}
