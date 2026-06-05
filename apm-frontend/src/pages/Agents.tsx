import { useEffect, useState, useRef } from 'react';
import {
  Box,
  Grid,
  Card,
  CardContent,
  Typography,
  Stack,
  Chip,
  Button,
  CircularProgress,
  Alert,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  LinearProgress,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Avatar,
  FormControl,
  InputLabel,
  Select,
} from '@mui/material';
import {
  Computer as ComputerIcon,
  Circle as CircleIcon,
  Refresh as RefreshIcon,
  Add as AddIcon,
  ContentCopy as CopyIcon,
  MoreVert as MoreVertIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Check as CheckIcon,
  LinkOff as UnlinkIcon,
  Person as PersonIcon,
  DriveFileMove as MoveToProjectIcon,
  FolderSpecial as ProjectIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { agentsApi, registrationApi } from '../services/api';
import { useProjectRole } from '../hooks/useProjectRole';
import { formatTimeAgo, formatBytes } from '../utils/format';
import type { Agent } from '../types';

export default function Agents() {
  const { agents, loading, error } = useStore();
  const { setAgents, setLoading, setError } = useStore();
  const currentProject = useStore((s) => s.currentProject);
  const projects = useStore((s) => s.projects);
  const user = useStore((s) => s.user);
  const { canAgentConfig } = useProjectRole();
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [connectionCode, setConnectionCode] = useState<string | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    loadAgents();
  }, []);

  // Auto-close connection code dialog when agent appears (real-time via SignalR)
  const prevAgentCountRef = useRef(agents.length);
  useEffect(() => {
    if (connectionCode && agents.length > prevAgentCountRef.current) {
      // New agent appeared — close the dialog
      handleCloseAddDialog();
    }
    prevAgentCountRef.current = agents.length;
  }, [agents.length, connectionCode]);

  useEffect(() => {
    if (codeExpiresAt) {
      const updateTimer = () => {
        const remaining = Math.max(0, Math.floor((new Date(codeExpiresAt).getTime() - Date.now()) / 1000));
        setTimeLeft(remaining);
        if (remaining <= 0 && timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
      };
      updateTimer();
      timerRef.current = setInterval(updateTimer, 1000);
      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
      };
    }
  }, [codeExpiresAt]);

  const loadAgents = async () => {
    try {
      setLoading(true);
      const response = await agentsApi.getAll(currentProject?.id);
      setAgents(response.data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load agents');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateCode = async () => {
    if (!agentName.trim()) return;
    try {
      setAddLoading(true);
      setAddError(null);
      const response = await registrationApi.createCode(agentName.trim(), currentProject?.id);
      setConnectionCode(response.data.code);
      setCodeExpiresAt(response.data.expiresAt);
    } catch (err: any) {
      setAddError(err.response?.data?.message || err.message || 'Failed to create connection code');
    } finally {
      setAddLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (connectionCode) {
      try {
        await navigator.clipboard.writeText(connectionCode);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch { /* ignore */ }
    }
  };

  const handleCloseAddDialog = () => {
    setAddDialogOpen(false);
    setAgentName('');
    setConnectionCode(null);
    setCodeExpiresAt(null);
    setAddError(null);
    setCopied(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const formatCountdown = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box>
        <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>
        <Button variant="contained" onClick={loadAgents}>Retry</Button>
      </Box>
    );
  }

  const isProjectContext = !!currentProject;

  return (
    <Box>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'stretch', sm: 'center' }}
        spacing={2}
        mb={4}
      >
        <Box>
          <Typography variant="h4" fontWeight={700} gutterBottom sx={{ fontSize: { xs: '1.5rem', sm: '2.125rem' } }}>
            Agents
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {isProjectContext
              ? `Agents shared in ${currentProject.name}`
              : 'Your personal agents'}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5}>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setAddDialogOpen(true)}
            sx={{
              borderRadius: 2,
              background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
              whiteSpace: 'nowrap',
            }}
          >
            Add Agent
          </Button>
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={loadAgents}
            sx={{ borderRadius: 2, whiteSpace: 'nowrap' }}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {/* Stats */}
      <Grid container spacing={3} mb={4}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Card>
            <CardContent>
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">Total Agents</Typography>
                <Typography variant="h3" fontWeight={700}>{agents.length}</Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Card>
            <CardContent>
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">Online</Typography>
                <Typography variant="h3" fontWeight={700} color="success.main">
                  {agents.filter((a) => a.isOnline).length}
                </Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Card>
            <CardContent>
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">Offline</Typography>
                <Typography variant="h3" fontWeight={700} color="error.main">
                  {agents.filter((a) => !a.isOnline).length}
                </Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Agents List */}
      <Grid container spacing={3}>
        {agents.map((agent) => (
          <Grid size={{ xs: 12, md: 6, lg: 4 }} key={agent.agentId}>
            <AgentCard
              agent={agent}
              onRefresh={loadAgents}
              isOwner={agent.ownerId === user?.id}
              canAgentConfig={canAgentConfig}
              isProjectContext={isProjectContext}
              availableProjects={projects}
            />
          </Grid>
        ))}
      </Grid>

      {agents.length === 0 && (
        <Box textAlign="center" py={8}>
          <ComputerIcon sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
          <Typography variant="h6" color="text.secondary" gutterBottom>
            No agents {isProjectContext ? 'in this project' : 'connected'}
          </Typography>
          <Typography variant="body2" color="text.secondary" mb={3}>
            Click "Add Agent" to generate a connection code, then enter it on your machine
          </Typography>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setAddDialogOpen(true)}
            sx={{
              borderRadius: 2,
              background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
            }}
          >
            Add Agent
          </Button>
        </Box>
      )}

      {/* Add Agent Dialog */}
      <Dialog
        open={addDialogOpen}
        onClose={handleCloseAddDialog}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(255, 255, 255, 0.08)' } }}
      >
        <DialogTitle sx={{ fontWeight: 600 }}>
          {connectionCode ? 'Connection Code' : 'Add New Agent'}
        </DialogTitle>
        <DialogContent>
          {!connectionCode ? (
            <Box>
              <Typography variant="body2" color="text.secondary" mb={2}>
                Enter a name for the new agent. A connection code will be generated that you can
                use to register the agent on your machine.
              </Typography>
              <TextField
                fullWidth
                label="Agent Name"
                placeholder="e.g. Production Server, Dev Machine"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateCode()}
                autoFocus
                error={!!addError}
                helperText={addError}
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
              />
            </Box>
          ) : (
            <Box>
              <Typography variant="body2" color="text.secondary" mb={3}>
                Enter this code when starting the agent on your machine. The code expires in 10 minutes.
              </Typography>
              <Box sx={{ p: 3, borderRadius: 3, backgroundColor: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.2)', textAlign: 'center', mb: 2 }}>
                <Typography variant="h3" fontWeight={700} letterSpacing="0.3em" sx={{ fontFamily: 'monospace' }}>
                  {connectionCode}
                </Typography>
              </Box>
              <Box textAlign="center" mb={2}>
                <Button
                  variant="outlined"
                  startIcon={copied ? <CheckIcon /> : <CopyIcon />}
                  onClick={handleCopyCode}
                  color={copied ? 'success' : 'primary'}
                  sx={{ borderRadius: 2 }}
                >
                  {copied ? 'Copied!' : 'Copy Code'}
                </Button>
              </Box>
              <Box>
                <Stack direction="row" justifyContent="space-between" mb={0.5}>
                  <Typography variant="caption" color="text.secondary">Time remaining</Typography>
                  <Typography variant="caption" fontWeight={600} color={timeLeft < 60 ? 'error.main' : 'text.secondary'}>
                    {formatCountdown(timeLeft)}
                  </Typography>
                </Stack>
                <LinearProgress
                  variant="determinate"
                  value={Math.max(0, (timeLeft / 600) * 100)}
                  sx={{
                    borderRadius: 1, height: 6,
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    '& .MuiLinearProgress-bar': {
                      borderRadius: 1,
                      background: timeLeft < 60
                        ? 'linear-gradient(90deg, #ef4444, #f87171)'
                        : 'linear-gradient(90deg, #3b82f6, #8b5cf6)',
                    },
                  }}
                />
                {timeLeft <= 0 && (
                  <Typography variant="caption" color="error.main" mt={1} display="block">
                    Code expired. Close this dialog and generate a new one.
                  </Typography>
                )}
              </Box>
              <Box sx={{ mt: 3, p: 2, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
                <Typography variant="caption" color="text.secondary" component="div">
                  <strong>Instructions:</strong><br />
                  1. Run ApmAgent.exe on the target machine<br />
                  2. When prompted, enter the connection code above<br />
                  3. The agent will register and start sending metrics
                </Typography>
              </Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={handleCloseAddDialog} sx={{ borderRadius: 2 }}>
            {connectionCode ? 'Close' : 'Cancel'}
          </Button>
          {!connectionCode && (
            <Button
              variant="contained"
              onClick={handleCreateCode}
              disabled={!agentName.trim() || addLoading}
              startIcon={addLoading ? <CircularProgress size={16} /> : undefined}
              sx={{ borderRadius: 2 }}
            >
              Generate Code
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  );
}

interface AgentCardProps {
  agent: Agent;
  onRefresh: () => void;
  isOwner: boolean;
  canAgentConfig: boolean;
  isProjectContext: boolean;
  availableProjects: Array<{ id: number; name: string; role?: string }>;
}

function AgentCard({ agent, onRefresh, isOwner, canAgentConfig, isProjectContext, availableProjects }: AgentCardProps) {
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [moveTargetProjectId, setMoveTargetProjectId] = useState<number | ''>('');
  const [newName, setNewName] = useState(agent.name || '');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Permissions:
  // Rename: owner always, or canAgentConfig in project
  // Delete: owner only (destructive — removes agent entirely)
  // Remove from project: owner or canAgentConfig (just unassigns)
  // Move to project: owner only, only in My Agents context (agent must not already be in a project)
  const canRename = isOwner || (isProjectContext && canAgentConfig);
  const canDelete = isOwner;
  const canRemoveFromProject = isProjectContext && (isOwner || canAgentConfig);
  // In My Agents view we only show agents WITHOUT a project (after backend filter),
  // so any agent here is movable by its owner if there is at least one project to move into.
  const canMoveToProject = isOwner && !isProjectContext && availableProjects.length > 0;
  const showMenu = canRename || canDelete || canRemoveFromProject || canMoveToProject;

  const handleRename = async () => {
    if (!newName.trim()) return;
    try {
      setActionLoading(true);
      setActionError(null);
      await agentsApi.rename(agent.agentId, newName.trim());
      setRenameDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      setActionError(err.response?.data?.error || 'Failed to rename agent');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    try {
      setActionLoading(true);
      setActionError(null);
      await agentsApi.delete(agent.agentId);
      setDeleteDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      setActionError(err.response?.data?.error || 'Failed to delete agent');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveFromProject = async () => {
    try {
      setActionLoading(true);
      setActionError(null);
      await agentsApi.assignToProject(agent.agentId, null);
      setRemoveDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      setActionError(err.response?.data?.error || 'Failed to remove agent from project');
    } finally {
      setActionLoading(false);
    }
  };

  const handleMoveToProject = async () => {
    if (typeof moveTargetProjectId !== 'number') return;
    try {
      setActionLoading(true);
      setActionError(null);
      await agentsApi.assignToProject(agent.agentId, moveTargetProjectId);
      setMoveDialogOpen(false);
      setMoveTargetProjectId('');
      onRefresh();
    } catch (err: any) {
      setActionError(err.response?.data?.error || 'Failed to move agent to project');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <>
      <Card
        sx={{
          height: '100%',
          border: agent.isOnline
            ? '1px solid rgba(16, 185, 129, 0.3)'
            : '1px solid rgba(239, 68, 68, 0.15)',
          transition: 'border-color 0.2s',
        }}
      >
        <CardContent>
          <Stack spacing={2}>
            {/* Header */}
            <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
              <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
                <Box
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: 2,
                    flexShrink: 0,
                    background: agent.isOnline
                      ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                      : 'linear-gradient(135deg, #6b7280 0%, #4b5563 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ComputerIcon sx={{ fontSize: 24, color: 'white' }} />
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="subtitle1" fontWeight={600} noWrap>
                    {agent.name || agent.hostname || 'Unknown'}
                  </Typography>
                  <Stack direction="row" spacing={0.75} alignItems="center">
                    <Chip
                      icon={<CircleIcon sx={{ fontSize: 8 }} />}
                      label={agent.isOnline ? 'Online' : 'Offline'}
                      size="small"
                      color={agent.isOnline ? 'success' : 'default'}
                      variant={agent.isOnline ? 'filled' : 'outlined'}
                      sx={{ height: 20, fontSize: '0.65rem', '& .MuiChip-icon': { ml: '4px' } }}
                    />
                    {isProjectContext && agent.ownerUsername && (
                      <Chip
                        icon={<PersonIcon sx={{ fontSize: 12 }} />}
                        label={isOwner ? 'You' : agent.ownerUsername}
                        size="small"
                        variant="outlined"
                        color={isOwner ? 'primary' : 'default'}
                        sx={{ height: 20, fontSize: '0.65rem', '& .MuiChip-icon': { ml: '4px' } }}
                      />
                    )}
                  </Stack>
                </Box>
              </Stack>

              {showMenu && (
                <>
                  <IconButton size="small" onClick={(e) => setMenuAnchor(e.currentTarget)} sx={{ ml: 0.5 }}>
                    <MoreVertIcon fontSize="small" />
                  </IconButton>
                  <Menu
                    anchorEl={menuAnchor}
                    open={!!menuAnchor}
                    onClose={() => setMenuAnchor(null)}
                    transformOrigin={{ horizontal: 'right', vertical: 'top' }}
                    anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
                  >
                    {canRename && (
                      <MenuItem onClick={() => { setMenuAnchor(null); setNewName(agent.name || ''); setActionError(null); setRenameDialogOpen(true); }}>
                        <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>
                        <ListItemText>Rename</ListItemText>
                      </MenuItem>
                    )}
                    {canMoveToProject && (
                      <MenuItem onClick={() => { setMenuAnchor(null); setActionError(null); setMoveTargetProjectId(''); setMoveDialogOpen(true); }}>
                        <ListItemIcon><MoveToProjectIcon fontSize="small" sx={{ color: '#3b82f6' }} /></ListItemIcon>
                        <ListItemText>Move to project</ListItemText>
                      </MenuItem>
                    )}
                    {canRemoveFromProject && (
                      <MenuItem onClick={() => { setMenuAnchor(null); setActionError(null); setRemoveDialogOpen(true); }}>
                        <ListItemIcon><UnlinkIcon fontSize="small" sx={{ color: '#f59e0b' }} /></ListItemIcon>
                        <ListItemText>Remove from project</ListItemText>
                      </MenuItem>
                    )}
                    {canDelete && (
                      <MenuItem onClick={() => { setMenuAnchor(null); setActionError(null); setDeleteDialogOpen(true); }} sx={{ color: 'error.main' }}>
                        <ListItemIcon><DeleteIcon fontSize="small" sx={{ color: 'error.main' }} /></ListItemIcon>
                        <ListItemText>Delete agent</ListItemText>
                      </MenuItem>
                    )}
                  </Menu>
                </>
              )}
            </Stack>

            {/* Details */}
            <Stack spacing={0.75} sx={{ '& > .MuiStack-root': { py: 0.25 } }}>
              <DetailRow label="OS" value={agent.osVersion || '—'} />
              <DetailRow label="CPU" value={agent.cpuCores ? `${agent.cpuCores} cores` : '—'} />
              <DetailRow label="RAM" value={agent.totalMemoryMb ? formatBytes(agent.totalMemoryMb * 1024 * 1024) : '—'} />
              <DetailRow label="IP" value={agent.ipAddress || '—'} />
              <DetailRow label="Last seen" value={formatTimeAgo(agent.lastSeenAt)} />
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      {/* Rename Dialog */}
      <Dialog open={renameDialogOpen} onClose={() => setRenameDialogOpen(false)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(255, 255, 255, 0.08)' } }}>
        <DialogTitle sx={{ fontWeight: 600 }}>Rename Agent</DialogTitle>
        <DialogContent>
          {actionError && <Alert severity="error" sx={{ mb: 1 }}>{actionError}</Alert>}
          <TextField fullWidth label="New Name" value={newName} onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleRename()} autoFocus
            sx={{ mt: 1, '& .MuiOutlinedInput-root': { borderRadius: 2 } }} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRenameDialogOpen(false)} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button variant="contained" onClick={handleRename} disabled={!newName.trim() || actionLoading} sx={{ borderRadius: 2 }}>Rename</Button>
        </DialogActions>
      </Dialog>

      {/* Remove from Project Dialog */}
      <Dialog open={removeDialogOpen} onClose={() => setRemoveDialogOpen(false)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(245, 158, 11, 0.3)' } }}>
        <DialogTitle sx={{ fontWeight: 600, color: 'warning.main' }}>Remove from Project</DialogTitle>
        <DialogContent>
          {actionError && <Alert severity="error" sx={{ mb: 1 }}>{actionError}</Alert>}
          <Typography variant="body2" color="text.secondary">
            Remove <strong>{agent.name || agent.hostname}</strong> from this project?
            The agent will return to its owner's personal list and can be re-assigned later.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRemoveDialogOpen(false)} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button variant="contained" color="warning" onClick={handleRemoveFromProject} disabled={actionLoading} sx={{ borderRadius: 2 }}>Remove</Button>
        </DialogActions>
      </Dialog>

      {/* Move to Project Dialog */}
      <Dialog open={moveDialogOpen} onClose={() => { setMoveDialogOpen(false); setMoveTargetProjectId(''); }} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(59, 130, 246, 0.3)' } }}>
        <DialogTitle sx={{ fontWeight: 600 }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <MoveToProjectIcon sx={{ color: '#3b82f6' }} />
            <span>Move to Project</span>
          </Stack>
        </DialogTitle>
        <DialogContent>
          {actionError && <Alert severity="error" sx={{ mb: 1 }}>{actionError}</Alert>}
          <Typography variant="body2" color="text.secondary" mb={2}>
            Move <strong>{agent.name || agent.hostname}</strong> into a project. After this, the agent
            will be controlled through the project context and will no longer appear in your personal
            agents list. Other project members will gain access according to their roles.
          </Typography>
          <FormControl fullWidth sx={{ mt: 1 }}>
            <InputLabel id="move-project-label">Project</InputLabel>
            <Select
              labelId="move-project-label"
              value={moveTargetProjectId}
              label="Project"
              onChange={(e) => setMoveTargetProjectId(typeof e.target.value === 'number' ? e.target.value : Number(e.target.value))}
              sx={{ borderRadius: 2 }}
            >
              {availableProjects.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <ProjectIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                    <span>{p.name}</span>
                    {p.role && (
                      <Chip
                        label={p.role}
                        size="small"
                        sx={{ height: 18, fontSize: '0.6rem', ml: 0.5 }}
                        color={p.role === 'Owner' ? 'warning' : p.role === 'Admin' ? 'secondary' : 'default'}
                      />
                    )}
                  </Stack>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => { setMoveDialogOpen(false); setMoveTargetProjectId(''); }} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleMoveToProject}
            disabled={actionLoading || typeof moveTargetProjectId !== 'number'}
            startIcon={actionLoading ? <CircularProgress size={16} /> : <MoveToProjectIcon />}
            sx={{ borderRadius: 2 }}
          >
            Move
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Dialog */}
      <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: 3, border: '1px solid rgba(239, 68, 68, 0.3)' } }}>
        <DialogTitle sx={{ fontWeight: 600, color: 'error.main' }}>Delete Agent</DialogTitle>
        <DialogContent>
          {actionError && <Alert severity="error" sx={{ mb: 1 }}>{actionError}</Alert>}
          <Typography variant="body2" color="text.secondary">
            Permanently delete <strong>{agent.name || agent.hostname}</strong>?
            All metrics, sessions and history will be lost. The agent process will reset and wait for a new connection code.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteDialogOpen(false)} sx={{ borderRadius: 2 }}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleDelete} disabled={actionLoading} sx={{ borderRadius: 2 }}>Delete</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" spacing={1}>
      <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={500} noWrap sx={{ textAlign: 'right' }}>
        {value}
      </Typography>
    </Stack>
  );
}
