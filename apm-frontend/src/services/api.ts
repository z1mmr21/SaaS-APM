import axios from 'axios';
import type { Agent, DashboardData, TopProcess, AuthResponse, ConnectionCode, SecurityPolicy, RemoteSession, RemoteCommand, Project, ProjectMember, SubscriptionDetails, ProjectSummary, UserSubscription } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// JWT interceptor - add token to all requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor - handle 401 (token expired / invalid)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const hadToken = !!localStorage.getItem('token');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      // Redirect to login if not already there
      if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
        // Use React Router-compatible redirect with a message
        const reason = hadToken ? '?reason=session_expired' : '';
        window.location.href = '/login' + reason;
      }
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authApi = {
  login: (username: string, password: string) =>
    api.post<AuthResponse>('/auth/login', { username, password }),

  register: (username: string, email: string, password: string) =>
    api.post<AuthResponse>('/auth/register', { username, email, password }),

  me: () => api.get('/auth/me'),

  changePassword: (currentPassword: string, newPassword: string) =>
    api.put('/auth/password', { currentPassword, newPassword }),

  getSubscription: () => api.get('/auth/subscription'),
  changePlan: (plan: string) => api.put('/auth/subscription', { plan }),
};

// Registration API (connection codes)
export const registrationApi = {
  createCode: (agentName: string, projectId?: number) =>
    api.post<ConnectionCode>('/registration/code', { agentName, ...(projectId ? { projectId } : {}) }),

  getCodes: (projectId?: number) =>
    api.get<ConnectionCode[]>('/registration/codes', { params: projectId ? { projectId } : {} }),
};

// Projects API
export const projectsApi = {
  list: () => api.get<ProjectSummary[]>('/projects'),
  create: (name: string, description?: string) =>
    api.post<Project>('/projects', { name, description }),
  get: (projectId: number) => api.get<Project>(`/projects/${projectId}`),
  update: (projectId: number, data: { name?: string; description?: string }) =>
    api.put(`/projects/${projectId}`, data),
  delete: (projectId: number) => api.delete(`/projects/${projectId}`),

  // Members
  getMembers: (projectId: number) =>
    api.get<ProjectMember[]>(`/projects/${projectId}/members`),
  addMember: (projectId: number, email: string, role: string) =>
    api.post(`/projects/${projectId}/members`, { email, role }),
  updateMemberRole: (projectId: number, userId: number, role: string) =>
    api.put(`/projects/${projectId}/members/${userId}`, { role }),
  removeMember: (projectId: number, userId: number) =>
    api.delete(`/projects/${projectId}/members/${userId}`),

  // Self-remove (leave project)
  leave: (projectId: number) => api.delete(`/projects/${projectId}/members/me`),

  // Project Settings (role permissions)
  getSettings: (projectId: number) =>
    api.get(`/projects/${projectId}/settings`),
  updateSettings: (projectId: number, settings: Record<string, string>) =>
    api.put(`/projects/${projectId}/settings`, settings),

  // Invitations
  getInvitations: () => api.get('/projects/invitations'),
  acceptInvitation: (invitationId: number) =>
    api.post(`/projects/invitations/${invitationId}/accept`),
  declineInvitation: (invitationId: number) =>
    api.post(`/projects/invitations/${invitationId}/decline`),

  // Subscription
  getSubscription: (projectId: number) =>
    api.get<SubscriptionDetails>(`/projects/${projectId}/subscription`),
  changePlan: (projectId: number, plan: string) =>
    api.put(`/projects/${projectId}/subscription`, { plan }),
};

// Agents API
export const agentsApi = {
  getAll: (projectId?: number) => api.get<Agent[]>('/agents', { params: projectId ? { projectId } : {} }),
  getById: (agentId: string) => api.get<Agent>(`/agents/${agentId}`),
  getMode: (agentId: string) => api.get(`/agents/${agentId}/mode`),
  updateMode: (agentId: string, mode: { mode: string; interval: number; topProcessCount: number }) =>
    api.put(`/agents/${agentId}/mode`, mode),
  rename: (agentId: string, name: string) =>
    api.put(`/agents/${agentId}/name`, { name }),
  delete: (agentId: string) =>
    api.delete(`/agents/${agentId}`),
  assignToProject: (agentId: string, projectId: number | null) =>
    api.put(`/agents/${agentId}/project`, { projectId }),
};

