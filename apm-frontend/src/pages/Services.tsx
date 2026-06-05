import { useEffect, useState, useCallback } from 'react';
import {
  Box, Typography, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Paper, Chip, CircularProgress, Alert, Select,
  MenuItem, FormControl, InputLabel, TextField, InputAdornment,
  IconButton, Tooltip, Dialog, DialogTitle, DialogContent,
  DialogContentText, DialogActions, Button, Snackbar,
  ToggleButtonGroup, ToggleButton, Skeleton,
} from '@mui/material';
import {
  Search as SearchIcon,
  Refresh as RefreshIcon,
  Circle as CircleIcon,
  PlayArrow as PlayIcon,
  Stop as StopIcon,
  RestartAlt as RestartIcon,
  MiscellaneousServices as ServiceIcon,
  FilterList as FilterIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useProjectRole } from '../hooks/useProjectRole';
import { useSubscription } from '../hooks/useSubscription';
import { executeCommand } from '../services/api';
import FeatureGate from '../components/FeatureGate';
import type { WindowsService } from '../types';

type SortField = 'name' | 'displayName' | 'status' | 'pid';
type SortDir = 'asc' | 'desc';
type StatusFilter = 'all' | 'running' | 'stopped';

const statusColors: Record<string, 'success' | 'error' | 'warning' | 'default'> = {
  running: 'success',
  stopped: 'error',
  paused: 'warning',
  other: 'default',
};

const statusLabels: Record<string, string> = {
  running: 'Running',
  stopped: 'Stopped',
  paused: 'Paused',
  other: 'Unknown',
};

