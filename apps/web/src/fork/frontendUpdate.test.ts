import { describe, expect, it } from "vite-plus/test";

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
