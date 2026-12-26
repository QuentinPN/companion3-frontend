import type { ProjectIconColor } from "@t3tools/contracts/project";

import { ProjectIconGlyph } from "~/components/ProjectFavicon";
import { cn } from "~/lib/utils";
import type { SidebarProfile } from "./sidebarProfilesStore";

const profileInitialSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function profileInitial(name: string) {
  const first = profileInitialSegmenter.segment(name.trim()).containing(0);
  return first ? first.segment.toLocaleUpperCase() : "?";
}

export function effectiveProfileColor(
  profile: Pick<SidebarProfile, "color" | "icon">,
): ProjectIconColor {
  return profile.icon && profile.icon.kind !== "emoji" ? profile.icon.color : profile.color;
}

const LUCIDE_SIZE_CLASSES = {
  xs: "size-3",
  sm: "size-3.5",
  lg: "size-5",
} as const;

const EMOJI_SIZE_CLASSES = {
  xs: "size-3.5",
  sm: "size-4",
  lg: "size-6",
} as const;

export function ProfileIconGlyph({
  profile,
  size = "sm",
}: {
  readonly profile: Pick<SidebarProfile, "name" | "icon">;
  readonly size?: "xs" | "sm" | "lg";
}) {
  const { icon } = profile;
  if (icon?.kind === "lucide") {
    return <ProjectIconGlyph icon={icon} className={LUCIDE_SIZE_CLASSES[size]} />;
  }
  if (icon?.kind === "emoji") {
    return <ProjectIconGlyph icon={icon} className={EMOJI_SIZE_CLASSES[size]} />;
  }
  const text = icon?.kind === "monogram" ? icon.text : profileInitial(profile.name);
  const graphemeCount = Array.from(profileInitialSegmenter.segment(text)).length;
  const textClassName =
    size === "lg"
      ? graphemeCount > 1
        ? "text-sm tracking-tight"
        : "text-base"
      : size === "xs"
        ? graphemeCount > 1
          ? "text-4xs tracking-tight"
          : "text-3xs"
        : graphemeCount > 1
          ? "text-3xs tracking-tight"
          : "text-2xs";
  return <span className={cn("leading-none font-semibold", textClassName)}>{text}</span>;
}
