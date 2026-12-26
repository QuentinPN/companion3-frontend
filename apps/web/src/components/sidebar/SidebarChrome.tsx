import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  SettingsIcon,
  GiftIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useGT } from "gt-react";
import { memo } from "react";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { isHomeDraftOpen } from "../../homeDraft";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useWrappedUnopened } from "../../state/wrappedNotice";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { T3Wordmark } from "../T3Wordmark";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { useForkExtensionEnabled } from "../../fork/extensions";
import { FrontendUpdatePill } from "../../fork/FrontendUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant={backdropVariant ? "media-navigation" : "ghost"}
          className="relative top-auto translate-y-0"
          aria-label={gt`Toggle main sidebar`}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
        <div className="flex shrink-0 items-center gap-1">
          <SidebarBrand onBackdrop={backdropVariant !== null} />
          {isElectron ? (
            <div className="hidden items-center md:flex">
              <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
              <HistoryNavigationButton direction="forward" onBackdrop={backdropVariant !== null} />
            </div>
          ) : null}
        </div>
        {pillLabel ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const gt = useGT();
  const router = useRouter();
  return (
    <Link
      aria-label={gt`T3 Code home`}
      className={cn(
        "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset md:flex",
        onBackdrop ? "text-white" : "text-foreground",
      )}
      onClick={(event) => {
        // Modified clicks open another tab or window.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        // Home would replace itself with this same draft, leaving a duplicate Back stop.
        if (isHomeDraftOpen(router)) event.preventDefault();
      }}
      to="/"
    >
      <SidebarBrandMark onBackdrop={onBackdrop} />
    </Link>
  );
}

function SidebarBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1 text-sm font-medium tracking-tight">
      <T3Wordmark aria-label="T3" className="h-[1cap] w-auto shrink-0" />
      <span
        className={cn(
          "truncate [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
          onBackdrop ? "text-white/70" : "text-muted-foreground",
        )}
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Code"}
      </span>
    </span>
  );
}

type SidebarUtilityEntry = "pullRequests" | "issues" | "usage" | "wrapped" | "settings";

