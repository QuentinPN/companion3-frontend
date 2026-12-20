import { useAtomValue } from "@effect/atom-react";
import { AuthTerminalReadScope } from "@t3tools/contracts";
import { useGT, useMessages, type Msg } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { Fragment, type ComponentType } from "react";

import { APP_VERSION } from "../branding";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Spinner } from "../components/ui/spinner";
import { Switch } from "../components/ui/switch";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironment } from "../state/environments";
import { useEnvironmentScope } from "../state/session";
import { terminalEnvironment } from "../state/terminal";
import { vcsEnvironment } from "../state/vcs";
import {
  FORK_EXTENSIONS,
  setForkExtensionEnabled,
  setFrontendUpdatesConfig,
  useForkExtensionEnabled,
  useFrontendUpdatesConfig,
  type ForkExtensionId,
} from "./extensions";
import {
  isFrontendRebuilding,
  rebuildCustomFrontend,
  useFrontendRebuildState,
} from "./frontendRebuild";
import { resolveNewerServerVersion } from "./frontendUpdate";

export function ExtensionsSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="extensions" title={gt`Extensions`}>
        {FORK_EXTENSIONS.map(({ id, name, description }) => {
          const Options = EXTENSION_OPTIONS[id];
          return (
            <Fragment key={id}>
              <ExtensionRow id={id} name={name} description={description} />
              {Options ? <ExtensionOptions id={id} Options={Options} /> : null}
            </Fragment>
          );
        })}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

const EXTENSION_OPTIONS: Partial<Record<ForkExtensionId, ComponentType>> = {
  "frontend-updates": FrontendUpdatesDetails,
};

function ExtensionOptions({
  id,
  Options,
}: {
  readonly id: ForkExtensionId;
  readonly Options: ComponentType;
}) {
  return useForkExtensionEnabled(id) ? <Options /> : null;
}

function ExtensionRow({
  id,
  name,
  description,
}: {
  readonly id: ForkExtensionId;
  readonly name: string;
  readonly description: string | Msg;
}) {
  const m = useMessages();
  const enabled = useForkExtensionEnabled(id);
  return (
    <SettingsRow
      title={m(name)}
      description={m(description)}
      control={
        <Switch
          checked={enabled}
          onCheckedChange={(checked) => setForkExtensionEnabled(id, Boolean(checked))}
          aria-label={m(name)}
        />
      }
    />
  );
}

function FrontendUpdatesDetails() {
  const gt = useGT();
  const messages = useMessages();
  const config = useFrontendUpdatesConfig();
  const projects = useProjects();
  const rebuildState = useFrontendRebuildState();
  const serverVersion = usePrimaryEnvironment()?.serverConfig?.environment.serverVersion ?? null;
  const newerVersion = resolveNewerServerVersion(serverVersion, APP_VERSION);
  const projectKey =
    config.environmentId && config.projectId ? `${config.environmentId}/${config.projectId}` : "";
  const selected = projects.find(
    (project) => `${project.environmentId}/${project.id}` === projectKey,
  );
  const targetEnvironmentId = selected?.environmentId ?? null;
  const canPull = useAtomValue(vcsEnvironment.pull.permissionAtom(targetEnvironmentId));
  const canOpenTerminal = useAtomValue(
    terminalEnvironment.open.permissionAtom(targetEnvironmentId),
  );
  const canWriteTerminal = useAtomValue(
    terminalEnvironment.write.permissionAtom(targetEnvironmentId),
  );
  const canReadTerminal = useEnvironmentScope(targetEnvironmentId, AuthTerminalReadScope);
  const canRebuild =
    selected !== undefined && canPull && canOpenTerminal && canWriteTerminal && canReadTerminal;
  const busy = isFrontendRebuilding(rebuildState.status);
  const showStatus =
    rebuildState.status !== "idle" &&
    (rebuildState.projectId === null || rebuildState.projectId === selected?.id);
  const rebuildStatus = !showStatus ? undefined : rebuildState.status === "pulling" ? (
    <span>{gt`Pulling latest commits…`}</span>
  ) : rebuildState.status === "installing" ? (
    <span>{gt`Installing updated dependencies…`}</span>
  ) : rebuildState.status === "building" ? (
    <span>{gt`Building apps/web/dist…`}</span>
  ) : rebuildState.status === "succeeded" ? (
    <span className="text-success-foreground">
      {rebuildState.pullStatus === "pulled" && rebuildState.branch
        ? gt`Pulled ${{ branch: rebuildState.branch }} and rebuilt apps/web/dist.`
        : rebuildState.branch
          ? gt`Already up to date on ${{ branch: rebuildState.branch }}; rebuilt apps/web/dist.`
          : gt`Rebuilt apps/web/dist.`}
    </span>
  ) : (
    <div className="space-y-1.5">
      <span className="text-destructive-foreground">{rebuildState.error}</span>
      {rebuildState.errorDetail ? (
        <pre className="max-h-32 overflow-auto rounded-md border border-border bg-muted/40 p-2 font-mono text-2xs whitespace-pre-wrap text-foreground">
          {rebuildState.errorDetail}
        </pre>
      ) : null}
    </div>
  );
  const actionLabel =
    rebuildState.status === "pulling"
      ? gt`Pulling…`
      : rebuildState.status === "installing"
        ? gt`Installing…`
        : rebuildState.status === "building"
          ? gt`Building…`
          : gt`Pull & rebuild`;

  return (
    <>
      <SettingsRow
        title={gt`Version comparison`}
        description={
          newerVersion
            ? gt`Server v${{ server: newerVersion }} is newer than this custom frontend (v${{ client: APP_VERSION }}).`
            : serverVersion
              ? gt`Up to date with server v${{ server: serverVersion }} (frontend v${{ client: APP_VERSION }}).`
              : gt`Custom frontend build v${{ client: APP_VERSION }}.`
        }
      />
      <SettingsRow
        title={gt`Project that runs the update`}
        description={gt`The Update frontend button starts a thread in this project.`}
        control={
          <Select
            value={projectKey}
            onValueChange={(value) => {
              const next = projects.find(
                (project) => `${project.environmentId}/${project.id}` === value,
              );
              if (!next) return;
              setFrontendUpdatesConfig({ environmentId: next.environmentId, projectId: next.id });
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Update project`}>
              <SelectValue>{selected?.title ?? gt`Choose a project`}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {projects.map((project) => (
                <SelectItem
                  hideIndicator
                  key={`${project.environmentId}/${project.id}`}
                  value={`${project.environmentId}/${project.id}`}
                >
                  {project.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        title={gt`Refresh custom frontend`}
        description={
          selected
            ? gt`Pull the latest commits and rebuild apps/web/dist in ${{ project: selected.title }}. Desktop reloads automatically when the build finishes.`
            : gt`Choose a project above to pull and rebuild this custom frontend.`
        }
        status={rebuildStatus}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={!canRebuild || busy}
            onClick={() => {
              if (selected) void rebuildCustomFrontend(selected, messages);
            }}
          >
            {busy ? <Spinner size="xs" /> : <RefreshCwIcon className="size-3.5" aria-hidden />}
            {actionLabel}
          </Button>
        }
      />
    </>
  );
}
