import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";

import { ITEM_ROW_CLASSNAME } from "../../components/settings/itemRows";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../../components/settings/settingsLayout";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { Switch } from "../../components/ui/switch";
import { Textarea } from "../../components/ui/textarea";
import { toastManager } from "../../components/ui/toast";
import { cn } from "../../lib/utils";
import {
  COMPANION_POOL_IDS,
  createCompanionMemory,
  decideCompanionDreamProposal,
  deleteCompanionMemory,
  fetchCompanionConfig,
  fetchCompanionDreams,
  fetchCompanionMemories,
  fetchCompanionRoutingStatus,
  patchCompanionConfig,
  setCompanionToken,
  setCompanionUrl,
  startCompanionDream,
  testCompanionNtfy,
  undoCompanionMemory,
  useCompanionToken,
  useCompanionUrl,
  type CompanionDreamReview,
  type CompanionMemoryRecord,
  type CompanionPoolId,
  type CompanionRedactedConfig,
  type CompanionRoutingStatus,
  type CompanionServerConfigEntry,
  type CompanionServerStatus,
  type CompanionT3Status,
} from "./companionClient";

type TabId = "servers" | "ntfy" | "memories" | "dream" | "routing";

function fetchCompanionSnapshot(baseUrl: string, token: string) {
  return Promise.all([
    fetchCompanionConfig(baseUrl, token),
    fetchCompanionMemories(baseUrl, undefined, token),
    fetchCompanionDreams(baseUrl, token),
    fetchCompanionRoutingStatus(baseUrl, token),
  ]);
}

