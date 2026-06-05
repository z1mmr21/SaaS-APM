import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Box, Typography, Select, MenuItem, FormControl, InputLabel,
  Button, Slider, Stack, Chip, IconButton, Tooltip, Paper,
  Collapse, Divider, Snackbar, Alert,
} from '@mui/material';
import {
  DesktopWindows as DesktopIcon,
  Fullscreen as FullscreenIcon,
  FullscreenExit as FullscreenExitIcon,
  Settings as SettingsIcon,
  FiberManualRecord as RecordIcon,
  Stop as StopIcon,
  ContentCopy as CopyIcon,
  ContentPaste as PasteIcon,
  FolderOpen as FolderIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useProjectRole } from '../hooks/useProjectRole';
import { useSubscription } from '../hooks/useSubscription';
import { signalRService } from '../services/signalr';
import FeatureGate from '../components/FeatureGate';
import FileTransferPanel from '../components/FileTransferPanel';

// Valid CSS cursor values from agent
const validCursors = new Set([
  'default', 'pointer', 'text', 'wait', 'crosshair', 'move',
  'ns-resize', 'ew-resize', 'nwse-resize', 'nesw-resize',
  'not-allowed', 'help', 'grab', 'grabbing',
]);

export default function RemoteDesktop() {
  const agents = useStore((s) => s.agents);
  const onlineAgents = agents.filter(a => a.isOnline);
  const { canDesktopInput, canStartDesktop, isViewer } = useProjectRole();
  const { hasRemoteDesktop, plan } = useSubscription();

  const [selectedAgent, setSelectedAgent] = useState('');
  const [connected, setConnected] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [quality, setQuality] = useState(50);
  const [scale, setScale] = useState(0.5);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [frameCount, setFrameCount] = useState(0);
  const [currentFps, setCurrentFps] = useState(0);
  const [resolution, setResolution] = useState({ width: 0, height: 0 });
  const [remoteCursor, setRemoteCursor] = useState<string>('default');
  const [adaptiveQuality, setAdaptiveQuality] = useState(50);
  const [tileCount, setTileCount] = useState(0);
  const [fileTransferOpen, setFileTransferOpen] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' }>({ open: false, message: '', severity: 'info' });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fpsCounterRef = useRef({ count: 0, lastTime: Date.now() });
  const settingsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Register SignalR desktop frame handler
  useEffect(() => {
    if (!connected || !selectedAgent) return;

    const unsubFrame = signalRService.onDesktopFrame((agentId, frame) => {
      if (agentId !== selectedAgent) return;

      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Ensure canvas size matches
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
        setResolution({ width: frame.width, height: frame.height });
      }

      if (frame.quality) setAdaptiveQuality(frame.quality);
      if (frame.tileCount !== undefined) setTileCount(frame.tileCount);

      if (frame.frameType === 'full' && frame.data) {
        // Full frame — draw entire image
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0);
          countFrame();
        };
        img.src = `data:image/jpeg;base64,${frame.data}`;
      } else if (frame.frameType === 'tiles' && frame.tiles) {
        // Dirty tiles — draw only changed regions
        let loaded = 0;
        const total = frame.tiles.length;
        for (const tile of frame.tiles) {
          const img = new Image();
          img.onload = () => {
            ctx.drawImage(img, tile.x, tile.y, tile.w, tile.h);
            loaded++;
            if (loaded === total) countFrame();
          };
          img.src = `data:image/jpeg;base64,${tile.data}`;
        }
      }

      // Update cursor — always show cursor (DXGI may report visible=false even when cursor exists)
      if (frame.cursor) {
        const cssType = validCursors.has(frame.cursor.type) ? frame.cursor.type : 'default';
        setRemoteCursor(cssType);
      }
    });

    // Clipboard callback
    const unsubClipboard = signalRService.onClipboardText((aid, data) => {
      if (aid !== selectedAgent) return;
      if (data.text) {
        navigator.clipboard.writeText(data.text).then(() => {
          setSnackbar({ open: true, message: `Clipboard copied (${data.text.length} chars)`, severity: 'success' });
        }).catch(() => {
          setSnackbar({ open: true, message: 'Failed to write to local clipboard', severity: 'error' });
        });
      } else {
        setSnackbar({ open: true, message: 'Remote clipboard is empty', severity: 'info' });
      }
    });

    return () => {
      unsubFrame();
      unsubClipboard();
    };
  }, [selectedAgent, connected]);

  const countFrame = useCallback(() => {
    fpsCounterRef.current.count++;
    const now = Date.now();
    if (now - fpsCounterRef.current.lastTime >= 1000) {
      setCurrentFps(fpsCounterRef.current.count);
      fpsCounterRef.current.count = 0;
      fpsCounterRef.current.lastTime = now;
    }
    setFrameCount(prev => prev + 1);
  }, []);

  const handleConnect = useCallback(async () => {
    if (!selectedAgent) return;

    try {
      if (!signalRService.isConnected()) {
        await signalRService.start();
      }

      const connection = signalRService.getConnection();
      if (!connection) {
        console.error('SignalR connection not available');
        return;
      }

      await signalRService.subscribeToAgent(selectedAgent);
      await connection.invoke('StartDesktop', selectedAgent, quality, scale);
      setConnected(true);
      setFrameCount(0);
      setTileCount(0);
      fpsCounterRef.current = { count: 0, lastTime: Date.now() };
    } catch (err) {
      console.error('Failed to start desktop:', err);
    }
  }, [selectedAgent, quality, scale]);

  const handleDisconnect = useCallback(async () => {
    const connection = signalRService.getConnection();
    if (!connection || !selectedAgent) return;

    try {
      await connection.invoke('StopDesktop', selectedAgent);
    } catch (err) {
      console.error('Failed to stop desktop:', err);
    }
    setConnected(false);
  }, [selectedAgent]);

  // Live settings update (debounced 300ms)
  const sendSettingsUpdate = useCallback((newQuality?: number, newScale?: number) => {
    if (settingsTimerRef.current) {
      clearTimeout(settingsTimerRef.current);
    }
    settingsTimerRef.current = setTimeout(async () => {
      const connection = signalRService.getConnection();
      if (!connection || !selectedAgent || !connected) return;
      try {
        await connection.invoke('UpdateDesktopSettings', selectedAgent,
          newQuality ?? null, newScale ?? null);
      } catch (err) {
        console.error('Failed to update desktop settings:', err);
      }
    }, 300);
  }, [selectedAgent, connected]);

  const handleQualityChange = useCallback((_: any, v: number | number[]) => {
    const val = v as number;
    setQuality(val);
    if (connected) sendSettingsUpdate(val, undefined);
  }, [connected, sendSettingsUpdate]);

  const handleScaleChange = useCallback((_: any, v: number | number[]) => {
    const val = v as number;
    setScale(val);
    if (connected) sendSettingsUpdate(undefined, val);
  }, [connected, sendSettingsUpdate]);

  // Clipboard: copy from remote
  const copyFromRemote = useCallback(async () => {
    if (!connected || !selectedAgent) return;
    const connection = signalRService.getConnection();
    if (!connection) return;
    try {
      await connection.invoke('GetRemoteClipboard', selectedAgent);
    } catch (err) {
      setSnackbar({ open: true, message: 'Failed to get remote clipboard', severity: 'error' });
    }
  }, [connected, selectedAgent]);

  // Clipboard: paste to remote
  const pasteToRemote = useCallback(async () => {
    if (!connected || !selectedAgent) return;
    const connection = signalRService.getConnection();
    if (!connection) return;
    try {
      const text = await navigator.clipboard.readText();
      await connection.invoke('SetRemoteClipboard', selectedAgent, text);
      setSnackbar({ open: true, message: `Pasted to remote (${text.length} chars)`, severity: 'success' });
    } catch (err) {
      setSnackbar({ open: true, message: 'Failed to read local clipboard', severity: 'error' });
    }
  }, [connected, selectedAgent]);

  // Send mouse input helper
  const sendMouseInput = useCallback((inputType: string, e: React.MouseEvent, extra?: any) => {
    if (!connected || !selectedAgent) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = Math.round((e.clientX - rect.left) * scaleX);
    const y = Math.round((e.clientY - rect.top) * scaleY);

    const connection = signalRService.getConnection();
    if (!connection) return;

    connection.invoke('SendDesktopInput', selectedAgent, {
      inputType,
      x, y,
      ...extra,
    }).catch(() => {});
  }, [connected, selectedAgent]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!canDesktopInput) return;
    sendMouseInput('mouse_move', e);
  }, [sendMouseInput, canDesktopInput]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (!canDesktopInput) return;
    e.preventDefault();
    sendMouseInput('mouse_down', e, { button: e.button });
  }, [sendMouseInput, canDesktopInput]);

  const handleMouseUp = useCallback((e: React.MouseEvent) => {
    if (!canDesktopInput) return;
    sendMouseInput('mouse_up', e, { button: e.button });
  }, [sendMouseInput, canDesktopInput]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!canDesktopInput) return;
    e.preventDefault();
    sendMouseInput('mouse_scroll', e as any, { deltaY: Math.round(e.deltaY) });
  }, [sendMouseInput, canDesktopInput]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
  }, []);

  // Keyboard events
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!connected || !selectedAgent || !canDesktopInput) return;
    if (['F5', 'F11', 'F12'].includes(e.key) || (e.ctrlKey && ['r', 'w', 't', 'l'].includes(e.key.toLowerCase()))) {
      e.preventDefault();
    }
    const connection = signalRService.getConnection();
    if (!connection) return;
    connection.invoke('SendDesktopInput', selectedAgent, {
      inputType: 'key_down',
      keyCode: e.keyCode,
    }).catch(() => {});
    e.preventDefault();
  }, [connected, selectedAgent, canDesktopInput]);

  const handleKeyUp = useCallback((e: React.KeyboardEvent) => {
    if (!connected || !selectedAgent || !canDesktopInput) return;
    const connection = signalRService.getConnection();
    if (!connection) return;
    connection.invoke('SendDesktopInput', selectedAgent, {
      inputType: 'key_up',
      keyCode: e.keyCode,
    }).catch(() => {});
    e.preventDefault();
  }, [connected, selectedAgent, canDesktopInput]);

  // Send Ctrl+Alt+Del
  const sendCtrlAltDel = useCallback(async () => {
    if (!connected || !selectedAgent) return;
    const connection = signalRService.getConnection();
    if (!connection) return;

    // Send key down sequence: Ctrl, Alt, Delete
    const keys = [
      { inputType: 'key_down', keyCode: 17 },  // Ctrl
      { inputType: 'key_down', keyCode: 18 },  // Alt
      { inputType: 'key_down', keyCode: 46 },  // Delete
    ];
    const keysUp = [
      { inputType: 'key_up', keyCode: 46 },
      { inputType: 'key_up', keyCode: 18 },
      { inputType: 'key_up', keyCode: 17 },
    ];

    for (const k of [...keys, ...keysUp]) {
      try {
        await connection.invoke('SendDesktopInput', selectedAgent, k);
      } catch { /* ignore */ }
    }
  }, [connected, selectedAgent]);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (connected && selectedAgent) {
        const connection = signalRService.getConnection();
        if (connection) {
          connection.invoke('StopDesktop', selectedAgent).catch(() => {});
        }
      }
      if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
    };
  }, [connected, selectedAgent]);

  if (!hasRemoteDesktop) {
    return <FeatureGate feature="remoteDesktop" featureLabel="Remote Desktop" currentPlan={plan} />;
  }

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Toolbar */}
      <Paper sx={{ p: 2 }}>
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
          <FormControl size="small" sx={{ minWidth: 220 }}>
            <InputLabel>Agent</InputLabel>
            <Select
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              label="Agent"
              disabled={connected}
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

          {!connected ? (
            <Tooltip title={!canStartDesktop ? 'Insufficient permissions to start Remote Desktop' : ''}>
              <span>
                <Button
                  variant="contained"
                  startIcon={<RecordIcon />}
                  onClick={handleConnect}
                  disabled={!selectedAgent || !canStartDesktop}
                  color="success"
                >
                  {canStartDesktop ? 'Connect' : 'View Only — Cannot Connect'}
                </Button>
              </span>
            </Tooltip>
          ) : (
            <Button
              variant="contained"
              startIcon={<StopIcon />}
              onClick={handleDisconnect}
              color="error"
            >
              Disconnect
            </Button>
          )}

          <Tooltip title="Settings">
            <IconButton onClick={() => setShowSettings(!showSettings)}>
              <SettingsIcon />
            </IconButton>
          </Tooltip>

          <Tooltip title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}>
            <IconButton onClick={toggleFullscreen}>
              {isFullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />}
            </IconButton>
          </Tooltip>

          {connected && (
            <>
              <Tooltip title="Send Ctrl+Alt+Del">
                <Button size="small" variant="outlined" onClick={sendCtrlAltDel} sx={{ minWidth: 'auto', px: 1 }}>
                  CAD
                </Button>
              </Tooltip>
              <Tooltip title="Copy remote clipboard">
                <IconButton size="small" onClick={copyFromRemote}><CopyIcon fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title="Paste to remote">
                <IconButton size="small" onClick={pasteToRemote}><PasteIcon fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title="File Transfer">
                <IconButton size="small" onClick={() => setFileTransferOpen(true)}><FolderIcon fontSize="small" /></IconButton>
              </Tooltip>
            </>
          )}

          <Box sx={{ flexGrow: 1 }} />

          {/* Status chips */}
          <Chip
            size="small"
            icon={<RecordIcon sx={{ fontSize: 12 }} />}
            label={connected ? 'Connected' : 'Disconnected'}
            color={connected ? 'success' : 'default'}
            variant="outlined"
          />
          {connected && (
            <>
              <Chip size="small" label={`${resolution.width}x${resolution.height}`} variant="outlined" />
              <Chip size="small" label={`${currentFps} FPS`} variant="outlined" />
              <Chip size="small" label={`Q:${adaptiveQuality}`} variant="outlined"
                color={adaptiveQuality < quality * 0.7 ? 'warning' : 'default'} />
              {tileCount > 0 && (
                <Chip size="small" label={`${tileCount} tiles`} variant="outlined" />
              )}
              <Chip size="small" label={`${frameCount} frames`} variant="outlined" />
            </>
          )}
        </Stack>

        {/* Settings panel */}
        <Collapse in={showSettings}>
          <Divider sx={{ my: 2 }} />
          <Stack direction="row" spacing={4} sx={{ px: 1 }}>
            <Box sx={{ width: 200 }}>
              <Typography variant="caption" color="text.secondary">Quality: {quality}%</Typography>
              <Slider
                value={quality}
                onChange={handleQualityChange}
                min={10} max={90} step={10}
                size="small"
              />
            </Box>
            <Box sx={{ width: 200 }}>
              <Typography variant="caption" color="text.secondary">Scale: {scale}x</Typography>
              <Slider
                value={scale}
                onChange={handleScaleChange}
                min={0.25} max={1.0} step={0.25}
                size="small"
              />
            </Box>
          </Stack>
        </Collapse>
      </Paper>

      {/* Desktop viewer */}
      <Box
        ref={containerRef}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        sx={{
          flexGrow: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#000',
          borderRadius: 1,
          overflow: 'hidden',
          outline: 'none',
          position: 'relative',
          cursor: connected ? remoteCursor : 'default',
          '&:focus': {
            outline: '2px solid',
            outlineColor: 'primary.main',
          },
        }}
      >
        {connected ? (
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            onWheel={handleWheel}
            onContextMenu={handleContextMenu}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: 'contain',
              imageRendering: 'auto',
            }}
          />
        ) : (
          <Stack alignItems="center" spacing={2} sx={{ color: 'text.secondary' }}>
            <DesktopIcon sx={{ fontSize: 80, opacity: 0.3 }} />
            <Typography variant="h6" sx={{ opacity: 0.5 }}>
              {selectedAgent ? 'Click Connect to start remote desktop' : 'Select an online agent to connect'}
            </Typography>
          </Stack>
        )}
      </Box>

      {/* File Transfer Drawer */}
      {connected && selectedAgent && (
        <FileTransferPanel
          open={fileTransferOpen}
          onClose={() => setFileTransferOpen(false)}
          agentId={selectedAgent}
        />
      )}

      {/* Snackbar for clipboard notifications */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={3000}
        onClose={() => setSnackbar(s => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={snackbar.severity} variant="filled" onClose={() => setSnackbar(s => ({ ...s, open: false }))}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
