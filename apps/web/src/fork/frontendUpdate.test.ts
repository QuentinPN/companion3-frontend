// oxlint-disable effecttsgo/node-builtin-import -- rewrites history in real Git repositories on disk.
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { followRewrittenBranch } from "../../scripts/followRewrittenBranch";
import {
  extractRebuildErrorTail,
  parseRebuildOutput,
  resolveRebuildProject,
  type RebuildProjectCandidate,
} from "./frontendRebuild";
import { buildCustomFrontendUpdatePrompt, resolveNewerServerVersion } from "./frontendUpdate";

describe("frontendUpdate", () => {
  it("detects when the connected server is newer than the custom frontend build", () => {
    expect(resolveNewerServerVersion("0.1.18", "0.1.17")).toBe("0.1.18");
    expect(resolveNewerServerVersion("v0.2.0", "0.1.17")).toBe("0.2.0");
    expect(resolveNewerServerVersion("0.1.17", "0.1.17")).toBeNull();
    expect(resolveNewerServerVersion("0.1.16", "0.1.17")).toBeNull();
    expect(resolveNewerServerVersion(null, "0.1.17")).toBeNull();
  });

  it("compares nightly releases when both versions are nightly builds", () => {
    expect(
      resolveNewerServerVersion("0.1.18-nightly.20261221.1", "0.1.18-nightly.20261220.1"),
    ).toBe("0.1.18-nightly.20261221.1");
    expect(
      resolveNewerServerVersion("0.1.18-nightly.20261220.1", "0.1.18-nightly.20261221.1"),
    ).toBeNull();
  });

  it("builds a rebase and verification prompt covering apps/web and companion3", () => {
    const prompt = buildCustomFrontendUpdatePrompt("0.1.18");
    expect(prompt).toContain("v0.1.18");
    expect(prompt).toContain("git rebase v0.1.18");
    expect(prompt).toContain("apps/web");
    expect(prompt).toContain("companion3");
  });
});

describe("frontendRebuild output helpers", () => {
  it("parses phase and exit markers while stripping ANSI escapes", () => {
    expect(
      parseRebuildOutput("vp node apps/web/scripts/rebuild-custom-frontend.mjs\r\nexit\r\n"),
    ).toEqual({ phase: null, exitCode: null });

    expect(
      parseRebuildOutput(
        "\x1b[32m__T3_CUSTOM_FRONTEND_REBUILD__:INSTALLING\x1b[0m\r\n" +
          "\x1b]0;Title\x07__T3_CUSTOM_FRONTEND_REBUILD__:BUILDING\r\n" +
          "__T3_CUSTOM_FRONTEND_REBUILD__:EXIT:0\r\n",
      ),
    ).toEqual({ phase: "building", exitCode: 0 });
  });

  it("extracts a clean error tail without echo or marker lines", () => {
    const raw = [
      "vp node apps/web/scripts/rebuild-custom-frontend.mjs",
      "exit",
      "__T3_CUSTOM_FRONTEND_REBUILD__:BUILDING",
      "\x1b[31merror during build:\x1b[0m",
      "line 1",
      "line 2",
      "line 3",
      "line 4",
      "line 5",
      "line 6",
      "__T3_CUSTOM_FRONTEND_REBUILD__:EXIT:1",
    ].join("\r\n");

    expect(extractRebuildErrorTail(raw)).toBe("line 1\nline 2\nline 3\nline 4\nline 5\nline 6");
    expect(
      extractRebuildErrorTail(
        "vp node apps/web/scripts/rebuild-custom-frontend.mjs\r\nexit\r\n__T3_CUSTOM_FRONTEND_REBUILD__:EXIT:1\r\n",
      ),
    ).toBeNull();
  });

  it("handles Windows ConPTY cursor sequences, 2-byte escapes, and shell prompts", () => {
    const conptyRaw =
      "\x1b=\x1b>\x1b(B" +
      "\x1b[4;1H__T3_CUSTOM_FRONTEND_REBUILD__:BUILDING" +
      "\x1b[5;1Herror\x1b[1Cduring\x1b[5;14Hbuild:" +
      "\x1b[6;1H__T3_CUSTOM_FRONTEND_REBUILD__:EXIT:1" +
      "\x1b[7;1HPS D:\\Projets\\companion3-frontend> exit" +
      "\x1b[8;1HPS D:\\Projets\\companion3-frontend>" +
      "\x1b[9;1HD:\\Projets\\companion3-frontend> exit";

    expect(parseRebuildOutput(conptyRaw)).toEqual({ phase: "building", exitCode: 1 });
    expect(extractRebuildErrorTail(conptyRaw)).toBe("error during build:");
  });
});

