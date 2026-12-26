import type { ProjectIconOverride } from "@t3tools/contracts/project";
import { T, useGT } from "gt-react";
import { useState } from "react";

import {
  initialProjectIconDraft,
  type ProjectIconDraft,
  ProjectIconPicker,
  projectIconFromDraft,
} from "~/components/settings/ProjectIconPickerDialog";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "~/projectIconColors";
import { deriveProjectIdentity } from "~/projectIdentity";
import { textDirection } from "~/textDirection";
import { effectiveProfileColor, ProfileIconGlyph } from "./ProfileIcon";
import type { SidebarProfile } from "./sidebarProfilesStore";

function iconLabel(name: string): string {
  return name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function ProfileIconPickerDialog({
  profile,
  open,
  onOpenChange,
  onSelect,
  onReset,
}: {
  readonly profile: SidebarProfile;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelect: (icon: ProjectIconOverride) => void;
  readonly onReset: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="w-full sm:w-[32rem]">
        <ProfileIconPickerBody
          profile={profile}
          onClose={() => onOpenChange(false)}
          onSelect={onSelect}
          onReset={onReset}
        />
      </DialogPopup>
    </Dialog>
  );
}

function ProfileIconPickerBody({
  profile,
  onClose,
  onSelect,
  onReset,
}: {
  readonly profile: SidebarProfile;
  readonly onClose: () => void;
  readonly onSelect: (icon: ProjectIconOverride) => void;
  readonly onReset: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<ProjectIconDraft>(() => {
    const base = initialProjectIconDraft(profile.icon, profile.name);
    return {
      ...base,
      color: effectiveProfileColor(profile),
    };
  });
  const icon = projectIconFromDraft(draft);
  const shown = icon ?? {
    kind: "monogram",
    text: deriveProjectIdentity(profile.name).monogram,
    color: draft.color,
  };
  const previewProfile = {
    name: profile.name,
    color: shown.kind === "emoji" ? profile.color : shown.color,
    icon: shown,
  };
  const previewColor = effectiveProfileColor(previewProfile);
  const save = () => {
    if (!icon) return;
    onSelect(icon);
    onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Choose profile icon</T>
        </DialogTitle>
        <DialogDescription>
          <T>Choose an icon, emoji, or monogram.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <ProjectIconPicker
          draft={draft}
          savedIcon={profile.icon?.kind === "lucide" ? profile.icon.name : null}
          onDraftChange={setDraft}
          onEnter={save}
          preview={
            <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-3">
              <span
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded-full",
                  projectIconColorClassName(previewColor),
                )}
                style={{ backgroundColor: "color-mix(in srgb, currentColor 16%, transparent)" }}
              >
                <ProfileIconGlyph profile={previewProfile} size="lg" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium" dir={textDirection(profile.name)}>
                  {profile.name}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {shown.kind === "lucide"
                    ? iconLabel(shown.name)
                    : shown.kind === "emoji"
                      ? gt`Emoji`
                      : gt`Monogram`}
                </div>
              </div>
              {profile.icon !== undefined ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost-destructive"
                  onClick={() => {
                    onReset();
                    onClose();
                  }}
                >
                  <T>Remove icon</T>
                </Button>
              ) : null}
            </div>
          }
        />
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button onClick={save} disabled={!icon}>
          <T>Save icon</T>
        </Button>
      </DialogFooter>
    </>
  );
}
