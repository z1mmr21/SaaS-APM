import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Box, Typography, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Paper, CircularProgress, Alert, Select,
  MenuItem, FormControl, InputLabel, TextField, InputAdornment,
  IconButton, Tooltip, Chip, Skeleton, Dialog, DialogTitle,
  DialogContent, DialogActions, Button, Grid,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Circle as CircleIcon,
  Search as SearchIcon,
  Error as ErrorIcon,
  Warning as WarningIcon,
  Info as InfoIcon,
  BugReport as CriticalIcon,
  Visibility as ViewIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useSubscription } from '../hooks/useSubscription';
import { executeCommand } from '../services/api';
import FeatureGate from '../components/FeatureGate';

interface EventEntry {
  TimeCreated: string;
  LevelDisplayName: string;
  ProviderName: string;
  Id: number;
  Message: string;
}

const levelColors: Record<string, string> = {
  Error: '#ef4444',
  Warning: '#f59e0b',
  Information: '#3b82f6',
  Critical: '#dc2626',
  Verbose: '#6b7280',
};

const levelIcons: Record<string, React.ReactNode> = {
  Error: <ErrorIcon sx={{ fontSize: 16, color: '#ef4444' }} />,
  Warning: <WarningIcon sx={{ fontSize: 16, color: '#f59e0b' }} />,
  Information: <InfoIcon sx={{ fontSize: 16, color: '#3b82f6' }} />,
  Critical: <CriticalIcon sx={{ fontSize: 16, color: '#dc2626' }} />,
};

