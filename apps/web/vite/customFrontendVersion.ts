// oxlint-disable-next-line effecttsgo/node-builtin-import -- Build configs run before an Effect runtime exists.
import * as NodeChildProcess from "node:child_process";

import { compareSemverVersions } from "@t3tools/shared/semver";

/** The T3 Code release this branch is rebased on. Update it with every rebase. */
const BASE_VERSION = "0.1.18";

function newestMergedRelease(repoRoot: string): string | undefined {
  try {
    return NodeChildProcess.execFileSync("git", ["tag", "--merged", "HEAD", "--sort=-v:refname"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: "pipe",
    })
      .split(/\r?\n/)
      .find((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
      ?.slice(1);
  } catch {
    return undefined;
  }
}

/**
 * Release tags stay out of the fork's remote, so other checkouts cannot read the version from Git.
 * The checkout that does the rebase has them, and its build fails if BASE_VERSION was forgotten.
 */
export function resolveCustomFrontendVersion(repoRoot: string): string {
  const release = newestMergedRelease(repoRoot);
  if (release !== undefined && compareSemverVersions(release, BASE_VERSION) > 0) {
    throw new Error(
      `This branch is based on T3 Code ${release}. Set BASE_VERSION to "${release}" in apps/web/vite/customFrontendVersion.ts.`,
    );
  }
  return BASE_VERSION;
}
