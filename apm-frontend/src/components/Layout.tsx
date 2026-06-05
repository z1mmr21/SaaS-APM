import { useState, useCallback, useEffect, useRef } from 'react';
import {
  Box,
  AppBar,
  Toolbar,
  Typography,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  IconButton,
  Avatar,
  Stack,
  Chip,
  Badge,
  Tooltip,
  Popover,
  Button,
  Divider,
  Select,
  MenuItem as MuiMenuItem,
  FormControl,
} from '@mui/material';
import {
  Menu as MenuIcon,
  Dashboard as DashboardIcon,
  Computer as ComputerIcon,
  List as ListIcon,
  Terminal as TerminalIcon,
  DesktopWindows as DesktopIcon,
  MiscellaneousServices as ServicesIcon,
  FolderOpen as FilesIcon,
  Info as SystemInfoIcon,
  EventNote as EventLogIcon,
  Schedule as ScheduleIcon,
  Settings as SettingsIcon,
  Circle as CircleIcon,
  Notifications as NotificationsIcon,
  Logout as LogoutIcon,
  DoneAll as DoneAllIcon,
  DeleteSweep as DeleteSweepIcon,
  FolderSpecial as ProjectsIcon,
  Lock as LockIcon,
} from '@mui/icons-material';
import { useNavigate, useLocation } from 'react-router-dom';
import { useStore } from '../store/useStore';
import type { AppNotification } from '../store/useStore';
import { signalRService } from '../services/signalr';
import { authApi, projectsApi, agentsApi } from '../services/api';
import type { Agent } from '../types';

const drawerWidth = 260;

