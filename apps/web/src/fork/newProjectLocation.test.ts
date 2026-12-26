import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  buildNamedProjectIconSvg,
  buildNamedProjectReadme,
  isDefaultServerNewProjectsRoot,
  normalizeLocationPath,
  readSavedNewProjectLocations,
  resolveNewProjectLocation,
  saveNewProjectLocation,
} from "./newProjectLocation";

function createMemoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe("newProjectLocation", () => {
  it("normalizes trailing slashes while preserving root paths", () => {
    expect(normalizeLocationPath("/home/ushy/Projets/")).toBe("/home/ushy/Projets");
    expect(normalizeLocationPath("  ~/Projets///  ")).toBe("~/Projets");
    expect(normalizeLocationPath("/")).toBe("/");
    expect(normalizeLocationPath("C:\\")).toBe("C:\\");
    expect(normalizeLocationPath("   ")).toBe("");
  });

  it("resolves saved location first, then addProjectBaseDirectory, then serverNewProjectsRoot", () => {
    expect(
      resolveNewProjectLocation({
        savedLocation: "/home/ushy/Projets/",
        addProjectBaseDirectory: "/home/ushy/Dev",
        serverNewProjectsRoot: "/home/ushy/.t3/projects",
      }),
    ).toBe("/home/ushy/Projets");

    expect(
      resolveNewProjectLocation({
        savedLocation: null,
        addProjectBaseDirectory: "/home/ushy/Projets/",
        serverNewProjectsRoot: "/home/ushy/.t3/projects",
      }),
    ).toBe("/home/ushy/Projets");

    expect(
      resolveNewProjectLocation({
        savedLocation: null,
        addProjectBaseDirectory: "",
        serverNewProjectsRoot: "/home/ushy/.t3/projects",
      }),
    ).toBe("/home/ushy/.t3/projects");
  });

  it("persists and reads per-environment locations", () => {
    const storage = createMemoryStorage();
    const envA = EnvironmentId.make("env-homeserver");
    const envB = EnvironmentId.make("env-pc");

    saveNewProjectLocation(envA, "/home/ushy/Projets/", storage);
    saveNewProjectLocation(envB, "/Users/ushy/Code", storage);

    expect(readSavedNewProjectLocations(storage)).toEqual({
      "env-homeserver": "/home/ushy/Projets",
      "env-pc": "/Users/ushy/Code",
    });
  });

  it("detects when the selected location matches the server default root", () => {
    expect(
      isDefaultServerNewProjectsRoot("/home/ushy/.t3/projects/", "/home/ushy/.t3/projects"),
    ).toBe(true);
    expect(isDefaultServerNewProjectsRoot("/home/ushy/Projets", "/home/ushy/.t3/projects")).toBe(
      false,
    );
  });

  it("generates README and SVG icon matching T3 Code scaffolding", () => {
    expect(buildNamedProjectReadme("My App")).toContain("# My App");
    expect(buildNamedProjectIconSvg("My App")).toContain(">MA</text>");
  });
});
