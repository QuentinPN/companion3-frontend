import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { decodeCursor, encodeCursor, readMerged } from "./mergedListing.ts";

type Row = { readonly createdAt: number; readonly number: number };
const row = (createdAt: number, number = createdAt): Row => ({ createdAt, number });
const position = (item: Row) => ({ time: item.createdAt, number: item.number });

/** Pages by leg, each keyed by the cursor that reads it ("" for the first). */
function source(
  pages: Readonly<Record<string, Readonly<Record<string, readonly [Row[], string | null]>>>>,
) {
  const reads: Array<string> = [];
  return {
    reads,
    readPage: (leg: string, page: string | null) => {
      reads.push(`${leg}:${page ?? ""}`);
      const [items, next] = pages[leg]![page ?? ""]!;
      return Effect.succeed({ items, next });
    },
  };
}

describe("readMerged", () => {
  it.effect("holds back a row until every leg with more pages is read past it", () => {
    const { readPage, reads } = source({
      open: { "": [[row(100)], "o2"], o2: [[row(90)], null] },
      closed: { "": [[row(40)], null] },
    });
    return Effect.gen(function* () {
      const list = (cursor: string | undefined) =>
        readMerged({
          legs: ["open", "closed"],
          cursor,
          limit: 10,
          maxPages: 1,
          readPage,
          position,
        });
      const first = yield* list(undefined);
      assert.deepStrictEqual(
        first.items.map((item) => item.createdAt),
        [100],
      );
      const second = yield* list(first.next!);
      assert.deepStrictEqual(
        second.items.map((item) => item.createdAt),
        [90, 40],
      );
      assert.isNull(second.next);
      assert.deepStrictEqual(reads, ["open:", "closed:", "open:o2", "closed:"]);
    });
  });

  it.effect("hands a row two legs list over once, from a leg that keeps it", () => {
    const { readPage } = source({
      assigned: { "": [[row(100, 7), row(80, 3)], null] },
      authored: { "": [[row(100, 7), row(90, 5)], null] },
    });
    return Effect.gen(function* () {
      const listing = yield* readMerged({
        legs: ["assigned", "authored"],
        cursor: undefined,
        limit: 10,
        maxPages: 1,
        readPage,
        position,
        keep: (item, leg) => leg === "authored" || item.number !== 7,
      });
      assert.deepStrictEqual(
        listing.items.map((item) => item.number),
        [7, 5, 3],
      );
      assert.isNull(listing.next);
    });
  });

  it.effect("does not emit a phantom next cursor when the limit-th row is duplicated", () => {
    const { readPage } = source({
      assigned: { "": [[row(100, 7)], null] },
      authored: { "": [[row(100, 7)], null] },
    });
    return Effect.gen(function* () {
      const listing = yield* readMerged({
        legs: ["assigned", "authored"],
        cursor: undefined,
        limit: 1,
        maxPages: 1,
        readPage,
        position,
      });
      assert.deepStrictEqual(
        listing.items.map((item) => item.number),
        [7],
      );
      assert.isNull(listing.next);
    });
  });

  it("rejects cursors with unknown or missing legs when legs are specified", () => {
    assert.isNull(decodeCursor("_", ["assigned", "authored"]));
    assert.isNull(decodeCursor("_~assigned:0~foo:0", ["assigned", "authored"]));
    assert.isNull(decodeCursor("_~assigned:0", ["assigned", "authored"]));
    assert.isNotNull(decodeCursor("_~assigned:0~authored:-", ["assigned", "authored"]));
  });

  it("writes cursors the pull request service accepts, and reads them back", () => {
    // `resumeAfter`'s alphabet in apps/server PullRequestService's LIST_CURSOR_PATTERN.
    const allowed = /^[\w.:~+-]{1,128}$/u;
    for (const cursor of [
      { after: { time: 1795239489187, number: 2221 }, pages: { open: "2047", closed: null } },
      { after: null, pages: { open: "", closed: "a/b=c?" } },
    ]) {
      const written = encodeCursor(cursor);
      assert.match(written, allowed);
      assert.deepStrictEqual(decodeCursor(written), cursor);
    }
  });
});
