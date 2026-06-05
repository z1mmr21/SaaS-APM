import { useEffect, useState, useCallback } from 'react';
import {
  Box, Typography, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Paper, CircularProgress, Alert, Select,
  MenuItem, FormControl, InputLabel, TextField, InputAdornment,
  IconButton, Tooltip, Dialog, DialogTitle, DialogContent,
  DialogActions, Button, Snackbar, Breadcrumbs, Link, Chip,
  Skeleton, LinearProgress, Grid,
} from '@mui/material';
import {
  Folder as FolderIcon,
  InsertDriveFile as FileIcon,
  ArrowBack as BackIcon,
  Refresh as RefreshIcon,
  Delete as DeleteIcon,
  Download as DownloadIcon,
  Visibility as PreviewIcon,
  Circle as CircleIcon,
  Search as SearchIcon,
  Home as HomeIcon,
  Storage as DriveIcon,
  VideoFile as VideoIcon,
  AudioFile as AudioIcon,
  Image as ImageIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { useProjectRole } from '../hooks/useProjectRole';
import { useSubscription } from '../hooks/useSubscription';
import { executeCommand } from '../services/api';
import FeatureGate from '../components/FeatureGate';
import { formatBytes } from '../utils/format';
import type { FileEntry } from '../types';

type SortField = 'name' | 'size' | 'modified' | 'type';
type SortDir = 'asc' | 'desc';

function normalizePath(path: string): string {
  return path.replace(/\//g, '\\').replace(/\\+/g, '\\');
}

function joinPath(base: string, name: string): string {
  const sep = base.endsWith('\\') ? '' : '\\';
  return normalizePath(base + sep + name);
}

function getParentPath(path: string): string | null {
  const normalized = normalizePath(path);
  if (/^[A-Za-z]:\\?$/.test(normalized)) return ''; // Go to drive list
  const parts = normalized.split('\\').filter(Boolean);
  if (parts.length <= 1) return '';
  parts.pop();
  return parts.join('\\') + '\\';
}

function getPathParts(path: string): { label: string; path: string }[] {
  if (!path) return [];
  const normalized = normalizePath(path);
  const parts = normalized.split('\\').filter(Boolean);
  const result: { label: string; path: string }[] = [];
  let current = '';
  for (const part of parts) {
    current += part + '\\';
    result.push({ label: part, path: current });
  }
  return result;
}

function getFileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.substring(dot + 1).toLowerCase() : '';
}

const textExtensions = new Set([
  'txt', 'log', 'cfg', 'ini', 'conf', 'json', 'xml', 'yml', 'yaml',
  'csv', 'md', 'bat', 'cmd', 'ps1', 'sh', 'py', 'js', 'ts', 'html',
  'css', 'sql', 'env', 'gitignore', 'editorconfig', 'toml', 'properties',
  'reg', 'inf', 'sys', 'cpp', 'h', 'cs', 'java', 'go', 'rs', 'rb', 'php',
]);

const videoExtensions = new Set(['mp4', 'webm', 'ogg', 'ogv', 'mov', 'avi', 'mkv']);
const audioExtensions = new Set(['mp3', 'wav', 'ogg', 'oga', 'flac', 'aac', 'wma', 'webm', 'm4a']);
const imageExtensions = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico']);

const mimeMap: Record<string, string> = {
  mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg', ogv: 'video/ogg',
  mov: 'video/mp4', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', oga: 'audio/ogg', flac: 'audio/flac',
  aac: 'audio/aac', wma: 'audio/x-ms-wma', m4a: 'audio/mp4',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
};

function isMediaFile(name: string): boolean {
  const ext = getFileExtension(name);
  return videoExtensions.has(ext) || audioExtensions.has(ext) || imageExtensions.has(ext);
}

function getMediaType(name: string): 'video' | 'audio' | 'image' | null {
  const ext = getFileExtension(name);
  if (videoExtensions.has(ext)) return 'video';
  if (audioExtensions.has(ext)) return 'audio';
  if (imageExtensions.has(ext)) return 'image';
  return null;
}

// Drive card component
function DriveCard({ entry, onClick }: { entry: FileEntry; onClick: () => void }) {
  const usedBytes = (entry.totalBytes || 0) - (entry.freeBytes || 0);
  const usedPercent = entry.totalBytes ? (usedBytes / entry.totalBytes) * 100 : 0;
  const label = entry.volumeLabel ? `${entry.volumeLabel} (${entry.name})` : entry.name;

  return (
    <Paper
      onClick={onClick}
      sx={{
        p: 2.5,
        cursor: 'pointer',
        border: '1px solid',
        borderColor: 'divider',
        transition: 'all 0.15s',
        '&:hover': {
          borderColor: 'primary.main',
          bgcolor: 'rgba(59, 130, 246, 0.04)',
          transform: 'translateY(-1px)',
        },
      }}
    >
      <Stack direction="row" spacing={2} alignItems="center" mb={2}>
        <DriveIcon sx={{ fontSize: 32, color: entry.driveType === 'Fixed' ? '#58a6ff' : entry.driveType === 'Removable' ? '#d29922' : '#7ee787' }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" fontWeight={600} noWrap>{label}</Typography>
          <Typography variant="caption" color="text.secondary">{entry.driveType || 'Drive'}</Typography>
        </Box>
      </Stack>

      {entry.totalBytes != null && entry.totalBytes > 0 && (
        <>
          <LinearProgress
            variant="determinate"
            value={usedPercent}
            sx={{
              height: 8,
              borderRadius: 4,
              mb: 1,
              bgcolor: 'rgba(255,255,255,0.05)',
              '& .MuiLinearProgress-bar': {
                borderRadius: 4,
                bgcolor: usedPercent > 90 ? '#ff7b72' : usedPercent > 70 ? '#d29922' : '#58a6ff',
              },
            }}
          />
          <Stack direction="row" justifyContent="space-between">
            <Typography variant="caption" color="text.secondary">
              {formatBytes(entry.freeBytes || 0)} free
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {formatBytes(entry.totalBytes)} total
            </Typography>
          </Stack>
        </>
      )}
    </Paper>
  );
}

export default function FileManager() {
  const { agents, selectedAgent } = useStore();
  const { setSelectedAgent } = useStore();
  const { canFileDelete } = useProjectRole();
  const { hasFileManager, plan } = useSubscription();

  // '' = drive list (root), 'C:\' = directory listing
  const [currentPath, setCurrentPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [isDriveList, setIsDriveList] = useState(false);
  const [loadingEntries, setLoadingEntries] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('type');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  // Preview state
  const [previewFile, setPreviewFile] = useState<{
    name: string; content: string; size: number;
    mediaType?: 'video' | 'audio' | 'image' | null;
    blobUrl?: string;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Delete state
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Snackbar
  const [snackbar, setSnackbar] = useState<{ message: string; severity: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (selectedAgent?.isOnline) {
      setCurrentPath('');
    } else {
      setEntries([]);
      setIsDriveList(false);
    }
  }, [selectedAgent?.agentId, selectedAgent?.isOnline]);

  useEffect(() => {
    if (selectedAgent?.isOnline) {
      loadDirectory(currentPath);
    }
  }, [currentPath, selectedAgent?.agentId, selectedAgent?.isOnline]);

  const loadDirectory = useCallback(async (path: string) => {
    if (!selectedAgent) return;
    setLoadingEntries(true);
    setError(null);
    try {
      const result = await executeCommand(
        selectedAgent.agentId,
        'file_list',
        { path: path || '/' },
        { maxWait: 15000 }
      );
      if (result.status === 'completed' && result.parsedOutput?.entries) {
        setEntries(result.parsedOutput.entries);
        setIsDriveList(!!result.parsedOutput.isDriveList);
        setLastUpdate(new Date());
      } else {
        setError(result.error || 'Failed to list directory');
        setEntries([]);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || 'Failed to list directory');
      setEntries([]);
    } finally {
      setLoadingEntries(false);
    }
  }, [selectedAgent]);

  const handleNavigate = (entry: FileEntry) => {
    if (!entry.isDirectory) return;
    setSearchQuery('');
    if (isDriveList) {
      // Drive entry — name is like "C:\"
      setCurrentPath(entry.name);
    } else {
      setCurrentPath(joinPath(currentPath, entry.name));
    }
  };

  const handleGoUp = () => {
    const parent = getParentPath(currentPath);
    if (parent !== null) {
      setSearchQuery('');
      setCurrentPath(parent);
    }
  };

  const handleGoRoot = () => {
    setSearchQuery('');
    setCurrentPath('');
  };

  const getStreamUrl = (filePath: string) => {
    const token = localStorage.getItem('token') || '';
    const baseUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/api$/, '');
    return `${baseUrl}/api/agents/${selectedAgent!.agentId}/remote/file/stream?path=${encodeURIComponent(filePath)}&access_token=${encodeURIComponent(token)}`;
  };

  const handlePreview = async (entry: FileEntry) => {
    if (!selectedAgent) return;
    const mediaType = getMediaType(entry.name);
    const filePath = joinPath(currentPath, entry.name);

    // For media files — use streaming URL (no download needed, instant playback)
    if (mediaType) {
      const streamUrl = getStreamUrl(filePath);
      setPreviewFile({
        name: entry.name,
        content: '',
        size: entry.size,
        mediaType,
        blobUrl: streamUrl,
      });
      return;
    }

    // For text files — read content as before
    setPreviewLoading(true);
    try {
      const result = await executeCommand(
        selectedAgent.agentId,
        'file_read',
        { path: filePath },
        { maxWait: 60000 }
      );
      if (result.status === 'completed' && result.parsedOutput) {
        setPreviewFile({
          name: entry.name,
          content: result.parsedOutput.content || '',
          size: result.parsedOutput.size || 0,
        });
      } else {
        setSnackbar({ message: `Failed to read file: ${result.error || 'Unknown error'}`, severity: 'error' });
      }
    } catch (err: any) {
      setSnackbar({ message: `Failed to read file: ${err.message}`, severity: 'error' });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleClosePreview = () => {
    // No blob URL to revoke — streaming URLs are just regular HTTP URLs
    setPreviewFile(null);
  };

  const handleDownload = (entry: FileEntry) => {
    if (!selectedAgent) return;
    const filePath = joinPath(currentPath, entry.name);
    const url = getStreamUrl(filePath);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.name;
    a.click();
    setSnackbar({ message: `Downloading ${entry.name}...`, severity: 'success' });
  };

  const handleDelete = async () => {
    if (!deleteTarget || !selectedAgent) return;
    setDeleteLoading(true);
    try {
      const result = await executeCommand(
        selectedAgent.agentId,
        'file_delete',
        { path: joinPath(currentPath, deleteTarget.name) },
        { maxWait: 10000 }
      );
      if (result.status === 'completed') {
        setSnackbar({ message: `Deleted ${deleteTarget.name}`, severity: 'success' });
        loadDirectory(currentPath);
      } else {
        setSnackbar({ message: `Failed to delete: ${result.error || 'Unknown error'}`, severity: 'error' });
      }
    } catch (err: any) {
      setSnackbar({ message: `Failed to delete: ${err.message}`, severity: 'error' });
    } finally {
      setDeleteLoading(false);
      setDeleteTarget(null);
    }
  };

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'size' ? 'desc' : 'asc');
    }
  };

  // Filter and sort
  const filteredEntries = entries
    .filter((e) => {
      if (!searchQuery) return true;
      return e.name.toLowerCase().includes(searchQuery.toLowerCase());
    })
    .sort((a, b) => {
      if (isDriveList) return a.name.localeCompare(b.name);
      // Directories always first
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortBy === 'type') {
        const extA = getFileExtension(a.name);
        const extB = getFileExtension(b.name);
        return dir * extA.localeCompare(extB) || a.name.localeCompare(b.name);
      }
      if (sortBy === 'size') return dir * (a.size - b.size);
      if (sortBy === 'modified') return dir * a.modified.localeCompare(b.modified);
      return dir * a.name.localeCompare(b.name);
    });

  const dirCount = entries.filter((e) => e.isDirectory).length;
  const fileCount = entries.filter((e) => !e.isDirectory).length;
  const totalSize = entries.filter((e) => !e.isDirectory).reduce((s, e) => s + e.size, 0);
  const pathParts = getPathParts(currentPath);
  const canGoUp = currentPath !== '';

  const SortHeader = ({ field, label, align = 'left' }: { field: SortField; label: string; align?: 'left' | 'right' }) => (
    <TableCell
      align={align}
      sx={{ fontWeight: 600, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap', '&:hover': { color: 'primary.main' } }}
      onClick={() => handleSort(field)}
    >
      <Stack direction="row" spacing={0.5} alignItems="center" justifyContent={align === 'right' ? 'flex-end' : 'flex-start'}>
        <span>{label}</span>
        {sortBy === field && (
          <Typography variant="caption" sx={{ fontSize: 11 }}>{sortDir === 'asc' ? '▲' : '▼'}</Typography>
        )}
      </Stack>
    </TableCell>
  );

  const isTextFile = (name: string) => textExtensions.has(getFileExtension(name));

  // Validate selectedAgent is in current agents list
  const agentInList = selectedAgent && agents.some(a => a.agentId === selectedAgent.agentId);

  if (!hasFileManager) {
    return <FeatureGate feature="fileManagerRead" featureLabel="File Manager" currentPlan={plan} />;
  }

  return (
    <Box>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} spacing={2} mb={2}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ fontSize: { xs: '1.5rem', sm: '2rem' } }}>
            File Manager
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
            {lastUpdate && !isDriveList && (
              <Typography variant="caption" color="text.secondary">
                {dirCount} folders, {fileCount} files ({formatBytes(totalSize)})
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
            <span>
              <IconButton
                onClick={() => loadDirectory(currentPath)}
                size="small"
                disabled={loadingEntries || !selectedAgent?.isOnline}
                sx={{ border: '1px solid', borderColor: 'divider' }}
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Breadcrumb navigation bar */}
      <Paper sx={{ px: 2, py: 1, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Tooltip title="Go up">
          <span>
            <IconButton size="small" onClick={handleGoUp} disabled={!canGoUp || loadingEntries}>
              <BackIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="This PC">
          <span>
            <IconButton size="small" onClick={handleGoRoot} disabled={loadingEntries}>
              <HomeIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Box sx={{ mx: 0.5, height: 20, borderLeft: '1px solid', borderColor: 'divider' }} />

        <Breadcrumbs separator="\" sx={{ flexGrow: 1, '& .MuiBreadcrumbs-separator': { mx: 0.5, color: 'text.disabled' } }}>
          <Link
            component="button"
            variant="body2"
            underline="hover"
            onClick={handleGoRoot}
            sx={{ fontSize: 13, cursor: 'pointer', fontWeight: currentPath === '' ? 600 : 400 }}
          >
            This PC
          </Link>
          {pathParts.map((part, i) => (
            i === pathParts.length - 1 ? (
              <Typography key={part.path} variant="body2" fontWeight={600} color="text.primary" sx={{ fontSize: 13 }}>
                {part.label}
              </Typography>
            ) : (
              <Link
                key={part.path}
                component="button"
                variant="body2"
                underline="hover"
                onClick={() => { setSearchQuery(''); setCurrentPath(part.path); }}
                sx={{ fontSize: 13, cursor: 'pointer' }}
              >
                {part.label}
              </Link>
            )
          ))}
        </Breadcrumbs>

        {!isDriveList && (
          <TextField
            placeholder="Filter..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            size="small"
            sx={{ width: 200 }}
            slotProps={{
              input: {
                startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 16 }} /></InputAdornment>,
                sx: { height: 32, fontSize: 13 },
              },
            }}
          />
        )}
      </Paper>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      {!selectedAgent ? (
        <Alert severity="info">No agents found. Please start an agent.</Alert>
      ) : !selectedAgent.isOnline ? (
        <Alert severity="warning">Agent is offline.</Alert>
      ) : loadingEntries && entries.length === 0 ? (
        isDriveList || currentPath === '' ? (
          <Grid container spacing={2}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Grid key={i} size={{ xs: 12, sm: 6, md: 4, lg: 3 }}>
                <Skeleton variant="rounded" height={130} />
              </Grid>
            ))}
          </Grid>
        ) : (
          <TableContainer component={Paper}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>Name</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Type</TableCell>
                  <TableCell sx={{ fontWeight: 600 }} align="right">Size</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Modified</TableCell>
                  <TableCell sx={{ fontWeight: 600 }} align="center">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {Array.from({ length: 10 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton width={220} /></TableCell>
                    <TableCell><Skeleton width={60} /></TableCell>
                    <TableCell align="right"><Skeleton width={50} /></TableCell>
                    <TableCell><Skeleton width={130} /></TableCell>
                    <TableCell align="center"><Skeleton width={80} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )
      ) : isDriveList ? (
        /* ===== DRIVE LIST VIEW ===== */
        <Grid container spacing={2}>
          {filteredEntries.map((drive) => (
            <Grid key={drive.name} size={{ xs: 12, sm: 6, md: 4, lg: 3 }}>
              <DriveCard entry={drive} onClick={() => handleNavigate(drive)} />
            </Grid>
          ))}
        </Grid>
      ) : (
        /* ===== FILE TABLE VIEW ===== */
        <>
          <TableContainer component={Paper} sx={{ bgcolor: 'background.paper' }}>
            <Table size="small" sx={{ minWidth: 650 }}>
              <TableHead>
                <TableRow>
                  <SortHeader field="name" label="Name" />
                  <SortHeader field="type" label="Type" />
                  <SortHeader field="size" label="Size" align="right" />
                  <SortHeader field="modified" label="Modified" />
                  <TableCell align="center" sx={{ fontWeight: 600, width: 130 }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredEntries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        {searchQuery ? 'No matching files or folders' : 'Empty directory'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredEntries.map((entry) => {
                    const ext = getFileExtension(entry.name);
                    return (
                      <TableRow
                        key={entry.name}
                        hover
                        sx={{
                          cursor: entry.isDirectory ? 'pointer' : 'default',
                          '&:hover .file-actions': { opacity: 1 },
                        }}
                        onDoubleClick={() => handleNavigate(entry)}
                      >
                        <TableCell>
                          <Stack direction="row" spacing={1} alignItems="center"
                            onClick={() => entry.isDirectory && handleNavigate(entry)}
                            sx={{ cursor: entry.isDirectory ? 'pointer' : 'default' }}
                          >
                            {entry.isDirectory ? (
                              <FolderIcon sx={{ fontSize: 20, color: '#d29922' }} />
                            ) : getMediaType(entry.name) === 'video' ? (
                              <VideoIcon sx={{ fontSize: 20, color: '#f778ba' }} />
                            ) : getMediaType(entry.name) === 'audio' ? (
                              <AudioIcon sx={{ fontSize: 20, color: '#a78bfa' }} />
                            ) : getMediaType(entry.name) === 'image' ? (
                              <ImageIcon sx={{ fontSize: 20, color: '#34d399' }} />
                            ) : (
                              <FileIcon sx={{ fontSize: 20, color: '#58a6ff' }} />
                            )}
                            <Typography
                              variant="body2"
                              fontWeight={entry.isDirectory ? 600 : 400}
                              sx={{
                                fontSize: 13,
                                '&:hover': entry.isDirectory ? { color: 'primary.main', textDecoration: 'underline' } : {},
                              }}
                            >
                              {entry.name}
                            </Typography>
                          </Stack>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 12 }}>
                            {entry.isDirectory ? 'Folder' : ext ? ext.toUpperCase() : 'File'}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12, color: entry.isDirectory ? 'text.disabled' : 'text.primary' }}>
                            {entry.isDirectory ? '—' : formatBytes(entry.size)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 12 }}>
                            {entry.modified}
                          </Typography>
                        </TableCell>
                        <TableCell align="center">
                          <Stack direction="row" spacing={0.5} justifyContent="center" className="file-actions" sx={{ opacity: 0, transition: 'opacity 0.15s' }}>
                            {!entry.isDirectory && (
                              <>
                                {(isTextFile(entry.name) || isMediaFile(entry.name)) && (
                                  <Tooltip title="Preview">
                                    <span>
                                      <IconButton size="small" onClick={() => handlePreview(entry)} disabled={previewLoading}>
                                        <PreviewIcon sx={{ fontSize: 18 }} />
                                      </IconButton>
                                    </span>
                                  </Tooltip>
                                )}
                                <Tooltip title="Download">
                                  <IconButton size="small" onClick={() => handleDownload(entry)} sx={{ color: 'primary.main' }}>
                                    <DownloadIcon sx={{ fontSize: 18 }} />
                                  </IconButton>
                                </Tooltip>
                                {canFileDelete && (
                                  <Tooltip title="Delete">
                                    <IconButton size="small" onClick={() => setDeleteTarget(entry)} sx={{ color: 'error.main' }}>
                                      <DeleteIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                  </Tooltip>
                                )}
                              </>
                            )}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
            Showing {filteredEntries.length} of {entries.length} items
          </Typography>
        </>
      )}

      {/* File Preview Dialog */}
      <Dialog open={!!previewFile} onClose={handleClosePreview} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <FileIcon sx={{ color: '#58a6ff' }} />
            <Typography fontWeight={600}>{previewFile?.name}</Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            {previewFile ? formatBytes(previewFile.size) : ''}
          </Typography>
        </DialogTitle>
        <DialogContent dividers>
          {previewFile?.mediaType === 'video' && previewFile.blobUrl ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', bgcolor: '#000', borderRadius: 1 }}>
              <video
                controls
                autoPlay
                style={{ maxWidth: '100%', maxHeight: '60vh' }}
                src={previewFile.blobUrl}
              />
            </Box>
          ) : previewFile?.mediaType === 'audio' && previewFile.blobUrl ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', py: 4, px: 2 }}>
              <audio
                controls
                autoPlay
                style={{ width: '100%' }}
                src={previewFile.blobUrl}
              />
            </Box>
          ) : previewFile?.mediaType === 'image' && previewFile.blobUrl ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', bgcolor: '#0d1117', borderRadius: 1, p: 1 }}>
              <img
                src={previewFile.blobUrl}
                alt={previewFile.name}
                style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain' }}
              />
            </Box>
          ) : (
            <Box
              component="pre"
              sx={{
                fontFamily: '"Cascadia Code", "Fira Code", monospace',
                fontSize: 12,
                lineHeight: 1.6,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
                m: 0,
                p: 2,
                bgcolor: '#0d1117',
                borderRadius: 1,
                maxHeight: '60vh',
                overflow: 'auto',
              }}
            >
              {previewFile?.content || '(empty file)'}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          {previewFile?.blobUrl && (
            <Button
              onClick={() => {
                if (!previewFile?.blobUrl) return;
                const a = document.createElement('a');
                a.href = previewFile.blobUrl;
                a.download = previewFile.name;
                a.click();
              }}
              startIcon={<DownloadIcon />}
            >
              Download
            </Button>
          )}
          <Button onClick={handleClosePreview}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={!!deleteTarget} onClose={() => !deleteLoading && setDeleteTarget(null)}>
        <DialogTitle>Delete File</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to delete <strong>{deleteTarget?.name}</strong>?
            This action cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleteLoading}>Cancel</Button>
          <Button
            onClick={handleDelete}
            color="error"
            variant="contained"
            disabled={deleteLoading}
            startIcon={deleteLoading ? <CircularProgress size={16} /> : undefined}
          >
            {deleteLoading ? 'Deleting...' : 'Delete'}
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
