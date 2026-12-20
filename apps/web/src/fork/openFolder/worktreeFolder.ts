const folderKey = (path: string) =>
  path
    .replace(/[/\\]+$/, "")
    .replaceAll("\\", "/")
    .toLowerCase();

/** The thread's own folder when it is not the project's root, else null. */
export function worktreeFolder(
  projectRoot: string,
  threadFolder: string | null | undefined,
): string | null {
  if (!threadFolder) return null;
  return folderKey(threadFolder) === folderKey(projectRoot) ? null : threadFolder;
}
