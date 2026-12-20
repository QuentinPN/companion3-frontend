import { describe, expect, it } from "vite-plus/test";

import { extractRebuildErrorTail, parseRebuildOutput } from "./frontendRebuild";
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
});
