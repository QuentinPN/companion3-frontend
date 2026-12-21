import { CheckIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { type RailFolder, useRailFoldersStore } from "./railFoldersStore";

export function RailFolderSettingsDialog(props: {
  readonly folder: RailFolder | null;
  readonly onClose: () => void;
}) {
  // Keeps the last folder while the popup animates closed, so it does not empty out.
  const [shown, setShown] = useState(props.folder);
  if (props.folder !== null && props.folder !== shown) setShown(props.folder);
  return (
    <Dialog open={props.folder !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPopup className="w-full sm:w-[28rem]">
        {shown ? (
          <RailFolderSettingsBody key={shown.id} folder={shown} onClose={props.onClose} />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function RailFolderSettingsBody(props: {
  readonly folder: RailFolder;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const updateFolder = useRailFoldersStore((store) => store.updateFolder);
  const color =
    useRailFoldersStore(
      (store) => store.folders.find((folder) => folder.id === props.folder.id)?.color,
    ) ?? props.folder.color;
  // Saved as typed, so closing with Escape or the backdrop keeps the name too.
  const [name, setName] = useState(props.folder.name);

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Folder settings</T>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">
              <T>Folder name</T>
            </span>
            <Input
              value={name}
              autoFocus
              placeholder={gt`Folder`}
              onChange={(event) => {
                setName(event.currentTarget.value);
                updateFolder(props.folder.id, { name: event.currentTarget.value });
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") props.onClose();
              }}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">
              <T>Folder color</T>
            </span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={gt`Folder color`}>
              {PROJECT_ICON_COLORS.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  role="radio"
                  aria-checked={color === entry.value}
                  aria-label={messages(entry.label)}
                  onClick={() => updateFolder(props.folder.id, { color: entry.value })}
                  className={cn(
                    "grid size-7 place-items-center rounded-md text-white outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    entry.swatchClassName,
                  )}
                >
                  {color === entry.value ? (
                    <CheckIcon className="size-4" strokeWidth={3} aria-hidden />
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button onClick={props.onClose}>
          <T>Done</T>
        </Button>
      </DialogFooter>
    </>
  );
}
