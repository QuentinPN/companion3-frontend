import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Result from "effect/Result";

/** Where a row sorts in a merged listing: newest `time` first, then the higher `number`. */
export interface ListPosition {
  readonly time: number;
  readonly number: number;
}

/** An ISO timestamp as a position's `time`, which a cursor writes as plain digits. */
export function isoTime(iso: string): number {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? 0 : Math.max(0, time);
}

/**
 * Where a listing carries on: the last row handed over, and per leg the page to read from next.
 * A leg's page is re-read from where its first undelivered row was, so nothing between pages is
 * skipped; `""` is the first page and `null` means the leg has nothing more.
 */
const FIRST_PAGE = "";

interface ListCursor {
  readonly after: ListPosition | null;
  readonly pages: Readonly<Record<string, string | null>>;
}

/**
 * Written in the alphabet pull request list cursors allow (`[\w.:~+-]`, which the service checks)
 * as `<time>.<number>` or `_`, then `~<leg>:<page>` per leg: `-` for ended, `0` for the first
 * page, else `p` and the leg's own page token in base64url.
 */
export function encodeCursor(cursor: ListCursor): string {
  const after = cursor.after === null ? "_" : `${cursor.after.time}.${cursor.after.number}`;
  const pages = Object.entries(cursor.pages).map(
    ([leg, page]) =>
      `~${leg}:${page === null ? "-" : page === FIRST_PAGE ? "0" : `p${Base64Url.encode(page)}`}`,
  );
  return `${after}${pages.join("")}`;
}

export function decodeCursor(raw: string, legs?: ReadonlyArray<string>): ListCursor | null {
  const [head, ...entries] = raw.split("~");
  const position = /^(\d+)\.(\d+)$/u.exec(head ?? "");
  if (head !== "_" && position === null) return null;
  const pages: Record<string, string | null> = {};
  for (const entry of entries) {
    const match = /^([a-z]+):(-|0|p[\w-]*)$/u.exec(entry);
    if (match === null) return null;
    const leg = match[1]!;
    if (Object.hasOwn(pages, leg)) return null;
    const value = match[2]!;
    if (value === "-") pages[leg] = null;
    else if (value === "0") pages[leg] = FIRST_PAGE;
    else {
      const decoded = Base64Url.decodeString(value.slice(1));
      if (Result.isFailure(decoded)) return null;
      pages[leg] = decoded.success;
    }
  }
  if (
    legs !== undefined &&
    (Object.keys(pages).length !== legs.length || legs.some((leg) => !Object.hasOwn(pages, leg)))
  ) {
    return null;
  }
  return {
    after: position === null ? null : { time: Number(position[1]), number: Number(position[2]) },
    pages,
  };
}

const newer = (a: ListPosition, b: ListPosition) =>
  a.time > b.time || (a.time === b.time && a.number > b.number);

/**
 * Reads several listings (`legs`, named `[a-z]+`), each already newest first by `position`, and
 * merges them. A row is handed over only once every leg that has more pages has been read past
 * it, so a later page can never hold a row that belonged earlier. A row several legs list is
 * handed over once. The cursor survives rows above it leaving a leg.
 */
export const readMerged = Effect.fn("MergedListing.readMerged")(function* <A, E>(input: {
  readonly legs: ReadonlyArray<string>;
  readonly cursor: string | undefined;
  readonly limit: number;
  readonly maxPages: number;
  readonly readPage: (
    leg: string,
    page: string | null,
  ) => Effect.Effect<{ readonly items: ReadonlyArray<A>; readonly next: string | null }, E>;
  /** Comes after `readPage`, which is what fixes the row type. */
  readonly position: (row: NoInfer<A>) => ListPosition;
  /** Rows a host-side filter could not exclude. Dropped rows still move the cursor. */
  readonly keep?: (row: NoInfer<A>, leg: string) => boolean;
}) {
  const resumed: ListCursor | null =
    input.cursor === undefined ? null : decodeCursor(input.cursor, input.legs);
  const after = resumed?.after ?? null;
  const at = (row: A) => input.position(row);
  const isNew = (row: A) => after === null || newer(after, at(row));
  const reads = yield* Effect.forEach(
    input.legs.filter((leg) => resumed === null || resumed.pages[leg] !== null),
    Effect.fnUntraced(function* (leg) {
      let page: string = resumed?.pages[leg] ?? FIRST_PAGE;
      const rows: Array<{ readonly row: A; readonly page: string }> = [];
      let oldest: A | undefined;
      let pages = 0;
      let next: string | null = null;
      do {
        const read: { readonly items: ReadonlyArray<A>; readonly next: string | null } =
          yield* input.readPage(leg, page === FIRST_PAGE ? null : page);
        pages += 1;
        for (const row of read.items) if (isNew(row)) rows.push({ row, page });
        oldest = read.items.at(-1) ?? oldest;
        next = read.items.length === 0 ? null : read.next;
        if (next !== null) page = next;
      } while (next !== null && rows.length <= input.limit && pages < input.maxPages);
      return { leg, rows, next, oldest };
    }),
    { concurrency: "unbounded" },
  );
  // Rows older than the oldest one read from a leg that has more may yet be beaten by its next
  // page, so they wait for a later call.
  const unfinished = reads.flatMap((read) =>
    read.next !== null && read.oldest !== undefined ? [at(read.oldest)] : [],
  );
  const cutoff = unfinished.reduce<ListPosition | undefined>(
    (latest, oldest) => (latest === undefined || newer(oldest, latest) ? oldest : latest),
    undefined,
  );
  const merged = reads
    .flatMap((read) => read.rows.map((entry) => ({ ...entry, leg: read.leg })))
    .filter((entry) => cutoff === undefined || !newer(cutoff, at(entry.row)))
    .toSorted((a, b) => (newer(at(a.row), at(b.row)) ? -1 : newer(at(b.row), at(a.row)) ? 1 : 0));
  const keep = input.keep ?? (() => true);
  const delivered: Array<A> = [];
  // One row in two legs (or changed between their reads) is handed over once, from a leg that keeps it.
  const seen = new Set<number>();
  let consumed = 0;
  for (const entry of merged) {
    if (delivered.length >= input.limit) break;
    consumed += 1;
    const { number } = at(entry.row);
    if (!seen.has(number) && keep(entry.row, entry.leg)) {
      seen.add(number);
      delivered.push(entry.row);
    }
  }
  const last = consumed === 0 ? undefined : at(merged[consumed - 1]!.row);
  const pages: Record<string, string | null> = {};
  for (const leg of input.legs) {
    if (resumed !== null && resumed.pages[leg] === null) pages[leg] = null;
  }
  for (const read of reads) {
    const pending = read.rows.find(({ row }) => last === undefined || newer(last, at(row)));
    pages[read.leg] = pending !== undefined ? pending.page : read.next;
  }
  const more = Object.values(pages).some((page) => page !== null);
  return {
    items: delivered,
    next: more ? encodeCursor({ after: last ?? after, pages }) : null,
  };
});