export default function EventLog() {
  const { agents, selectedAgent } = useStore();
  const { setSelectedAgent } = useStore();
  const { hasEventLog, plan } = useSubscription();

  const [events, setEvents] = useState<EventEntry[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Filters
  const [logName, setLogName] = useState('System');
  const [levelFilter, setLevelFilter] = useState('');
  const [maxEvents, setMaxEvents] = useState(100);

  // Detail dialog
  const [selectedEvent, setSelectedEvent] = useState<EventEntry | null>(null);

  // Stats
  const [stats, setStats] = useState({ errors: 0, warnings: 0, info: 0 });

  const lastLoadKeyRef = useRef('');
  useEffect(() => {
    if (!selectedAgent?.isOnline) return;
    const key = `${selectedAgent.agentId}-${logName}-${levelFilter}-${maxEvents}`;
    if (key === lastLoadKeyRef.current) return;
    lastLoadKeyRef.current = key;
    loadEvents();
  }, [selectedAgent?.agentId, selectedAgent?.isOnline, logName, levelFilter, maxEvents]);

  const loadEvents = useCallback(async () => {
    if (!selectedAgent) return;
    setLoadingEvents(true);
    setError(null);
    try {
      const payload: Record<string, any> = { logName, count: maxEvents };
      if (levelFilter) payload.level = levelFilter;

      const result = await executeCommand(
        selectedAgent.agentId, 'event_log', payload,
        { maxWait: 30000, timeout: 30 }
      );

      if (result.status === 'completed' && result.parsedOutput?.events) {
        const evts: EventEntry[] = result.parsedOutput.events;
        setEvents(evts);
        setStats({
          errors: evts.filter(e => e.LevelDisplayName === 'Error' || e.LevelDisplayName === 'Critical').length,
          warnings: evts.filter(e => e.LevelDisplayName === 'Warning').length,
          info: evts.filter(e => e.LevelDisplayName === 'Information').length,
        });
      } else {
        setError(result.error || 'Failed to load event log');
        setEvents([]);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || 'Failed to load event log');
      setEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  }, [selectedAgent, logName, levelFilter, maxEvents]);

  const filtered = events.filter(e => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      e.ProviderName?.toLowerCase().includes(q) ||
      e.Message?.toLowerCase().includes(q) ||
      String(e.Id).includes(q)
    );
  });

  const formatTime = (ts: string) => {
    if (!ts) return '';
    try {
      // PowerShell returns "/Date(ms)/" format
      const match = ts.match(/\/Date\((\d+)\)\//);
      if (match) {
        return new Date(parseInt(match[1])).toLocaleString();
      }
      return new Date(ts).toLocaleString();
    } catch {
      return ts;
    }
  };

  // Validate selectedAgent is in current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  if (!hasEventLog) {
    return <FeatureGate feature="eventLog" featureLabel="Event Log" currentPlan={plan} />;
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} spacing={2} mb={2}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2rem' } }}>
            Event Log
          </Typography>
          <Typography variant="body2" color="text.secondary" mt={0.5}>
            Windows Event Log viewer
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
                onClick={loadEvents}
                size="small"
                disabled={loadingEvents || !selectedAgent?.isOnline}
                sx={{ border: '1px solid', borderColor: 'divider' }}
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Stats cards */}
      {events.length > 0 && (
        <Grid container spacing={2} mb={2}>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #6b7280' }}>
              <Typography variant="h5" fontWeight={700} color="#6b7280">{events.length}</Typography>
              <Typography variant="caption" color="text.secondary">Total</Typography>
            </Paper>
          </Grid>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #ef4444' }}>
              <Typography variant="h5" fontWeight={700} color="#ef4444">{stats.errors}</Typography>
              <Typography variant="caption" color="text.secondary">Errors</Typography>
            </Paper>
          </Grid>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #f59e0b' }}>
              <Typography variant="h5" fontWeight={700} color="#f59e0b">{stats.warnings}</Typography>
              <Typography variant="caption" color="text.secondary">Warnings</Typography>
            </Paper>
          </Grid>
          <Grid size={{ xs: 3 }}>
            <Paper sx={{ p: 1.5, textAlign: 'center', borderLeft: '3px solid #3b82f6' }}>
              <Typography variant="h5" fontWeight={700} color="#3b82f6">{stats.info}</Typography>
              <Typography variant="caption" color="text.secondary">Information</Typography>
            </Paper>
          </Grid>
        </Grid>
      )}

      {/* Filters */}
      <Paper sx={{ px: 2, py: 1.5, mb: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <FormControl size="small" sx={{ minWidth: 130 }}>
          <InputLabel>Log</InputLabel>
          <Select value={logName} label="Log" onChange={(e) => setLogName(e.target.value)}>
            <MenuItem value="System">System</MenuItem>
            <MenuItem value="Application">Application</MenuItem>
            <MenuItem value="Security">Security</MenuItem>
            <MenuItem value="Setup">Setup</MenuItem>
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 130 }}>
          <InputLabel>Level</InputLabel>
          <Select value={levelFilter} label="Level" onChange={(e) => setLevelFilter(e.target.value)}>
            <MenuItem value="">All</MenuItem>
            <MenuItem value="critical">Critical</MenuItem>
            <MenuItem value="error">Error</MenuItem>
            <MenuItem value="warning">Warning</MenuItem>
            <MenuItem value="information">Information</MenuItem>
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 100 }}>
          <InputLabel>Count</InputLabel>
          <Select value={maxEvents} label="Count" onChange={(e) => setMaxEvents(Number(e.target.value))}>
            <MenuItem value={50}>50</MenuItem>
            <MenuItem value={100}>100</MenuItem>
            <MenuItem value={200}>200</MenuItem>
            <MenuItem value={500}>500</MenuItem>
          </Select>
        </FormControl>

        <Box sx={{ flexGrow: 1 }} />

        <TextField
          placeholder="Search events..."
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
      ) : loadingEvents && events.length === 0 ? (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600 }}>Level</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Time</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Source</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Event ID</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Message</TableCell>
                <TableCell sx={{ fontWeight: 600 }} align="center">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {Array.from({ length: 10 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton width={60} /></TableCell>
                  <TableCell><Skeleton width={140} /></TableCell>
                  <TableCell><Skeleton width={120} /></TableCell>
                  <TableCell><Skeleton width={50} /></TableCell>
                  <TableCell><Skeleton width={300} /></TableCell>
                  <TableCell align="center"><Skeleton width={30} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <>
          <TableContainer component={Paper}>
            <Table size="small" sx={{ minWidth: 800 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600, width: 100 }}>Level</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 170 }}>Time</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 180 }}>Source</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 80 }}>Event ID</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Message</TableCell>
                  <TableCell sx={{ fontWeight: 600, width: 60 }} align="center" />
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        {searchQuery ? 'No matching events' : 'No events found'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((event, idx) => (
                    <TableRow key={idx} hover sx={{ '&:hover .row-actions': { opacity: 1 } }}>
                      <TableCell>
                        <Chip
                          icon={(levelIcons[event.LevelDisplayName] as React.ReactElement) || undefined}
                          label={event.LevelDisplayName || 'Unknown'}
                          size="small"
                          sx={{
                            height: 22,
                            fontSize: 11,
                            fontWeight: 600,
                            bgcolor: `${levelColors[event.LevelDisplayName] || '#6b7280'}18`,
                            color: levelColors[event.LevelDisplayName] || '#6b7280',
                            border: `1px solid ${levelColors[event.LevelDisplayName] || '#6b7280'}33`,
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                          {formatTime(event.TimeCreated)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontSize: 12 }} noWrap>
                          {event.ProviderName}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontSize: 12, fontFamily: 'monospace' }}>
                          {event.Id}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontSize: 12, maxWidth: 400 }} noWrap>
                          {event.Message?.split('\n')[0] || ''}
                        </Typography>
                      </TableCell>
                      <TableCell align="center">
                        <IconButton
                          size="small"
                          className="row-actions"
                          sx={{ opacity: 0, transition: 'opacity 0.15s' }}
                          onClick={() => setSelectedEvent(event)}
                        >
                          <ViewIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
            Showing {filtered.length} of {events.length} events
          </Typography>
        </>
      )}

      {/* Event Detail Dialog */}
      <Dialog open={!!selectedEvent} onClose={() => setSelectedEvent(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} alignItems="center">
            {selectedEvent && levelIcons[selectedEvent.LevelDisplayName]}
            <Typography fontWeight={600}>Event Details</Typography>
          </Stack>
          {selectedEvent && (
            <Chip
              label={selectedEvent.LevelDisplayName}
              size="small"
              sx={{
                fontWeight: 600,
                bgcolor: `${levelColors[selectedEvent.LevelDisplayName] || '#6b7280'}18`,
                color: levelColors[selectedEvent.LevelDisplayName] || '#6b7280',
              }}
            />
          )}
        </DialogTitle>
        <DialogContent dividers>
          {selectedEvent && (
            <Stack spacing={2}>
              <Grid container spacing={2}>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Source</Typography>
                  <Typography variant="body2" fontWeight={500}>{selectedEvent.ProviderName}</Typography>
                </Grid>
                <Grid size={{ xs: 3 }}>
                  <Typography variant="caption" color="text.secondary">Event ID</Typography>
                  <Typography variant="body2" fontWeight={500} fontFamily="monospace">{selectedEvent.Id}</Typography>
                </Grid>
                <Grid size={{ xs: 3 }}>
                  <Typography variant="caption" color="text.secondary">Time</Typography>
                  <Typography variant="body2" fontWeight={500}>{formatTime(selectedEvent.TimeCreated)}</Typography>
                </Grid>
              </Grid>
              <Box>
                <Typography variant="caption" color="text.secondary" mb={0.5} display="block">Message</Typography>
                <Box
                  component="pre"
                  sx={{
                    fontFamily: '"Cascadia Code", "Fira Code", monospace',
                    fontSize: 12,
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    m: 0,
                    p: 2,
                    bgcolor: '#0d1117',
                    borderRadius: 1,
                    maxHeight: '40vh',
                    overflow: 'auto',
                  }}
                >
                  {selectedEvent.Message || '(no message)'}
                </Box>
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelectedEvent(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