export default function Services() {
  const { agents, selectedAgent } = useStore();
  const { setSelectedAgent } = useStore();
  const { canServiceControl } = useProjectRole();
  const { hasServiceManagement, plan } = useSubscription();

  const [services, setServices] = useState<WindowsService[]>([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('displayName');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  // Action state
  const [actionDialog, setActionDialog] = useState<{
    service: WindowsService;
    action: 'start' | 'stop' | 'restart';
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [snackbar, setSnackbar] = useState<{ message: string; severity: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (selectedAgent?.isOnline) {
      loadServices();
    } else {
      setServices([]);
    }
  }, [selectedAgent?.agentId, selectedAgent?.isOnline]);

  const loadServices = useCallback(async () => {
    if (!selectedAgent) return;
    setLoadingServices(true);
    setError(null);
    try {
      const result = await executeCommand(selectedAgent.agentId, 'service_list', {}, { maxWait: 20000 });
      if (result.status === 'completed' && result.parsedOutput?.services) {
        setServices(result.parsedOutput.services);
        setLastUpdate(new Date());
      } else {
        setError(result.error || 'Failed to load services');
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || 'Failed to load services');
    } finally {
      setLoadingServices(false);
    }
  }, [selectedAgent]);

  const handleAction = async () => {
    if (!actionDialog || !selectedAgent) return;
    const { service, action } = actionDialog;
    setActionLoading(true);
    try {
      const commandType = `service_${action}`;
      const result = await executeCommand(
        selectedAgent.agentId,
        commandType,
        { serviceName: service.name },
        { maxWait: 30000 }
      );

      if (result.status === 'completed') {
        setSnackbar({
          message: `Service "${service.displayName}" ${action === 'start' ? 'started' : action === 'stop' ? 'stopped' : 'restarted'} successfully`,
          severity: 'success',
        });
        // Reload services after action
        setTimeout(loadServices, 1500);
      } else {
        setSnackbar({
          message: `Failed to ${action} service: ${result.error || result.output || 'Unknown error'}`,
          severity: 'error',
        });
      }
    } catch (err: any) {
      setSnackbar({
        message: `Failed to ${action} service: ${err?.response?.data?.error || err.message}`,
        severity: 'error',
      });
    } finally {
      setActionLoading(false);
      setActionDialog(null);
    }
  };

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'status' || field === 'pid' ? 'desc' : 'asc');
    }
  };

  // Filter and sort
  const filteredServices = services
    .filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.displayName.toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortBy === 'pid') return dir * (a.pid - b.pid);
      return dir * (a[sortBy] || '').localeCompare(b[sortBy] || '');
    });

  // Counts
  const runningCount = services.filter((s) => s.status === 'running').length;
  const stoppedCount = services.filter((s) => s.status === 'stopped').length;

  const SortHeader = ({ field, label, align = 'left' }: { field: SortField; label: string; align?: 'left' | 'right' | 'center' }) => (
    <TableCell
      align={align}
      sx={{ fontWeight: 600, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap', '&:hover': { color: 'primary.main' } }}
      onClick={() => handleSort(field)}
    >
      <Stack direction="row" spacing={0.5} alignItems="center" justifyContent={align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start'}>
        <span>{label}</span>
        {sortBy === field && (
          <Typography variant="caption" sx={{ fontSize: 11 }}>{sortDir === 'asc' ? '▲' : '▼'}</Typography>
        )}
      </Stack>
    </TableCell>
  );

  // Validate selectedAgent is in current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  if (!hasServiceManagement) {
    return <FeatureGate feature="serviceManagement" featureLabel="Service Management" currentPlan={plan} />;
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} spacing={2} mb={3}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2rem' } }}>
            Services
          </Typography>
          <Stack direction="row" spacing={1} alignItems="center" mt={0.5}>
            {selectedAgent && (
              <Chip
                icon={<CircleIcon sx={{ fontSize: 10 }} />}
                label={selectedAgent.isOnline ? 'Live' : 'Offline'}
                size="small"
                color={selectedAgent.isOnline ? 'success' : 'error'}
              />
            )}
            {lastUpdate && (
              <Typography variant="caption" color="text.secondary">
                Updated {lastUpdate.toLocaleTimeString()}
              </Typography>
            )}
          </Stack>
        </Box>

        <Stack direction="row" spacing={1.5} alignItems="center">
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Agent</InputLabel>
            <Select
              value={agentInList ? selectedAgent.agentId : ''}
              label="Agent"
              onChange={(e) => {
                const agent = agents.find((a) => a.agentId === e.target.value);
                if (agent) setSelectedAgent(agent);
              }}
            >
              {agents.map((agent) => (
                <MenuItem key={agent.agentId} value={agent.agentId}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircleIcon sx={{ fontSize: 10, color: agent.isOnline ? '#10b981' : '#ef4444' }} />
                    <span>{agent.name || agent.agentId}</span>
                  </Stack>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Tooltip title="Refresh">
            <IconButton
              onClick={loadServices}
              size="small"
              disabled={loadingServices || !selectedAgent?.isOnline}
              sx={{ border: '1px solid', borderColor: 'divider' }}
            >
              <RefreshIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Summary */}
      <Stack direction="row" spacing={2} mb={2}>
        <Paper sx={{ px: 2.5, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <ServiceIcon sx={{ color: '#58a6ff' }} />
          <Box>
            <Typography variant="caption" color="text.secondary">Total</Typography>
            <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.2 }}>{services.length}</Typography>
          </Box>
        </Paper>
        <Paper sx={{ px: 2.5, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <CircleIcon sx={{ color: '#7ee787', fontSize: 14 }} />
          <Box>
            <Typography variant="caption" color="text.secondary">Running</Typography>
            <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.2, color: '#7ee787' }}>{runningCount}</Typography>
          </Box>
        </Paper>
        <Paper sx={{ px: 2.5, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <CircleIcon sx={{ color: '#ff7b72', fontSize: 14 }} />
          <Box>
            <Typography variant="caption" color="text.secondary">Stopped</Typography>
            <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.2, color: '#ff7b72' }}>{stoppedCount}</Typography>
          </Box>
        </Paper>
      </Stack>

      {/* Filters */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} mb={2} alignItems="center">
        <TextField
          placeholder="Search services..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          size="small"
          sx={{ flexGrow: 1 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>
              ),
            },
          }}
        />
        <ToggleButtonGroup
          value={statusFilter}
          exclusive
          onChange={(_, val) => val && setStatusFilter(val)}
          size="small"
        >
          <ToggleButton value="all" sx={{ px: 2, fontSize: 12 }}>All</ToggleButton>
          <ToggleButton value="running" sx={{ px: 2, fontSize: 12 }}>Running</ToggleButton>
          <ToggleButton value="stopped" sx={{ px: 2, fontSize: 12 }}>Stopped</ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {!selectedAgent ? (
        <Alert severity="info">No agents found. Please start an agent to view services.</Alert>
      ) : !selectedAgent.isOnline ? (
        <Alert severity="warning">Agent is offline. Connect the agent to manage services.</Alert>
      ) : loadingServices && services.length === 0 ? (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600 }}>Status</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Service Name</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Display Name</TableCell>
                <TableCell sx={{ fontWeight: 600 }} align="right">PID</TableCell>
                <TableCell sx={{ fontWeight: 600 }} align="center">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {Array.from({ length: 12 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton width={70} /></TableCell>
                  <TableCell><Skeleton width={180} /></TableCell>
                  <TableCell><Skeleton width={250} /></TableCell>
                  <TableCell align="right"><Skeleton width={40} /></TableCell>
                  <TableCell align="center"><Skeleton width={80} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <>
          <TableContainer component={Paper} sx={{ bgcolor: 'background.paper' }}>
            <Table size="small" sx={{ minWidth: 700 }}>
              <TableHead>
                <TableRow>
                  <SortHeader field="status" label="Status" align="center" />
                  <SortHeader field="name" label="Service Name" />
                  <SortHeader field="displayName" label="Display Name" />
                  <SortHeader field="pid" label="PID" align="right" />
                  <TableCell align="center" sx={{ fontWeight: 600, width: 130 }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredServices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">No services found</Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredServices.map((svc) => (
                    <TableRow key={svc.name} hover sx={{ '&:hover .svc-actions': { opacity: 1 } }}>
                      <TableCell align="center" sx={{ width: 100 }}>
                        <Chip
                          label={statusLabels[svc.status] || svc.status}
                          color={statusColors[svc.status] || 'default'}
                          size="small"
                          variant="outlined"
                          sx={{ fontWeight: 500, fontSize: 11, minWidth: 70 }}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                          {svc.name}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={500} sx={{ fontSize: 13 }}>
                          {svc.displayName}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12, color: svc.pid > 0 ? 'text.primary' : 'text.disabled' }}>
                          {svc.pid > 0 ? svc.pid : '—'}
                        </Typography>
                      </TableCell>
                      <TableCell align="center">
                        {canServiceControl && (
                          <Stack direction="row" spacing={0.5} justifyContent="center" className="svc-actions" sx={{ opacity: 0, transition: 'opacity 0.15s' }}>
                            {svc.status !== 'running' && (
                              <Tooltip title="Start">
                                <IconButton
                                  size="small"
                                  onClick={() => setActionDialog({ service: svc, action: 'start' })}
                                  sx={{ color: 'success.main' }}
                                >
                                  <PlayIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {svc.status === 'running' && (
                              <>
                                <Tooltip title="Stop">
                                  <IconButton
                                    size="small"
                                    onClick={() => setActionDialog({ service: svc, action: 'stop' })}
                                    sx={{ color: 'error.main' }}
                                  >
                                    <StopIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                                <Tooltip title="Restart">
                                  <IconButton
                                    size="small"
                                    onClick={() => setActionDialog({ service: svc, action: 'restart' })}
                                    sx={{ color: 'warning.main' }}
                                  >
                                    <RestartIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </>
                            )}
                          </Stack>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
            Showing {filteredServices.length} of {services.length} services
          </Typography>
        </>
      )}

      {/* Confirmation Dialog */}
      <Dialog open={!!actionDialog} onClose={() => !actionLoading && setActionDialog(null)}>
        <DialogTitle>
          {actionDialog?.action === 'start' && 'Start Service'}
          {actionDialog?.action === 'stop' && 'Stop Service'}
          {actionDialog?.action === 'restart' && 'Restart Service'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to {actionDialog?.action}{' '}
            <strong>{actionDialog?.service.displayName}</strong>
            {' '}({actionDialog?.service.name})?
            {actionDialog?.action === 'stop' && (
              <Box component="span" sx={{ display: 'block', mt: 1, color: 'warning.main' }}>
                Stopping a service may affect system functionality.
              </Box>
            )}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setActionDialog(null)} disabled={actionLoading}>Cancel</Button>
          <Button
            onClick={handleAction}
            variant="contained"
            disabled={actionLoading}
            color={actionDialog?.action === 'stop' ? 'error' : actionDialog?.action === 'restart' ? 'warning' : 'success'}
            startIcon={actionLoading ? <CircularProgress size={16} /> : undefined}
          >
            {actionLoading ? 'Processing...' : actionDialog?.action === 'start' ? 'Start' : actionDialog?.action === 'stop' ? 'Stop' : 'Restart'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={!!snackbar}
        autoHideDuration={5000}
        onClose={() => setSnackbar(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        {snackbar ? (
          <Alert severity={snackbar.severity} onClose={() => setSnackbar(null)} variant="filled">
            {snackbar.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