function activeUtilityEntry(pathname: string): SidebarUtilityEntry | null {
  if (/^\/pull-requests\/?$/.test(pathname)) return "pullRequests";
  if (/^\/issues\/?$/.test(pathname)) return "issues";
  if (/^\/usage\/?$/.test(pathname)) return "usage";
  if (/^\/wrapped\/?$/.test(pathname)) return "wrapped";
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return "settings";
  return null;
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
  active = false,
  tooltipSide = "top",
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  tooltipSide?: "top" | "right";
}) {
  return (
    // Shrinks only when the footer row runs out of room.
    <SidebarMenuItem className="min-w-0 *:max-w-full">
      <SharedTooltipTrigger
        side={tooltipSide}
        render={
          <SidebarMenuButton
            aria-label={label}
            aria-current={active ? "page" : undefined}
            isActive={active}
            onClick={onClick}
            size="icon"
          >
            {icon}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu({
  layout,
}: {
  layout: "footer" | "rail";
}) {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const activeEntry = useLocation({ select: (location) => activeUtilityEntry(location.pathname) });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const isWrappedUnopened = useWrappedUnopened();
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const isRail = layout === "rail";
  const tooltipSide = isRail ? "right" : "top";
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleWrappedClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/wrapped" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  const settingsItem = (
    <SidebarUtilityItem
      tooltipSide={tooltipSide}
      icon={
        <>
          <SettingsIcon />
          {hasMcpFailures ? (
            <span
              aria-hidden
              className="absolute right-1 top-1 size-2 rounded-full bg-warning ring-2 ring-sidebar"
            />
          ) : null}
        </>
      }
      label={gt`Settings`}
      active={activeEntry === "settings"}
      onClick={handleSettingsClick}
    />
  );

  const backItem = isOnUtilityPage ? (
    <SidebarUtilityItem
      tooltipSide={tooltipSide}
      icon={<ArrowLeftIcon />}
      label={gt`Back`}
      onClick={handleBackClick}
    />
  ) : null;

  return (
    // Keep room for Back, undo and updates at the minimum sidebar width. The same rules apply on
    // every page, so the icons do not move when a utility page opens.
    <SidebarMenu
      className={
        isRail
          ? "items-center"
          : "flex-row items-center @max-[14.5rem]:has-[[data-host-pressure]]:[&_[data-size=icon]]:max-w-5.5 @max-[14.5rem]:has-[[data-sidebar-update]]:[&_[data-size=icon]]:max-w-5.5"
      }
    >
      {/* Back sits where it never moves the other icons: above them in the bottom-anchored rail,
          after them in the footer row. */}
      {isRail ? backItem : settingsItem}
      {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
        <SidebarUtilityItem
          tooltipSide={tooltipSide}
          icon={<PullRequestGlyph.pullRequest />}
          label={gt`Pull requests`}
          active={activeEntry === "pullRequests"}
          onClick={activeEntry === "pullRequests" ? handleBackClick : handlePullRequestsClick}
        />
      ) : null}
      {issuesSupported && !hiddenEntries.includes("issues") ? (
        <SidebarUtilityItem
          tooltipSide={tooltipSide}
          icon={<IssueGlyph.issue />}
          label={gt({ context: "sidebar link to the list of issues" })`Issues`}
          active={activeEntry === "issues"}
          onClick={activeEntry === "issues" ? handleBackClick : handleIssuesClick}
        />
      ) : null}
      {!hiddenEntries.includes("usage") ? (
        <SidebarUtilityItem
          tooltipSide={tooltipSide}
          icon={<ChartNoAxesColumnIcon />}
          label={gt`Usage`}
          active={activeEntry === "usage"}
          onClick={handleUsageClick}
        />
      ) : null}
      <SidebarUtilityItem
        tooltipSide={tooltipSide}
        icon={
          <>
            <GiftIcon />
            {isWrappedUnopened ? (
              <span
                aria-hidden
                className="absolute right-1 top-1 size-2 rounded-full bg-primary ring-2 ring-sidebar"
              />
            ) : null}
          </>
        }
        label={gt`Wrapped 2026`}
        active={activeEntry === "wrapped"}
        onClick={handleWrappedClick}
      />
      {isRail ? settingsItem : backItem}
      {isRail ? null : (
        <>
          <SidebarThreadUndoNotice />
          <SidebarHostPressureWarning />
          <SidebarUpdatePill />
        </>
      )}
    </SidebarMenu>
  );
});

/** The utility pages, stacked at the foot of the project rail. */
export const SidebarRailUtilityMenu = memo(function SidebarRailUtilityMenu() {
  return <SidebarUtilityMenu layout="rail" />;
});

/** The undo notice, update control and host warning, on the profile bar's line. */
export const SidebarProfileBarActions = memo(function SidebarProfileBarActions() {
  return (
    // Every item keeps an icon's width, so a long row of profiles scrolls instead of hiding it.
    <SidebarMenu className="w-auto min-w-auto flex-1 flex-row items-center justify-end *:min-w-8 empty:hidden">
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
      <SidebarHostPressureWarning />
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
  actionsInProfileBar = false,
}: {
  isElectron: boolean;
  /** The profile bar already shows `SidebarProfileBarActions`. */
  actionsInProfileBar?: boolean;
}) {
  const projectRailEnabled = useForkExtensionEnabled("project-rail-sidebar");
  if (projectRailEnabled) {
    return (
      <SidebarFooter className="@container not-has-[>:not(:empty)]:hidden">
        <div className="flex flex-col gap-2 empty:hidden">
          <SidebarProviderUpdatePill />
          <SidebarUpdateArchitectureWarning />
          <FrontendUpdatePill />
        </div>
        {actionsInProfileBar ? null : (
          // Keep room for undo and updates at the minimum sidebar width.
          <SidebarMenu className="flex-row items-center justify-end empty:hidden @max-[14.5rem]:has-[[data-host-pressure]]:[&_[data-size=icon]]:max-w-6">
            <SidebarThreadUndoNotice />
            <SidebarUpdatePill />
            <SidebarHostPressureWarning />
          </SidebarMenu>
        )}
      </SidebarFooter>
    );
  }
  return (
    <SidebarFooter className="@container">
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
        <FrontendUpdatePill />
      </div>
      <div className={cn(isElectron && "drag-region")}>
        <SidebarUtilityMenu layout="footer" />
      </div>
    </SidebarFooter>
  );
});
