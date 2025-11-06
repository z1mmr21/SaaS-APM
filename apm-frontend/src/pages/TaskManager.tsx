import { useEffect, useState } from 'react';
import {
  Box,
  Typography,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  CircularProgress,
  Alert,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  TextField,
  InputAdornment,
  IconButton,
  Tooltip,
} from '@mui/material';
import {
  Search as SearchIcon,
  Refresh as RefreshIcon,
  Circle as CircleIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { agentsApi, analyticsApi } from '../services/api';
import { formatBytes } from '../utils/format';
import type { TopProcess } from '../types';

export default function TaskManager() {
  const { agents, selectedAgent, loading, error } = useStore();
  const { setAgents, setSelectedAgent, setLoading, setError } = useStore();
  const [processes, setProcesses] = useState<TopProcess[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'cpu' | 'memory'>('cpu');

  useEffect(() => {
    loadAgents();
  }, []);

  useEffect(() => {
    if (selectedAgent) {
      loadProcesses(selectedAgent.agentId);
      
      // Auto-refresh каждые 5 секунд
      const interval = setInterval(() => {
        loadProcesses(selectedAgent.agentId);
      }, 5000);
      
      return () => clearInterval(interval);
    }
  }, [selectedAgent]);

  const loadAgents = async () => {
    try {
      setLoading(true);
      const response = await agentsApi.getAll();
      const agentsList = response.data;
      setAgents(agentsList);
      
      const onlineAgent = agentsList.find(a => a.isOnline);
      if (onlineAgent) {
        setSelectedAgent(onlineAgent);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load agents');
    } finally {
      setLoading(false);
    }
  };

  const loadProcesses = async (agentId: string) => {
    try {
      const response = await analyticsApi.getTopProcesses(agentId, 50);
      setProcesses(response.data);
      setError(null);
    } catch (err: any) {
      console.error('Failed to load processes:', err);
      setError(err.message || 'Failed to load processes');
    }
  };

  const handleAgentChange = (agentId: string) => {
    const agent = agents.find(a => a.agentId === agentId);
    if (agent) {
      setSelectedAgent(agent);
    }
  };

  const filteredProcesses = processes
    .filter(p => 
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.pid.toString().includes(searchQuery)
    )
    .sort((a, b) => {
      if (sortBy === 'cpu') {
        return b.cpuPercent - a.cpuPercent;
      } else {
        return b.memoryMb - a.memoryMb;
      }
    });

  if (loading && processes.length === 0) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
        <CircularProgress />
      </Box>
    );
  }

  if (!selectedAgent) {
    return (
      <Box>
        <Alert severity="info">
          No agents found. Please start an agent to see processes.
        </Alert>
      </Box>
    );
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={4}>
        <Box>
          <Typography variant="h4" fontWeight={700} gutterBottom>
            Task Manager
          </Typography>
          <Stack direction="row" spacing={2} alignItems="center">
            <Chip
              icon={<CircleIcon sx={{ fontSize: 10 }} />}
              label={selectedAgent.isOnline ? 'Live Data' : 'Offline'}
              size="small"
              color={selectedAgent.isOnline ? 'success' : 'error'}
              sx={{ fontWeight: 500 }}
            />
            <Typography variant="body2" color="text.secondary">
              {filteredProcesses.length} processes
            </Typography>
          </Stack>
        </Box>

        <Stack direction="row" spacing={2}>
          {/* Agent Selector */}
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel>Select Agent</InputLabel>
            <Select
              value={selectedAgent.agentId}
              label="Select Agent"
              onChange={(e) => handleAgentChange(e.target.value)}
              size="small"
            >
              {agents.map((agent) => (
                <MenuItem key={agent.agentId} value={agent.agentId}>
                  <Stack direction="row" spacing={1} alignItems="center">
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

          {/* Refresh */}
          <Tooltip title="Refresh">
            <IconButton
              onClick={() => loadProcesses(selectedAgent.agentId)}
              sx={{ border: '1px solid rgba(255, 255, 255, 0.12)' }}
            >
              <RefreshIcon />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Filters */}
      <Stack direction="row" spacing={2} mb={3}>
        <TextField
          placeholder="Search by name or PID..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          size="small"
          sx={{ flexGrow: 1, maxWidth: 400 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon />
              </InputAdornment>
            ),
          }}
        />

        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>Sort By</InputLabel>
          <Select
            value={sortBy}
            label="Sort By"
            onChange={(e) => setSortBy(e.target.value as 'cpu' | 'memory')}
          >
            <MenuItem value="cpu">CPU Usage</MenuItem>
            <MenuItem value="memory">Memory Usage</MenuItem>
          </Select>
        </FormControl>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* Process Table */}
      <TableContainer 
        component={Paper}
        sx={{
          background: 'linear-gradient(135deg, rgba(20, 20, 20, 0.8) 0%, rgba(20, 20, 20, 0.95) 100%)',
          backdropFilter: 'blur(10px)',
        }}
      >
        <Table>
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600 }}>PID</TableCell>
              <TableCell sx={{ fontWeight: 600 }}>Process Name</TableCell>
              <TableCell sx={{ fontWeight: 600 }}>User</TableCell>
              <TableCell align="right" sx={{ fontWeight: 600 }}>CPU %</TableCell>
              <TableCell align="right" sx={{ fontWeight: 600 }}>Memory</TableCell>
              <TableCell align="right" sx={{ fontWeight: 600 }}>Status</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredProcesses.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                  <Typography color="text.secondary">
                    No processes found
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              filteredProcesses.map((process) => (
                <TableRow
                  key={`${process.pid}-${process.name}`}
                  hover
                  sx={{
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    },
                  }}
                >
                  <TableCell>
                    <Typography variant="body2" fontWeight={500} sx={{ fontFamily: 'monospace' }}>
                      {process.pid}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" fontWeight={500}>
                      {process.name}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" color="text.secondary">
                      {process.username || 'N/A'}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Chip
                      label={`${process.cpuPercent.toFixed(1)}%`}
                      size="small"
                      color={process.cpuPercent > 50 ? 'error' : process.cpuPercent > 20 ? 'warning' : 'default'}
                      sx={{ minWidth: 70, fontWeight: 600 }}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2" fontWeight={500}>
                      {formatBytes(process.memoryMb * 1024 * 1024)}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Chip
                      icon={<CircleIcon sx={{ fontSize: 10 }} />}
                      label="Running"
                      size="small"
                      color="success"
                      sx={{ minWidth: 90 }}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
