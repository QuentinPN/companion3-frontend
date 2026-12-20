import { useGT, useMessages, type Msg } from "gt-react";
import { Fragment, type ComponentType } from "react";

import { APP_VERSION } from "../branding";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Switch } from "../components/ui/switch";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironment } from "../state/environments";
import {
  FORK_EXTENSIONS,
  setForkExtensionEnabled,
  setFrontendUpdatesConfig,
  useForkExtensionEnabled,
  useFrontendUpdatesConfig,
  type ForkExtensionId,
} from "./extensions";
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
  const config = useFrontendUpdatesConfig();
  const projects = useProjects();
  const serverVersion = usePrimaryEnvironment()?.serverConfig?.environment.serverVersion ?? null;
  const newerVersion = resolveNewerServerVersion(serverVersion, APP_VERSION);
  const projectKey =
    config.environmentId && config.projectId ? `${config.environmentId}/${config.projectId}` : "";
  const selected = projects.find(
    (project) => `${project.environmentId}/${project.id}` === projectKey,
  );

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
    </>
  );
}