export function CompanionSettingsPanel() {
  const gt = useGT();
  const savedUrl = useCompanionUrl();
  const savedToken = useCompanionToken();
  const [urlDraft, setUrlDraft] = useState(savedUrl);
  const [tokenDraft, setTokenDraft] = useState(savedToken);
  const [tab, setTab] = useState<TabId>("servers");
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<CompanionRedactedConfig | null>(null);
  const [t3Status, setT3Status] = useState<CompanionT3Status | null>(null);
  const [memories, setMemories] = useState<CompanionMemoryRecord[]>([]);
  const [reviews, setReviews] = useState<CompanionDreamReview[]>([]);
  const [routingStatus, setRoutingStatus] = useState<CompanionRoutingStatus | null>(null);

  const loadAll = async (baseUrl: string, token: string) => {
    setLoading(true);
    setError(null);
    try {
      const [
        { config: nextConfig, t3 },
        { memories: nextMemories },
        { reviews: nextReviews },
        nextRouting,
      ] = await fetchCompanionSnapshot(baseUrl, token);
      setOnline(true);
      setConfig(nextConfig);
      setT3Status(t3);
      setMemories(nextMemories);
      setReviews(nextReviews);
      setRoutingStatus(nextRouting);
    } catch (cause) {
      setOnline(false);
      setConfig(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch Companion3 daemon state when the configured URL or token changes
  useEffect(() => {
    let cancelled = false;
    void fetchCompanionSnapshot(savedUrl, savedToken)
      .then(
        ([
          { config: nextConfig, t3 },
          { memories: nextMemories },
          { reviews: nextReviews },
          nextRouting,
        ]) => {
          if (cancelled) return;
          setError(null);
          setOnline(true);
          setConfig(nextConfig);
          setT3Status(t3);
          setMemories(nextMemories);
          setReviews(nextReviews);
          setRoutingStatus(nextRouting);
          setLoading(false);
        },
      )
      .catch((cause) => {
        if (cancelled) return;
        setOnline(false);
        setConfig(null);
        setError(cause instanceof Error ? cause.message : String(cause));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [savedUrl, savedToken]);

  const applyPatch = async (patch: Record<string, unknown>) => {
    try {
      const { config: updated, t3 } = await patchCompanionConfig(savedUrl, patch, savedToken);
      setConfig(updated);
      if (t3) setT3Status(t3);
    } catch (cause) {
      toastManager.add({
        title: gt`Failed to update companion config`,
        description: cause instanceof Error ? cause.message : String(cause),
        type: "error",
      });
    }
  };

  return (
    <SettingsPageContainer>
      <SettingsSection id="companion-connection" title={gt`Companion3 (C3)`}>
        <SettingsRow
          title={gt`Status`}
          description={
            online
              ? t3Status?.connected
                ? gt`Connected to T3 Code server (${{ count: t3Status.threadCount }} threads).`
                : (t3Status?.lastError ?? gt`Daemon online, waiting for T3 Code server connection.`)
              : (error ?? gt`Daemon is not reachable at the configured local address.`)
          }
          control={
            <Badge variant={online ? (t3Status?.connected ? "success" : "warning") : "outline"}>
              {loading ? gt`Checking…` : online ? gt`Online` : gt`Offline`}
            </Badge>
          }
        />
        <SettingsRow
          title={gt`Daemon URL`}
          description={gt`Local or Tailscale HTTPS address of Companion3.`}
          control={
            <Input
              value={urlDraft}
              onChange={(event) => setUrlDraft(event.target.value)}
              className="w-full @min-[32rem]/settings-row:w-72"
              aria-label={gt`Companion daemon URL`}
            />
          }
        />
        <SettingsRow
          title={gt`API token`}
          description={
            savedToken
              ? gt`Bearer token saved in this browser.`
              : gt`Required when the daemon enables apiToken auth.`
          }
          control={
            <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-auto">
              <Input
                type="password"
                value={tokenDraft}
                placeholder={gt`Optional`}
                onChange={(event) => setTokenDraft(event.target.value)}
                className="min-w-0 flex-1 @min-[32rem]/settings-row:w-56 @min-[32rem]/settings-row:flex-none"
                aria-label={gt`Companion API token`}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setCompanionUrl(urlDraft);
                  setCompanionToken(tokenDraft);
                  void loadAll(urlDraft, tokenDraft);
                }}
              >
                {gt`Connect`}
              </Button>
            </div>
          }
        />
      </SettingsSection>

      {!online || !config ? (
        <SettingsSection id="companion-setup" title={gt`Setup`}>
          <SettingsRow
            title={gt`Start Companion3 (C3)`}
            description={gt`Clone QuentinPN/companion3, run init once to create your config and T3 session token, then start the daemon.`}
            control={
              <code className="rounded-sm bg-muted px-2 py-1 font-mono text-xs">
                node src/cli.ts init
              </code>
            }
          />
        </SettingsSection>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["servers", gt`Servers`],
                ["ntfy", gt`ntfy`],
                ["memories", gt`Memories`],
                ["dream", gt`Dream`],
                ["routing", gt`Routing pools`],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? "default" : "outline"}
                onClick={() => setTab(id)}
              >
                {label}
              </Button>
            ))}
          </div>

          {tab === "servers" && (
            <ServersTab config={config} t3Status={t3Status} onPatch={applyPatch} />
          )}
          {tab === "ntfy" && <NtfyTab baseUrl={savedUrl} config={config} onPatch={applyPatch} />}
          {tab === "memories" && (
            <MemoriesTab
              baseUrl={savedUrl}
              config={config}
              memories={memories}
              onPatch={applyPatch}
              onReload={() => loadAll(savedUrl, savedToken)}
            />
          )}
          {tab === "dream" && (
            <DreamTab
              baseUrl={savedUrl}
              config={config}
              reviews={reviews}
              onPatch={applyPatch}
              onReload={() => loadAll(savedUrl, savedToken)}
            />
          )}
          {tab === "routing" && (
            <RoutingTab config={config} status={routingStatus} onPatch={applyPatch} />
          )}
        </>
      )}
    </SettingsPageContainer>
  );
}

function slugifyServerId(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || `server-${Date.now()}`
  );
}

function toServerPatchPayload(
  servers: readonly CompanionServerConfigEntry[],
  overrides?: { id: string; serverUrl?: string; enabled?: boolean; t3Token?: string },
) {
  return servers.map((entry) => {
    const isTarget = overrides?.id === entry.id;
    const item: Record<string, unknown> = {
      id: entry.id,
      label: entry.label,
      serverUrl:
        isTarget && overrides.serverUrl !== undefined ? overrides.serverUrl : entry.serverUrl,
      enabled: isTarget && overrides.enabled !== undefined ? overrides.enabled : entry.enabled,
    };
    if (isTarget && overrides.t3Token !== undefined) {
      item.t3Token = overrides.t3Token;
    }
    return item;
  });
}

