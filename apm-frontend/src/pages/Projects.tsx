import { useEffect, useState } from 'react';
import {
  Box,
  Grid,
  Card,
  CardContent,
  Typography,
  Stack,
  Button,
  CircularProgress,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Chip,
  IconButton,
  Tooltip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Tabs,
  Tab,
  Avatar,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
} from '@mui/material';
import {
  Add as AddIcon,
  People as PeopleIcon,
  Computer as ComputerIcon,
  PersonAdd as PersonAddIcon,
  Delete as DeleteIcon,
  Star as StarIcon,
  RemoveCircleOutline as RemoveIcon,
  AddCircleOutline as AssignIcon,
  Settings as SettingsIcon,
  FolderSpecial as ProjectsIcon,
  Circle as CircleIcon,
  ArrowForward as ArrowIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useProjectRole } from '../hooks/useProjectRole';
import { projectsApi, agentsApi } from '../services/api';
import { signalRService } from '../services/signalr';
import type { Project, ProjectMember, SubscriptionDetails, Agent, ProjectSettings } from '../types';

const roleColors: Record<string, 'default' | 'primary' | 'secondary' | 'warning' | 'success'> = {
  Owner: 'warning',
  Admin: 'secondary',
  Operator: 'primary',
  Viewer: 'default',
};

const planColors: Record<string, string> = {
  Free: '#6b7280',
  Pro: '#3b82f6',
  Business: '#8b5cf6',
};

