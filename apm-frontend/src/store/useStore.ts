import { create } from 'zustand';
import type { Agent, DashboardData, User, ProjectSummary, SubscriptionDetails, ProjectSettings } from '../types';

export interface AppNotification {
  id: string;
  type: 'agent_offline' | 'agent_online' | 'session_expired' | 'info';
  message: string;
  agentName?: string;
  timestamp: Date;
  read: boolean;
}

interface AppState {
  // Auth
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;

  // Projects
  projects: ProjectSummary[];
  currentProject: ProjectSummary | null;

  // App data
  agents: Agent[];
  selectedAgent: Agent | null;
  dashboardData: DashboardData | null;
  loading: boolean;
  error: string | null;

  // Subscription (active context — user's own or project creator's)
  subscription: SubscriptionDetails | null;
  // Project settings (role-based permission overrides, null for My Agents)
  projectSettings: ProjectSettings | null;

  // Invitations
  invitations: any[];

  // Notifications
  notifications: AppNotification[];
  unreadCount: number;

  // Auth actions
  setAuth: (token: string, user: User) => void;
  logout: () => void;

  // Project actions
  setProjects: (projects: ProjectSummary[]) => void;
  setCurrentProject: (project: ProjectSummary | null) => void;

  // Data actions
  setAgents: (agents: Agent[]) => void;
  setSelectedAgent: (agent: Agent | null) => void;
  setDashboardData: (data: DashboardData | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  updateAgentStatus: (agentId: string, isOnline: boolean) => void;

  // Invitation actions
  setInvitations: (invitations: any[]) => void;

  // Subscription actions
  setSubscription: (sub: SubscriptionDetails | null) => void;
  setProjectSettings: (settings: ProjectSettings | null) => void;

  // Notification actions
  addNotification: (notification: Omit<AppNotification, 'id' | 'read'>) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
}

// Load persisted state from localStorage
const savedToken = localStorage.getItem('token');
const savedUser = localStorage.getItem('user');
const savedProjects = localStorage.getItem('projects');
const savedCurrentProject = localStorage.getItem('currentProject');

export const useStore = create<AppState>((set, get) => ({
  // Auth (restore from localStorage)
  token: savedToken,
  user: savedUser ? JSON.parse(savedUser) : null,
  isAuthenticated: !!savedToken,

  // Projects (from dedicated localStorage key, not from user object)
  projects: savedProjects ? JSON.parse(savedProjects) : [],
  currentProject: savedCurrentProject ? JSON.parse(savedCurrentProject) : null,

  // App data
  agents: [],
  selectedAgent: null,
  dashboardData: null,
  loading: false,
  error: null,

  // Invitations
  invitations: [],

  // Subscription
  subscription: null,
  projectSettings: null,

  // Notifications
  notifications: [],
  unreadCount: 0,

  // ─── Auth actions ───

  setAuth: (token, user) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));

    // Persist projects separately so setProjects() updates survive reload
    const projects = user.projects || [];
    localStorage.setItem('projects', JSON.stringify(projects));

    // Restore or auto-select currentProject
    const savedProj = localStorage.getItem('currentProject');
    let currentProject = savedProj ? JSON.parse(savedProj) : null;
    if (currentProject && !projects.find((p: ProjectSummary) => p.id === currentProject.id)) {
      // Saved project no longer in list — reset
      currentProject = null;
      localStorage.removeItem('currentProject');
    }

    set({ token, user, isAuthenticated: true, projects, currentProject });
  },

  logout: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('projects');
    localStorage.removeItem('currentProject');
    set({
      token: null,
      user: null,
      isAuthenticated: false,
      projects: [],
      currentProject: null,
      agents: [],
      selectedAgent: null,
      dashboardData: null,
      invitations: [],
      subscription: null,
      projectSettings: null,
      notifications: [],
      unreadCount: 0,
    });
  },

  // ─── Project actions ───

  setProjects: (projects) => {
    // Persist to localStorage so projects survive page reload
    localStorage.setItem('projects', JSON.stringify(projects));

    // Validate currentProject is still in the list
    const state = get();
    let { currentProject } = state;
    if (currentProject) {
      const found = projects.find(p => p.id === currentProject!.id);
      if (!found) {
        // Project was deleted or user was removed — reset to My Agents
        currentProject = null;
        localStorage.removeItem('currentProject');
      } else if (found.role !== currentProject.role || found.name !== currentProject.name) {
        // Role or name changed — update
        currentProject = found;
        localStorage.setItem('currentProject', JSON.stringify(currentProject));
      }
    }

    set({ projects, currentProject });
  },

  setCurrentProject: (project) => {
    if (project) {
      localStorage.setItem('currentProject', JSON.stringify(project));
    } else {
      localStorage.removeItem('currentProject');
    }
    // Clear agent/dashboard/settings/subscription state when switching environment
    set({ currentProject: project, agents: [], selectedAgent: null, dashboardData: null, projectSettings: null, subscription: null });
  },

  // ─── Data actions ───

  setAgents: (agents) => set({ agents }),
  setSelectedAgent: (agent) => set({ selectedAgent: agent }),
  setDashboardData: (data) => set({ dashboardData: data }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),

  updateAgentStatus: (agentId, isOnline) =>
    set((state) => ({
      agents: state.agents.map((a) =>
        a.agentId === agentId ? { ...a, isOnline, lastSeenAt: isOnline ? new Date().toISOString() : a.lastSeenAt } : a
      ),
      selectedAgent:
        state.selectedAgent?.agentId === agentId
          ? { ...state.selectedAgent, isOnline, lastSeenAt: isOnline ? new Date().toISOString() : state.selectedAgent.lastSeenAt }
          : state.selectedAgent,
    })),

  // ─── Invitation actions ───

  setInvitations: (invitations) => set({ invitations }),

  // ─── Subscription actions ───

  setSubscription: (sub) => set({ subscription: sub }),
  setProjectSettings: (settings) => set({ projectSettings: settings }),

  // ─── Notification actions ───

  addNotification: (notification) =>
    set((state) => {
      const newNotification: AppNotification = {
        ...notification,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        read: false,
      };
      const updated = [newNotification, ...state.notifications].slice(0, 50);
      return {
        notifications: updated,
        unreadCount: updated.filter((n) => !n.read).length,
      };
    }),

  markAllRead: () =>
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
      unreadCount: 0,
    })),

  clearNotifications: () =>
    set({ notifications: [], unreadCount: 0 }),
}));
