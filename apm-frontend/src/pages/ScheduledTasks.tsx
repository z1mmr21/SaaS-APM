import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Box, Typography, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Paper, CircularProgress, Alert, Select,
  MenuItem, FormControl, InputLabel, TextField, InputAdornment,
  IconButton, Tooltip, Chip, Skeleton, Grid, Switch, FormControlLabel,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Circle as CircleIcon,
  Search as SearchIcon,
  Schedule as ScheduleIcon,
  PlayArrow as RunningIcon,
  Stop as StoppedIcon,
  HelpOutline as UnknownIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useSubscription } from '../hooks/useSubscription';
import { executeCommand } from '../services/api';
import FeatureGate from '../components/FeatureGate';

interface ScheduledTask {
  Name: string;
  Path: string;
  State: string;
  Description: string;
  LastRunTime: string | null;
  NextRunTime: string | null;
  LastResult: number | null;
}

const stateColors: Record<string, string> = {
  Ready: '#10b981',
  Running: '#3b82f6',
  Disabled: '#6b7280',
  Queued: '#f59e0b',
};

function formatDateTime(ts: string | null): string {
  if (!ts) return '—';
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime()) || d.getFullYear() < 2000) return '—';
    return d.toLocaleString();
  } catch {
    return ts;
  }
}

function getResultText(code: number | null): { text: string; color: string } {
  if (code === null || code === undefined) return { text: '—', color: 'text.secondary' };
  if (code === 0) return { text: 'Success', color: '#10b981' };
  if (code === 1) return { text: 'Running', color: '#3b82f6' };
  if (code === 0x00041301) return { text: 'Not started', color: '#6b7280' };
  if (code === 0x00041303) return { text: 'No more runs', color: '#6b7280' };
  return { text: `0x${code.toString(16).toUpperCase()}`, color: '#ef4444' };
}

