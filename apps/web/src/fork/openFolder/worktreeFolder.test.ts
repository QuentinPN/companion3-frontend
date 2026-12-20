import { describe, expect, it } from "vite-plus/test";

import { worktreeFolder } from "./worktreeFolder";

describe("worktreeFolder", () => {
  it.each([
    ["C:\\Projets\\app", "c:/projets/app/"],
    ["/home/me/app", "/home/me/app/"],
  ])("treats %s and %s as the same folder", (root, thread) => {
    expect(worktreeFolder(root, thread)).toBeNull();
  });

  it("returns a folder other than the project's root", () => {
    expect(worktreeFolder("/home/me/app", "/home/me/.t3/worktrees/app/feature")).toBe(
      "/home/me/.t3/worktrees/app/feature",
    );
  });

  it("returns null without a thread folder", () => {
    expect(worktreeFolder("/home/me/app", null)).toBeNull();
  });
});
