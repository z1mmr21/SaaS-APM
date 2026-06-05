import { useStore } from '../store/useStore';

const ROLE_HIERARCHY: Record<string, number> = {
  Viewer: 0,
  Operator: 1,
  Admin: 2,
  Owner: 3,
};

function roleLevel(role: string | null | undefined): number {
  if (!role) return Infinity; // My Agents — all allowed
  return ROLE_HIERARCHY[role] ?? 0;
}

function minRoleLevel(minRole: string | undefined, defaultRole: string): number {
  return ROLE_HIERARCHY[minRole || defaultRole] ?? ROLE_HIERARCHY[defaultRole];
}

/**
 * Hook to check permissions based on user's role in the current project
 * and project-specific settings (ProjectSettings).
 * When no project is selected (My Agents), all permissions are granted.
 */
export function useProjectRole() {
  const currentProject = useStore((s) => s.currentProject);
  const projectSettings = useStore((s) => s.projectSettings);
  const role = currentProject?.role || null;
  const level = roleLevel(role);

  return {
    /** Current role string or null (My Agents) */
    role,
    /** True if user is Owner or in My Agents context */
    isOwner: !currentProject || role === 'Owner',
    /** True if Admin+ or My Agents */
    isAdmin: level >= ROLE_HIERARCHY.Admin,
    /** True if Operator+ or My Agents */
    isOperator: level >= ROLE_HIERARCHY.Operator,
    /** True if user is Viewer in a project (most restricted) */
    isViewer: !!currentProject && role === 'Viewer',

    // ─── Action-level permissions (respect ProjectSettings overrides) ───

    /** Can manage project members (invite, change roles, remove) */
    canManageMembers: level >= ROLE_HIERARCHY.Admin,
    /** Can manage agents (add, delete, assign/unassign) */
    canManageAgents: level >= minRoleLevel(projectSettings?.minRoleForAgentConfig, 'Admin'),
    /** Can delete the project */
    canDeleteProject: !!currentProject && role === 'Owner',

    // ─── Granular operation permissions ───

    /** General "can operate" — fallback for pages without specific setting */
    canOperate: level >= ROLE_HIERARCHY.Operator,
    /** Can use Remote Shell */
    canShell: level >= minRoleLevel(projectSettings?.minRoleForShell, 'Operator'),
    /** Can Start/Stop/Restart services */
    canServiceControl: level >= minRoleLevel(projectSettings?.minRoleForServiceControl, 'Operator'),
    /** Can delete files */
    canFileDelete: level >= minRoleLevel(projectSettings?.minRoleForFileDelete, 'Admin'),
    /** Can kill processes */
    canKillProcess: level >= minRoleLevel(projectSettings?.minRoleForKillProcess, 'Operator'),
    /** Can start/connect Remote Desktop session (Viewer cannot start at all) */
    canStartDesktop: level >= ROLE_HIERARCHY.Operator,
    /** Can send input in Remote Desktop */
    canDesktopInput: level >= minRoleLevel(projectSettings?.minRoleForRemoteDesktopInput, 'Operator'),
    /** Can rename/delete agents */
    canAgentConfig: level >= minRoleLevel(projectSettings?.minRoleForAgentConfig, 'Admin'),
  };
}
