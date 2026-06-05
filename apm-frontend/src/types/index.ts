// types/index.ts

// === Auth Types ===
export interface User {
  id: number;
  username: string;
  email: string;
  createdAt: string;
  lastLoginAt?: string;
  isActive: boolean;
  projects?: ProjectSummary[];
}

export interface UserSubscription {
  plan: string;
  maxAgents: number;
  retentionDays: number;
  currentAgentCount: number;
}

export interface AuthResponse {
  userId: number;
  token: string;
  username: string;
  email: string;
  projects: ProjectSummary[];
  subscription: UserSubscription;
  expiresAt: string;
}

export interface ConnectionCode {
  code: string;
  agentName: string;
  projectId?: number;
  expiresAt: string;
  createdAt: string;
  isUsed: boolean;
  usedAt?: string;
  isExpired?: boolean;
}

// === Project Types ===
export type ProjectRole = 'Owner' | 'Admin' | 'Operator' | 'Viewer';
export type SubscriptionPlan = 'Free' | 'Pro' | 'Business';

export interface ProjectSummary {
  id: number;
  name: string;
  slug: string;
  role: string;
  description?: string;
  memberCount?: number;
  agentCount?: number;
}

export interface Project {
  id: number;
  name: string;
  slug: string;
  description?: string;
  createdAt: string;
  memberCount: number;
  agentCount: number;
  subscription: SubscriptionSummary;
}

export interface ProjectMember {
  userId: number;
  username: string;
  email: string;
  role: string;
  joinedAt: string;
}

export interface SubscriptionSummary {
  plan: string;
  maxAgents: number;
  retentionDays: number;
  currentAgentCount: number;
}

export interface SubscriptionDetails {
  plan: string;
  maxAgents: number;
  retentionDays: number;
  startedAt: string;
  expiresAt?: string;
  currentAgentCount?: number;
  currentAgents?: number; // project endpoint uses this name
  features: PlanFeatures;
}

export interface PlanFeatures {
  processKill: boolean;
  serviceManagement: boolean;
  eventLog: boolean;
  scheduledTasks: boolean;
  fileManagerRead: boolean;
  fileManagerWrite: boolean;
  remoteShell: boolean;
  remoteDesktop: boolean;
  webhookAlerts: boolean;
  emailAlerts: boolean;
  telegramAlerts: boolean;
  discordAlerts: boolean;
  batchOps: boolean;
  auditLog: boolean;
}

// === Project Settings Types ===
export interface ProjectSettings {
  minRoleForShell: string;
  minRoleForServiceControl: string;
  minRoleForFileDelete: string;
  minRoleForKillProcess: string;
  minRoleForRemoteDesktopInput: string;
  minRoleForAgentConfig: string;
}

// === Agent Types ===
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
  projectId?: number;
  ownerId: number;
  ownerUsername?: string;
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

// === Remote Control Types ===
export interface SecurityPolicy {
  maxTier: number;
  shellEnabled: boolean;
  fileWriteEnabled: boolean;
  fileDeleteEnabled: boolean;
  maxSessionMinutes: number;
  rateLimitPerMinute: number;
  collectionIntervalSeconds: number;
}

export interface RemoteSession {
  active: boolean;
  sessionId?: number;
  maxTier?: number;
  durationMinutes?: number;
  startedAt?: string;
  expiresAt?: string;
  commandsExecuted?: number;
}

// === Service Types ===
export interface WindowsService {
  name: string;
  displayName: string;
  pid: number;
  status: 'running' | 'stopped' | 'paused' | 'other';
}

// === File Manager Types ===
export interface FileEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  modified: string;
  // Drive-specific fields (only when listing drives)
  driveType?: string;
  totalBytes?: number;
  freeBytes?: number;
  volumeLabel?: string;
}

// === System Info Types ===
export interface SystemInfo {
  hostname: string;
  currentUser: string;
  totalMemoryMb: number;
  availableMemoryMb: number;
  memoryUsagePercent: number;
  processorCount: number;
  processorArchitecture: string;
  uptimeSeconds: number;
}

export interface RemoteCommand {
  id: number;
  commandType: string;
  tier: number;
  status: string;
  output?: string;
  exitCode?: number;
  error?: string;
  createdAt: string;
  sentAt?: string;
  completedAt?: string;
}
