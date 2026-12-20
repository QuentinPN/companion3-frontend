import { CircleArrowUpIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState } from "react";

import { Alert, AlertAction, AlertDescription } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { useForkExtensionEnabled } from "./extensions";
import {
  useFrontendUpdateProject,
  useNewerServerVersion,
  useStartFrontendUpdate,
} from "./frontendUpdate";

export function FrontendUpdatePill() {
  const gt = useGT();
  const enabled = useForkExtensionEnabled("frontend-updates");
  const newerVersion = useNewerServerVersion();
  const hasProject = useFrontendUpdateProject() !== undefined;
  const startFrontendUpdate = useStartFrontendUpdate();
  const [starting, setStarting] = useState(false);

  if (!enabled || newerVersion === null) return null;

  return (
    <Alert variant="sidebar">
      <CircleArrowUpIcon />
      <AlertDescription>
        {hasProject
          ? gt`T3 Code v${{ version: newerVersion }} is running. Update this custom frontend.`
          : gt`T3 Code v${{ version: newerVersion }} is running. Choose a project to update this custom frontend.`}
      </AlertDescription>
      <AlertAction>
        <Button
          size="xs"
          variant="outline"
          disabled={starting}
          onClick={() => {
            setStarting(true);
            void startFrontendUpdate(newerVersion).finally(() => setStarting(false));
          }}
        >
          {gt`Update frontend`}
        </Button>
      </AlertAction>
    </Alert>
  );
}
