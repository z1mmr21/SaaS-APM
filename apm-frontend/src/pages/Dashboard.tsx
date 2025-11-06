import { useEffect, useState } from 'react';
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
} from '@mui/material';
import {
  Memory as MemoryIcon,
  Speed as SpeedIcon,
  Storage as StorageIcon,
  NetworkCheck as NetworkIcon,
  Circle as CircleIcon,
  TrendingUp as TrendingUpIcon,
  TrendingDown as TrendingDownIcon,
} from '@mui/icons-material';
import StatCard from '../components/StatCard';
import ChartCard from '../components/ChartCard';
import { useStore } from '../store/useStore';
import { agentsApi, analyticsApi } from '../services/api';
import { formatBytes, formatPercent, formatTimeAgo } from '../utils/format';

export default function Dashboard() {
  const { agents, selectedAgent, dashboardData, loading, error } = useStore();
  const { setAgents, setSelectedAgent, setDashboardData, setLoading, setError } = useStore();
  const [refreshInterval, setRefreshInterval] = useState<NodeJS.Timeout | null>(null);
  const [topProcesses, setTopProcesses] = useState<any[]>([]);

  // Загрузка списка агентов
  useEffect(() => {
    loadAgents();
  }, []);

  // Загрузка данных дашборда при выборе агента
  useEffect(() => {
    if (selectedAgent) {
      loadDashboardData(selectedAgent.agentId);
      loadTopProcesses(selectedAgent.agentId);
      
      // Auto-refresh каждые 10 секунд
      if (refreshInterval) {
        clearInterval(refreshInterval);
      }
      
      const interval = setInterval(() => {
        loadDashboardData(selectedAgent.agentId);
        loadTopProcesses(selectedAgent.agentId);
      }, 10000);
      
      setRefreshInterval(interval);
      
      return () => {
        if (interval) clearInterval(interval);
      };
    }
  }, [selectedAgent]);

  const loadAgents = async () => {
    try {
      setLoading(true);
      const response = await agentsApi.getAll();
      const agentsList = response.data;
      setAgents(agentsList);
      
      // Выбираем первого онлайн агента
      const onlineAgent = agentsList.find(a => a.isOnline);
      if (onlineAgent) {
        setSelectedAgent(onlineAgent);
      } else if (agentsList.length > 0) {
        setSelectedAgent(agentsList[0]);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load agents');
    } finally {
      setLoading(false);
    }
  };

  const loadDashboardData = async (agentId: string) => {
    try {
      const response = await analyticsApi.getDashboard(agentId);
      setDashboardData(response.data);
      setError(null);
    } catch (err: any) {
      console.error('Failed to load dashboard data:', err);
      setError(err.message || 'Failed to load dashboard data');
    }
  };

  const loadTopProcesses = async (agentId: string) => {
    try {
      const response = await analyticsApi.getTopProcesses(agentId);
      setTopProcesses(response.data.slice(0, 10)); // Top 10
    } catch (err: any) {
      console.error('Failed to load top processes:', err);
    }
  };

  const handleAgentChange = (agentId: string) => {
    const agent = agents.find(a => a.agentId === agentId);
    if (agent) {
      setSelectedAgent(agent);
    }
  };

  if (loading && !dashboardData) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
        <CircularProgress />
      </Box>
    );
  }

  if (error && !dashboardData) {
    return (
      <Box>
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      </Box>
    );
  }

  if (!selectedAgent) {
    return (
      <Box>
        <Alert severity="info">
          No agents found. Please start an agent to see monitoring data.
        </Alert>
      </Box>
    );
  }

  const stats = dashboardData?.systemStats;

  return (
    <Box>
      {/* Header */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={4}>
        <Box>
          <Typography variant="h4" fontWeight={700} gutterBottom>
            System Overview
          </Typography>
          <Stack direction="row" spacing={2} alignItems="center">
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
            <Chip 
              label={`${stats?.processCount || 0} processes`}
              size="small"
              variant="outlined"
            />
          </Stack>
        </Box>

        {/* Agent Selector */}
        <FormControl sx={{ minWidth: 300 }}>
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

      {/* Stats Cards */}
      <Grid container spacing={3} mb={4}>
        <Grid item xs={12} sm={6} md={3}>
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

        <Grid item xs={12} sm={6} md={3}>
          <StatCard
            title="Memory Usage"
            value={formatPercent(stats?.currentMemory || 0)}
            subtitle={`${formatBytes(stats?.memoryUsedBytes || 0)} / ${formatBytes(stats?.memoryTotalBytes || 0)}`}
            icon={<MemoryIcon />}
            color="secondary"
            trend={{
              value: 1.2,
              isPositive: true,
            }}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <StatCard
            title="Disk Usage"
            value={formatPercent(stats?.currentDiskUsage || 0)}
            subtitle={`${formatBytes(stats?.diskUsedBytes || 0)} used`}
            icon={<StorageIcon />}
            color="warning"
          />
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <StatCard
            title="Network"
            value={formatBytes(stats?.networkBytesPerSec || 0) + '/s'}
            subtitle={`${formatBytes(stats?.networkTotalBytes || 0)} total`}
            icon={<NetworkIcon />}
            color="success"
          />
        </Grid>
      </Grid>

      {/* Charts */}
      <Grid container spacing={3} mb={4}>
        {/* CPU Chart */}
        <Grid item xs={12} lg={6}>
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

        {/* Memory Chart */}
        <Grid item xs={12} lg={6}>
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

        {/* Disk I/O Chart */}
        <Grid item xs={12} lg={6}>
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

        {/* Network Chart */}
        <Grid item xs={12} lg={6}>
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
      <Paper sx={{ p: 3, mb: 3 }}>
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

        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell><strong>Process Name</strong></TableCell>
                <TableCell align="right"><strong>PID</strong></TableCell>
                <TableCell align="right"><strong>CPU %</strong></TableCell>
                <TableCell align="right"><strong>Memory</strong></TableCell>
                <TableCell align="right"><strong>Threads</strong></TableCell>
                <TableCell width="200px"><strong>Usage</strong></TableCell>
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
                        }}
                      >
                        {index + 1}
                      </Box>
                      <Typography variant="body2" fontWeight={500}>
                        {proc.name}
                      </Typography>
                    </Stack>
                  </TableCell>
                  <TableCell align="right">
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
                      {formatBytes(proc.memoryBytes)}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2" color="text.secondary">
                      {proc.threads}
                    </Typography>
                  </TableCell>
                  <TableCell>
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
      <Paper sx={{ p: 3 }}>
        <Grid container spacing={3}>
          <Grid item xs={12} md={3}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              HOSTNAME
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {selectedAgent.hostname || 'N/A'}
            </Typography>
          </Grid>
          <Grid item xs={12} md={3}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              AGENT VERSION
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {selectedAgent.version || '1.0.0'}
            </Typography>
          </Grid>
          <Grid item xs={12} md={3}>
            <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
              UPTIME
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {formatTimeAgo(selectedAgent.firstSeenAt)}
            </Typography>
          </Grid>
          <Grid item xs={12} md={3}>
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
