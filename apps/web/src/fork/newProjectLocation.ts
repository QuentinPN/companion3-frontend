import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

const NEW_PROJECT_LOCATIONS_STORAGE_KEY = "t3code:fork:new-project-locations:v1";

const ICON_BACKGROUNDS = [
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#16a34a",
  "#059669",
  "#0d9488",
  "#0891b2",
  "#0284c7",
  "#2563eb",
  "#4f46e5",
  "#7c3aed",
  "#9333ea",
  "#c026d3",
  "#db2777",
  "#e11d48",
] as const;

export function normalizeLocationPath(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  if (trimmed === "/" || trimmed === "\\" || /^[A-Za-z]:[\\/]?$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed.replace(/[\\/]+$/, "");
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readSavedNewProjectLocations(
  storage: Pick<Storage, "getItem"> | null = getStorage(),
): Readonly<Record<string, string>> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(NEW_PROJECT_LOCATIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        const normalized = normalizeLocationPath(value);
        if (normalized.length > 0) {
          result[key] = normalized;
        }
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveNewProjectLocation(
  environmentId: EnvironmentId,
  location: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null = getStorage(),
): Readonly<Record<string, string>> {
  const current = { ...readSavedNewProjectLocations(storage) };
  const normalized = normalizeLocationPath(location);
  if (normalized.length > 0) {
    current[environmentId] = normalized;
  } else {
    delete current[environmentId];
  }
  if (storage) {
    try {
      storage.setItem(NEW_PROJECT_LOCATIONS_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }
  return current;
}

export function resolveNewProjectLocation(input: {
  readonly savedLocation: string | null | undefined;
  readonly addProjectBaseDirectory: string | null | undefined;
  readonly serverNewProjectsRoot: string | null | undefined;
}): string | null {
  const candidates = [
    input.savedLocation,
    input.addProjectBaseDirectory,
    input.serverNewProjectsRoot,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const normalized = normalizeLocationPath(candidate);
      if (normalized.length > 0) return normalized;
    }
  }
  return null;
}

export function isDefaultServerNewProjectsRoot(
  location: string | null | undefined,
  serverNewProjectsRoot: string | null | undefined,
): boolean {
  if (!location || !serverNewProjectsRoot) return false;
  const normalizedLocation = normalizeLocationPath(location).replaceAll("\\", "/");
  const normalizedServerRoot = normalizeLocationPath(serverNewProjectsRoot).replaceAll("\\", "/");
  return normalizedLocation === normalizedServerRoot;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildNamedProjectIconSvg(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials =
    words
      .slice(0, 2)
      .map((word) => Array.from(word)[0] ?? "")
      .join("")
      .toUpperCase() ||
    Array.from(name.trim())[0] ||
    "?";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const background = ICON_BACKGROUNDS[hash % ICON_BACKGROUNDS.length];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `  <rect width="64" height="64" rx="14" fill="${background}"/>`,
    `  <text x="32" y="32" dy="0.35em" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="${initials.length > 1 ? 26 : 32}" font-weight="600" fill="#ffffff">${escapeXml(initials)}</text>`,
    `</svg>`,
    "",
  ].join("\n");
}

export function buildNamedProjectReadme(name: string): string {
  return [
    `<img src="assets/icon.svg" width="64" height="64" alt="">`,
    "",
    `# ${name}`,
    "",
    "Created in [T3 Code](https://t3.codes).",
    "",
  ].join("\n");
}
