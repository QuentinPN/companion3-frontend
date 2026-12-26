import { useAtomValue } from "@effect/atom-react";
import { AuthTerminalReadScope } from "@t3tools/contracts/auth";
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
import { useEnvironments, usePrimaryEnvironment } from "../state/environments";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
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
  resolveRebuildProject,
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
  const { environments } = useEnvironments();
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const rebuildState = useFrontendRebuildState();
  const serverVersion = usePrimaryEnvironment()?.serverConfig?.environment.serverVersion ?? null;
  const newerVersion = resolveNewerServerVersion(serverVersion, APP_VERSION);
  const envLabelById = new Map(environments.map((env) => [env.environmentId, env.label]));
  const showEnvironmentLabel = environments.length > 1;
  const projectKey =
    config.environmentId && config.projectId ? `${config.environmentId}/${config.projectId}` : "";
  const selected = projects.find(
    (project) => `${project.environmentId}/${project.id}` === projectKey,
  );
  const selectableProjects = projects
    .filter(
      (project) =>
        (project.isScratch !== true && project.archivedAt == null) || project === selected,
    )
    .toSorted((left, right) => {
      const leftLocal = left.environmentId === localEnvironmentId;
      const rightLocal = right.environmentId === localEnvironmentId;
      if (leftLocal !== rightLocal) return leftLocal ? -1 : 1;
      const leftEnv = envLabelById.get(left.environmentId) ?? left.environmentId;
      const rightEnv = envLabelById.get(right.environmentId) ?? right.environmentId;
      return leftEnv.localeCompare(rightEnv) || left.title.localeCompare(right.title);
    });
  const rebuildTarget = resolveRebuildProject({
    projects,
    selectedUpdateProject: selected,
    configuredRebuild: {
      ...(config.rebuildEnvironmentId ? { environmentId: config.rebuildEnvironmentId } : {}),
      ...(config.rebuildProjectId ? { projectId: config.rebuildProjectId } : {}),
    },
    localEnvironmentId,
  });
  const localProjects =
    localEnvironmentId === null
      ? []
      : projects
          .filter(
            (project) =>
              project.environmentId === localEnvironmentId &&
              ((project.isScratch !== true && project.archivedAt == null) ||
                project === rebuildTarget),
          )
          .toSorted((left, right) => left.title.localeCompare(right.title));
  const showLocalRebuildPicker =
    localEnvironmentId !== null &&
    ((selected !== undefined && selected.environmentId !== localEnvironmentId) ||
      (config.rebuildProjectId !== undefined &&
        config.rebuildEnvironmentId === localEnvironmentId));
  const localEnvLabel = localEnvironmentId ? (envLabelById.get(localEnvironmentId) ?? null) : null;
  const selectedEnvLabel = selected ? (envLabelById.get(selected.environmentId) ?? null) : null;
  const rebuildEnvLabel = rebuildTarget
    ? (envLabelById.get(rebuildTarget.environmentId) ?? null)
    : null;
  const rebuildKey = rebuildTarget ? `${rebuildTarget.environmentId}/${rebuildTarget.id}` : "";
  const targetEnvironmentId = rebuildTarget?.environmentId ?? null;
  const canPull = useAtomValue(vcsEnvironment.pull.permissionAtom(targetEnvironmentId));
  const canOpenTerminal = useAtomValue(
    terminalEnvironment.open.permissionAtom(targetEnvironmentId),
  );
  const canWriteTerminal = useAtomValue(
    terminalEnvironment.write.permissionAtom(targetEnvironmentId),
  );
  const canReadTerminal = useEnvironmentScope(targetEnvironmentId, AuthTerminalReadScope);
  const canRebuild =
    rebuildTarget !== undefined &&
    canPull &&
    canOpenTerminal &&
    canWriteTerminal &&
    canReadTerminal;
  const busy = isFrontendRebuilding(rebuildState.status);
  const showStatus =
    rebuildState.status !== "idle" &&
    (rebuildState.projectId === null ||
      (rebuildState.projectId === rebuildTarget?.id &&
        rebuildState.environmentId === rebuildTarget?.environmentId));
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
          : rebuildState.pullStatus === "reset"
            ? gt`The branch was rebased. Moved this copy to the new version and rebuilt apps/web/dist.`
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
              setFrontendUpdatesConfig({
                environmentId: next.environmentId,
                projectId: next.id,
                ...(next.environmentId !== localEnvironmentId &&
                config.rebuildEnvironmentId === localEnvironmentId &&
                config.rebuildProjectId
                  ? {
                      rebuildEnvironmentId: config.rebuildEnvironmentId,
                      rebuildProjectId: config.rebuildProjectId,
                    }
                  : {}),
              });
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Update project`}>
              <SelectValue>
                {selected
                  ? showEnvironmentLabel && selectedEnvLabel
                    ? gt`${{ project: selected.title }} (${{ environment: selectedEnvLabel }})`
                    : selected.title
                  : gt`Choose a project`}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {selectableProjects.map((project) => {
                const envLabel = envLabelById.get(project.environmentId);
                return (
                  <SelectItem
                    hideIndicator
                    key={`${project.environmentId}/${project.id}`}
                    value={`${project.environmentId}/${project.id}`}
                    title={project.workspaceRoot}
                  >
                    <span className="flex min-w-0 items-center justify-between gap-2">
                      <span className="truncate">{project.title}</span>
                      {showEnvironmentLabel && envLabel ? (
                        <span className="shrink-0 text-xs text-muted-foreground">{envLabel}</span>
                      ) : null}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectPopup>
          </Select>
        }
      />
      {showLocalRebuildPicker ? (
        <SettingsRow
          title={gt`Checkout on this device`}
          description={
            localEnvLabel
              ? gt`Pull & rebuild runs locally on ${{ environment: localEnvLabel }} so Desktop reloads when the build finishes.`
              : gt`Pull & rebuild runs on this device so Desktop reloads when the build finishes.`
          }
          control={
            <Select
              value={rebuildKey}
              onValueChange={(value) => {
                const next = localProjects.find(
                  (project) => `${project.environmentId}/${project.id}` === value,
                );
                if (!next) return;
                setFrontendUpdatesConfig({
                  ...config,
                  rebuildEnvironmentId: next.environmentId,
                  rebuildProjectId: next.id,
                });
              }}
            >
              <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Local checkout`}>
                <SelectValue>{rebuildTarget?.title ?? gt`Choose a local checkout`}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {localProjects.map((project) => (
                  <SelectItem
                    hideIndicator
                    key={`${project.environmentId}/${project.id}`}
                    value={`${project.environmentId}/${project.id}`}
                    title={project.workspaceRoot}
                  >
                    {project.title}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      ) : null}
      <SettingsRow
        title={gt`Refresh custom frontend`}
        description={
          rebuildTarget
            ? showEnvironmentLabel && rebuildEnvLabel
              ? gt`Pull the latest commits and rebuild apps/web/dist in ${{ project: rebuildTarget.title }} on ${{ environment: rebuildEnvLabel }} (${{ path: rebuildTarget.workspaceRoot }}). Desktop reloads automatically when the build finishes.`
              : gt`Pull the latest commits and rebuild apps/web/dist in ${{ project: rebuildTarget.title }} (${{ path: rebuildTarget.workspaceRoot }}). Desktop reloads automatically when the build finishes.`
            : showLocalRebuildPicker
              ? localProjects.length > 0
                ? localEnvLabel
                  ? gt`Choose a checkout on ${{ environment: localEnvLabel }} above to pull and rebuild apps/web/dist on this device.`
                  : gt`Choose a checkout above to pull and rebuild apps/web/dist on this device.`
                : localEnvLabel
                  ? gt`Add your local checkout on ${{ environment: localEnvLabel }} to pull and rebuild apps/web/dist on this device.`
                  : gt`Add your local checkout to pull and rebuild apps/web/dist on this device.`
              : gt`Choose a project above to pull and rebuild this custom frontend.`
        }
        status={rebuildStatus}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={!canRebuild || busy}
            onClick={() => {
              if (rebuildTarget) void rebuildCustomFrontend(rebuildTarget, messages);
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
