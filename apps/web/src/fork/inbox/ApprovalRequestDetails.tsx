import {
  fullAccessOverrideExplanation,
  type ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import { T, useMessages, Var } from "gt-react";
import { useState, type ReactNode } from "react";

import { ApprovalText } from "../../components/chat/ApprovalText";
import { PushHooksApprovalDetails } from "../../components/chat/PushHooksApprovalDetails";

export function ApprovalRequestDetails({
  approval,
  label,
  workspace,
  scope,
}: {
  approval: ThreadPendingApproval;
  label: string;
  workspace?: string | undefined;
  scope?: ReactNode;
}) {
  const m = useMessages();
  const [expanded, setExpanded] = useState(false);
  const isAppAccess = approval.requestKind === "mcp-elicitation";
  const showPrompt = approval.requestKind === "command" || (isAppAccess && !approval.pushHooks);
  const preview = approval.detail?.trimStart().split("\n", 1)[0];
  return (
    <div className="min-w-0 space-y-1.5 text-xs text-muted-foreground">
      {approval.pushHooks ? (
        <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
      ) : showPrompt && approval.detail ? (
        <ApprovalText text={approval.detail} label={label} />
      ) : (
        preview && (
          <p className="truncate font-mono text-foreground" dir="auto">
            {preview}
          </p>
        )
      )}
      {isAppAccess && (
        <>
          <p>
            <T>Approves the app request shown here. The provider may omit the target or effect.</T>
          </p>
          <p>
            <T>Approve allows this request once. Decline refuses it.</T>
          </p>
        </>
      )}
      {approval.reason && <p className="line-clamp-2 wrap-anywhere">{approval.reason}</p>}
      <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary className="w-fit cursor-pointer rounded-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
          <T>Approval details</T>
        </summary>
        {expanded && (
          <div className="mt-2 space-y-2 rounded-md border border-border bg-background p-2 wrap-anywhere">
            {scope}
            {workspace && (
              <p>
                <T>
                  Requesting workspace <Var>{workspace}</Var>
                </T>
              </p>
            )}
            {approval.appName && (
              <p>
                <T>
                  App <Var>{approval.appName}</Var>
                </T>
              </p>
            )}
            {approval.detail ? (
              !showPrompt && <ApprovalText text={approval.detail} label={label} />
            ) : (
              <p>
                <T>The provider did not supply request details.</T>
              </p>
            )}
            <p>{approval.reason ?? <T>The provider did not supply a reason.</T>}</p>
            {approval.fullAccessOverride && (
              <p>{fullAccessOverrideExplanation(approval.fullAccessOverride, m)}</p>
            )}
          </div>
        )}
      </details>
    </div>
  );
}
