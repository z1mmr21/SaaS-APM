import { useEffect, useState, useCallback } from 'react';
import {
  Box, Typography, Stack, Paper, CircularProgress, Alert, Select,
  MenuItem, FormControl, InputLabel, IconButton, Tooltip, Chip, Grid,
  LinearProgress,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Circle as CircleIcon,
  Memory as MemoryIcon,
  Speed as CpuIcon,
  Computer as ComputerIcon,
  Person as PersonIcon,
  Timer as UptimeIcon,
  Storage as StorageIcon,
  Architecture as ArchIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { executeCommand } from '../services/api';
import { formatBytes } from '../utils/format';
import type { SystemInfo as SystemInfoType } from '../types';

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  return parts.join(' ') || '< 1m';
}

function formatUptimeFull(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} day${days !== 1 ? 's' : ''}`);
  if (hours > 0) parts.push(`${hours} hour${hours !== 1 ? 's' : ''}`);
  if (minutes > 0) parts.push(`${minutes} min`);
  if (secs > 0 && days === 0) parts.push(`${secs} sec`);
  return parts.join(', ') || 'Just started';
}

interface InfoCardProps {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  color?: string;
}

function InfoCard({ icon, title, children, color = '#58a6ff' }: InfoCardProps) {
  return (
    <Paper sx={{ p: 3, border: '1px solid', borderColor: 'divider', height: '100%' }}>
      <Stack direction="row" spacing={1.5} alignItems="center" mb={2.5}>
        <Box sx={{ color, display: 'flex' }}>{icon}</Box>
        <Typography variant="h6" fontWeight={600} sx={{ fontSize: '1rem' }}>
          {title}
        </Typography>
      </Stack>
      {children}
    </Paper>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string | number; mono?: boolean }) {
  return (
    <Stack
      direction="row"
      justifyContent="space-between"
      alignItems="center"
      sx={{ py: 1, px: 1.5, borderRadius: 1, bgcolor: 'action.hover', mb: 0.75 }}
    >
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" fontWeight={500} sx={mono ? { fontFamily: 'monospace', fontSize: 13 } : {}}>
        {value}
      </Typography>
    </Stack>
  );
}

export default function SystemInfo() {
  const { agents, selectedAgent } = useStore();
  const { setSelectedAgent } = useStore();

  const [info, setInfo] = useState<SystemInfoType | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  useEffect(() => {
    if (selectedAgent?.isOnline) {
      loadSystemInfo();
    } else {
      setInfo(null);
    }
  }, [selectedAgent?.agentId, selectedAgent?.isOnline]);

  const loadSystemInfo = useCallback(async () => {
    if (!selectedAgent) return;
    setLoadingInfo(true);
    setError(null);
    try {
      const result = await executeCommand(selectedAgent.agentId, 'system_info', {}, { maxWait: 15000 });
      if (result.status === 'completed' && result.parsedOutput) {
        setInfo(result.parsedOutput);
        setLastUpdate(new Date());
      } else {
        setError(result.error || 'Failed to get system info');
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || 'Failed to get system info');
    } finally {
      setLoadingInfo(false);
    }
  }, [selectedAgent]);

  const memoryUsedMb = info ? info.totalMemoryMb - info.availableMemoryMb : 0;
  const memoryPercent = info?.memoryUsagePercent || 0;

  // Validate selectedAgent is in current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  return (
    <Box>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} spacing={2} mb={3}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2rem' } }}>
            System Information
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
            <IconButton
              onClick={loadSystemInfo}
              size="small"
              disabled={loadingInfo || !selectedAgent?.isOnline}
              sx={{ border: '1px solid', borderColor: 'divider' }}
            >
              <RefreshIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {!selectedAgent ? (
        <Alert severity="info">No agents found. Please start an agent.</Alert>
      ) : !selectedAgent.isOnline ? (
        <Alert severity="warning">Agent is offline.</Alert>
      ) : loadingInfo && !info ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : info ? (
        <Grid container spacing={3}>
          {/* Hostname & User */}
          <Grid size={{ xs: 12, md: 6 }}>
            <InfoCard icon={<ComputerIcon />} title="Machine" color="#58a6ff">
              <InfoRow label="Hostname" value={info.hostname} mono />
              <InfoRow label="Current User" value={info.currentUser} />
              <InfoRow label="Architecture" value={info.processorArchitecture} />
              <InfoRow label="Agent ID" value={selectedAgent.agentId} mono />
              {selectedAgent.osVersion && (
                <InfoRow label="OS" value={selectedAgent.osVersion} />
              )}
              {selectedAgent.ipAddress && (
                <InfoRow label="IP Address" value={selectedAgent.ipAddress} mono />
              )}
            </InfoCard>
          </Grid>

          {/* CPU */}
          <Grid size={{ xs: 12, md: 6 }}>
            <InfoCard icon={<CpuIcon />} title="Processor" color="#7ee787">
              <InfoRow label="Logical Cores" value={info.processorCount} />
              <InfoRow label="Architecture" value={info.processorArchitecture} />
              {selectedAgent.cpuCores && selectedAgent.cpuCores !== info.processorCount && (
                <InfoRow label="Physical Cores" value={selectedAgent.cpuCores} />
              )}
            </InfoCard>
          </Grid>

          {/* Memory */}
          <Grid size={{ xs: 12, md: 6 }}>
            <InfoCard icon={<MemoryIcon />} title="Memory" color="#bc8cff">
              <Box sx={{ mb: 2 }}>
                <Stack direction="row" justifyContent="space-between" mb={0.5}>
                  <Typography variant="body2" color="text.secondary">
                    {formatBytes(memoryUsedMb * 1024 * 1024)} / {formatBytes(info.totalMemoryMb * 1024 * 1024)}
                  </Typography>
                  <Typography variant="body2" fontWeight={600} color={memoryPercent > 85 ? 'error.main' : memoryPercent > 60 ? 'warning.main' : 'success.main'}>
                    {memoryPercent}%
                  </Typography>
                </Stack>
                <LinearProgress
                  variant="determinate"
                  value={memoryPercent}
                  sx={{
                    height: 10,
                    borderRadius: 5,
                    bgcolor: 'rgba(255,255,255,0.05)',
                    '& .MuiLinearProgress-bar': {
                      borderRadius: 5,
                      bgcolor: memoryPercent > 85 ? '#ff7b72' : memoryPercent > 60 ? '#d29922' : '#7ee787',
                    },
                  }}
                />
              </Box>
              <InfoRow label="Total" value={formatBytes(info.totalMemoryMb * 1024 * 1024)} />
              <InfoRow label="Available" value={formatBytes(info.availableMemoryMb * 1024 * 1024)} />
              <InfoRow label="Used" value={formatBytes(memoryUsedMb * 1024 * 1024)} />
              <InfoRow label="Usage" value={`${memoryPercent}%`} />
            </InfoCard>
          </Grid>

          {/* Uptime */}
          <Grid size={{ xs: 12, md: 6 }}>
            <InfoCard icon={<UptimeIcon />} title="Uptime" color="#d29922">
              <Box sx={{ textAlign: 'center', py: 2 }}>
                <Typography variant="h3" fontWeight={700} sx={{ color: '#d29922', lineHeight: 1.2 }}>
                  {formatUptime(info.uptimeSeconds)}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {formatUptimeFull(info.uptimeSeconds)}
                </Typography>
              </Box>
              <InfoRow label="Since" value={
                new Date(Date.now() - info.uptimeSeconds * 1000).toLocaleString()
              } />
            </InfoCard>
          </Grid>
        </Grid>
      ) : null}
    </Box>
  );
}