export default function ScheduledTasks() {
  const { agents, selectedAgent } = useStore();
  const { setSelectedAgent } = useStore();
  const { hasScheduledTasks, plan } = useSubscription();

  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [includeSystem, setIncludeSystem] = useState(false);

  const lastLoadKeyRef = useRef('');
  useEffect(() => {
    if (!selectedAgent?.isOnline) return;
    const key = `${selectedAgent.agentId}-${includeSystem}`;
    if (key === lastLoadKeyRef.current) return;
    lastLoadKeyRef.current = key;
    loadTasks();
  }, [selectedAgent?.agentId, selectedAgent?.isOnline, includeSystem]);

  const loadTasks = useCallback(async () => {
    if (!selectedAgent) return;
    setLoadingTasks(true);
    setError(null);
    try {
      const result = await executeCommand(
        selectedAgent.agentId, 'task_list',
        { includeSystem },
        { maxWait: 60000, timeout: 60 }
      );

      if (result.status === 'completed' && result.parsedOutput?.tasks) {
        setTasks(result.parsedOutput.tasks);
      } else {
        setError(result.error || 'Failed to load scheduled tasks');
        setTasks([]);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || 'Failed to load tasks');
      setTasks([]);
    } finally {
      setLoadingTasks(false);
    }
  }, [selectedAgent, includeSystem]);

  const filtered = tasks.filter(t => {
    if (stateFilter && t.State !== stateFilter) return false;
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      t.Name?.toLowerCase().includes(q) ||
      t.Path?.toLowerCase().includes(q) ||
      t.Description?.toLowerCase().includes(q)
    );
  });

  const stateCounts = {
    total: tasks.length,
    ready: tasks.filter(t => t.State === 'Ready').length,
    running: tasks.filter(t => t.State === 'Running').length,
    disabled: tasks.filter(t => t.State === 'Disabled').length,
  };

  // Validate selectedAgent is in current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  if (!hasScheduledTasks) {
    return <FeatureGate feature="scheduledTasks" featureLabel="Scheduled Tasks" currentPlan={plan} />;
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} spacing={2} mb={2}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2rem' } }}>
            Scheduled Tasks
          </Typography>
          <Typography variant="body2" color="text.secondary" mt={0.5}>
            Windows Task Scheduler
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Agent</InputLabel>
            <Select
              value={agentInList ? selectedAgent!.agentId : ''}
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
            <span>
              <IconButton
                onClick={loadTasks}
                size="small"
                disabled={loadingTasks || !selectedAgent?.isOnline}
                sx={{ border: '1px solid', borderColor: 'divider' }}
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Stats */}
      {tasks.length > 0 && (
        <Grid container spacing={2} mb={2}>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center' }}>
              <Typography variant="h5" fontWeight={700}>{stateCounts.total}</Typography>
              <Typography variant="caption" color="text.secondary">Total</Typography>
            </Paper>
          </Grid>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #10b981' }}>
              <Typography variant="h5" fontWeight={700} color="#10b981">{stateCounts.ready}</Typography>
              <Typography variant="caption" color="text.secondary">Ready</Typography>
            </Paper>
          </Grid>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #3b82f6' }}>
              <Typography variant="h5" fontWeight={700} color="#3b82f6">{stateCounts.running}</Typography>
              <Typography variant="caption" color="text.secondary">Running</Typography>
            </Paper>
          </Grid>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #6b7280' }}>
              <Typography variant="h5" fontWeight={700} color="#6b7280">{stateCounts.disabled}</Typography>
              <Typography variant="caption" color="text.secondary">Disabled</Typography>
            </Paper>
          </Grid>
        </Grid>
      )}

      {/* Filters */}
      <Paper sx={{ px: 2, py: 1.5, mb: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <FormControl size="small" sx={{ minWidth: 120 }}>
          <InputLabel>Status</InputLabel>
          <Select value={stateFilter} label="Status" onChange={(e) => setStateFilter(e.target.value)}>
            <MenuItem value="">All</MenuItem>
            <MenuItem value="Ready">Ready</MenuItem>
            <MenuItem value="Running">Running</MenuItem>
            <MenuItem value="Disabled">Disabled</MenuItem>
          </Select>
        </FormControl>

        <FormControlLabel
          control={
            <Switch
              checked={includeSystem}
              onChange={(e) => setIncludeSystem(e.target.checked)}
              size="small"
            />
          }
          label={<Typography variant="body2">Include system tasks</Typography>}
        />

        <Box sx={{ flexGrow: 1 }} />

        <TextField
          placeholder="Search tasks..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          size="small"
          sx={{ width: 250 }}
          slotProps={{
            input: {
              startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 16 }} /></InputAdornment>,
              sx: { height: 36, fontSize: 13 },
            },
          }}
        />
      </Paper>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      {!selectedAgent ? (
        <Alert severity="info">No agents found.</Alert>
      ) : !selectedAgent.isOnline ? (
        <Alert severity="warning">Agent is offline.</Alert>
      ) : loadingTasks && tasks.length === 0 ? (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600 }}>Name</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Path</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Status</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Last Run</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Next Run</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Result</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton width={180} /></TableCell>
                  <TableCell><Skeleton width={120} /></TableCell>
                  <TableCell><Skeleton width={60} /></TableCell>
                  <TableCell><Skeleton width={140} /></TableCell>
                  <TableCell><Skeleton width={140} /></TableCell>
                  <TableCell><Skeleton width={60} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <>
          <TableContainer component={Paper}>
            <Table size="small" sx={{ minWidth: 900 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>Name</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 180 }}>Path</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 90 }}>Status</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 160 }}>Last Run</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 160 }}>Next Run</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 100 }}>Result</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        {searchQuery || stateFilter ? 'No matching tasks' : 'No scheduled tasks found'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((task, idx) => {
                    const resultInfo = getResultText(task.LastResult);
                    return (
                      <TableRow key={idx} hover>
                        <TableCell>
                          <Stack spacing={0}>
                            <Typography variant="body2" fontWeight={500} sx={{ fontSize: 13 }}>
                              {task.Name}
                            </Typography>
                            {task.Description && (
                              <Typography variant="caption" color="text.secondary" noWrap sx={{ maxWidth: 300 }}>
                                {task.Description}
                              </Typography>
                            )}
                          </Stack>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 12, fontFamily: 'monospace' }} noWrap>
                            {task.Path}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={task.State}
                            size="small"
                            sx={{
                              height: 22,
                              fontSize: 11,
                              fontWeight: 600,
                              bgcolor: `${stateColors[task.State] || '#6b7280'}18`,
                              color: stateColors[task.State] || '#6b7280',
                              border: `1px solid ${stateColors[task.State] || '#6b7280'}33`,
                            }}
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                            {formatDateTime(task.LastRunTime)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                            {formatDateTime(task.NextRunTime)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontSize: 12, color: resultInfo.color, fontFamily: 'monospace' }}>
                            {resultInfo.text}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
            Showing {filtered.length} of {tasks.length} tasks
          </Typography>
        </>
      )}
    </Box>
  );
}
