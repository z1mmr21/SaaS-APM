import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  Stack,
  Chip,
  TextField,
  InputAdornment,
} from '@mui/material';
import {
  Folder as FolderIcon,
  InsertDriveFile as FileIcon,
  Search as SearchIcon,
  ArrowUpward as SortAscIcon,
  ArrowDownward as SortDescIcon,
} from '@mui/icons-material';
import { useState, useMemo } from 'react';
import { formatBytes } from '../utils/format';

interface CommandOutputRendererProps {
  output: string;
  commandType: string;
  isLoading?: boolean;
}

// Try to parse JSON from output
function tryParseJson(output: string): any | null {
  if (!output) return null;
  const trimmed = output.trim();
  if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && (trimmed.endsWith('}') || trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  return null;
}

// ===== File List Renderer =====
function FileListOutput({ data }: { data: any }) {
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<'name' | 'size' | 'modified'>('name');
  const [sortAsc, setSortAsc] = useState(true);

  const files: any[] = Array.isArray(data) ? data
    : data?.files ? data.files
    : data?.entries ? data.entries
    : data?.items ? data.items
    : [];

  const currentPath = data?.path || data?.directory || '';

  const filtered = useMemo(() => {
    let result = files.filter(f => {
      const name = (f.name || f.Name || '').toLowerCase();
      return name.includes(search.toLowerCase());
    });

    result.sort((a, b) => {
      // Directories first
      const aIsDir = a.isDirectory || a.type === 'directory' || a.type === 'dir';
      const bIsDir = b.isDirectory || b.type === 'directory' || b.type === 'dir';
      if (aIsDir && !bIsDir) return -1;
      if (!aIsDir && bIsDir) return 1;

      let cmp = 0;
      if (sortField === 'name') {
        cmp = (a.name || a.Name || '').localeCompare(b.name || b.Name || '');
      } else if (sortField === 'size') {
        cmp = (a.size || a.Size || 0) - (b.size || b.Size || 0);
      } else if (sortField === 'modified') {
        cmp = new Date(a.modified || a.Modified || a.lastModified || 0).getTime() -
              new Date(b.modified || b.Modified || b.lastModified || 0).getTime();
      }
      return sortAsc ? cmp : -cmp;
    });

    return result;
  }, [files, search, sortField, sortAsc]);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) setSortAsc(!sortAsc);
    else { setSortField(field); setSortAsc(true); }
  };

  const SortIndicator = ({ field }: { field: typeof sortField }) => {
    if (sortField !== field) return null;
    return sortAsc ? <SortAscIcon sx={{ fontSize: 14, ml: 0.5 }} /> : <SortDescIcon sx={{ fontSize: 14, ml: 0.5 }} />;
  };

  if (files.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
        Empty directory or unrecognized format.
      </Typography>
    );
  }

  return (
    <Box>
      {currentPath && (
        <Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: 'block', fontFamily: 'monospace' }}>
          {currentPath}
        </Typography>
      )}

      <TextField
        size="small"
        placeholder="Filter files..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        fullWidth
        sx={{ mb: 1.5 }}
        InputProps={{
          startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 18 }} /></InputAdornment>,
          sx: { fontSize: '0.85rem', bgcolor: 'rgba(255,255,255,0.03)' },
        }}
      />

      <TableContainer sx={{ maxHeight: 400 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell
                sx={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.8rem', py: 1 }}
                onClick={() => handleSort('name')}
              >
                <Stack direction="row" alignItems="center">Name <SortIndicator field="name" /></Stack>
              </TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 70 }}>Type</TableCell>
              <TableCell
                align="right"
                sx={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.8rem', py: 1, width: 100 }}
                onClick={() => handleSort('size')}
              >
                <Stack direction="row" alignItems="center" justifyContent="flex-end">Size <SortIndicator field="size" /></Stack>
              </TableCell>
              <TableCell
                align="right"
                sx={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.8rem', py: 1, display: { xs: 'none', sm: 'table-cell' } }}
                onClick={() => handleSort('modified')}
              >
                <Stack direction="row" alignItems="center" justifyContent="flex-end">Modified <SortIndicator field="modified" /></Stack>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((file, i) => {
              const name = file.name || file.Name || 'unknown';
              const isDir = file.isDirectory || file.type === 'directory' || file.type === 'dir';
              const size = file.size || file.Size || 0;
              const modified = file.modified || file.Modified || file.lastModified || '';

              return (
                <TableRow key={`${name}-${i}`} hover sx={{ '& td': { py: 0.75, fontSize: '0.82rem' } }}>
                  <TableCell>
                    <Stack direction="row" spacing={1} alignItems="center">
                      {isDir
                        ? <FolderIcon sx={{ fontSize: 18, color: '#f59e0b' }} />
                        : <FileIcon sx={{ fontSize: 18, color: '#64748b' }} />
                      }
                      <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                        {name}
                      </Typography>
                    </Stack>
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={isDir ? 'DIR' : 'FILE'}
                      size="small"
                      color={isDir ? 'warning' : 'default'}
                      sx={{ height: 20, fontSize: '0.65rem', fontWeight: 600 }}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {isDir ? '-' : formatBytes(size)}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.78rem' }}>
                      {modified ? new Date(modified).toLocaleString() : '-'}
                    </Typography>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
        {filtered.length} of {files.length} items
      </Typography>
    </Box>
  );
}

// ===== Process List Renderer =====
function ProcessListOutput({ data }: { data: any }) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'memory' | 'pid' | 'name' | 'threads'>('memory');

  const processes: any[] = Array.isArray(data) ? data
    : data?.processes ? data.processes
    : [];

  const filtered = useMemo(() => {
    return processes
      .filter(p => {
        const name = (p.name || p.Name || '').toLowerCase();
        const pid = String(p.pid || p.PID || p.Pid || '');
        return name.includes(search.toLowerCase()) || pid.includes(search);
      })
      .sort((a, b) => {
        if (sortBy === 'memory') {
          const aMem = a.memoryMb || a.MemoryMb || 0;
          const bMem = b.memoryMb || b.MemoryMb || 0;
          return bMem - aMem;
        }
        if (sortBy === 'threads') return (b.threads || 0) - (a.threads || 0);
        if (sortBy === 'pid') return (a.pid || 0) - (b.pid || 0);
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [processes, search, sortBy]);

  if (processes.length === 0) {
    return <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>No processes found.</Typography>;
  }

  return (
    <Box>
      <TextField
        size="small"
        placeholder="Filter processes..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        fullWidth
        sx={{ mb: 1.5 }}
        InputProps={{
          startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 18 }} /></InputAdornment>,
          sx: { fontSize: '0.85rem', bgcolor: 'rgba(255,255,255,0.03)' },
        }}
      />

      <TableContainer sx={{ maxHeight: 400 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell
                sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 70, cursor: 'pointer' }}
                onClick={() => setSortBy('pid')}
              >PID{sortBy === 'pid' ? ' \u25B2' : ''}</TableCell>
              <TableCell
                sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, cursor: 'pointer' }}
                onClick={() => setSortBy('name')}
              >Name{sortBy === 'name' ? ' \u25B2' : ''}</TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 100, cursor: 'pointer' }}
                onClick={() => setSortBy('memory')}
              >Memory{sortBy === 'memory' ? ' \u25BC' : ''}</TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 80, cursor: 'pointer', display: { xs: 'none', sm: 'table-cell' } }}
                onClick={() => setSortBy('threads')}
              >Threads{sortBy === 'threads' ? ' \u25BC' : ''}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 80, display: { xs: 'none', md: 'table-cell' } }}>Parent</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((proc, i) => {
              const pid = proc.pid || proc.PID || proc.Pid || 0;
              const name = proc.name || proc.Name || 'unknown';
              const memMb = proc.memoryMb || proc.MemoryMb || 0;
              const threads = proc.threads || 0;
              const parentPid = proc.parentPid || proc.parentPID || 0;

              return (
                <TableRow key={`${pid}-${i}`} hover sx={{ '& td': { py: 0.75, fontSize: '0.82rem' } }}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>{pid}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 500, fontSize: '0.82rem' }}>{name}</Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {memMb > 0 ? formatBytes(memMb * 1024 * 1024) : '-'}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                    <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {threads}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                    <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace', fontSize: '0.78rem' }}>
                      {parentPid || '-'}
                    </Typography>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
        {filtered.length} of {processes.length} processes
      </Typography>
    </Box>
  );
}

