import { create } from 'zustand';
import type { Agent, DashboardData } from '../types';

interface AppState {
  agents: Agent[];
  selectedAgent: Agent | null;
  dashboardData: DashboardData | null;
  loading: boolean;
  error: string | null;
  
  setAgents: (agents: Agent[]) => void;
  setSelectedAgent: (agent: Agent | null) => void;
  setDashboardData: (data: DashboardData | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
}

export const useStore = create<AppState>((set) => ({
  agents: [],
  selectedAgent: null,
  dashboardData: null,
  loading: false,
  error: null,
  
  setAgents: (agents) => set({ agents }),
  setSelectedAgent: (agent) => set({ selectedAgent: agent }),
  setDashboardData: (data) => set({ dashboardData: data }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
}));
