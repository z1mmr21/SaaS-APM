import { useEffect, useState, useRef, useCallback } from 'react';
import {
  Box, Typography, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Paper, Chip, CircularProgress, Alert, Select,
  MenuItem, FormControl, InputLabel, TextField, InputAdornment,
  IconButton, Tooltip, LinearProgress, Dialog, DialogTitle,
  DialogContent, DialogContentText, DialogActions, Button, Snackbar,
  ToggleButtonGroup, ToggleButton,
} from '@mui/material';
import {
  Search as SearchIcon,
  Refresh as RefreshIcon,
  Circle as CircleIcon,
  Stop as StopIcon,
  Memory as MemoryIcon,
  Speed as CpuIcon,
  Apps as AppsIcon,
  ArrowUpward as ArrowUpIcon,
  ArrowDownward as ArrowDownIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useProjectRole } from '../hooks/useProjectRole';
import { useSubscription } from '../hooks/useSubscription';
import { analyticsApi, remoteControlApi } from '../services/api';
import { signalRService } from '../services/signalr';
import { formatBytes } from '../utils/format';
import type { TopProcess } from '../types';

type SortField = 'pid' | 'name' | 'cpuPercent' | 'memoryMb' | 'username';
type SortDir = 'asc' | 'desc';

function SummaryCard({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: string; color: string }) {
  return (
    <Paper sx={{ p: 2, flex: 1, minWidth: 140 }}>
      <Stack direction="row" spacing={1.5} alignItems="center">
        <Box sx={{ color, display: 'flex' }}>{icon}</Box>
        <Box>
          <Typography variant="caption" color="text.secondary">{label}</Typography>
          <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.2 }}>{value}</Typography>
        </Box>
      </Stack>
    </Paper>
  );
}