function ServersTab({
  config,
  t3Status,
  onPatch,
}: {
  config: CompanionRedactedConfig;
  t3Status: CompanionT3Status | null;
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const gt = useGT();
  const servers = config.servers ?? [];
  const statusById = new Map<string, CompanionServerStatus>(
    (t3Status?.servers ?? []).map((entry) => [entry.id, entry]),
  );
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newToken, setNewToken] = useState("");

  const addServer = () => {
    const label = newLabel.trim();
    if (!label) return;
    const baseId = slugifyServerId(label);
    const existingIds = new Set(servers.map((entry) => entry.id));
    let id = baseId;
    let suffix = 2;
    while (existingIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    const nextServers = [
      ...toServerPatchPayload(servers),
      {
        id,
        label,
        serverUrl: newUrl.trim(),
        t3Token: newToken.trim(),
        enabled: true,
      },
    ];
    void onPatch({ servers: nextServers }).then(() => {
      setNewLabel("");
      setNewUrl("");
      setNewToken("");
    });
  };

  return (
    <>
      <SettingsSection id="companion-servers" title={gt`Monitored T3 Code servers`}>
        {servers.length === 0 ? (
          <div className={ITEM_ROW_CLASSNAME}>
            <p className="text-sm text-muted-foreground">
              <T>No servers configured yet.</T>
            </p>
          </div>
        ) : (
          servers.map((entry) => (
            <ServerRow
              key={entry.id}
              entry={entry}
              status={statusById.get(entry.id)}
              onUpdate={(update) =>
                void onPatch({
                  servers: toServerPatchPayload(servers, { id: entry.id, ...update }),
                })
              }
              onRemove={() =>
                void onPatch({
                  servers: toServerPatchPayload(servers.filter((item) => item.id !== entry.id)),
                })
              }
            />
          ))
        )}
      </SettingsSection>

      <SettingsSection id="companion-server-add" title={gt`Add server`}>
        <div className={cn(ITEM_ROW_CLASSNAME, "space-y-3")}>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
              placeholder={gt`Label (e.g. raspberrypi)`}
              className="w-full sm:w-52"
              aria-label={gt`Server label`}
            />
            <Input
              value={newUrl}
              onChange={(event) => setNewUrl(event.target.value)}
              placeholder={gt`http://100.x.y.z:3773`}
              className="min-w-48 flex-1"
              aria-label={gt`Server URL`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="password"
              value={newToken}
              onChange={(event) => setNewToken(event.target.value)}
              placeholder={gt`T3 session token`}
              className="min-w-48 flex-1"
              aria-label={gt`T3 session token`}
            />
            <Button size="sm" disabled={!newLabel.trim()} onClick={addServer}>
              {gt`Add server`}
            </Button>
          </div>
        </div>
      </SettingsSection>
    </>
  );
}

function ServerRow({
  entry,
  status,
  onUpdate,
  onRemove,
}: {
  entry: CompanionServerConfigEntry;
  status: CompanionServerStatus | undefined;
  onUpdate: (update: { serverUrl?: string; enabled?: boolean; t3Token?: string }) => void;
  onRemove: () => void;
}) {
  const gt = useGT();
  const [urlDraft, setUrlDraft] = useState(entry.serverUrl);
  const [tokenDraft, setTokenDraft] = useState("");
  const connected = status?.connected ?? false;

  return (
    <div className={cn(ITEM_ROW_CLASSNAME, "space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{entry.label}</span>
          <Badge variant={connected ? "success" : entry.enabled ? "warning" : "outline"} size="sm">
            {connected ? gt`Online` : entry.enabled ? gt`Offline` : gt`Disabled`}
          </Badge>
          {connected && (
            <span className="text-xs text-muted-foreground">
              {gt`${{ count: status?.threadCount ?? 0 }} threads`}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Switch
            checked={entry.enabled}
            onCheckedChange={(checked) => onUpdate({ enabled: Boolean(checked) })}
            aria-label={gt`Enable server`}
          />
          <Button size="sm" variant="outline" onClick={onRemove}>
            {gt`Remove`}
          </Button>
        </div>
      </div>
      {status?.lastError && !connected && (
        <p className="text-xs text-muted-foreground">{status.lastError}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={urlDraft}
          onChange={(event) => setUrlDraft(event.target.value)}
          onBlur={() => {
            if (urlDraft.trim() !== entry.serverUrl) {
              onUpdate({ serverUrl: urlDraft.trim() });
            }
          }}
          placeholder={gt`Auto-discover local server`}
          className="min-w-48 flex-1"
          aria-label={gt`Server URL`}
        />
        <Input
          type="password"
          value={tokenDraft}
          onChange={(event) => setTokenDraft(event.target.value)}
          placeholder={entry.hasT3Token ? gt`Token saved` : gt`T3 session token`}
          className="w-full sm:w-48"
          aria-label={gt`T3 session token`}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!tokenDraft.trim()}
          onClick={() => {
            onUpdate({ t3Token: tokenDraft.trim() });
            setTokenDraft("");
          }}
        >
          {gt`Save token`}
        </Button>
      </div>
    </div>
  );
}

function NtfyTab({
  baseUrl,
  config,
  onPatch,
}: {
  baseUrl: string;
  config: CompanionRedactedConfig;
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const gt = useGT();
  const [serverUrl, setServerUrl] = useState(config.ntfy.serverUrl);
  const [topic, setTopic] = useState(config.ntfy.topic);
  const [token, setToken] = useState("");
  const [sending, setSending] = useState(false);

  return (
    <SettingsSection id="companion-ntfy" title={gt`ntfy notifications`}>
      <SettingsRow
        title={gt`Enable ntfy`}
        description={gt`Send push notifications when threads need input, fail, or finish.`}
        control={
          <Switch
            checked={config.ntfy.enabled}
            onCheckedChange={(checked) => void onPatch({ ntfy: { enabled: Boolean(checked) } })}
            aria-label={gt`Enable ntfy`}
          />
        }
      />
      <SettingsRow
        title={gt`Server URL`}
        control={
          <Input
            value={serverUrl}
            onChange={(event) => setServerUrl(event.target.value)}
            onBlur={() => void onPatch({ ntfy: { serverUrl } })}
            className="w-full @min-[32rem]/settings-row:w-64"
            aria-label={gt`ntfy server URL`}
          />
        }
      />
      <SettingsRow
        title={gt`Topic`}
        control={
          <Input
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            onBlur={() => void onPatch({ ntfy: { topic } })}
            className="w-full @min-[32rem]/settings-row:w-64"
            aria-label={gt`ntfy topic`}
          />
        }
      />
      <SettingsRow
        title={gt`Access token`}
        description={config.ntfy.hasToken ? gt`A token is saved.` : gt`Optional Bearer token.`}
        control={
          <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-auto">
            <Input
              type="password"
              value={token}
              placeholder={config.ntfy.hasToken ? gt`Saved` : gt`Optional`}
              onChange={(event) => setToken(event.target.value)}
              className="min-w-0 flex-1 @min-[32rem]/settings-row:w-48 @min-[32rem]/settings-row:flex-none"
              aria-label={gt`ntfy access token`}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void onPatch({ ntfy: { token } }).then(() => setToken(""));
              }}
            >
              {gt`Save`}
            </Button>
          </div>
        }
      />
      <SettingsRow
        title={gt`Send test notification`}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={sending}
            onClick={() => {
              setSending(true);
              void testCompanionNtfy(baseUrl)
                .then((res) => {
                  toastManager.add({
                    title: res.ok ? gt`Test notification sent` : gt`Notification failed`,
                    description: res.ok ? undefined : (res.error ?? undefined),
                    type: res.ok ? "success" : "error",
                  });
                })
                .catch((err) => {
                  toastManager.add({
                    title: gt`Notification failed`,
                    description: err instanceof Error ? err.message : String(err),
                    type: "error",
                  });
                })
                .finally(() => setSending(false));
            }}
          >
            {gt`Send test`}
          </Button>
        }
      />
    </SettingsSection>
  );
}

function MemoriesTab({
  baseUrl,
  config,
  memories,
  onPatch,
  onReload,
}: {
  baseUrl: string;
  config: CompanionRedactedConfig;
  memories: CompanionMemoryRecord[];
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const gt = useGT();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<"main" | "project" | "personal">("main");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [filtered, setFiltered] = useState<CompanionMemoryRecord[] | null>(null);

  const shown = filtered ?? memories;

  return (
    <>
      <SettingsSection id="companion-memory-config" title={gt`Memory settings`}>
        <SettingsRow
          title={gt`Automatic capture`}
          description={gt`Extract up to 3 durable user-stated decisions after finished runs.`}
          control={
            <Switch
              checked={config.memory.autoCapture}
              onCheckedChange={(checked) =>
                void onPatch({ memory: { autoCapture: Boolean(checked) } })
              }
              aria-label={gt`Automatic capture`}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="companion-memory-add" title={gt`Add memory`}>
        <div className={cn(ITEM_ROW_CLASSNAME, "space-y-3")}>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={scope}
              onValueChange={(value) => {
                if (value === "main" || value === "project" || value === "personal")
                  setScope(value);
              }}
            >
              <SelectTrigger size="sm" className="w-36" aria-label={gt`Memory scope`}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="main">{gt`Main`}</SelectItem>
                <SelectItem value="project">{gt`Project`}</SelectItem>
                <SelectItem value="personal">{gt`Personal`}</SelectItem>
              </SelectPopup>
            </Select>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={gt`Title`}
              className="min-w-48 flex-1"
            />
          </div>
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={gt`Durable decision or rule`}
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              disabled={!title.trim() || !body.trim()}
              onClick={() => {
                void createCompanionMemory(baseUrl, {
                  scope,
                  title: title.trim(),
                  body: body.trim(),
                }).then(() => {
                  setTitle("");
                  setBody("");
                  setFiltered(null);
                  return onReload();
                });
              }}
            >
              {gt`Save memory`}
            </Button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection id="companion-memory-list" title={gt`Saved memories`}>
        <div className={cn(ITEM_ROW_CLASSNAME, "flex items-center gap-2")}>
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={gt`Search memories`}
            className="min-w-0 flex-1"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (!search.trim()) {
                setFiltered(null);
                return;
              }
              void fetchCompanionMemories(baseUrl, { search }).then((res) =>
                setFiltered(res.memories),
              );
            }}
          >
            {gt`Search`}
          </Button>
        </div>
        {shown.length === 0 ? (
          <div className={ITEM_ROW_CLASSNAME}>
            <p className="text-sm text-muted-foreground">
              <T>No memories saved yet.</T>
            </p>
          </div>
        ) : (
          shown.map((item) => (
            <SettingsRow
              key={item.id}
              title={
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{item.title}</span>
                  <Badge variant="outline" size="sm">
                    {item.scope}
                  </Badge>
                  {item.sourceKind === "auto" && (
                    <Badge variant="secondary" size="sm">
                      {gt`auto`}
                    </Badge>
                  )}
                  {item.status === "code_changed" && (
                    <Badge variant="warning" size="sm">
                      {gt`Code changed`}
                    </Badge>
                  )}
                </span>
              }
              description={item.body}
              control={
                <div className="flex flex-wrap items-center gap-2">
                  {(item.sourceKind === "auto" || item.revision > 1) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void undoCompanionMemory(baseUrl, item.id).then(onReload)}
                    >
                      {gt`Undo`}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void deleteCompanionMemory(baseUrl, item.id, true).then(onReload)
                    }
                  >
                    {gt`Archive`}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void deleteCompanionMemory(baseUrl, item.id, false).then(onReload)
                    }
                  >
                    {gt`Forget`}
                  </Button>
                </div>
              }
            />
          ))
        )}
      </SettingsSection>
    </>
  );
}

function DreamTab({
  baseUrl,
  config,
  reviews,
  onPatch,
  onReload,
}: {
  baseUrl: string;
  config: CompanionRedactedConfig;
  reviews: CompanionDreamReview[];
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const gt = useGT();
  const [running, setRunning] = useState(false);

  return (
    <SettingsSection id="companion-dream" title={gt`Dream consolidation`}>
      <SettingsRow
        title={gt`Automatic Dream schedule`}
        description={gt`Runs after quiet activity windows when a reviewer command is configured.`}
        control={
          <Switch
            checked={config.dream.autoSchedule}
            onCheckedChange={(checked) =>
              void onPatch({ dream: { autoSchedule: Boolean(checked) } })
            }
            aria-label={gt`Automatic Dream schedule`}
          />
        }
      />
      <SettingsRow
        title={gt`Manual review`}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={running}
            onClick={() => {
              setRunning(true);
              void startCompanionDream(baseUrl, { scope: "main" })
                .then(() => onReload())
                .catch((err) => {
                  toastManager.add({
                    title: gt`Dream review failed`,
                    description: err instanceof Error ? err.message : String(err),
                    type: "error",
                  });
                })
                .finally(() => setRunning(false));
            }}
          >
            {gt`Review now`}
          </Button>
        }
      />
      {reviews.map((review) => (
        <div key={review.id} className="first:rounded-t-xl last:rounded-b-xl">
          <div className="space-y-1 px-3 py-3 sm:px-4">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium">{review.summary ?? review.scope}</span>
              <Badge variant={review.status === "failed" ? "error" : "outline"} size="sm">
                {review.status}
              </Badge>
            </div>
            {review.error && <p className="text-xs text-destructive-foreground">{review.error}</p>}
          </div>
          {review.proposals.length > 0 && (
            <div className="divide-y divide-border/50 border-t border-border/50">
              {review.proposals.map((proposal) => (
                <SettingsRow
                  key={proposal.id}
                  className="rounded-none"
                  title={
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span>{proposal.title}</span>
                      <Badge variant="secondary" size="sm">
                        {proposal.action}
                      </Badge>
                    </span>
                  }
                  description={proposal.rationale || proposal.body}
                  control={
                    proposal.status === "pending" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            void decideCompanionDreamProposal(baseUrl, proposal.id, "accept").then(
                              onReload,
                            )
                          }
                        >
                          {proposal.action === "edit_file" ? gt`Open as branch` : gt`Accept`}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void decideCompanionDreamProposal(baseUrl, proposal.id, "dismiss").then(
                              onReload,
                            )
                          }
                        >
                          {gt`Dismiss`}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" size="sm">
                          {proposal.status}
                        </Badge>
                        {proposal.status === "accepted" && proposal.action !== "edit_file" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void decideCompanionDreamProposal(baseUrl, proposal.id, "undo").then(
                                onReload,
                              )
                            }
                          >
                            {gt`Undo`}
                          </Button>
                        )}
                      </div>
                    )
                  }
                />
              ))}
            </div>
          )}
        </div>
      ))}
    </SettingsSection>
  );
}

