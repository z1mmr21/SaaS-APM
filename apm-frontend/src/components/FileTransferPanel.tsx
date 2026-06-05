import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Drawer, Box, Typography, IconButton, List, ListItemButton, ListItemIcon,
  ListItemText, TextField, Stack, Button, LinearProgress, Divider, Tooltip,
  Alert,
} from '@mui/material';
import {
  Folder as FolderIcon,
  InsertDriveFile as FileIcon,
  ArrowBack as BackIcon,
  Close as CloseIcon,
  Download as DownloadIcon,
  Upload as UploadIcon,
  Refresh as RefreshIcon,
} from '@mui/icons-material';
import { signalRService } from '../services/signalr';

interface FileEntry {
  name: string;
  isDir: boolean;
  size: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  agentId: string;
}

function formatSize(bytes: number): string {
  if (bytes === 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export default function FileTransferPanel({ open, onClose, agentId }: Props) {
  const [currentPath, setCurrentPath] = useState('C:\\');
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const browse = useCallback((path: string) => {
    const connection = signalRService.getConnection();
    if (!connection) return;
    setLoading(true);
    setError('');
    connection.invoke('BrowseRemoteFiles', agentId, path).catch((err) => {
      setError(String(err));
      setLoading(false);
    });
  }, [agentId]);

  // Register callbacks
  useEffect(() => {
    if (!open) return;

    const unsubList = signalRService.onFileList((aid, data) => {
      if (aid !== agentId) return;
      setFiles(data.files || []);
      setCurrentPath(data.path);
      setLoading(false);
    });

    const unsubData = signalRService.onFileData((aid, data) => {
      if (aid !== agentId) return;
      setDownloading('');
      if (data.error) {
        setError(data.error);
        return;
      }
      if (data.data) {
        // Trigger browser download
        const byteChars = atob(data.data);
        const byteArray = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
          byteArray[i] = byteChars.charCodeAt(i);
        }
        const blob = new Blob([byteArray]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.path.split('\\').pop() || 'file';
        a.click();
        URL.revokeObjectURL(url);
      }
    });

    const unsubResult = signalRService.onFileResult((aid, data) => {
      if (aid !== agentId) return;
      setUploading(false);
      if (data.error) {
        setError(data.error);
      } else {
        // Refresh current directory after upload
        browse(currentPath);
      }
    });

    // Initial browse
    browse(currentPath);

    return () => {
      unsubList();
      unsubData();
      unsubResult();
    };
  }, [open, agentId]);

  const handleNavigate = useCallback((entry: FileEntry) => {
    if (!entry.isDir) return;
    const newPath = currentPath.endsWith('\\')
      ? `${currentPath}${entry.name}`
      : `${currentPath}\\${entry.name}`;
    browse(newPath);
  }, [currentPath, browse]);

  const handleGoUp = useCallback(() => {
    const parts = currentPath.replace(/\\$/, '').split('\\');
    if (parts.length <= 1) return;
    parts.pop();
    let parent = parts.join('\\');
    if (parent.length === 2 && parent[1] === ':') parent += '\\'; // C: → C:\
    browse(parent);
  }, [currentPath, browse]);

  const handleDownload = useCallback((entry: FileEntry) => {
    const connection = signalRService.getConnection();
    if (!connection) return;
    const filePath = currentPath.endsWith('\\')
      ? `${currentPath}${entry.name}`
      : `${currentPath}\\${entry.name}`;
    setDownloading(entry.name);
    setError('');
    connection.invoke('DownloadRemoteFile', agentId, filePath).catch((err) => {
      setError(String(err));
      setDownloading('');
    });
  }, [agentId, currentPath]);

  const handleUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setError('File too large (max 10MB)');
      return;
    }

    const connection = signalRService.getConnection();
    if (!connection) return;

    setUploading(true);
    setError('');

    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(',')[1] || '';
      const remotePath = currentPath.endsWith('\\')
        ? `${currentPath}${file.name}`
        : `${currentPath}\\${file.name}`;
      connection.invoke('UploadRemoteFile', agentId, remotePath, base64).catch((err) => {
        setError(String(err));
        setUploading(false);
      });
    };
    reader.readAsDataURL(file);

    // Reset input
    e.target.value = '';
  }, [agentId, currentPath]);

  const handlePathSubmit = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      browse(currentPath);
    }
  }, [currentPath, browse]);

  return (
    <Drawer anchor="right" open={open} onClose={onClose} sx={{ '& .MuiDrawer-paper': { width: 420 } }}>
      <Box sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
          <Typography variant="h6">File Transfer</Typography>
          <IconButton onClick={onClose} size="small"><CloseIcon /></IconButton>
        </Stack>

        {/* Path bar */}
        <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
          <Tooltip title="Go up">
            <IconButton size="small" onClick={handleGoUp}><BackIcon /></IconButton>
          </Tooltip>
          <TextField
            fullWidth size="small" variant="outlined"
            value={currentPath}
            onChange={(e) => setCurrentPath(e.target.value)}
            onKeyDown={handlePathSubmit}
            placeholder="C:\"
          />
          <Tooltip title="Refresh">
            <IconButton size="small" onClick={() => browse(currentPath)}><RefreshIcon /></IconButton>
          </Tooltip>
        </Stack>

        {/* Actions */}
        <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
          <Button size="small" startIcon={<UploadIcon />} variant="outlined" onClick={handleUpload}
            disabled={uploading}>
            Upload
          </Button>
          <input type="file" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileSelected} />
        </Stack>

        {(loading || uploading || downloading) && <LinearProgress sx={{ mb: 1 }} />}
        {error && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setError('')}>{error}</Alert>}

        <Divider />

        {/* File list */}
        <List dense sx={{ flexGrow: 1, overflow: 'auto' }}>
          {files.map((entry) => (
            <ListItemButton
              key={entry.name}
              onClick={() => entry.isDir ? handleNavigate(entry) : undefined}
              sx={{ py: 0.5 }}
            >
              <ListItemIcon sx={{ minWidth: 32 }}>
                {entry.isDir ? <FolderIcon color="primary" fontSize="small" /> : <FileIcon fontSize="small" />}
              </ListItemIcon>
              <ListItemText
                primary={entry.name}
                secondary={entry.isDir ? 'Folder' : formatSize(entry.size)}
                primaryTypographyProps={{ noWrap: true, fontSize: 13 }}
                secondaryTypographyProps={{ fontSize: 11 }}
              />
              {!entry.isDir && (
                <Tooltip title="Download">
                  <IconButton size="small" onClick={(e) => { e.stopPropagation(); handleDownload(entry); }}
                    disabled={downloading === entry.name}>
                    <DownloadIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </ListItemButton>
          ))}
          {files.length === 0 && !loading && (
            <Typography variant="body2" color="text.secondary" sx={{ p: 2, textAlign: 'center' }}>
              Empty directory
            </Typography>
          )}
        </List>
      </Box>
    </Drawer>
  );
}
