import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";

import { useIsClientHostEnvironment } from "~/state/clientHostEnvironment";
import { useProject } from "~/state/entities";

export function useTrackedSourceFile(
  environmentId: EnvironmentId,
  projectId: ProjectId | undefined,
  filePath: string | null,
) {
  const localHost = useIsClientHostEnvironment(environmentId);
  const project = useProject(
    localHost && projectId !== undefined && filePath !== null ? { environmentId, projectId } : null,
  );
  if (filePath === null || project === null || project.archivedAt != null) return undefined;

  // Use the most specific tracked folder as the server's read and save root.
  let target: { cwd: string; path: string } | undefined;
  for (const folder of project.trackedFolders ?? []) {
    const path = workspaceRelativeFilePath(filePath, folder.path);
    if (path && path !== "." && (!target || folder.path.length > target.cwd.length)) {
      target = { cwd: folder.path, path };
    }
  }
  return target;
}
