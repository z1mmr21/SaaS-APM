import { useEffect, useState, useRef, useCallback } from 'react';
import {
  Box, Select, MenuItem, FormControl, InputLabel,
  Button, Stack, Chip, Alert, IconButton, Tooltip, Typography,
} from '@mui/material';
import {
  Terminal as TerminalIcon,
  FiberManualRecord as RecordIcon,
  Stop as StopIcon,
  ContentCopy as CopyIcon,
  DeleteSweep as ClearIcon,
} from '@mui/icons-material';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { useStore } from '../store/useStore';
import { useProjectRole } from '../hooks/useProjectRole';
import { useSubscription } from '../hooks/useSubscription';
import { signalRService } from '../services/signalr';
import { remoteControlApi } from '../services/api';
import FeatureGate from '../components/FeatureGate';

export default function RemoteControl() {
  const agents = useStore((s) => s.agents);
  const onlineAgents = agents.filter((a) => a.isOnline);
  const { canShell } = useProjectRole();
  const { hasRemoteShell, plan } = useSubscription();

  const [selectedAgent, setSelectedAgent] = useState('');
  const [shellActive, setShellActive] = useState(false);
  const [error, setError] = useState('');

  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const shellActiveRef = useRef(false);
  const selectedAgentRef = useRef('');

  shellActiveRef.current = shellActive;
  selectedAgentRef.current = selectedAgent;

  // Initialize xterm once
  useEffect(() => {
    if (!terminalRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: '"Cascadia Code", "Fira Code", "Consolas", monospace',
      scrollback: 5000,
      theme: {
        background: '#0d1117',
        foreground: '#c9d1d9',
        cursor: '#58a6ff',
        selectionBackground: '#264f78',
        black: '#0d1117',
        red: '#ff7b72',
        green: '#7ee787',
        yellow: '#d29922',
        blue: '#58a6ff',
        magenta: '#bc8cff',
        cyan: '#39c5cf',
        white: '#c9d1d9',
        brightBlack: '#484f58',
        brightRed: '#ffa198',
        brightGreen: '#56d364',
        brightYellow: '#e3b341',
        brightBlue: '#79c0ff',
        brightMagenta: '#d2a8ff',
        brightCyan: '#56d4dd',
        brightWhite: '#f0f6fc',
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(terminalRef.current);
    fitAddon.fit();

    term.writeln('\x1b[1;36m  APM Remote Shell\x1b[0m');
    term.writeln('\x1b[90m  Select an agent and click Open Shell to start.\x1b[0m');
    term.writeln('');

    term.onData((data) => {
      if (!shellActiveRef.current || !selectedAgentRef.current) return;
      const connection = signalRService.getConnection();
      if (!connection) return;
      connection.invoke('SendShellInput', selectedAgentRef.current, data).catch(() => {});
    });

    xtermRef.current = term;
    fitAddonRef.current = fitAddon;

    // Sync ConPTY size when terminal resizes
    term.onResize(({ cols, rows }) => {
      if (!shellActiveRef.current || !selectedAgentRef.current) return;
      const connection = signalRService.getConnection();
      if (!connection) return;
      connection.invoke('ResizeShell', selectedAgentRef.current, cols, rows).catch(() => {});
    });

    const resizeObserver = new ResizeObserver(() => {
      try { fitAddon.fit(); } catch { /* ignore */ }
    });
    resizeObserver.observe(terminalRef.current);

    return () => {
      resizeObserver.disconnect();
      term.dispose();
      xtermRef.current = null;
      fitAddonRef.current = null;
    };
  }, []);

  // Handle shell output from SignalR
  useEffect(() => {
    if (!shellActive || !selectedAgent) return;

    const unsub = signalRService.onShellOutput((agentId, data) => {
      if (agentId !== selectedAgent) return;
      xtermRef.current?.write(data.data);
    });

    return () => { unsub(); };
  }, [shellActive, selectedAgent]);

  // Focus terminal when shell becomes active
  useEffect(() => {
    if (!shellActive) return;
    const term = xtermRef.current;
    if (!term) return;

    const doFocus = () => {
      term.focus();
      const ta = terminalRef.current?.querySelector('textarea');
      if (ta) ta.focus();
    };

    doFocus();
    const t1 = setTimeout(doFocus, 100);
    const t2 = setTimeout(doFocus, 500);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [shellActive]);

  const ensureSession = useCallback(async (agentId: string) => {
    try {
      await remoteControlApi.startSession(agentId, 480);
    } catch (err: any) {
      if (err?.response?.status === 409) return;
      throw err;
    }
  }, []);

  const startShell = useCallback(async () => {
    if (!selectedAgent) return;
    setError('');

    try {
      if (!signalRService.isConnected()) {
        await signalRService.start();
      }
      await signalRService.subscribeToAgent(selectedAgent);
      await ensureSession(selectedAgent);

      const connection = signalRService.getConnection();
      if (!connection) {
        setError('SignalR not connected');
        return;
      }

      xtermRef.current?.clear();
      xtermRef.current?.writeln('\x1b[1;32mConnecting...\x1b[0m\r\n');

      // Send terminal dimensions so ConPTY matches xterm size
      const cols = xtermRef.current?.cols || 120;
      const rows = xtermRef.current?.rows || 30;
      await connection.invoke('StartShell', selectedAgent, cols, rows);
      setShellActive(true);
    } catch (err: any) {
      setError(String(err));
    }
  }, [selectedAgent, ensureSession]);

  const stopShell = useCallback(async () => {
    if (!selectedAgent) return;
    const connection = signalRService.getConnection();
    if (connection) {
      await connection.invoke('StopShell', selectedAgent).catch(() => {});
    }
    setShellActive(false);
    xtermRef.current?.writeln('\r\n\x1b[93m[Shell disconnected]\x1b[0m');
  }, [selectedAgent]);

  const handleTerminalClick = useCallback(() => {
    const term = xtermRef.current;
    if (!term) return;
    term.focus();
    const ta = terminalRef.current?.querySelector('textarea');
    if (ta) ta.focus();
  }, []);

  const handleClear = useCallback(() => {
    xtermRef.current?.clear();
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (shellActiveRef.current && selectedAgentRef.current) {
        const connection = signalRService.getConnection();
        if (connection) {
          connection.invoke('StopShell', selectedAgentRef.current).catch(() => {});
        }
      }
    };
  }, []);

  const agentName = agents.find(a => a.agentId === selectedAgent)?.name || selectedAgent;

  if (!hasRemoteShell) {
    return <FeatureGate feature="remoteShell" featureLabel="Remote Shell" currentPlan={plan} />;
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', flexGrow: 1 }}>
      {/* Compact toolbar */}
      <Box sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 2,
        py: 1,
        bgcolor: '#161b22',
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}>
        <TerminalIcon sx={{ color: 'success.main', fontSize: 20 }} />
        <Typography variant="subtitle2" sx={{ color: 'text.secondary', mr: 1 }}>
          Remote Shell
        </Typography>

        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel sx={{ fontSize: 13 }}>Agent</InputLabel>
          <Select
            value={selectedAgent}
            onChange={(e) => {
              if (shellActive) return;
              setSelectedAgent(e.target.value);
            }}
            label="Agent"
            disabled={shellActive}
            sx={{ fontSize: 13, height: 36 }}
          >
            {onlineAgents.length === 0 && (
              <MenuItem value="" disabled>No online agents</MenuItem>
            )}
            {onlineAgents.map((agent) => (
              <MenuItem key={agent.agentId} value={agent.agentId}>
                {agent.name || agent.agentId}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {!shellActive ? (
          <Button
            size="small"
            variant="contained"
            onClick={startShell}
            disabled={!selectedAgent || !canShell}
            color="success"
            sx={{ textTransform: 'none', fontSize: 13, height: 36 }}
          >
            {canShell ? 'Open Shell' : 'View Only'}
          </Button>
        ) : (
          <Button
            size="small"
            variant="contained"
            startIcon={<StopIcon sx={{ fontSize: 16 }} />}
            onClick={stopShell}
            color="error"
            sx={{ textTransform: 'none', fontSize: 13, height: 36 }}
          >
            Disconnect
          </Button>
        )}

        <Box sx={{ flexGrow: 1 }} />

        {shellActive && (
          <Tooltip title="Clear terminal">
            <IconButton size="small" onClick={handleClear} sx={{ color: 'text.secondary' }}>
              <ClearIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        )}

        <Chip
          size="small"
          icon={<RecordIcon sx={{ fontSize: 10 }} />}
          label={shellActive ? agentName : 'Disconnected'}
          color={shellActive ? 'success' : 'default'}
          variant="outlined"
          sx={{ fontSize: 12, height: 26 }}
        />
      </Box>

      {error && (
        <Alert severity="error" sx={{ borderRadius: 0 }} onClose={() => setError('')}>{error}</Alert>
      )}

      {/* Terminal fills all remaining space */}
      <Box
        ref={terminalRef}
        onClick={handleTerminalClick}
        sx={{
          flexGrow: 1,
          flexShrink: 1,
          minHeight: 0,
          bgcolor: '#0d1117',
          cursor: 'text',
          '& .xterm': {
            height: '100%',
            padding: '4px 8px',
          },
          '& .xterm-viewport': {
            overflowY: 'auto !important',
            '&::-webkit-scrollbar': { width: 8 },
            '&::-webkit-scrollbar-track': { background: '#0d1117' },
            '&::-webkit-scrollbar-thumb': {
              background: '#30363d',
              borderRadius: 4,
              '&:hover': { background: '#484f58' },
            },
          },
        }}
      />
    </Box>
  );
}