export default function Projects() {
  const { projects, currentProject, setProjects, setCurrentProject } = useStore();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Selected project detail
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionDetails | null>(null);
  const [projectAgents, setProjectAgents] = useState<Agent[]>([]);
  const [ownAgents, setOwnAgents] = useState<Agent[]>([]);
  const [activeTab, setActiveTab] = useState(0);

  // Dialogs
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [createLoading, setCreateLoading] = useState(false);

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<string>('Viewer');
  const [addMemberLoading, setAddMemberLoading] = useState(false);
  const [addMemberError, setAddMemberError] = useState<string | null>(null);

  const [assignLoading, setAssignLoading] = useState<string | null>(null);

  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [deleteProjectLoading, setDeleteProjectLoading] = useState(false);

  const [leaveProjectOpen, setLeaveProjectOpen] = useState(false);
  const [leaveProjectLoading, setLeaveProjectLoading] = useState(false);

  // Project settings (Owner only)
  const [projSettings, setProjSettings] = useState<ProjectSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState<string | null>(null);

  useEffect(() => {
    if (currentProject) {
      loadProjectDetails(currentProject.id);
    }
  }, [currentProject?.id]);

  // Real-time: refresh project-detail view when something relevant changes in the
  // currently selected project. We subscribe to multiple signals because each
  // reflects a different kind of cross-account change (member added by another
  // admin, agent registered/removed/reassigned, project plan upgraded, etc.).
  useEffect(() => {
    if (!currentProject) return;
    const pid = currentProject.id;

    const refreshMembersAndAgents = () => {
      Promise.all([
        projectsApi.getMembers(pid),
        agentsApi.getAll(pid),
        agentsApi.getAll(), // also refresh ownAgents (for "assign to project" dropdown)
      ]).then(([membersRes, projectAgentsRes, allAgentsRes]) => {
        setMembers(membersRes.data);
        setProjectAgents(projectAgentsRes.data);
        setOwnAgents(allAgentsRes.data.filter((a: Agent) => !a.projectId));
      }).catch(console.error);
    };

    const unsubs: Array<() => void> = [];

    // Member added/removed/role changed in this project
    unsubs.push(signalRService.onProjectMembersChanged((projectId) => {
      if (projectId === pid) refreshMembersAndAgents();
    }));

    // Agent added/removed/renamed/reassigned anywhere affecting this project
    unsubs.push(signalRService.onAgentList(() => {
      refreshMembersAndAgents();
    }));

    // Project plan changed (owner upgraded/downgraded)
    unsubs.push(signalRService.onProjectSubscriptionChanged((projectId) => {
      if (projectId === pid) {
        projectsApi.getSubscription(pid).then((res) => setSubscription(res.data)).catch(console.error);
      }
    }));

    // Project settings (role permissions) changed
    unsubs.push(signalRService.onProjectSettingsChanged((projectId) => {
      if (projectId === pid) {
        projectsApi.getSettings(pid).then((res) => setProjSettings(res.data)).catch(() => setProjSettings(null));
      }
    }));

    return () => unsubs.forEach((u) => u());
  }, [currentProject?.id]);

  const loadProjectDetails = async (projectId: number) => {
    try {
      setLoading(true);
      setError(null);
      const [projectRes, membersRes, subRes, projectAgentsRes, allAgentsRes] = await Promise.all([
        projectsApi.get(projectId),
        projectsApi.getMembers(projectId),
        projectsApi.getSubscription(projectId),
        agentsApi.getAll(projectId),
        agentsApi.getAll(),
      ]);
      setSelectedProject(projectRes.data);
      setMembers(membersRes.data);
      setSubscription(subRes.data);
      setProjectAgents(projectAgentsRes.data);
      setOwnAgents(allAgentsRes.data.filter((a: Agent) => !a.projectId));

      try {
        const settingsRes = await projectsApi.getSettings(projectId);
        setProjSettings(settingsRes.data);
      } catch {
        setProjSettings(null);
      }
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to load project');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProject = async () => {
    if (!newName.trim()) return;
    try {
      setCreateLoading(true);
      await projectsApi.create(newName.trim(), newDesc.trim() || undefined);
      const res = await projectsApi.list();
      setProjects(res.data);
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      const newProj = res.data.find((p: any) => p.name === newName.trim());
      if (newProj) setCurrentProject(newProj);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to create project');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleAddMember = async () => {
    if (!memberEmail.trim() || !currentProject) return;
    try {
      setAddMemberLoading(true);
      setAddMemberError(null);
      await projectsApi.addMember(currentProject.id, memberEmail.trim(), memberRole);
      setAddMemberOpen(false);
      setMemberEmail('');
      setMemberRole('Viewer');
      loadProjectDetails(currentProject.id);
    } catch (err: any) {
      setAddMemberError(err.response?.data?.error || 'Failed to add member');
    } finally {
      setAddMemberLoading(false);
    }
  };

  const handleRoleChange = async (userId: number, newRole: string) => {
    if (!currentProject) return;
    try {
      await projectsApi.updateMemberRole(currentProject.id, userId, newRole);
      loadProjectDetails(currentProject.id);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to update role');
    }
  };

  const handleRemoveMember = async (userId: number) => {
    if (!currentProject) return;
    try {
      await projectsApi.removeMember(currentProject.id, userId);
      loadProjectDetails(currentProject.id);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to remove member');
    }
  };

  const handleAssignAgent = async (agentId: string) => {
    if (!currentProject) return;
    try {
      setAssignLoading(agentId);
      await agentsApi.assignToProject(agentId, currentProject.id);
      loadProjectDetails(currentProject.id);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to assign agent');
    } finally {
      setAssignLoading(null);
    }
  };

  const handleDeleteProject = async () => {
    if (!currentProject) return;
    try {
      setDeleteProjectLoading(true);
      await projectsApi.delete(currentProject.id);
      const res = await projectsApi.list();
      setProjects(res.data);
      setCurrentProject(null);
      setSelectedProject(null);
      setDeleteProjectOpen(false);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to delete project');
    } finally {
      setDeleteProjectLoading(false);
    }
  };

  const handleLeaveProject = async () => {
    if (!currentProject) return;
    try {
      setLeaveProjectLoading(true);
      await projectsApi.leave(currentProject.id);
      const res = await projectsApi.list();
      setProjects(res.data);
      setCurrentProject(null);
      setSelectedProject(null);
      setLeaveProjectOpen(false);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to leave project');
    } finally {
      setLeaveProjectLoading(false);
    }
  };

  const handleRemoveAgent = async (agentId: string) => {
    if (!currentProject) return;
    try {
      setAssignLoading(agentId);
      await agentsApi.assignToProject(agentId, null);
      loadProjectDetails(currentProject.id);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to remove agent from project');
    } finally {
      setAssignLoading(null);
    }
  };

  const handleSettingChange = async (field: keyof ProjectSettings, value: string) => {
    if (!currentProject || !projSettings) return;
    const updated = { ...projSettings, [field]: value };
    setProjSettings(updated);
    try {
      setSettingsSaving(field);
      await projectsApi.updateSettings(currentProject.id, updated);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to update settings');
      try {
        const res = await projectsApi.getSettings(currentProject.id);
        setProjSettings(res.data);
      } catch { /* ignore */ }
    } finally {
      setSettingsSaving(null);
    }
  };

  const currentRole = currentProject?.role || 'Viewer';
  const { canManageMembers, canManageAgents, canAgentConfig } = useProjectRole();

  // Pending invitations (from store — shared with Layout)
  const invitations = useStore((s) => s.invitations);
  const setInvitations = useStore((s) => s.setInvitations);
  const [invLoading, setInvLoading] = useState<string | null>(null);

  const handleAcceptInv = async (id: number) => {
    try {
      setInvLoading(`accept-${id}`);
      const res = await projectsApi.acceptInvitation(id);
      const acceptedProjectId = res?.data?.projectId as number | undefined;

      // Add our live SignalR connection to the new project's group so broadcasts
      // (member changes, agent list, subscription, settings) arrive without a
      // reconnect. OnConnectedAsync only sees groups that existed at connect time.
      if (acceptedProjectId != null) {
        const conn = signalRService.getConnection();
        if (conn) {
          conn.invoke('JoinProjectGroup', acceptedProjectId).catch((e) =>
            console.error('JoinProjectGroup failed:', e));
        }
      }

      setInvitations(invitations.filter((i: any) => i.id !== id));
      const projRes = await projectsApi.list();
      setProjects(projRes.data);
    } catch { /* ignore */ } finally {
      setInvLoading(null);
    }
  };

  const handleDeclineInv = async (id: number) => {
    try {
      setInvLoading(`decline-${id}`);
      await projectsApi.declineInvitation(id);
      setInvitations(invitations.filter((i: any) => i.id !== id));
    } catch { /* ignore */ } finally {
      setInvLoading(null);
    }
  };

  // ═══════════════════════════════════════════════════
  //  NO PROJECT SELECTED — Project cards + invitations
  // ═══════════════════════════════════════════════════
  if (!currentProject) {
    return (
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={3}>
          <Box>
            <Typography variant="h4" fontWeight={700}>Projects</Typography>
            <Typography variant="body2" color="text.secondary">
              Select a project to manage or create a new one
            </Typography>
          </Box>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)} sx={{ borderRadius: 2 }}>
            Create Project
          </Button>
        </Stack>

        {/* Pending Invitations */}
        {invitations.length > 0 && (
          <Box mb={3}>
            <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: '0.08em', fontSize: '0.65rem' }}>
              Pending Invitations
            </Typography>
            <Stack spacing={1.5} mt={1}>
              {invitations.map((inv) => (
                <Card key={inv.id} sx={{ border: '1px solid rgba(59, 130, 246, 0.25)', bgcolor: 'rgba(59, 130, 246, 0.03)' }}>
                  <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
                        <PersonAddIcon sx={{ color: '#3b82f6', fontSize: 20, flexShrink: 0 }} />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" fontWeight={600} noWrap>{inv.projectName}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            by {inv.invitedBy} as <Chip label={inv.role} size="small" sx={{ height: 18, fontSize: '0.6rem', ml: 0.5 }} />
                          </Typography>
                        </Box>
                      </Stack>
                      <Stack direction="row" spacing={1} flexShrink={0}>
                        <Button size="small" variant="contained" color="success" disabled={!!invLoading}
                          onClick={() => handleAcceptInv(inv.id)}
                          sx={{ borderRadius: 1.5, textTransform: 'none', fontSize: '0.75rem', minWidth: 70 }}>
                          Accept
                        </Button>
                        <Button size="small" variant="outlined" color="error" disabled={!!invLoading}
                          onClick={() => handleDeclineInv(inv.id)}
                          sx={{ borderRadius: 1.5, textTransform: 'none', fontSize: '0.75rem', minWidth: 70 }}>
                          Decline
                        </Button>
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          </Box>
        )}

        {/* Project Cards */}
        {projects.length === 0 ? (
          <Box textAlign="center" py={8}>
            <ProjectsIcon sx={{ fontSize: 60, color: 'text.disabled', mb: 2 }} />
            <Typography variant="h6" color="text.secondary" gutterBottom>No projects yet</Typography>
            <Typography variant="body2" color="text.secondary" mb={3}>
              Create your first project to collaborate with your team
            </Typography>
          </Box>
        ) : (
          <Stack spacing={1.5}>
            {projects.map((proj) => (
              <Card
                key={proj.id}
                sx={{
                  cursor: 'pointer',
                  transition: 'all 0.15s',
                  border: '1px solid transparent',
                  '&:hover': {
                    borderColor: 'rgba(59, 130, 246, 0.3)',
                    bgcolor: 'rgba(59, 130, 246, 0.03)',
                  },
                }}
                onClick={() => setCurrentProject(proj)}
              >
                <CardContent sx={{ py: 2, px: 2.5, '&:last-child': { pb: 2 } }}>
                  <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                    {/* Left: icon + info */}
                    <Stack direction="row" spacing={2} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
                      <Avatar
                        sx={{
                          width: 42, height: 42, borderRadius: 2, flexShrink: 0,
                          background: 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)',
                          fontSize: '1rem', fontWeight: 700,
                        }}
                        variant="rounded"
                      >
                        {proj.name.charAt(0).toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="subtitle1" fontWeight={600} noWrap>{proj.name}</Typography>
                          <Chip
                            label={proj.role}
                            size="small"
                            color={roleColors[proj.role] || 'default'}
                            sx={{ fontWeight: 500, fontSize: '0.65rem', height: 20 }}
                          />
                        </Stack>
                        {proj.description && (
                          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', mt: 0.25 }}>
                            {proj.description}
                          </Typography>
                        )}
                      </Box>
                    </Stack>

                    {/* Right: stats + arrow */}
                    <Stack direction="row" spacing={3} alignItems="center" flexShrink={0}>
                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <PeopleIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                        <Typography variant="body2" color="text.secondary" fontWeight={500}>
                          {proj.memberCount ?? 0}
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <ComputerIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                        <Typography variant="body2" color="text.secondary" fontWeight={500}>
                          {proj.agentCount ?? 0}
                        </Typography>
                      </Stack>
                      <ArrowIcon sx={{ fontSize: 18, color: 'text.disabled' }} />
                    </Stack>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )}

        <CreateProjectDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          name={newName}
          setName={setNewName}
          desc={newDesc}
          setDesc={setNewDesc}
          loading={createLoading}
          onSubmit={handleCreateProject}
        />
      </Box>
    );
  }

  // ═══════════════════════════════════════════════════
  //  PROJECT SELECTED — Detail view
  // ═══════════════════════════════════════════════════
  return (
    <Box>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'stretch', sm: 'center' }}
        spacing={2}
        mb={3}
      >
        <Box>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2.125rem' } }}>
              {selectedProject?.name || currentProject.name}
            </Typography>
            {subscription && (
              <Chip
                label={subscription.plan}
                size="small"
                sx={{
                  backgroundColor: `${planColors[subscription.plan] || '#6b7280'}22`,
                  color: planColors[subscription.plan] || '#6b7280',
                  fontWeight: 600,
                }}
              />
            )}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {selectedProject?.description || 'Project management and settings'}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5}>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}
            sx={{ borderRadius: 2, whiteSpace: 'nowrap' }}>
            New Project
          </Button>
          {currentRole === 'Owner' ? (
            <Button variant="outlined" color="error" startIcon={<DeleteIcon />}
              onClick={() => setDeleteProjectOpen(true)} sx={{ borderRadius: 2, whiteSpace: 'nowrap' }}>
              Delete
            </Button>
          ) : (
            <Button variant="outlined" color="warning" startIcon={<RemoveIcon />}
              onClick={() => setLeaveProjectOpen(true)} sx={{ borderRadius: 2, whiteSpace: 'nowrap' }}>
              Leave
            </Button>
          )}
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : (
        <>
          {/* Compact Stats Row */}
          <Grid container spacing={2} mb={3}>
            <Grid size={{ xs: 4 }}>
              <Card>
                <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <PeopleIcon sx={{ fontSize: 28, color: '#8b5cf6' }} />
                    <Box>
                      <Typography variant="h5" fontWeight={700}>{members.length}</Typography>
                      <Typography variant="caption" color="text.secondary">Members</Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 4 }}>
              <Card>
                <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <ComputerIcon sx={{ fontSize: 28, color: '#3b82f6' }} />
                    <Box>
                      <Typography variant="h5" fontWeight={700}>{projectAgents.length}</Typography>
                      <Typography variant="caption" color="text.secondary">Agents</Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 4 }}>
              <Card>
                <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <StarIcon sx={{ fontSize: 28, color: planColors[subscription?.plan || 'Free'] || '#6b7280' }} />
                    <Box>
                      <Typography variant="h5" fontWeight={700}>{subscription?.plan || 'Free'}</Typography>
                      <Typography variant="caption" color="text.secondary">Plan</Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          {/* Tabs */}
          <Card>
            <Tabs
              value={activeTab}
              onChange={(_, v) => setActiveTab(v)}
              sx={{ borderBottom: '1px solid rgba(255,255,255,0.08)', px: 2 }}
            >
              <Tab label="Members" />
              <Tab label="Agents" />
              {currentRole === 'Owner' && <Tab label="Settings" icon={<SettingsIcon sx={{ fontSize: 16 }} />} iconPosition="start" />}
            </Tabs>

            {/* Members Tab */}
            {activeTab === 0 && (
              <Box sx={{ p: 2 }}>
                {canManageMembers && (
                  <Box mb={2}>
                    <Button variant="outlined" startIcon={<PersonAddIcon />}
                      onClick={() => setAddMemberOpen(true)} sx={{ borderRadius: 2 }}>
                      Add Member
                    </Button>
                  </Box>
                )}

                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>User</TableCell>
                        <TableCell>Email</TableCell>
                        <TableCell>Role</TableCell>
                        <TableCell>Joined</TableCell>
                        {canManageMembers && <TableCell align="right">Actions</TableCell>}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {members.map((m) => (
                        <TableRow key={m.userId}>
                          <TableCell>
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Avatar sx={{ width: 28, height: 28, fontSize: '0.75rem', background: 'linear-gradient(135deg, #8b5cf6, #ec4899)' }}>
                                {m.username.charAt(0).toUpperCase()}
                              </Avatar>
                              <Typography variant="body2" fontWeight={500}>{m.username}</Typography>
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" color="text.secondary">{m.email}</Typography>
                          </TableCell>
                          <TableCell>
                            {canManageMembers && m.role !== 'Owner' && (
                              currentRole === 'Owner' || (currentRole === 'Admin' && m.role !== 'Admin')
                            ) ? (
                              <Select size="small" value={m.role}
                                onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                                sx={{ fontSize: '0.8rem', minWidth: 100 }}>
                                {currentRole === 'Owner' && <MenuItem value="Admin">Admin</MenuItem>}
                                <MenuItem value="Operator">Operator</MenuItem>
                                <MenuItem value="Viewer">Viewer</MenuItem>
                              </Select>
                            ) : (
                              <Chip label={m.role} size="small" color={roleColors[m.role] || 'default'} sx={{ fontWeight: 500 }} />
                            )}
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" color="text.secondary">
                              {new Date(m.joinedAt).toLocaleDateString()}
                            </Typography>
                          </TableCell>
                          {canManageMembers && (
                            <TableCell align="right">
                              {m.role !== 'Owner' && (currentRole === 'Owner' || m.role !== 'Admin') && (
                                <Tooltip title="Remove member">
                                  <IconButton size="small" onClick={() => handleRemoveMember(m.userId)} sx={{ color: 'error.main' }}>
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}

            {/* Settings Tab (Owner only) */}
            {activeTab === 2 && currentRole === 'Owner' && (
              <Box sx={{ p: 3 }}>
                <Typography variant="subtitle1" fontWeight={600} mb={0.5}>Role Permissions</Typography>
                <Typography variant="body2" color="text.secondary" mb={3}>
                  Configure the minimum role required for each action.
                </Typography>

                {projSettings ? (
                  <Stack spacing={2.5} sx={{ maxWidth: 480 }}>
                    {([
                      { field: 'minRoleForShell' as const, label: 'Remote Shell', desc: 'Open interactive shell sessions' },
                      { field: 'minRoleForServiceControl' as const, label: 'Service Control', desc: 'Start, stop, restart services' },
                      { field: 'minRoleForKillProcess' as const, label: 'Kill Process', desc: 'Terminate running processes' },
                      { field: 'minRoleForFileDelete' as const, label: 'File Delete', desc: 'Delete files on remote agents' },
                      { field: 'minRoleForRemoteDesktopInput' as const, label: 'Remote Desktop Input', desc: 'Send mouse/keyboard input' },
                      { field: 'minRoleForAgentConfig' as const, label: 'Agent Configuration', desc: 'Rename agents, change settings' },
                    ]).map(({ field, label, desc }) => (
                      <Stack key={field} direction="row" alignItems="center" spacing={2}>
                        <Box sx={{ flex: 1 }}>
                          <Typography variant="body2" fontWeight={500}>{label}</Typography>
                          <Typography variant="caption" color="text.secondary">{desc}</Typography>
                        </Box>
                        <FormControl size="small" sx={{ minWidth: 140 }}>
                          <Select value={projSettings[field]}
                            onChange={(e) => handleSettingChange(field, e.target.value)}
                            disabled={settingsSaving === field}
                            sx={{ fontSize: '0.85rem' }}>
                            <MenuItem value="Viewer">Viewer</MenuItem>
                            <MenuItem value="Operator">Operator</MenuItem>
                            <MenuItem value="Admin">Admin</MenuItem>
                            <MenuItem value="Owner">Owner</MenuItem>
                          </Select>
                        </FormControl>
                      </Stack>
                    ))}
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.disabled">Settings not available</Typography>
                )}
              </Box>
            )}

            {/* Agents Tab */}
            {activeTab === 1 && (
              <Box sx={{ p: 2 }}>
                {/* Agents in project */}
                {projectAgents.length === 0 ? (
                  <Typography variant="body2" color="text.disabled" sx={{ py: 3, textAlign: 'center' }}>
                    No agents in this project yet
                  </Typography>
                ) : (
                  <List dense disablePadding>
                    {projectAgents.map((agent) => (
                      <ListItem
                        key={agent.agentId}
                        sx={{ borderRadius: 1, mb: 0.5, bgcolor: 'action.hover' }}
                      >
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ mr: 1 }}>
                          <CircleIcon sx={{ fontSize: 8, color: agent.isOnline ? '#10b981' : '#ef4444' }} />
                          <ComputerIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
                        </Stack>
                        <ListItemText
                          primary={
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Typography variant="body2" fontWeight={500}>{agent.name || agent.hostname || agent.agentId}</Typography>
                              {agent.ownerUsername && (
                                <Chip label={agent.ownerUsername} size="small" variant="outlined" sx={{ height: 18, fontSize: '0.6rem' }} />
                              )}
                            </Stack>
                          }
                          secondary={`${agent.osVersion || 'Unknown OS'} ${agent.ipAddress ? `\u00B7 ${agent.ipAddress}` : ''}`}
                          secondaryTypographyProps={{ variant: 'caption' }}
                        />
                        {canManageAgents && (
                          <ListItemSecondaryAction>
                            <Tooltip title="Remove from project">
                              <IconButton size="small" onClick={() => handleRemoveAgent(agent.agentId)}
                                disabled={assignLoading === agent.agentId} sx={{ color: 'text.secondary' }}>
                                {assignLoading === agent.agentId ? <CircularProgress size={16} /> : <RemoveIcon fontSize="small" />}
                              </IconButton>
                            </Tooltip>
                          </ListItemSecondaryAction>
                        )}
                      </ListItem>
                    ))}
                  </List>
                )}

                {/* Available agents to add */}
                {ownAgents.length > 0 && (
                  <Box mt={3}>
                    <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: '0.08em', fontSize: '0.6rem' }}>
                      Available to assign
                    </Typography>
                    <List dense disablePadding sx={{ mt: 0.5 }}>
                      {ownAgents.filter(a => !a.agentId.startsWith('__')).map((agent) => (
                        <ListItem
                          key={agent.agentId}
                          sx={{ borderRadius: 1, mb: 0.5, border: '1px dashed rgba(59, 130, 246, 0.2)' }}
                        >
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mr: 1 }}>
                            <CircleIcon sx={{ fontSize: 8, color: agent.isOnline ? '#10b981' : '#6b7280' }} />
                            <ComputerIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
                          </Stack>
                          <ListItemText
                            primary={agent.name || agent.hostname || agent.agentId}
                            secondary={agent.osVersion || 'Unknown OS'}
                            primaryTypographyProps={{ fontWeight: 500, variant: 'body2' }}
                            secondaryTypographyProps={{ variant: 'caption' }}
                          />
                          <ListItemSecondaryAction>
                            <Tooltip title="Add to project">
                              <IconButton size="small" onClick={() => handleAssignAgent(agent.agentId)}
                                disabled={assignLoading === agent.agentId} sx={{ color: '#3b82f6' }}>
                                {assignLoading === agent.agentId ? <CircularProgress size={16} /> : <AssignIcon fontSize="small" />}
                              </IconButton>
                            </Tooltip>
                          </ListItemSecondaryAction>
                        </ListItem>
                      ))}
                    </List>
                  </Box>
                )}
              </Box>
            )}
          </Card>
        </>
      )}

      {/* Create Project Dialog */}
      <CreateProjectDialog open={createOpen} onClose={() => setCreateOpen(false)}
        name={newName} setName={setNewName} desc={newDesc} setDesc={setNewDesc}
        loading={createLoading} onSubmit={handleCreateProject} />

      {/* Delete Project Dialog */}
      <Dialog open={deleteProjectOpen} onClose={() => setDeleteProjectOpen(false)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(239, 68, 68, 0.3)' } }}>
        <DialogTitle sx={{ fontWeight: 600, color: 'error.main' }}>Delete Project</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to delete <strong>{selectedProject?.name || currentProject?.name}</strong>?
            All agents will be unassigned. This action cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteProjectOpen(false)} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleDeleteProject} disabled={deleteProjectLoading}
            startIcon={deleteProjectLoading ? <CircularProgress size={16} /> : undefined} sx={{ borderRadius: 2 }}>
            Delete
          </Button>
        </DialogActions>
      </Dialog>

      {/* Leave Project Dialog */}
      <Dialog open={leaveProjectOpen} onClose={() => setLeaveProjectOpen(false)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(245, 158, 11, 0.3)' } }}>
        <DialogTitle sx={{ fontWeight: 600, color: 'warning.main' }}>Leave Project</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to leave <strong>{selectedProject?.name || currentProject?.name}</strong>?
            You will lose access to all agents in this project.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setLeaveProjectOpen(false)} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button variant="contained" color="warning" onClick={handleLeaveProject} disabled={leaveProjectLoading}
            startIcon={leaveProjectLoading ? <CircularProgress size={16} /> : undefined} sx={{ borderRadius: 2 }}>
            Leave
          </Button>
        </DialogActions>
      </Dialog>

      {/* Add Member Dialog */}
      <Dialog open={addMemberOpen} onClose={() => { setAddMemberOpen(false); setAddMemberError(null); }}
        maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(255,255,255,0.08)' } }}>
        <DialogTitle sx={{ fontWeight: 600 }}>Add Member</DialogTitle>
        <DialogContent>
          {addMemberError && <Alert severity="error" sx={{ mb: 2 }}>{addMemberError}</Alert>}
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField fullWidth label="Email" placeholder="user@example.com" value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)} autoFocus
              sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }} />
            <FormControl fullWidth>
              <InputLabel>Role</InputLabel>
              <Select value={memberRole} onChange={(e) => setMemberRole(e.target.value)} label="Role" sx={{ borderRadius: 2 }}>
                <MenuItem value="Admin">Admin</MenuItem>
                <MenuItem value="Operator">Operator</MenuItem>
                <MenuItem value="Viewer">Viewer</MenuItem>
              </Select>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => { setAddMemberOpen(false); setAddMemberError(null); }} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button variant="contained" onClick={handleAddMember}
            disabled={!memberEmail.trim() || addMemberLoading}
            startIcon={addMemberLoading ? <CircularProgress size={16} /> : undefined}
            sx={{ borderRadius: 2 }}>
            Add
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

// ═══════════════════════════════════════════════════
//  Sub-components
// ═══════════════════════════════════════════════════

function CreateProjectDialog({
  open, onClose, name, setName, desc, setDesc, loading, onSubmit,
}: {
  open: boolean; onClose: () => void;
  name: string; setName: (v: string) => void;
  desc: string; setDesc: (v: string) => void;
  loading: boolean; onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(255,255,255,0.08)' } }}>
      <DialogTitle sx={{ fontWeight: 600 }}>Create Project</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField fullWidth label="Project Name" placeholder="e.g. Production, Staging"
            value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSubmit()} autoFocus
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }} />
          <TextField fullWidth label="Description (optional)" placeholder="What is this project for?"
            value={desc} onChange={(e) => setDesc(e.target.value)} multiline rows={2}
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ borderRadius: 2 }}>Cancel</Button>
        <Button variant="contained" onClick={onSubmit} disabled={!name.trim() || loading}
          startIcon={loading ? <CircularProgress size={16} /> : undefined} sx={{ borderRadius: 2 }}>
          Create
        </Button>
      </DialogActions>
    </Dialog>
  );
}
