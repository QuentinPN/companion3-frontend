import {
  pullRequestProjectQueries,
  type AssignableProject,
} from "@t3tools/client-runtime/pull-request-list-merge";
import { PULL_REQUEST_LIST_PROJECT_LIMIT } from "@t3tools/contracts/pullRequest";

/**
 * `pullRequestProjectQueries` for a partial project list. Upstream leaves the projects out when an
 * environment reads all it was given, which would widen a profile's list to the whole server.
 */
export function namedPullRequestProjectQueries(
  projects: ReadonlyArray<AssignableProject>,
  ...rest: Parameters<typeof pullRequestProjectQueries> extends [unknown, ...infer Rest]
    ? Rest
    : never
): ReturnType<typeof pullRequestProjectQueries> {
  return pullRequestProjectQueries(projects, ...rest).flatMap((query) => {
    if (query.projectIds !== undefined) return [query];
    const projectIds = projects
      .filter((project) => project.environmentId === query.environmentId)
      .map((project) => project.id);
    return Array.from(
      { length: Math.ceil(projectIds.length / PULL_REQUEST_LIST_PROJECT_LIMIT) },
      (_, index) => ({
        environmentId: query.environmentId,
        projectIds: projectIds.slice(
          index * PULL_REQUEST_LIST_PROJECT_LIMIT,
          (index + 1) * PULL_REQUEST_LIST_PROJECT_LIMIT,
        ),
      }),
    );
  });
}
