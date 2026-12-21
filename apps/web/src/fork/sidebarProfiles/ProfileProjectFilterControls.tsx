import { T, useGT, Var } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Toggle } from "~/components/ui/toggle";
import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "~/projectIconColors";
import { effectiveProfileColor, ProfileIconGlyph } from "./ProfileIcon";
import { type ProfileProjectFilter, setProfileFilterShowingAll } from "./profileProjectFilter";

/** Shows which profile narrows a list page, and lets the page show every project for now. */
export function ProfileProjectFilterToggle({ filter }: { filter: ProfileProjectFilter | null }) {
  const gt = useGT();
  if (filter === null) return null;
  const { profile } = filter;
  const label = filter.showingAll
    ? gt`Showing all projects. Click to show only ${{ profile: profile.name }}.`
    : gt`Showing only ${{ profile: profile.name }}. Click to show all projects.`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Toggle
          variant="outline"
          aria-label={gt`Only show projects in ${{ profile: profile.name }}`}
          pressed={!filter.showingAll}
          onPressedChange={(pressed) => setProfileFilterShowingAll(profile.id, !pressed)}
        />
      }
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center",
          projectIconColorClassName(effectiveProfileColor(profile)),
        )}
      >
        <ProfileIconGlyph profile={profile} size="xs" />
      </span>
      <span className="max-w-28 truncate">{profile.name}</span>
    </SharedTooltipTrigger>
  );
}

/** A list page narrowed to a profile that has no projects there. */
export function ProfileProjectsEmptyState({
  filter,
  media,
}: {
  filter: ProfileProjectFilter;
  media: ReactNode;
}) {
  return (
    <Empty>
      {media}
      <EmptyHeader>
        <EmptyTitle>
          <T>
            No projects in <Var>{filter.profile.name}</Var>
          </T>
        </EmptyTitle>
        <EmptyDescription>
          <T>Add projects to this profile from the sidebar, or show every project.</T>
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="outline"
          onClick={() => setProfileFilterShowingAll(filter.profile.id, true)}
        >
          <T>Show all projects</T>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