describe("followRewrittenBranch", () => {
  let root: string;
  let copy: string;

  function git(cwd: string, ...args: ReadonlyArray<string>): string {
    const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
    return NodeChildProcess.execFileSync("git", [...identity, ...args], {
      cwd,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  }

  function commit(cwd: string, file: string, content: string): void {
    NodeFS.writeFileSync(NodePath.join(cwd, file), content);
    git(cwd, "add", file);
    git(cwd, "commit", "-m", `Write ${file}`);
  }

  // `copy` has pulled the branch, which is then rebased onto a commit that adds base.txt.
  beforeEach(() => {
    root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-follow-rewrite-"));
    copy = NodePath.join(root, "copy");
    const remote = NodePath.join(root, "remote");
    git(root, "init", "-b", "main", "remote");
    commit(remote, "notes.txt", "notes");
    git(root, "clone", "remote", "copy");
    commit(remote, "fork.txt", "v1");
    git(copy, "pull", "--ff-only");

    git(remote, "switch", "-c", "upstream", "HEAD~1");
    commit(remote, "base.txt", "base");
    git(remote, "rebase", "upstream", "main");
  });

  afterEach(() => {
    NodeFS.rmSync(root, { recursive: true, force: true });
  });

  it("moves to the rebased branch and keeps unrelated uncommitted edits", () => {
    NodeFS.writeFileSync(NodePath.join(copy, "notes.txt"), "edited");
    git(copy, "fetch");

    expect(followRewrittenBranch(copy).outcome).toBe("RESET");
    expect(git(copy, "rev-parse", "HEAD")).toBe(git(copy, "rev-parse", "origin/main"));
    expect(NodeFS.readFileSync(NodePath.join(copy, "notes.txt"), "utf8")).toBe("edited");
  });

  it("leaves a copy with its own commits alone", () => {
    commit(copy, "local.txt", "mine");
    const head = git(copy, "rev-parse", "HEAD");
    git(copy, "fetch");

    const result = followRewrittenBranch(copy);
    expect(result.outcome).toBe("LOCAL_COMMITS");
    expect(result.detail).toContain("Write local.txt");
    expect(result.detail).not.toContain("Write fork.txt");
    expect(git(copy, "rev-parse", "HEAD")).toBe(head);
  });

  it("leaves a copy alone when an untracked file would be overwritten", () => {
    NodeFS.writeFileSync(NodePath.join(copy, "base.txt"), "mine");
    const head = git(copy, "rev-parse", "HEAD");
    git(copy, "fetch");

    expect(followRewrittenBranch(copy).outcome).toBe("LOCAL_CHANGES");
    expect(git(copy, "rev-parse", "HEAD")).toBe(head);
    expect(NodeFS.readFileSync(NodePath.join(copy, "base.txt"), "utf8")).toBe("mine");
  });
});

describe("resolveRebuildProject", () => {
  const localEnv = EnvironmentId.make("ushy-pc");
  const remoteEnv = EnvironmentId.make("ushy-homeserver");

  const localFork: RebuildProjectCandidate = {
    id: "local-fork",
    environmentId: localEnv,
    title: "Companion3-Frontend",
    workspaceRoot: "D:\\Projets\\companion3-frontend",
    repositoryIdentity: {
      canonicalKey: "github.com/quentinpn/companion3-frontend",
    },
  };
  const archivedLocalT3: RebuildProjectCandidate = {
    id: "archived-t3",
    environmentId: localEnv,
    title: "T3Code",
    workspaceRoot: "D:\\Projets\\T3Code",
    archivedAt: "2026-12-20T13:20:00.874Z",
    repositoryIdentity: {
      canonicalKey: "github.com/pingdotgg/t3code",
      origin: { canonicalKey: "github.com/quentinpn/t3code" },
    },
  };
  const localScratch: RebuildProjectCandidate = {
    id: "local-scratch",
    environmentId: localEnv,
    title: "Companion3-Frontend",
    workspaceRoot: "C:\\Users\\ushy\\.t3\\scratch",
    isScratch: true,
    repositoryIdentity: null,
  };
  const remoteFork: RebuildProjectCandidate = {
    id: "remote-fork",
    environmentId: remoteEnv,
    title: "Companion3-Frontend",
    workspaceRoot: "/home/ushy/Projets/T3Code",
    repositoryIdentity: {
      canonicalKey: "github.com/pingdotgg/t3code",
      origin: { canonicalKey: "github.com/quentinpn/companion3-frontend" },
    },
  };
  const projects = [archivedLocalT3, localScratch, localFork, remoteFork];

  it("keeps the selected project when it is already on the local environment", () => {
    expect(
      resolveRebuildProject({
        projects,
        selectedUpdateProject: localFork,
        configuredRebuild: {},
        localEnvironmentId: localEnv,
      }),
    ).toBe(localFork);
  });

  it("maps a remote update project to the matching active local checkout via origin key", () => {
    expect(
      resolveRebuildProject({
        projects,
        selectedUpdateProject: remoteFork,
        configuredRebuild: {},
        localEnvironmentId: localEnv,
      }),
    ).toBe(localFork);
  });

  it("falls back to case-insensitive title match on the local environment without repo identity", () => {
    const untitledRemote: RebuildProjectCandidate = {
      id: "remote-no-repo",
      environmentId: remoteEnv,
      title: "companion3-frontend",
      workspaceRoot: "/home/ushy/Projets/companion3-frontend",
      repositoryIdentity: null,
    };
    const localNoRepo: RebuildProjectCandidate = {
      id: "local-no-repo",
      environmentId: localEnv,
      title: "Companion3-Frontend",
      workspaceRoot: "D:\\Projets\\companion3-frontend",
      repositoryIdentity: null,
    };
    expect(
      resolveRebuildProject({
        projects: [untitledRemote, localNoRepo],
        selectedUpdateProject: untitledRemote,
        configuredRebuild: {},
        localEnvironmentId: localEnv,
      }),
    ).toBe(localNoRepo);
  });

  it("honors a local configured override and ignores a stale remote override", () => {
    const otherLocal: RebuildProjectCandidate = {
      id: "other-local",
      environmentId: localEnv,
      title: "Fork Alt",
      workspaceRoot: "D:\\Projets\\fork-alt",
      repositoryIdentity: null,
    };
    expect(
      resolveRebuildProject({
        projects: [...projects, otherLocal],
        selectedUpdateProject: remoteFork,
        configuredRebuild: { environmentId: localEnv, projectId: otherLocal.id },
        localEnvironmentId: localEnv,
      }),
    ).toBe(otherLocal);

    expect(
      resolveRebuildProject({
        projects,
        selectedUpdateProject: remoteFork,
        configuredRebuild: { environmentId: remoteEnv, projectId: remoteFork.id },
        localEnvironmentId: localEnv,
      }),
    ).toBe(localFork);
  });

  it("returns undefined instead of falling back to a remote project when no local checkout matches", () => {
    const remoteOnly: RebuildProjectCandidate = {
      id: "remote-only",
      environmentId: remoteEnv,
      title: "Unrelated-Remote",
      workspaceRoot: "/home/ushy/Projets/unrelated",
      repositoryIdentity: { canonicalKey: "github.com/quentinpn/unrelated" },
    };
    expect(
      resolveRebuildProject({
        projects: [localFork, remoteOnly],
        selectedUpdateProject: remoteOnly,
        configuredRebuild: {},
        localEnvironmentId: localEnv,
      }),
    ).toBeUndefined();
  });

  it("keeps the selected remote project when localEnvironmentId is null", () => {
    expect(
      resolveRebuildProject({
        projects,
        selectedUpdateProject: remoteFork,
        configuredRebuild: {},
        localEnvironmentId: null,
      }),
    ).toBe(remoteFork);
  });
});
