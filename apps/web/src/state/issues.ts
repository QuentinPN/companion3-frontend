import {
  createIssueEnvironmentAtoms,
  createMergedIssueCandidatesAtoms,
  createMergedIssueListAtoms,
  type IssueCandidatesTarget,
  type IssueListTarget,
  type MergedIssueList,
} from "@t3tools/client-runtime/state/issues";
import { useAtomValue } from "@effect/atom-react";
import { useMessages } from "gt-react";
import { selectEnvironmentQueryData } from "@t3tools/client-runtime/state/runtime";
import type * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import type {
  EnvironmentId,
  IssueListResult,
  IssueState,
  ThreadIssueLink,
} from "@t3tools/contracts";

import {
  ME_INVOLVEMENT_LEGS,
  expandIssueListTargets,
  mergeMeIssueListResults,
  type MeInvolvementLeg,
  type WebIssueListTarget,
} from "../fork/issueMeInvolvement";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentPresentations } from "./presentation";
import { formatEnvironmentQueryError, useEnvironmentQueryData } from "./query";

export type { IssueListTarget };

export const issueEnvironment = createIssueEnvironmentAtoms(connectionAtomRuntime);

const linkedIssueRef = ({ projectId, tracker, host, scope, key }: ThreadIssueLink) => ({
  projectId,
  tracker,
  host,
  scope,
  key,
});

function useLinkedIssueReadMode(environmentId: EnvironmentId, enabled: boolean) {
  return useAtomValue(environmentPresentations.serverConfigsAtom, (configs) => {
    if (!enabled) return null;
    const capabilities = configs.get(environmentId)?.environment.capabilities;
    if (capabilities?.issues !== true) return null;
    return capabilities.gitLabIssueSummaries === true ? "summary" : "detail";
  });
}

function linkedIssueQuery(
  environmentId: EnvironmentId,
  link: ThreadIssueLink,
  mode: "summary" | "detail",
  mountScope?: string,
) {
  const target = { environmentId, input: linkedIssueRef(link) };
  return mode === "summary" && link.tracker === "gitlab"
    ? issueEnvironment.summary(target, mountScope)
    : issueEnvironment.detail(target, mountScope);
}

export function useLinkedIssueDetail(
  environmentId: EnvironmentId,
  link: ThreadIssueLink | undefined,
  mountScope?: "sidebar" | "thread-details" | "linked-items" | "sidebar-tooltip",
) {
  const mode = useLinkedIssueReadMode(environmentId, link !== undefined);
  return useEnvironmentQueryData(
    link && mode ? linkedIssueQuery(environmentId, link, mode, mountScope) : null,
  );
}

const emptySidebarIssueState = Atom.make<IssueState | null>(null);

export function useSidebarLinkedIssueState(
  environmentId: EnvironmentId,
  links: ReadonlyArray<ThreadIssueLink> | undefined,
) {
  const mode = useLinkedIssueReadMode(environmentId, Boolean(links?.length));
  const aggregate =
    links?.length && mode
      ? Atom.make((get): IssueState | null => {
          const states = links.map(
            (link) =>
              selectEnvironmentQueryData(
                get(linkedIssueQuery(environmentId, link, mode, "sidebar")),
              )?.state,
          );
          const open = states.find((state) => state?.category === "open");
          if (open !== undefined) return open;
          if (states.includes(undefined)) return null;
          return (
            states.find((state) => state?.closeReason && state.closeReason !== "completed") ??
            states[0] ??
            null
          );
        })
      : emptySidebarIssueState;
  return useAtomValue(aggregate);
}

const mergedIssueLists = createMergedIssueListAtoms(issueEnvironment);

