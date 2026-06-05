import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Box,
  Grid,
  Typography,
  Stack,
  CircularProgress,
  Alert,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  LinearProgress,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import {
  Memory as MemoryIcon,
  Speed as SpeedIcon,
  Storage as StorageIcon,
  NetworkCheck as NetworkIcon,
  Circle as CircleIcon,
} from '@mui/icons-material';
import StatCard from '../components/StatCard';
import ChartCard from '../components/ChartCard';
import { useStore } from '../store/useStore';
import { analyticsApi } from '../services/api';
import { signalRService } from '../services/signalr';
import { formatBytes, formatPercent, formatTimeAgo } from '../utils/format';

export default function Dashboard() {
  const { agents, selectedAgent, dashboardData, loading, error, currentProject } = useStore();
  const { setSelectedAgent, setDashboardData, setError } = useStore();
  const [topProcesses, setTopProcesses] = useState<any[]>([]);
  const [timeRange, setTimeRange] = useState<string>('1h');
  const prevAgentRef = useRef<string | null>(null);
  const loadDashboardRef = useRef<(agentId: string) => void>(() => {});

  const getTimeRangeParams = useCallback(() => {
    const to = new Date().toISOString();
    const now = Date.now();
    const hours: Record<string, number> = { '1h': 1, '6h': 6, '24h': 24, '7d': 168 };
    const from = new Date(now - (hours[timeRange] || 1) * 3600000).toISOString();
    return { from, to };
  }, [timeRange]);

  // Reload when time range changes
  useEffect(() => {
    if (selectedAgent) {
      setDashboardData(null);
      loadDashboardData(selectedAgent.agentId);
    }
  }, [timeRange]);

  // Load dashboard data when agent changes + SignalR subscription
  useEffect(() => {
    if (selectedAgent) {
      const agentId = selectedAgent.agentId;

      loadDashboardRef.current(agentId);
      loadTopProcesses(agentId);

      // Unsubscribe from previous agent
      if (prevAgentRef.current && prevAgentRef.current !== agentId) {
        signalRService.unsubscribeFromAgent(prevAgentRef.current);
      }
      prevAgentRef.current = agentId;

      // Subscribe to new agent via SignalR
      signalRService.subscribeToAgent(agentId);

      const unsub = signalRService.onSystemMetrics((incomingAgentId) => {
        if (incomingAgentId === agentId) {
          loadDashboardRef.current(agentId);
          loadTopProcesses(agentId);
        }
      });

      // Fallback polling every 30s
      const interval = setInterval(() => {
        loadDashboardRef.current(agentId);
        loadTopProcesses(agentId);
      }, 30000);

      return () => {
        clearInterval(interval);
        unsub();
      };
    }
  }, [selectedAgent?.agentId]);

  const loadDashboardData = useCallback(async (agentId: string) => {
    try {
      const { from, to } = getTimeRangeParams();
      const response = await analyticsApi.getDashboard(agentId, from, to);
      setDashboardData(response.data);
      setError(null);
    } catch (err: any) {
      console.error('Failed to load dashboard data:', err);
      setError(err.message || 'Failed to load dashboard data');
    }
  }, [getTimeRangeParams]);

  // Keep ref in sync so callbacks always use latest time range
  loadDashboardRef.current = loadDashboardData;

  const loadTopProcesses = async (agentId: string) => {
    try {
      const response = await analyticsApi.getTopProcesses(agentId);
      setTopProcesses(response.data.slice(0, 10));
    } catch (err: any) {
      console.error('Failed to load top processes:', err);
    }
  };

  const handleAgentChange = (agentId: string) => {
    const agent = agents.find(a => a.agentId === agentId);
    if (agent) {
      setDashboardData(null);
      setSelectedAgent(agent);
    }
  };

  // Ensure selectedAgent is valid within current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  if (agents.length === 0) {
    return (
      <Box>
        <Alert severity="info">
          {currentProject
            ? `No agents in project "${currentProject.name}". Add agents via the Projects page or switch to "My Agents".`
            : 'No agents found. Go to Agents page and create a connection code to register your first agent.'}
        </Alert>
      </Box>
    );
  }

  if (!selectedAgent || !agentInList) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
        <CircularProgress />
      </Box>
    );
  }

  const stats = dashboardData?.systemStats;

  return (
    <Box>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'stretch', md: 'center' }}
        spacing={2}
        mb={4}
      >
        <Box>
          <Typography variant="h4" fontWeight={700} gutterBottom sx={{ fontSize: { xs: '1.5rem', sm: '2.125rem' } }}>
            System Overview
          </Typography>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Chip
              icon={<CircleIcon sx={{ fontSize: 10 }} />}
              label={selectedAgent.isOnline ? 'Online' : 'Offline'}
              size="small"
              color={selectedAgent.isOnline ? 'success' : 'error'}
              sx={{ fontWeight: 500 }}
            />
            <Typography variant="body2" color="text.secondary">
              Last seen: {formatTimeAgo(selectedAgent.lastSeenAt)}
            </Typography>
            {currentProject && (
              <Chip
                label={currentProject.name}
                size="small"
                variant="outlined"
                sx={{ fontWeight: 500 }}
              />
            )}
            <Chip
              label={`${stats?.processCount || 0} processes`}
              size="small"
              variant="outlined"
            />
          </Stack>
        </Box>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
          {/* Time Range Selector */}
          <ToggleButtonGroup
            value={timeRange}
            exclusive
            onChange={(_, val) => val && setTimeRange(val)}
            size="small"
            sx={{
              '& .MuiToggleButton-root': {
                px: 2,
                py: 0.5,
                fontSize: '0.8rem',
                fontWeight: 600,
              },
            }}
          >
            <ToggleButton value="1h">1H</ToggleButton>
            <ToggleButton value="6h">6H</ToggleButton>
            <ToggleButton value="24h">24H</ToggleButton>
            <ToggleButton value="7d">7D</ToggleButton>
          </ToggleButtonGroup>

          {/* Agent Selector */}
          <FormControl sx={{ minWidth: { xs: '100%', sm: 250, md: 300 } }}>
            <InputLabel>Select Agent</InputLabel>
            <Select
              value={selectedAgent.agentId}
              label="Select Agent"
              onChange={(e) => handleAgentChange(e.target.value)}
            >
              {agents.map((agent) => (
                <MenuItem key={agent.agentId} value={agent.agentId}>
                  <Stack direction="row" spacing={1} alignItems="center" width="100%">
                    <CircleIcon
                      sx={{
                        fontSize: 10,
                        color: agent.isOnline ? '#10b981' : '#ef4444',
                      }}
                    />
                    <span>{agent.name || agent.hostname || agent.agentId}</span>
                  </Stack>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Stack>
      </Stack>

      {/* Stats Cards */}
      <Grid container spacing={3} mb={4}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            title="CPU Usage"
            value={formatPercent(stats?.currentCpu || 0)}
            subtitle={`Avg: ${formatPercent(stats?.averageCpu || 0)}`}
            icon={<SpeedIcon />}
            color="primary"
            trend={{
              value: 2.5,
              isPositive: false,
            }}
          />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            title="Memory Usage"
            value={formatPercent(stats?.currentMemory || 0)}
            subtitle={`Avg: ${formatPercent(stats?.averageMemory || 0)}`}
            icon={<MemoryIcon />}
            color="secondary"
            trend={{
              value: 1.2,
              isPositive: true,
            }}
          />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            title="Disk Usage"
            value={formatPercent(stats?.currentDiskUsage || 0)}
            subtitle="Disk space used"
            icon={<StorageIcon />}
            color="warning"
          />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            title="Network"
            value={formatBytes(stats?.networkBytesPerSec || 0) + '/s'}
            subtitle="Current throughput"
            icon={<NetworkIcon />}
            color="success"
          />
        </Grid>
      </Grid>

      {/* Charts */}
      <Grid container spacing={3} mb={4}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard
            title="CPU Usage"
            subtitle="Real-time CPU usage percentage"
            data={
              dashboardData?.cpuTimeSeries.map((point) => ({
                timestamp: point.timestamp,
                value: point.value,
              })) || []
            }
            color="#3b82f6"
            height={300}
            suffix="%"
          />
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard
            title="Memory Usage"
            subtitle="Real-time memory usage percentage"
            data={
              dashboardData?.memoryTimeSeries.map((point) => ({
                timestamp: point.timestamp,
                value: point.value,
              })) || []
            }
            color="#8b5cf6"
            height={300}
            suffix="%"
          />
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard
            title="Disk I/O"
            subtitle="Disk read/write operations"
            data={
              dashboardData?.diskTimeSeries.map((point) => ({
                timestamp: point.timestamp,
                value: point.value,
              })) || []
            }
            color="#f59e0b"
            height={300}
            suffix=" MB/s"
          />
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard
            title="Network Traffic"
            subtitle="Network bytes sent/received"
            data={
              dashboardData?.networkTimeSeries.map((point) => ({
                timestamp: point.timestamp,
                value: point.value,
              })) || []
            }
            color="#10b981"
            height={300}
            suffix=" KB/s"
          />
        </Grid>
      </Grid>

      {/* Top Processes Table */}
      <Paper sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={3}>
          <Box>
            <Typography variant="h6" fontWeight={600} gutterBottom>
              Top Processes by CPU
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Highest resource consuming processes
            </Typography>
          </Box>
          <Chip
            label="Real-time"
            size="small"
            color="primary"
            variant="outlined"
            icon={<CircleIcon sx={{ fontSize: 10 }} />}
          />
        </Stack>

        <TableContainer sx={{ overflowX: 'auto' }}>
          <Table sx={{ minWidth: { xs: 380, sm: 600 } }}>
            <TableHead>
              <TableRow>
                <TableCell><strong>Process Name</strong></TableCell>
                <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}><strong>PID</strong></TableCell>
                <TableCell align="right"><strong>CPU %</strong></TableCell>
                <TableCell align="right"><strong>Memory</strong></TableCell>
                <TableCell sx={{ minWidth: { xs: 80, sm: 150 }, display: { xs: 'none', md: 'table-cell' } }}><strong>Usage</strong></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {topProcesses.map((proc, index) => (
                <TableRow key={`${proc.pid}-${index}`} hover>
                  <TableCell>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Box
                        sx={{
                          width: 24,
                          height: 24,
                          borderRadius: 1,
                          bgcolor: index < 3 ? 'primary.main' : 'action.hover',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: index < 3 ? 'white' : 'text.secondary',
                          flexShrink: 0,
                        }}
                      >
                        {index + 1}
                      </Box>
                      <Typography variant="body2" fontWeight={500} noWrap>
                        {proc.name}
                      </Typography>
                    </Stack>
                  </TableCell>
                  <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                    <Typography variant="body2" color="text.secondary">
                      {proc.pid}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Chip
                      label={`${proc.cpuPercent.toFixed(1)}%`}
                      size="small"
                      color={proc.cpuPercent > 50 ? 'error' : proc.cpuPercent > 25 ? 'warning' : 'success'}
                      sx={{ minWidth: 60, fontWeight: 600 }}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2">
                      {formatBytes(proc.memoryMb * 1024 * 1024)}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                    <Stack spacing={0.5}>
                      <LinearProgress
                        variant="determinate"
                        value={Math.min(proc.cpuPercent, 100)}
                        color={proc.cpuPercent > 50 ? 'error' : proc.cpuPercent > 25 ? 'warning' : 'primary'}
                        sx={{ height: 6, borderRadius: 3 }}
                      />
                      <Typography variant="caption" color="text.secondary" align="right">
                        {proc.cpuPercent > 50 ? 'High' : proc.cpuPercent > 25 ? 'Medium' : 'Low'}
                      </Typography>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {topProcesses.length === 0 && (
          <Box textAlign="center" py={4}>
            <Typography color="text.secondary">
              No process data available
            </Typography>
          </Box>
        )}
      </Paper>

      {/* System Info Footer */}
      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, md: 3 }}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              HOSTNAME
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {selectedAgent.hostname || 'N/A'}
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, md: 3 }}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              OS VERSION
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {selectedAgent.osVersion || 'N/A'}
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, md: 3 }}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              UPTIME
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {formatTimeAgo(selectedAgent.firstSeenAt)}
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, md: 3 }}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              TOTAL PROCESSES
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {stats?.processCount || 0}
            </Typography>
          </Grid>
        </Grid>
      </Paper>
    </Box>
  );
}