function RoutingTab({
  config,
  status,
  onPatch,
}: {
  config: CompanionRedactedConfig;
  status: CompanionRoutingStatus | null;
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const gt = useGT();
  const [minAllowance, setMinAllowance] = useState(String(config.routing.minAllowancePct));

  const updatePoolModels = (poolId: CompanionPoolId, raw: string) => {
    const entries = raw
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .map((modelPattern) => ({ modelPattern }));
    void onPatch({ routing: { pools: { [poolId]: entries } } });
  };

  return (
    <>
      <SettingsSection id="companion-routing" title={gt`Quota-aware routing pools`}>
        <SettingsRow
          title={gt`Enable routing`}
          control={
            <Switch
              checked={config.routing.enabled}
              onCheckedChange={(checked) =>
                void onPatch({ routing: { enabled: Boolean(checked) } })
              }
              aria-label={gt`Enable routing`}
            />
          }
        />
        <SettingsRow
          title={gt`Minimum allowance (%)`}
          control={
            <Input
              type="number"
              min={0}
              max={100}
              value={minAllowance}
              onChange={(event) => setMinAllowance(event.target.value)}
              onBlur={() => {
                const parsed = Number(minAllowance);
                if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
                  void onPatch({ routing: { minAllowancePct: parsed } });
                }
              }}
              className="w-24"
              aria-label={gt`Minimum allowance percent`}
            />
          }
        />
        {COMPANION_POOL_IDS.map((poolId) => (
          <SettingsRow
            key={poolId}
            title={poolId}
            description={gt`Allow pay-per-token accounts for this pool`}
            control={
              <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-auto">
                <Input
                  defaultValue={config.routing.pools[poolId].map((e) => e.modelPattern).join(", ")}
                  onBlur={(event) => updatePoolModels(poolId, event.target.value)}
                  className="min-w-0 flex-1 @min-[32rem]/settings-row:w-64 @min-[32rem]/settings-row:flex-none"
                  aria-label={poolId}
                />
                <Switch
                  checked={config.routing.allowPayPerToken[poolId]}
                  onCheckedChange={(checked) =>
                    void onPatch({
                      routing: { allowPayPerToken: { [poolId]: Boolean(checked) } },
                    })
                  }
                  aria-label={gt`Allow pay-per-token`}
                />
              </div>
            }
          />
        ))}
      </SettingsSection>

      {status && status.providers.length > 0 && (
        <SettingsSection id="companion-routing-quotas" title={gt`Live provider quotas`}>
          {status.providers.map((provider) => (
            <SettingsRow
              key={provider.id}
              title={provider.id}
              description={provider.windows
                .map((w) => `${w.label}: ${Math.round(w.remainingPercent)}%`)
                .join(" · ")}
              control={<Badge variant="outline">{provider.status}</Badge>}
            />
          ))}
        </SettingsSection>
      )}

      {status && status.log.length > 0 && (
        <SettingsSection id="companion-routing-log" title={gt`Recent routing log`}>
          {status.log.map((entry) => (
            <SettingsRow
              key={entry.id}
              title={`${entry.pool} → ${entry.providerInstanceId}/${entry.model}`}
              description={entry.reason}
              control={<Badge variant="outline">{entry.status}</Badge>}
            />
          ))}
        </SettingsSection>
      )}
    </>
  );
}