const meIssueListFamily = Atom.family((key: string) =>
  Atom.make((get): MergedIssueList => {
    const answers: Array<readonly [EnvironmentId, IssueListResult]> = [];
    let failure: Cause.Cause<unknown> | null = null;
    let isPending = false;
    for (const target of JSON.parse(key) as ReadonlyArray<WebIssueListTarget>) {
      if (target.input.involvement === "me") {
        const legAnswers: Array<readonly [MeInvolvementLeg, IssueListResult]> = [];
        let legFailure: Cause.Cause<unknown> | null = null;
        for (const leg of ME_INVOLVEMENT_LEGS) {
          const result = get(
            issueEnvironment.list({
              environmentId: target.environmentId,
              input: { ...target.input, involvement: leg },
            }),
          );
          isPending ||= result.waiting;
          if (result._tag === "Failure" && legFailure === null) legFailure = result.cause;
          const value = Option.getOrNull(AsyncResult.value(result));
          if (value !== null) legAnswers.push([leg, value]);
        }
        if (legAnswers.length > 0) {
          answers.push([
            target.environmentId,
            mergeMeIssueListResults(legAnswers, target.input.sort),
          ]);
        } else if (legFailure !== null && failure === null) {
          failure = legFailure;
        }
      } else {
        const result = get(issueEnvironment.list(target as IssueListTarget));
        isPending ||= result.waiting;
        if (result._tag === "Failure" && failure === null) failure = result.cause;
        const value = Option.getOrNull(AsyncResult.value(result));
        if (value !== null) answers.push([target.environmentId, value]);
      }
    }
    return { answers, failure, isPending };
  }).pipe(Atom.withLabel(`issues:me-merged-list:${key}`)),
);

const meTargetsOf = new WeakMap<Atom.Atom<MergedIssueList>, ReadonlyArray<IssueListTarget>>();

/** The same listing read across every connected environment, as the pull-request page does. */
export function useIssueList(targets: ReadonlyArray<WebIssueListTarget>): Omit<
  MergedIssueList,
  "failure"
> & {
  readonly error: string | null;
  readonly readAnswers: () => MergedIssueList["answers"];
  readonly refresh: () => void;
  readonly reload: () => void;
  readonly retry: () => void;
} {
  const hasMe = targets.some((target) => target.input.involvement === "me");
  const expanded = hasMe
    ? expandIssueListTargets(targets)
    : (targets as ReadonlyArray<IssueListTarget>);
  const list = hasMe ? meIssueListFamily(JSON.stringify(targets)) : mergedIssueLists.atom(expanded);
  if (hasMe) meTargetsOf.set(list, expanded);
  const { failure, ...view } = useAtomValue(list);
  const m = useMessages();
  return {
    ...view,
    error: failure === null ? null : formatEnvironmentQueryError(failure, m),
    readAnswers: () => appAtomRegistry.get(list).answers,
    refresh: () => mergedIssueLists.refresh(appAtomRegistry, expanded, "manual"),
    reload: () => mergedIssueLists.refresh(appAtomRegistry, expanded, "background"),
    retry: () => mergedIssueLists.retry(appAtomRegistry, expanded),
  };
}

/** After a write made beside the list, such as a state change in the detail panel. */
export function refreshIssueLists(environmentId: EnvironmentId) {
  mergedIssueLists.refreshEnvironment(appAtomRegistry, environmentId);
  for (const node of appAtomRegistry.getNodes().values()) {
    const targets = meTargetsOf.get(node.atom as Atom.Atom<MergedIssueList>);
    if (targets === undefined) continue;
    const own = targets.filter((target) => target.environmentId === environmentId);
    if (own.length > 0) mergedIssueLists.refresh(appAtomRegistry, own, "background");
  }
}

const mergedIssueCandidates = createMergedIssueCandidatesAtoms(issueEnvironment.candidates);

/** The labels and people of every scope a list filter covers; no targets reads nothing. */
export function useIssueFilterCandidates(targets: ReadonlyArray<IssueCandidatesTarget>) {
  const { failure, ...view } = useAtomValue(mergedIssueCandidates.atom(targets));
  const m = useMessages();
  return { ...view, error: failure === null ? null : formatEnvironmentQueryError(failure, m) };
}
