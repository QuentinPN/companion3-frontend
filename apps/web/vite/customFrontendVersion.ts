// oxlint-disable-next-line effecttsgo/node-builtin-import -- Build configs resolve the tag before an Effect runtime exists.
import * as NodeChildProcess from "node:child_process";

import { resolveTaggedSourceVersion } from "../../../scripts/lib/tagged-source-version";

/**
 * Custom frontend branches sit ahead of the upstream release tag, where package.json still
 * carries the previous version. Fall back to the newest merged stable vX.Y.Z tag.
 */
export function resolveCustomFrontendVersion(repoRoot: string, manifestVersion: string): string {
  const exact = resolveTaggedSourceVersion(repoRoot, manifestVersion);
  if (exact !== manifestVersion) return exact;
  try {
    const merged = NodeChildProcess.execFileSync(
      "git",
      ["tag", "--merged", "HEAD", "--sort=-v:refname"],
      { cwd: repoRoot, encoding: "utf8", stdio: "pipe" },
    );
    const latestStable = merged
      .split(/\r?\n/)
      .map((tag) => tag.trim())
      .find((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
    if (latestStable) return latestStable.slice(1);
  } catch {
    // No Git or missing tags: keep manifestVersion.
  }
  return manifestVersion;
}
