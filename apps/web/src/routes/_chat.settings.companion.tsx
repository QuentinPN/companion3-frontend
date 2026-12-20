import { createFileRoute } from "@tanstack/react-router";
import { CompanionSettingsPanel } from "../fork/companion/CompanionSettingsPanel";

export const Route = createFileRoute("/_chat/settings/companion")({
  component: CompanionSettingsPanel,
});
