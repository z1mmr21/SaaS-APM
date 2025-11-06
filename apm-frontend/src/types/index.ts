// types/index.ts
export interface Agent {
  id: number;
  agentId: string;
  name: string;
  hostname?: string;
  osVersion?: string;
  architecture?: string;
  cpuCores?: number;
  totalMemoryMb?: number;
  ipAddress?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  isOnline: boolean;
}

export interface SystemStats {
  currentCpu: number;
  averageCpu: number;
  currentMemory: number;
  averageMemory: number;
  currentDiskUsage: number;
  networkBytesPerSec: number;
  processCount: number;
  lastUpdate: string;
}

export interface MetricTimeSeries {
  timestamp: string;
  value: number;
  avgValue?: number;
  maxValue?: number;
  minValue?: number;
}

export interface TopProcess {
  pid: number;
  name: string;
  cpuPercent: number;
  memoryMb: number;
  username: string;
}

export interface DashboardData {
  agentId: string;
  timestamp: string;
  systemStats: SystemStats;
  cpuTimeSeries: MetricTimeSeries[];
  memoryTimeSeries: MetricTimeSeries[];
  diskTimeSeries: MetricTimeSeries[];
  networkTimeSeries: MetricTimeSeries[];
  topProcesses: TopProcess[];
}