// ===== Service List Renderer =====
function ServiceListOutput({ data }: { data: any }) {
  const [search, setSearch] = useState('');

  const services: any[] = Array.isArray(data) ? data
    : data?.services ? data.services
    : [];

  const filtered = useMemo(() => {
    return services.filter(s => {
      const name = (s.name || s.Name || s.serviceName || '').toLowerCase();
      const displayName = (s.displayName || s.DisplayName || '').toLowerCase();
      const q = search.toLowerCase();
      return name.includes(q) || displayName.includes(q);
    });
  }, [services, search]);

  if (services.length === 0) {
    return <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>No services found.</Typography>;
  }

  return (
    <Box>
      <TextField
        size="small"
        placeholder="Filter services..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        fullWidth
        sx={{ mb: 1.5 }}
        InputProps={{
          startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 18 }} /></InputAdornment>,
          sx: { fontSize: '0.85rem', bgcolor: 'rgba(255,255,255,0.03)' },
        }}
      />

      <TableContainer sx={{ maxHeight: 400 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1 }}>Service Name</TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, display: { xs: 'none', sm: 'table-cell' } }}>Display Name</TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 90 }}>Status</TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: '0.8rem', py: 1, width: 100, display: { xs: 'none', md: 'table-cell' } }}>Start Type</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((svc, i) => {
              const name = svc.name || svc.Name || svc.serviceName || 'unknown';
              const displayName = svc.displayName || svc.DisplayName || '';
              const status = svc.status || svc.Status || svc.state || 'unknown';
              const startType = svc.startType || svc.StartType || svc.startMode || '';
              const isRunning = status.toLowerCase().includes('running') || status.toLowerCase().includes('started');

              return (
                <TableRow key={`${name}-${i}`} hover sx={{ '& td': { py: 0.75, fontSize: '0.82rem' } }}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.82rem', fontWeight: 500 }}>
                      {name}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.82rem' }}>
                      {displayName || '-'}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={status}
                      size="small"
                      color={isRunning ? 'success' : 'default'}
                      sx={{ height: 20, fontSize: '0.65rem', fontWeight: 600 }}
                    />
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.78rem' }}>
                      {startType || '-'}
                    </Typography>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
        {filtered.length} of {services.length} services
      </Typography>
    </Box>
  );
}

// ===== System Info Renderer =====
function SystemInfoOutput({ data }: { data: any }) {
  // Flatten object to key-value pairs
  const entries: [string, string][] = [];

  const addEntries = (obj: any, prefix = '') => {
    if (!obj || typeof obj !== 'object') return;
    for (const [key, value] of Object.entries(obj)) {
      const label = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        addEntries(value, label);
      } else {
        entries.push([label, String(value ?? '-')]);
      }
    }
  };

  addEntries(data);

  if (entries.length === 0) {
    return <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>No system info available.</Typography>;
  }

  return (
    <TableContainer sx={{ maxHeight: 400 }}>
      <Table size="small">
        <TableBody>
          {entries.map(([key, value], i) => (
            <TableRow key={`${key}-${i}`} hover sx={{ '& td': { py: 0.75, fontSize: '0.82rem' } }}>
              <TableCell sx={{ fontWeight: 500, color: 'text.secondary', width: '40%', fontFamily: 'monospace', fontSize: '0.82rem' }}>
                {key}
              </TableCell>
              <TableCell sx={{ fontFamily: 'monospace', fontSize: '0.82rem', wordBreak: 'break-all' }}>
                {value}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

// ===== Terminal Output (for shell, file_read, etc.) =====
function TerminalOutput({ output }: { output: string }) {
  return (
    <Box
      component="pre"
      sx={{
        m: 0,
        p: 0,
        fontFamily: '"Fira Code", "Cascadia Code", "JetBrains Mono", monospace',
        fontSize: '0.85rem',
        lineHeight: 1.6,
        color: '#c9d1d9',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-all',
      }}
    >
      {output}
    </Box>
  );
}

// ===== Main Renderer =====
export default function CommandOutputRenderer({ output, commandType, isLoading }: CommandOutputRendererProps) {
  if (isLoading) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
        Executing command...
      </Typography>
    );
  }

  if (!output) {
    return (
      <Typography variant="body2" color="text.secondary">
        No output yet. Send a command to see results.
      </Typography>
    );
  }

  const parsed = tryParseJson(output);

  // Route to specialized renderer based on command type
  if (parsed !== null) {
    switch (commandType) {
      case 'file_list':
        return <FileListOutput data={parsed} />;
      case 'process_list':
        return <ProcessListOutput data={parsed} />;
      case 'service_list':
        return <ServiceListOutput data={parsed} />;
      case 'system_info':
        return <SystemInfoOutput data={parsed} />;
      default:
        // Generic JSON - try to detect by structure
        if (Array.isArray(parsed)) {
          if (parsed.length > 0 && parsed[0]) {
            const first = parsed[0];
            if ('name' in first && ('isDirectory' in first || 'type' in first || 'size' in first)) {
              return <FileListOutput data={parsed} />;
            }
            if ('pid' in first || 'PID' in first) {
              return <ProcessListOutput data={parsed} />;
            }
            if (('serviceName' in first || 'displayName' in first) && 'status' in first) {
              return <ServiceListOutput data={parsed} />;
            }
          }
        } else if (typeof parsed === 'object') {
          if ('files' in parsed || 'entries' in parsed) {
            return <FileListOutput data={parsed} />;
          }
          if ('processes' in parsed) {
            return <ProcessListOutput data={parsed} />;
          }
          if ('services' in parsed) {
            return <ServiceListOutput data={parsed} />;
          }
        }
        // Fallback for unknown JSON — render as key-value
        if (typeof parsed === 'object' && !Array.isArray(parsed)) {
          return <SystemInfoOutput data={parsed} />;
        }
        // Array of unknown objects — just show as terminal
        return <TerminalOutput output={JSON.stringify(parsed, null, 2)} />;
    }
  }

  // Plain text output (shell, file_read, errors, etc.)
  return <TerminalOutput output={output} />;
}
