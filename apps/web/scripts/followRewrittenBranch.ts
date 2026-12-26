// oxlint-disable effecttsgo/node-builtin-import -- plain Node helper that runs before dependencies are installed.
import * as NodeChildProcess from "node:child_process";

export interface FollowResult {
  readonly outcome: "RESET" | "NOT_REWRITTEN" | "LOCAL_COMMITS" | "LOCAL_CHANGES";
  readonly detail: string;
}

/**
 * Moves the checkout onto its upstream after a force-push. Run it once the upstream is fetched and
 * a fast-forward has failed. Nothing that exists only in this checkout is discarded.
 */
export function followRewrittenBranch(cwd: string): FollowResult {
  const git = (...args: ReadonlyArray<string>) => {
    const result = NodeChildProcess.spawnSync("git", args, { cwd, encoding: "utf8" });
    return {
      ok: result.status === 0,
      stdout: (result.stdout ?? "").trim(),
      stderr: (result.stderr ?? result.error?.message ?? "").trim(),
    };
  };

  const head = git("rev-parse", "HEAD");
  const upstream = git("rev-parse", "--symbolic-full-name", "@{upstream}");
  if (!head.ok || !upstream.ok || git("merge-base", "--is-ancestor", "HEAD", "@{upstream}").ok) {
    return { outcome: "NOT_REWRITTEN", detail: "" };
  }

  // The fork point comes from the upstream's reflog. When it is HEAD itself, the remote branch
  // held every commit of this checkout before the rewrite.
  const forkPoint = git("merge-base", "--fork-point", upstream.stdout, "HEAD");
  if (!forkPoint.ok || forkPoint.stdout !== head.stdout) {
    const base = forkPoint.ok ? forkPoint.stdout : upstream.stdout;
    return {
      outcome: "LOCAL_COMMITS",
      detail: git("log", "--oneline", "--max-count=5", `${base}..HEAD`).stdout,
    };
  }

  // Unlike --hard, --keep refuses to overwrite uncommitted edits and untracked files.
  const reset = git("reset", "--keep", upstream.stdout);
  return reset.ok
    ? { outcome: "RESET", detail: "" }
    : { outcome: "LOCAL_CHANGES", detail: reset.stderr };
}