function formatRelativeTime(date: Date): string {
  const now = Date.now();
  const diff = now - date.getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

interface LayoutProps {
  children: React.ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifAnchor, setNotifAnchor] = useState<HTMLElement | null>(null);
  const [invLoading, setInvLoading] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const user = useStore((s) => s.user);
  const agents = useStore((s) => s.agents);
  const logout = useStore((s) => s.logout);
  const notifications = useStore((s) => s.notifications);
  const unreadCount = useStore((s) => s.unreadCount);
  const markAllRead = useStore((s) => s.markAllRead);
  const clearNotifications = useStore((s) => s.clearNotifications);
  const projects = useStore((s) => s.projects);
  const currentProject = useStore((s) => s.currentProject);
  const setCurrentProject = useStore((s) => s.setCurrentProject);
  const setProjects = useStore((s) => s.setProjects);
  const addNotification = useStore((s) => s.addNotification);

  const invitations = useStore((s) => s.invitations);
  const setInvitations = useStore((s) => s.setInvitations);
  const setAgents = useStore((s) => s.setAgents);
  const setSelectedAgent = useStore((s) => s.setSelectedAgent);
  const selectedAgent = useStore((s) => s.selectedAgent);
  const updateAgentStatus = useStore((s) => s.updateAgentStatus);
  const setSubscription = useStore((s) => s.setSubscription);
  const setProjectSettings = useStore((s) => s.setProjectSettings);
  const userSubRef = useRef<any>(null); // cache user's own subscription for "My Agents"
  const contextVersionRef = useRef(0); // guards against stale async responses

  const initialLoadDone = useRef(false);
  const currentProjectRef = useRef(currentProject);
  currentProjectRef.current = currentProject;

  // ─── Helper: load agents for current context and auto-select ───
  const loadAgentsForContext = useCallback(async (projectId?: number) => {
    try {
      const res = await agentsApi.getAll(projectId);
      const agentsList: Agent[] = res.data;
      const state = useStore.getState();

      // Atomically set agents + fix selectedAgent
      setAgents(agentsList);

      if (agentsList.length > 0) {
        const currentStillExists = state.selectedAgent &&
          agentsList.find((a) => a.agentId === state.selectedAgent!.agentId);
        if (!currentStillExists) {
          const firstOnline = agentsList.find((a) => a.isOnline);
          setSelectedAgent(firstOnline || agentsList[0]);
        } else {
          // Update selectedAgent data (e.g. name change, online status)
          const updated = agentsList.find((a) => a.agentId === state.selectedAgent!.agentId);
          if (updated) setSelectedAgent(updated);
        }
      } else {
        setSelectedAgent(null);
      }
    } catch (e) {
      console.error('Failed to load agents', e);
    }
  }, [setAgents, setSelectedAgent]);

  const loadInvitations = useCallback(async () => {
    try {
      const res = await projectsApi.getInvitations();
      setInvitations(res.data);
    } catch { /* ignore */ }
  }, [setInvitations]);

  const handleAcceptInvitation = useCallback(async (id: number) => {
    try {
      setInvLoading(`accept-${id}`);
      const res = await projectsApi.acceptInvitation(id);
      const acceptedProjectId = res?.data?.projectId as number | undefined;

      // Join the SignalR group for this newly-joined project so our already-open
      // connection will receive its broadcasts (members changes, agent list, etc.).
      // Without this, the group membership is only set on OnConnectedAsync — the
      // user would have to reconnect/refresh to see live updates.
      if (acceptedProjectId != null) {
        const conn = signalRService.getConnection();
        if (conn) {
          conn.invoke('JoinProjectGroup', acceptedProjectId).catch((e) =>
            console.error('JoinProjectGroup failed:', e));
        }
      }

      // Remove from store (SignalR will also trigger refresh but instant local update is better UX)
      const updated = useStore.getState().invitations.filter((i: any) => i.id !== id);
      setInvitations(updated);
      // Refresh projects and agents after accepting
      const projRes = await projectsApi.list();
      setProjects(projRes.data);
    } catch { /* ignore */ } finally {
      setInvLoading(null);
    }
  }, [setProjects, setInvitations]);

  const handleDeclineInvitation = useCallback(async (id: number) => {
    try {
      setInvLoading(`decline-${id}`);
      await projectsApi.declineInvitation(id);
      const updated = useStore.getState().invitations.filter((i: any) => i.id !== id);
      setInvitations(updated);
    } catch { /* ignore */ } finally {
      setInvLoading(null);
    }
  }, [setInvitations]);

  // ─── Session validation + load projects + subscription + invitations on mount ───
  useEffect(() => {
    // Validate session
    authApi.me().catch(() => {
      // Token invalid (401 interceptor will redirect to login)
    });

    // Load fresh projects from server (fixes stale localStorage data)
    projectsApi.list().then((res) => {
      setProjects(res.data);
      // Validate currentProject still exists
      const cp = currentProjectRef.current;
      if (cp && !res.data.find((p: any) => p.id === cp.id)) {
        setCurrentProject(null);
      }
    }).catch(console.error);

    // Load user's own subscription (used for "My Agents" context)
    authApi.getSubscription().then((res) => {
      userSubRef.current = res.data;
      // If currently in My Agents context, set as active subscription
      if (!currentProjectRef.current) {
        setSubscription(res.data);
      }
    }).catch(console.error);

    loadInvitations();
  }, []);

  // ─── Load agents + subscription when environment (project context) changes ───
  useEffect(() => {
    const version = ++contextVersionRef.current;
    loadAgentsForContext(currentProject?.id);

    // Load subscription + project settings for current context
    if (currentProject) {
      // In project context — use project creator's subscription
      projectsApi.getSubscription(currentProject.id).then((res) => {
        if (contextVersionRef.current === version) setSubscription(res.data);
      }).catch(console.error);
      // Load project-specific role permissions
      projectsApi.getSettings(currentProject.id).then((res) => {
        if (contextVersionRef.current === version) setProjectSettings(res.data);
      }).catch(console.error);
    } else {
      // My Agents — use user's own subscription, no project settings
      if (userSubRef.current) {
        setSubscription(userSubRef.current);
      }
      setProjectSettings(null);
    }
  }, [currentProject?.id, loadAgentsForContext]);

  // ─── SignalR: global handlers (registered ONCE, use refs for current state) ───
  useEffect(() => {
    signalRService.start();

    const unsubs: Array<() => void> = [];

    // Agent list changed (new agent registered, deleted, reassigned, renamed).
    // Refresh BOTH agents in current context AND projects list (card counts).
    unsubs.push(signalRService.onAgentList(() => {
      const proj = currentProjectRef.current;
      loadAgentsForContext(proj?.id);
      // Also refresh projects so project cards show up-to-date agent counts
      projectsApi.list().then((res) => setProjects(res.data)).catch(console.error);
    }));

    // Agent status changed (online/offline)
    unsubs.push(signalRService.onAgentStatus((agentId, isOnline) => {
      updateAgentStatus(agentId, isOnline);

      if (initialLoadDone.current) {
        const agent = useStore.getState().agents.find((a) => a.agentId === agentId);
        const name = agent?.name || agentId;
        addNotification({
          type: isOnline ? 'agent_online' : 'agent_offline',
          message: isOnline ? `Agent ${name} is back online` : `Agent ${name} went offline`,
          agentName: name,
          timestamp: new Date(),
        });
      }
    }));

    // Project list changed (invited/removed/deleted)
    unsubs.push(signalRService.onProjectList(() => {
      projectsApi.list().then((res) => {
        setProjects(res.data);
        const cp = currentProjectRef.current;
        if (cp && !res.data.find((p) => p.id === cp.id)) {
          setCurrentProject(null);
        }
      }).catch(console.error);
    }));

    // New project invitation
    unsubs.push(signalRService.onProjectInvitation(() => {
      loadInvitations();
    }));

    // Role changed in a project
    unsubs.push(signalRService.onMemberRoleChanged((projectName, newRole) => {
      addNotification({
        type: 'info',
        message: `Your role in "${projectName}" changed to ${newRole}`,
        timestamp: new Date(),
      });
      // Refresh projects to get updated role
      projectsApi.list().then((res) => setProjects(res.data)).catch(console.error);
    }));

    // Removed from a project
    unsubs.push(signalRService.onRemovedFromProject((projectName) => {
      addNotification({
        type: 'info',
        message: `You were removed from project "${projectName}"`,
        timestamp: new Date(),
      });
      // Refresh projects and switch to My Agents if currently viewing that project
      projectsApi.list().then((res) => {
        setProjects(res.data);
        const cp = currentProjectRef.current;
        if (cp && !res.data.find((p: any) => p.id === cp.id)) {
          setCurrentProject(null);
        }
      }).catch(console.error);
      // Refresh invitations too
      loadInvitations();
    }));

    // Project members changed (someone joined/left/role changed) — refresh
    // project list so card counts (member count) are up-to-date everywhere.
    unsubs.push(signalRService.onProjectMembersChanged((_projectId) => {
      projectsApi.list().then((res) => setProjects(res.data)).catch(console.error);
    }));

    // Project settings changed (Owner updated role permissions)
    unsubs.push(signalRService.onProjectSettingsChanged((projectId) => {
      const cp = currentProjectRef.current;
      if (cp && cp.id === projectId) {
        projectsApi.getSettings(projectId).then((res) => {
          setProjectSettings(res.data);
        }).catch(console.error);
      }
    }));

    // User's own subscription plan changed (e.g. upgraded Free → Pro)
    unsubs.push(signalRService.onUserSubscriptionChanged((plan) => {
      authApi.getSubscription().then((res) => {
        userSubRef.current = res.data;
        if (!currentProjectRef.current) {
          setSubscription(res.data);
        }
      }).catch(console.error);
      addNotification({
        type: 'info',
        message: `Your subscription plan changed to ${plan}`,
        timestamp: new Date(),
      });
    }));

    // A project's plan changed (project owner upgraded/downgraded)
    unsubs.push(signalRService.onProjectSubscriptionChanged((projectId, plan) => {
      const cp = currentProjectRef.current;
      if (cp && cp.id === projectId) {
        projectsApi.getSubscription(projectId).then((res) => {
          setSubscription(res.data);
        }).catch(console.error);
      }
      projectsApi.list().then((res) => setProjects(res.data)).catch(console.error);
      addNotification({
        type: 'info',
        message: `Project "${cp?.name ?? '#' + projectId}" plan changed to ${plan}`,
        timestamp: new Date(),
      });
    }));

    initialLoadDone.current = true;

    // Cleanup on unmount (full logout/app teardown). Multiple useEffect remounts
    // would otherwise leak handlers — we need to remove all of this effect's subs.
    return () => {
      unsubs.forEach((u) => u());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNotifOpen = useCallback((e: React.MouseEvent<HTMLElement>) => {
    setNotifAnchor(e.currentTarget);
  }, []);

  const handleNotifClose = useCallback(() => {
    setNotifAnchor(null);
  }, []);

  const handleLogout = () => {
    signalRService.stop();
    logout();
    navigate('/login');
  };

  const handleDrawerToggle = () => {
    setMobileOpen(!mobileOpen);
  };

  const subscription = useStore((s) => s.subscription);
  const features = subscription?.features;

  const menuItems = [
    { text: 'Dashboard', icon: <DashboardIcon />, path: '/' },
    { text: 'Projects', icon: <ProjectsIcon />, path: '/projects' },
    { text: 'Agents', icon: <ComputerIcon />, path: '/agents' },
    { text: 'Task Manager', icon: <ListIcon />, path: '/tasks' },
    { text: 'Services', icon: <ServicesIcon />, path: '/services', feature: 'serviceManagement' as const },
    { text: 'File Manager', icon: <FilesIcon />, path: '/files', feature: 'fileManagerRead' as const },
    { text: 'System Info', icon: <SystemInfoIcon />, path: '/system' },
    { text: 'Event Log', icon: <EventLogIcon />, path: '/events', feature: 'eventLog' as const },
    { text: 'Scheduled Tasks', icon: <ScheduleIcon />, path: '/scheduled', feature: 'scheduledTasks' as const },
    { text: 'Remote Shell', icon: <TerminalIcon />, path: '/remote', feature: 'remoteShell' as const },
    { text: 'Remote Desktop', icon: <DesktopIcon />, path: '/desktop', feature: 'remoteDesktop' as const },
    { text: 'Settings', icon: <SettingsIcon />, path: '/settings' },
  ];

  const drawer = (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Logo Section */}
      <Box sx={{ p: 3, pb: 2 }}>
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: 2,
              background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: '1.2rem',
            }}
          >
            A
          </Box>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              APM Monitor
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Performance Tracking
            </Typography>
          </Box>
        </Stack>
      </Box>

      {/* Status Indicator */}
      <Box sx={{ px: 3, pb: 2 }}>
        {(() => {
          const onlineCount = agents.filter(a => a.isOnline).length;
          const totalCount = agents.length;
          const allOnline = totalCount > 0 && onlineCount === totalCount;
          const someOffline = totalCount > 0 && onlineCount < totalCount;
          const statusColor = allOnline ? '#10b981' : someOffline && onlineCount > 0 ? '#f59e0b' : '#ef4444';
          const label = totalCount === 0
            ? 'No Agents'
            : allOnline
              ? `All Systems Online (${totalCount})`
              : `${onlineCount}/${totalCount} Online`;
          return (
            <Chip
              icon={<CircleIcon sx={{ fontSize: 10, color: `${statusColor} !important` }} />}
              label={label}
              size="small"
              sx={{
                backgroundColor: `${statusColor}18`,
                color: statusColor,
                border: `1px solid ${statusColor}33`,
                fontWeight: 500,
              }}
            />
          );
        })()}
      </Box>

      {/* Context Selector */}
      <Box sx={{ px: 2, pb: 2 }}>
        <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, mb: 0.5, display: 'block', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', fontSize: '0.65rem' }}>
          Environment
        </Typography>
        <FormControl fullWidth size="small">
          <Select
            value={currentProject?.id ?? 'local'}
            onChange={(e) => {
              if (e.target.value === 'local') {
                setCurrentProject(null);
              } else {
                const proj = projects.find(p => p.id === e.target.value);
                setCurrentProject(proj || null);
              }
            }}
            sx={{
              borderRadius: 2,
              fontSize: '0.85rem',
              '& .MuiSelect-select': { py: 1 },
              backgroundColor: 'rgba(255,255,255,0.03)',
            }}
          >
            <MuiMenuItem value="local">
              <Stack direction="row" spacing={1} alignItems="center">
                <ComputerIcon sx={{ fontSize: 16, color: '#10b981' }} />
                <Typography variant="body2" noWrap fontWeight={500}>My Agents</Typography>
              </Stack>
            </MuiMenuItem>
            {projects.length > 0 && <Divider sx={{ my: 0.5 }} />}
            {projects.map((p) => (
              <MuiMenuItem key={p.id} value={p.id}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
                  <ProjectsIcon sx={{ fontSize: 16, color: '#8b5cf6' }} />
                  <Typography variant="body2" noWrap fontWeight={500}>{p.name}</Typography>
                  <Chip
                    label={p.role}
                    size="small"
                    sx={{ height: 18, fontSize: '0.6rem', ml: 'auto' }}
                  />
                </Stack>
              </MuiMenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>

      {/* Navigation */}
      <List sx={{ px: 2, flexGrow: 1 }}>
        {menuItems.map((item) => {
          const isActive = location.pathname === item.path;
          const isLocked = item.feature && features && !features[item.feature];
          return (
            <ListItem key={item.text} disablePadding sx={{ mb: 0.5 }}>
              <Tooltip title={isLocked ? `Requires ${item.feature === 'remoteDesktop' ? 'Business' : 'Pro'} plan` : ''} placement="right" disableHoverListener={!isLocked}>
                <ListItemButton
                  selected={isActive}
                  onClick={() => { navigate(item.path); setMobileOpen(false); }}
                  sx={{
                    borderRadius: 2,
                    opacity: isLocked ? 0.5 : 1,
                    '&.Mui-selected': {
                      backgroundColor: 'rgba(59, 130, 246, 0.12)',
                      color: '#3b82f6',
                      '&:hover': {
                        backgroundColor: 'rgba(59, 130, 246, 0.18)',
                      },
                      '& .MuiListItemIcon-root': {
                        color: '#3b82f6',
                      },
                    },
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    },
                  }}
                >
                  <ListItemIcon
                    sx={{
                      minWidth: 40,
                      color: isActive ? '#3b82f6' : 'text.secondary',
                    }}
                  >
                    {item.text === 'Projects' && invitations.length > 0 ? (
                      <Badge badgeContent={invitations.length} color="error" sx={{ '& .MuiBadge-badge': { fontSize: '0.6rem', minWidth: 16, height: 16 } }}>
                        {item.icon}
                      </Badge>
                    ) : item.icon}
                  </ListItemIcon>
                  <ListItemText
                    primary={item.text}
                    primaryTypographyProps={{
                      fontWeight: isActive ? 600 : 500,
                    }}
                  />
                  {isLocked && (
                    <LockIcon sx={{ fontSize: 14, color: 'text.disabled', ml: 0.5 }} />
                  )}
                </ListItemButton>
              </Tooltip>
            </ListItem>
          );
        })}
      </List>

      {/* User Section */}
      <Box sx={{ p: 2, borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Avatar
            sx={{
              width: 36,
              height: 36,
              background: 'linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)',
              fontSize: '0.9rem',
              fontWeight: 600,
            }}
          >
            {user?.username?.charAt(0).toUpperCase() || 'U'}
          </Avatar>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" fontWeight={600} noWrap>
              {user?.username || 'User'}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap component="div">
              {user?.email || ''}
            </Typography>
          </Box>
          <Tooltip title="Logout">
            <IconButton
              size="small"
              onClick={handleLogout}
              sx={{
                color: 'text.secondary',
                '&:hover': {
                  color: '#ef4444',
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                },
              }}
            >
              <LogoutIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {/* AppBar */}
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          width: { sm: `calc(100% - ${drawerWidth}px)` },
          ml: { sm: `${drawerWidth}px` },
        }}
      >
        <Toolbar>
          <IconButton
            color="inherit"
            aria-label="open drawer"
            edge="start"
            onClick={handleDrawerToggle}
            sx={{ mr: 2, display: { sm: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Typography variant="h6" noWrap component="div" fontWeight={600} sx={{ flexGrow: 1, fontSize: { xs: '1rem', sm: '1.25rem' } }}>
            <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
              Application Performance Monitoring
            </Box>
            <Box component="span" sx={{ display: { xs: 'inline', md: 'none' } }}>
              APM Monitor
            </Box>
          </Typography>
          
          {/* Notifications */}
          <IconButton color="inherit" onClick={handleNotifOpen}>
            <Badge
              badgeContent={unreadCount + invitations.length}
              invisible={unreadCount + invitations.length === 0}
              color="error"
            >
              <NotificationsIcon />
            </Badge>
          </IconButton>
          <Popover
            open={Boolean(notifAnchor)}
            anchorEl={notifAnchor}
            onClose={handleNotifClose}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{
              paper: {
                sx: {
                  width: 380,
                  maxHeight: 440,
                  backgroundColor: '#161b22',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 2,
                  display: 'flex',
                  flexDirection: 'column',
                },
              },
            }}
          >
            {/* Header */}
            <Box sx={{ px: 2, py: 1.5, display: 'flex', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
              <Typography variant="subtitle1" fontWeight={600} sx={{ flexGrow: 1 }}>
                Notifications
              </Typography>
              <Tooltip title="Mark all read">
                <IconButton size="small" onClick={markAllRead} sx={{ color: 'text.secondary', mr: 0.5 }}>
                  <DoneAllIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="Clear all">
                <IconButton size="small" onClick={clearNotifications} sx={{ color: 'text.secondary' }}>
                  <DeleteSweepIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>

            {/* Pending invitations */}
            {invitations.length > 0 && (
              <Box sx={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                <Typography variant="caption" color="text.secondary" sx={{ px: 2, pt: 1, display: 'block', fontWeight: 600 }}>
                  Pending Invitations
                </Typography>
                {invitations.map((inv) => (
                  <Box
                    key={inv.id}
                    sx={{
                      px: 2,
                      py: 1.5,
                      backgroundColor: 'rgba(59, 130, 246, 0.08)',
                      borderBottom: '1px solid rgba(255,255,255,0.04)',
                    }}
                  >
                    <Typography variant="body2" sx={{ mb: 1 }}>
                      <strong>{inv.invitedBy}</strong> invites you to <strong>{inv.projectName}</strong> as {inv.role}
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        variant="contained"
                        color="success"
                        disabled={!!invLoading}
                        onClick={() => handleAcceptInvitation(inv.id)}
                        sx={{ borderRadius: 1.5, textTransform: 'none', fontSize: '0.75rem', py: 0.3 }}
                      >
                        Accept
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={!!invLoading}
                        onClick={() => handleDeclineInvitation(inv.id)}
                        sx={{ borderRadius: 1.5, textTransform: 'none', fontSize: '0.75rem', py: 0.3 }}
                      >
                        Decline
                      </Button>
                    </Stack>
                  </Box>
                ))}
              </Box>
            )}

            {/* Notification list */}
            <Box sx={{ overflowY: 'auto', flexGrow: 1 }}>
              {notifications.length === 0 ? (
                <Box sx={{ py: 6, textAlign: 'center' }}>
                  <NotificationsIcon sx={{ fontSize: 40, color: 'rgba(255,255,255,0.15)', mb: 1 }} />
                  <Typography variant="body2" color="text.secondary">
                    No notifications
                  </Typography>
                </Box>
              ) : (
                notifications.map((n: AppNotification) => (
                  <Box
                    key={n.id}
                    sx={{
                      px: 2,
                      py: 1.5,
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 1.5,
                      backgroundColor: n.read ? 'transparent' : 'rgba(59, 130, 246, 0.06)',
                      borderBottom: '1px solid rgba(255,255,255,0.04)',
                      '&:hover': { backgroundColor: 'rgba(255,255,255,0.03)' },
                    }}
                  >
                    <CircleIcon
                      sx={{
                        fontSize: 10,
                        mt: 0.7,
                        color: n.type === 'agent_offline' ? '#ef4444' : n.type === 'agent_online' ? '#10b981' : n.type === 'info' ? '#3b82f6' : '#f59e0b',
                        flexShrink: 0,
                      }}
                    />
                    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                      <Typography variant="body2" sx={{ fontWeight: n.read ? 400 : 500 }}>
                        {n.message}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatRelativeTime(n.timestamp instanceof Date ? n.timestamp : new Date(n.timestamp))}
                      </Typography>
                    </Box>
                  </Box>
                ))
              )}
            </Box>
          </Popover>
        </Toolbar>
      </AppBar>

      {/* Sidebar */}
      <Box
        component="nav"
        sx={{ width: { sm: drawerWidth }, flexShrink: { sm: 0 } }}
      >
        {/* Mobile drawer */}
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={handleDrawerToggle}
          ModalProps={{
            keepMounted: true,
          }}
          sx={{
            display: { xs: 'block', sm: 'none' },
            '& .MuiDrawer-paper': { boxSizing: 'border-box', width: drawerWidth },
          }}
        >
          {drawer}
        </Drawer>

        {/* Desktop drawer */}
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', sm: 'block' },
            '& .MuiDrawer-paper': { boxSizing: 'border-box', width: drawerWidth },
          }}
          open
        >
          {drawer}
        </Drawer>
      </Box>

      {/* Main content - УБРАЛИ Container для полной ширины */}
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          width: { sm: `calc(100% - ${drawerWidth}px)` },
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'background.default',
          overflow: 'auto',
        }}
      >
        <Toolbar />
        <Box sx={{ p: { xs: 1.5, sm: 2, md: 3 }, flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {children}
        </Box>
      </Box>
    </Box>
  );
}
