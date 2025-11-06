import axios from 'axios';
import type { Agent, DashboardData, TopProcess } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Agents API
export const agentsApi = {
  getAll: () => api.get<Agent[]>('/agents'),
  getById: (agentId: string) => api.get<Agent>(`/agents/${agentId}`),
  getMode: (agentId: string) => api.get(`/agents/${agentId}/mode`),
  updateMode: (agentId: string, mode: { mode: string; interval: number; topProcessCount: number }) =>
    api.put(`/agents/${agentId}/mode`, mode),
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

export default api;
