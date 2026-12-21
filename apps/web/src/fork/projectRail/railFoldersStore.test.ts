import { describe, expect, it } from "vite-plus/test";

import { combineProjectRailBadges, type ProjectRailBadge } from "./projectRailStatus";
import {
  layoutRailEntries,
  parseRailFolders,
  type RailFolder,
  useRailFoldersStore,
} from "./railFoldersStore";

const folder = (id: string, projectKeys: string[]): RailFolder => ({
  id,
  name: "",
  color: "blue",
  projectKeys,
  expanded: false,
});
const group = (projectKey: string) => ({ projectKey });

function describeLayout(entries: ReturnType<typeof layoutRailEntries<{ projectKey: string }>>) {
  return entries.map((entry) =>
    entry.kind === "project"
      ? entry.group.projectKey
      : `${entry.folder.id}[${entry.groups.map((member) => member.projectKey).join(",")}]`,
  );
}

describe("layoutRailEntries", () => {
  it("anchors a folder at its first visible project and keeps members in rail order", () => {
    const entries = layoutRailEntries(["a", "b", "c", "d"].map(group), [folder("f", ["d", "b"])]);
    expect(describeLayout(entries)).toEqual(["a", "f[b,d]", "c"]);
  });

  it("leaves out a folder whose projects are all hidden", () => {
    expect(describeLayout(layoutRailEntries([group("a")], [folder("f", ["hidden"])]))).toEqual([
      "a",
    ]);
  });
});

describe("useRailFoldersStore", () => {
  it("keeps each project in one folder and drops a folder once it is empty", () => {
    const store = useRailFoldersStore.getState();
    const first = store.createFolder(["a", "b"]);
    const second = useRailFoldersStore.getState().createFolder(["b", "c"]);
    useRailFoldersStore.getState().moveProject("a", second.id);
    const keysById = new Map(
      useRailFoldersStore.getState().folders.map((entry) => [entry.id, entry.projectKeys]),
    );
    expect(keysById.has(first.id)).toBe(false);
    expect(keysById.get(second.id)).toEqual(["b", "c", "a"]);
  });
});

describe("parseRailFolders", () => {
  it("keeps each project in one folder and drops folders left empty", () => {
    const raw = JSON.stringify({
      folders: [
        { id: "f1", name: "Work", color: "red", projectKeys: ["a", "b"], expanded: true },
        { id: "f2", projectKeys: ["b"] },
        { id: "f3", color: "not-a-color", projectKeys: ["c", 4] },
      ],
    });
    expect(parseRailFolders(raw)).toEqual([
      { id: "f1", name: "Work", color: "red", projectKeys: ["a", "b"], expanded: true },
      { id: "f3", name: "", color: "blue", projectKeys: ["c"], expanded: false },
    ]);
    expect(parseRailFolders("not json")).toEqual([]);
  });
});

describe("combineProjectRailBadges", () => {
  it("shows the most urgent member badge with counts summed", () => {
    const badge = (kind: ProjectRailBadge["kind"], counts: Partial<ProjectRailBadge>) => ({
      kind,
      attention: 0,
      failed: 0,
      done: 0,
      woke: 0,
      working: 0,
      ...counts,
    });
    expect(
      combineProjectRailBadges([
        badge("done", { done: 2 }),
        undefined,
        badge("approval", { attention: 1, working: 1 }),
      ]),
    ).toEqual(badge("approval", { attention: 1, done: 2, working: 1 }));
    expect(combineProjectRailBadges([undefined])).toBeNull();
  });
});
