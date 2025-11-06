import { useEffect, useState } from 'react';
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
} from '@mui/material';
import {
  Computer as ComputerIcon,
  Circle as CircleIcon,
  Refresh as RefreshIcon,
  Settings as SettingsIcon,
  Info as InfoIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { agentsApi } from '../services/api';
import { formatTimeAgo, formatBytes } from '../utils/format';
import type { Agent } from '../types';

export default function Agents() {
  const { agents, loading, error } = useStore();
  const { setAgents, setLoading, setError } = useStore();

  useEffect(() => {
    loadAgents();
  }, []);

  const loadAgents = async () => {
    try {
      setLoading(true);
      const response = await agentsApi.getAll();
      setAgents(response.data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load agents');
    } finally {
      setLoading(false);
    }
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
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
        <Button variant="contained" onClick={loadAgents}>
          Retry
        </Button>
      </Box>
    );
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={4}>
        <Box>
          <Typography variant="h4" fontWeight={700} gutterBottom>
            Agents
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Manage and monitor all connected agents
          </Typography>
        </Box>

        <Button
          variant="contained"
          startIcon={<RefreshIcon />}
          onClick={loadAgents}
          sx={{ borderRadius: 2 }}
        >
          Refresh
        </Button>
      </Stack>

      {/* Stats */}
      <Grid container spacing={3} mb={4}>
        <Grid item xs={12} sm={4}>
          <Card>
            <CardContent>
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">
                  Total Agents
                </Typography>
                <Typography variant="h3" fontWeight={700}>
                  {agents.length}
                </Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Card>
            <CardContent>
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">
                  Online
                </Typography>
                <Typography variant="h3" fontWeight={700} color="success.main">
                  {agents.filter((a) => a.isOnline).length}
                </Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Card>
            <CardContent>
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">
                  Offline
                </Typography>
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
          <Grid item xs={12} md={6} lg={4} key={agent.agentId}>
            <AgentCard agent={agent} onRefresh={loadAgents} />
          </Grid>
        ))}
      </Grid>

      {agents.length === 0 && (
        <Box textAlign="center" py={8}>
          <ComputerIcon sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
          <Typography variant="h6" color="text.secondary" gutterBottom>
            No agents found
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Start an agent to see it here
          </Typography>
        </Box>
      )}
    </Box>
  );
}

interface AgentCardProps {
  agent: Agent;
  onRefresh: () => void;
}

function AgentCard({ agent, onRefresh }: AgentCardProps) {
  const [mode, setMode] = useState<string>('passive');
  const [loadingMode, setLoadingMode] = useState(false);

  useEffect(() => {
    loadAgentMode();
  }, [agent.agentId]);

  const loadAgentMode = async () => {
    try {
      const response = await agentsApi.getMode(agent.agentId);
      setMode(response.data.mode);
    } catch (err) {
      console.error('Failed to load agent mode:', err);
    }
  };

  const toggleMode = async () => {
    try {
      setLoadingMode(true);
      const newMode = mode === 'passive' ? 'active' : 'passive';
      await agentsApi.updateMode(agent.agentId, {
        mode: newMode,
        interval: 10,
        topProcessCount: 20,
      });
      setMode(newMode);
      onRefresh();
    } catch (err) {
      console.error('Failed to update mode:', err);
    } finally {
      setLoadingMode(false);
    }
  };

  return (
    <Card
      sx={{
        height: '100%',
        border: agent.isOnline
          ? '1px solid rgba(16, 185, 129, 0.3)'
          : '1px solid rgba(239, 68, 68, 0.3)',
      }}
    >
      <CardContent>
        <Stack spacing={2}>
          {/* Header */}
          <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Box
                sx={{
                  width: 48,
                  height: 48,
                  borderRadius: 2,
                  background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ComputerIcon sx={{ fontSize: 28, color: 'white' }} />
              </Box>
              <Box>
                <Typography variant="h6" fontWeight={600}>
                  {agent.name || agent.hostname || 'Unknown'}
                </Typography>
                <Chip
                  icon={<CircleIcon sx={{ fontSize: 10 }} />}
                  label={agent.isOnline ? 'Online' : 'Offline'}
                  size="small"
                  color={agent.isOnline ? 'success' : 'error'}
                  sx={{ height: 20, fontSize: '0.7rem' }}
                />
              </Box>
            </Stack>

            <Tooltip title="Agent Info">
              <IconButton size="small">
                <InfoIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>

          {/* Details */}
          <Stack spacing={1}>
            <DetailRow label="OS" value={agent.osVersion || 'Unknown'} />
            <DetailRow label="CPU Cores" value={agent.cpuCores?.toString() || 'N/A'} />
            <DetailRow
              label="Memory"
              value={agent.totalMemoryMb ? formatBytes(agent.totalMemoryMb * 1024 * 1024) : 'N/A'}
            />
            <DetailRow label="IP Address" value={agent.ipAddress || 'N/A'} />
            <DetailRow label="Last Seen" value={formatTimeAgo(agent.lastSeenAt)} />
          </Stack>

          {/* Mode */}
          <Stack direction="row" spacing={1} alignItems="center">
            <Chip
              label={`Mode: ${mode.toUpperCase()}`}
              size="small"
              color={mode === 'active' ? 'primary' : 'default'}
              sx={{ fontWeight: 500 }}
            />
            <Button
              size="small"
              variant="outlined"
              onClick={toggleMode}
              disabled={loadingMode || !agent.isOnline}
              startIcon={loadingMode ? <CircularProgress size={16} /> : <SettingsIcon />}
              sx={{ borderRadius: 1.5, textTransform: 'none' }}
            >
              Toggle
            </Button>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between">
      <Typography variant="body2" color="text.secondary">
        {label}:
      </Typography>
      <Typography variant="body2" fontWeight={500}>
        {value}
      </Typography>
    </Stack>
  );
}