export default function TaskManager() {
  const { agents, selectedAgent } = useStore();
  const { setSelectedAgent } = useStore();
  const { canKillProcess } = useProjectRole();
  const { hasProcessKill } = useSubscription();
  const [error, setError] = useState<string | null>(null);
  const [processes, setProcesses] = useState<TopProcess[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('cpuPercent');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [processLimit, setProcessLimit] = useState<number>(50);
  const [killDialog, setKillDialog] = useState<TopProcess | null>(null);
  const [snackbar, setSnackbar] = useState<{ message: string; severity: 'success' | 'error' } | null>(null);
  const [killing, setKilling] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const prevAgentRef = useRef<string | null>(null);
  const processLimitRef = useRef(processLimit);
  processLimitRef.current = processLimit;
  const lastFetchRef = useRef(0);

  useEffect(() => {
    if (selectedAgent) {
      const agentId = selectedAgent.agentId;
      sessionReady.current = false;
      loadProcesses(agentId);

      if (prevAgentRef.current && prevAgentRef.current !== agentId) {
        signalRService.unsubscribeFromAgent(prevAgentRef.current);
      }
      prevAgentRef.current = agentId;
      signalRService.subscribeToAgent(agentId);

      // Throttled: ignore SignalR pushes if last fetch was < 10s ago
      const unsub = signalRService.onProcessMetrics((incomingAgentId) => {
        if (incomingAgentId === agentId && Date.now() - lastFetchRef.current > 10000) {
          loadProcesses(agentId);
        }
      });

      const interval = setInterval(() => loadProcesses(agentId), 30000);
      return () => {
        clearInterval(interval);
        unsub();
      };
    }
  }, [selectedAgent?.agentId]);

  // Reload when limit changes
  useEffect(() => {
    if (selectedAgent) loadProcesses(selectedAgent.agentId);
  }, [processLimit]);

  const loadProcesses = async (agentId: string) => {
    try {
      lastFetchRef.current = Date.now();
      const response = await analyticsApi.getTopProcesses(agentId, processLimitRef.current);
      setProcesses(response.data);
      setLastUpdate(new Date());
      setError(null);
    } catch (err: any) {
      console.error('Failed to load processes:', err);
    }
  };

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortDir(field === 'name' || field === 'username' ? 'asc' : 'desc');
    }
  };

  const sessionReady = useRef(false);

  const ensureSession = async (agentId: string) => {
    if (sessionReady.current) return;
    try {
      await remoteControlApi.startSession(agentId, 60);
    } catch (err: any) {
      if (err?.response?.status === 409) { /* already exists */ }
      else throw err;
    }
    sessionReady.current = true;
  };

  const waitForResult = async (agentId: string, commandId: number, maxWait = 8000): Promise<{ status: string; output?: string; error?: string }> => {
    const start = Date.now();
    while (Date.now() - start < maxWait) {
      await new Promise(r => setTimeout(r, 500));
      try {
        const res = await remoteControlApi.getCommand(agentId, commandId);
        if (res.data.status === 'completed' || res.data.status === 'failed') {
          return res.data;
        }
      } catch { /* ignore polling errors */ }
    }
    return { status: 'timeout' };
  };

  const handleKill = async () => {
    if (!killDialog || !selectedAgent) return;
    setKilling(true);
    try {
      await ensureSession(selectedAgent.agentId);
      const sendRes = await remoteControlApi.sendCommand(selectedAgent.agentId, 'kill_process', { pid: killDialog.pid }, 10);
      const commandId = sendRes.data.commandId;

      const result = await waitForResult(selectedAgent.agentId, commandId);
      if (result.status === 'completed') {
        setSnackbar({ message: `Process ${killDialog.name} (PID: ${killDialog.pid}) terminated`, severity: 'success' });
        setTimeout(() => loadProcesses(selectedAgent.agentId), 500);
      } else if (result.status === 'failed') {
        setSnackbar({ message: `Failed: ${result.error || 'Unknown error'}`, severity: 'error' });
      } else {
        setSnackbar({ message: `Command sent but no response from agent`, severity: 'error' });
      }
    } catch (err: any) {
      setSnackbar({ message: `Failed to kill process: ${err?.response?.data?.error || err.message}`, severity: 'error' });
    } finally {
      setKilling(false);
      setKillDialog(null);
    }
  };

  const filteredProcesses = processes
    .filter(p =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.pid.toString().includes(searchQuery)
    )
    .sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      const field = sortBy;
      if (field === 'name' || field === 'username') {
        return dir * (a[field] || '').localeCompare(b[field] || '');
      }
      return dir * ((a[field] as number) - (b[field] as number));
    });

  // Summary stats
  const totalCpu = processes.reduce((s, p) => s + p.cpuPercent, 0);
  const totalMemory = processes.reduce((s, p) => s + p.memoryMb, 0);
  const maxCpuProcess = processes.length > 0
    ? processes.reduce((max, p) => p.cpuPercent > max.cpuPercent ? p : max)
    : null;

  const SortableHeader = ({ field, label, align = 'left' }: { field: SortField; label: string; align?: 'left' | 'right' }) => (
    <TableCell
      align={align}
      sx={{ fontWeight: 600, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap', '&:hover': { color: 'primary.main' } }}
      onClick={() => handleSort(field)}
    >
      <Stack direction="row" spacing={0.5} alignItems="center" justifyContent={align === 'right' ? 'flex-end' : 'flex-start'}>
        <span>{label}</span>
        {sortBy === field && (
          sortDir === 'asc' ? <ArrowUpIcon sx={{ fontSize: 16 }} /> : <ArrowDownIcon sx={{ fontSize: 16 }} />
        )}
      </Stack>
    </TableCell>
  );

  // Validate selectedAgent is in current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  if (agents.length === 0) {
    return <Alert severity="info">No agents found. Please start an agent to see processes.</Alert>;
  }

  if (!selectedAgent || !agentInList) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} spacing={2} mb={3}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2rem' } }}>
            Task Manager
          </Typography>
          <Stack direction="row" spacing={1} alignItems="center" mt={0.5}>
            <Chip
              icon={<CircleIcon sx={{ fontSize: 10 }} />}
              label={selectedAgent.isOnline ? 'Live' : 'Offline'}
              size="small"
              color={selectedAgent.isOnline ? 'success' : 'error'}
            />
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
              value={agentInList ? selectedAgent!.agentId : ''}
              label="Agent"
              onChange={(e) => {
                const agent = agents.find(a => a.agentId === e.target.value);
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
            <IconButton onClick={() => loadProcesses(selectedAgent.agentId)} size="small"
              sx={{ border: '1px solid', borderColor: 'divider' }}>
              <RefreshIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Summary cards */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} mb={3}>
        <SummaryCard icon={<AppsIcon />} label="Processes" value={`${processes.length}`} color="#58a6ff" />
        <SummaryCard icon={<CpuIcon />} label="Total CPU" value={`${totalCpu.toFixed(1)}%`} color="#7ee787" />
        <SummaryCard icon={<MemoryIcon />} label="Total Memory" value={formatBytes(totalMemory * 1024 * 1024)} color="#bc8cff" />
        <SummaryCard
          icon={<CpuIcon />}
          label="Top Consumer"
          value={maxCpuProcess ? `${maxCpuProcess.name.substring(0, 15)}` : '—'}
          color="#ff7b72"
        />
      </Stack>

      {/* Filters row */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} mb={2} alignItems="center">
        <TextField
          placeholder="Search by name or PID..."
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
          value={String(processLimit)}
          exclusive
          onChange={(_, val) => val && setProcessLimit(Number(val))}
          size="small"
        >
          <ToggleButton value="25" sx={{ px: 1.5, fontSize: 12 }}>25</ToggleButton>
          <ToggleButton value="50" sx={{ px: 1.5, fontSize: 12 }}>50</ToggleButton>
          <ToggleButton value="100" sx={{ px: 1.5, fontSize: 12 }}>100</ToggleButton>
          <ToggleButton value="500" sx={{ px: 1.5, fontSize: 12 }}>All</ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {/* Process Table */}
      <TableContainer component={Paper} sx={{ bgcolor: 'background.paper' }}>
        <Table size="small" sx={{ minWidth: 600 }}>
          <TableHead>
            <TableRow>
              <SortableHeader field="pid" label="PID" />
              <SortableHeader field="name" label="Process" />
              <SortableHeader field="username" label="User" />
              <SortableHeader field="cpuPercent" label="CPU" align="right" />
              <SortableHeader field="memoryMb" label="Memory" align="right" />
              <TableCell align="center" sx={{ fontWeight: 600, width: 60 }}>Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredProcesses.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                  <Typography color="text.secondary">No processes found</Typography>
                </TableCell>
              </TableRow>
            ) : (
              filteredProcesses.map((process, idx) => (
                <TableRow
                  key={`${process.pid}-${process.name}-${idx}`}
                  hover
                  sx={{ '&:hover .kill-btn': { opacity: 1 } }}
                >
                  <TableCell>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 13 }}>
                      {process.pid}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" fontWeight={500} sx={{ fontSize: 13 }}>
                      {process.name}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
                      {process.username || '—'}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ minWidth: 130 }}>
                    <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end">
                      <Box sx={{ width: 60, mr: 0.5 }}>
                        <LinearProgress
                          variant="determinate"
                          value={Math.min(process.cpuPercent, 100)}
                          sx={{
                            height: 6,
                            borderRadius: 3,
                            bgcolor: 'rgba(255,255,255,0.05)',
                            '& .MuiLinearProgress-bar': {
                              borderRadius: 3,
                              bgcolor: process.cpuPercent > 80 ? '#ff7b72' : process.cpuPercent > 40 ? '#d29922' : '#58a6ff',
                            },
                          }}
                        />
                      </Box>
                      <Typography variant="body2" fontWeight={500} sx={{ fontSize: 13, minWidth: 45, textAlign: 'right' }}>
                        {process.cpuPercent.toFixed(1)}%
                      </Typography>
                    </Stack>
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2" fontWeight={500} sx={{ fontSize: 13 }}>
                      {formatBytes(process.memoryMb * 1024 * 1024)}
                    </Typography>
                  </TableCell>
                  <TableCell align="center">
                    {canKillProcess && hasProcessKill && (
                      <Tooltip title={`Kill ${process.name}`}>
                        <IconButton
                          className="kill-btn"
                          size="small"
                          onClick={() => setKillDialog(process)}
                          sx={{ opacity: 0, transition: 'opacity 0.15s', color: 'error.main' }}
                        >
                          <StopIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
        Showing {filteredProcesses.length} of {processes.length} processes
      </Typography>

      {/* Kill confirmation dialog */}
      <Dialog open={!!killDialog} onClose={() => setKillDialog(null)}>
        <DialogTitle>Terminate Process</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to kill <strong>{killDialog?.name}</strong> (PID: {killDialog?.pid})?
            This action cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setKillDialog(null)} disabled={killing}>Cancel</Button>
          <Button onClick={handleKill} color="error" variant="contained" disabled={killing}>
            {killing ? 'Killing...' : 'Kill Process'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={!!snackbar}
        autoHideDuration={4000}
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