// Analytics API
export const analyticsApi = {
  getDashboard: (agentId: string, from?: string, to?: string) =>
    api.get<DashboardData>(`/analytics/dashboard/${agentId}`, {
      params: { from, to },
    }),
  getCpuTimeSeries: (agentId: string, from?: string, to?: string) =>
    api.get(`/analytics/cpu/${agentId}`, {
      params: { from, to },
    }),
  getMemoryTimeSeries: (agentId: string, from?: string, to?: string) =>
    api.get(`/analytics/memory/${agentId}`, {
      params: { from, to },
    }),
  getTopProcesses: (agentId: string, limit = 10) =>
    api.get<TopProcess[]>(`/analytics/processes/top/${agentId}`, {
      params: { limit },
    }),
};

// Remote Control API
export const remoteControlApi = {
  // Policy
  getPolicy: (agentId: string) =>
    api.get<SecurityPolicy>(`/agents/${agentId}/remote/policy`),
  updatePolicy: (agentId: string, policy: SecurityPolicy) =>
    api.put(`/agents/${agentId}/remote/policy`, policy),

  // Sessions
  getSession: (agentId: string) =>
    api.get<RemoteSession>(`/agents/${agentId}/remote/session`),
  startSession: (agentId: string, durationMinutes: number) =>
    api.post(`/agents/${agentId}/remote/session`, { durationMinutes }),
  endSession: (agentId: string) =>
    api.delete(`/agents/${agentId}/remote/session`),

  // Commands
  sendCommand: (agentId: string, commandType: string, payload?: Record<string, any>, timeoutSeconds = 30) =>
    api.post(`/agents/${agentId}/remote/command`, { commandType, payload, timeoutSeconds }),
  getCommand: (agentId: string, commandId: number) =>
    api.get(`/agents/${agentId}/remote/commands/${commandId}`),
  getCommands: (agentId: string, limit = 50) =>
    api.get<RemoteCommand[]>(`/agents/${agentId}/remote/commands`, { params: { limit } }),
};

// === Command Execution Helper ===
// Ensures session, sends command, polls for result — reusable across all pages

let sessionCache: Record<string, boolean> = {};

async function ensureSession(agentId: string): Promise<void> {
  if (sessionCache[agentId]) return;
  try {
    await remoteControlApi.startSession(agentId, 480);
  } catch (err: any) {
    if (err?.response?.status !== 409) throw err;
  }
  sessionCache[agentId] = true;
}

export function clearSessionCache(agentId?: string) {
  if (agentId) delete sessionCache[agentId];
  else sessionCache = {};
}

export interface CommandResult {
  status: 'completed' | 'failed' | 'timeout';
  output?: string;
  error?: string;
  exitCode?: number;
  parsedOutput?: any;
}

export async function executeCommand(
  agentId: string,
  commandType: string,
  payload?: Record<string, any>,
  options?: { timeout?: number; pollInterval?: number; maxWait?: number }
): Promise<CommandResult> {
  const { timeout = 30, pollInterval = 400, maxWait = 15000 } = options || {};

  await ensureSession(agentId);

  const sendRes = await remoteControlApi.sendCommand(agentId, commandType, payload, timeout);
  const commandId = sendRes.data.commandId;

  const start = Date.now();
  while (Date.now() - start < maxWait) {
    await new Promise((r) => setTimeout(r, pollInterval));
    try {
      const res = await remoteControlApi.getCommand(agentId, commandId);
      const { status, output, error, exitCode } = res.data;
      if (status === 'completed' || status === 'failed') {
        let parsedOutput: any = undefined;
        if (output) {
          try { parsedOutput = JSON.parse(output); } catch { parsedOutput = output; }
        }
        return { status, output, error, exitCode, parsedOutput };
      }
    } catch { /* polling error, retry */ }
  }
  return { status: 'timeout', error: 'Command timed out waiting for agent response' };
}

export default api;
