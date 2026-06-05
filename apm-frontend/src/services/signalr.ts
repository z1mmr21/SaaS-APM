import * as signalR from '@microsoft/signalr';

// Strip /api suffix — SignalR hub is at /hubs/monitoring, not /api/hubs/monitoring
const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/api\/?$/, '');

// ─── Callback types ───
type SystemMetricsCallback = (agentId: string, data: any) => void;
type ProcessMetricsCallback = (agentId: string, data: any) => void;
type AgentStatusCallback = (agentId: string, isOnline: boolean) => void;
type AgentModeCallback = (agentId: string, mode: string, intervalSeconds: number) => void;
type AgentListCallback = () => void;
type ProjectListCallback = () => void;
type ProjectInvitationCallback = (projectName: string, invitedBy: string, role: string) => void;
type MemberRoleChangedCallback = (projectName: string, newRole: string) => void;
type RemovedFromProjectCallback = (projectName: string) => void;
type ProjectMembersChangedCallback = (projectId: number) => void;
type ProjectSettingsChangedCallback = (projectId: number) => void;
type UserSubscriptionChangedCallback = (plan: string) => void;
type ProjectSubscriptionChangedCallback = (projectId: number, plan: string) => void;
type RemoteSessionCallback = (agentId: string, session: any) => void;
type CommandResultCallback = (agentId: string, result: any) => void;
type CommandOutputCallback = (agentId: string, data: { commandId: number; output: string }) => void;
type ShellOutputCallback = (agentId: string, data: { data: string }) => void;
type ClipboardTextCallback = (agentId: string, data: { text: string }) => void;
type FileListCallback = (agentId: string, data: { path: string; files: Array<{ name: string; isDir: boolean; size: number }> }) => void;
type FileDataCallback = (agentId: string, data: { path: string; data?: string; size?: number; error?: string }) => void;
type FileResultCallback = (agentId: string, data: { path: string; success?: boolean; error?: string; size?: number }) => void;
type DesktopFrameCallback = (agentId: string, frame: {
  frameType: 'full' | 'tiles';
  data?: string;
  tiles?: Array<{ x: number; y: number; w: number; h: number; data: string }>;
  tileCount?: number;
  width: number;
  height: number;
  sequence: number;
  quality?: number;
  cursor?: { x: number; y: number; visible: boolean; type: string };
}) => void;

// Small helper — manages a set of subscribers for one event
class Signal<T extends (...args: any[]) => void> {
  private subs = new Set<T>();

  subscribe(cb: T): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }

  emit(...args: Parameters<T>) {
    // Copy to array first so unsubscribes during dispatch don't skip handlers
    Array.from(this.subs).forEach((cb) => {
      try { cb(...args); } catch (e) { console.error('SignalR handler error:', e); }
    });
  }

  clear() { this.subs.clear(); }
}

class SignalRService {
  private connection: signalR.HubConnection | null = null;
  private subscribedAgents: Set<string> = new Set();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  // ─── Multi-subscriber signals (any page/component can subscribe independently) ───
  private sigSystemMetrics = new Signal<SystemMetricsCallback>();
  private sigProcessMetrics = new Signal<ProcessMetricsCallback>();
  private sigAgentStatus = new Signal<AgentStatusCallback>();
  private sigAgentMode = new Signal<AgentModeCallback>();
  private sigAgentList = new Signal<AgentListCallback>();
  private sigProjectList = new Signal<ProjectListCallback>();
  private sigProjectInvitation = new Signal<ProjectInvitationCallback>();
  private sigMemberRoleChanged = new Signal<MemberRoleChangedCallback>();
  private sigRemovedFromProject = new Signal<RemovedFromProjectCallback>();
  private sigProjectMembersChanged = new Signal<ProjectMembersChangedCallback>();
  private sigProjectSettingsChanged = new Signal<ProjectSettingsChangedCallback>();
  private sigUserSubscriptionChanged = new Signal<UserSubscriptionChangedCallback>();
  private sigProjectSubscriptionChanged = new Signal<ProjectSubscriptionChangedCallback>();
  private sigRemoteSession = new Signal<RemoteSessionCallback>();
  private sigCommandResult = new Signal<CommandResultCallback>();
  private sigCommandOutput = new Signal<CommandOutputCallback>();
  private sigDesktopFrame = new Signal<DesktopFrameCallback>();
  private sigShellOutput = new Signal<ShellOutputCallback>();
  private sigClipboardText = new Signal<ClipboardTextCallback>();
  private sigFileList = new Signal<FileListCallback>();
  private sigFileData = new Signal<FileDataCallback>();
  private sigFileResult = new Signal<FileResultCallback>();

  private starting: Promise<void> | null = null;

  async start(): Promise<void> {
    const token = localStorage.getItem('token');
    if (!token) return;

    if (this.connection?.state === signalR.HubConnectionState.Connected) return;

    // Prevent duplicate concurrent start calls
    if (this.starting) return this.starting;
    this.starting = this._doStart();
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async _doStart(): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) return;

    this.connection = new signalR.HubConnectionBuilder()
      .withUrl(`${API_BASE_URL}/hubs/monitoring`, {
        accessTokenFactory: () => localStorage.getItem('token') || '',
      })
      .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
      .configureLogging(signalR.LogLevel.Information)
      .build();

    // ─── Wire SignalR events to multi-subscriber dispatchers ───
    this.connection.on('ReceiveSystemMetrics', (agentId, data) => this.sigSystemMetrics.emit(agentId, data));
    this.connection.on('ReceiveProcessMetrics', (agentId, data) => this.sigProcessMetrics.emit(agentId, data));
    this.connection.on('AgentStatusChanged', (agentId, isOnline) => this.sigAgentStatus.emit(agentId, isOnline));
    this.connection.on('AgentModeChanged', (agentId, mode, intervalSeconds) => this.sigAgentMode.emit(agentId, mode, intervalSeconds));
    this.connection.on('AgentListChanged', () => this.sigAgentList.emit());
    this.connection.on('ProjectListChanged', () => this.sigProjectList.emit());
    this.connection.on('ProjectInvitation', (projectName, invitedBy, role) => this.sigProjectInvitation.emit(projectName, invitedBy, role));
    this.connection.on('MemberRoleChanged', (projectName, newRole) => this.sigMemberRoleChanged.emit(projectName, newRole));
    this.connection.on('RemovedFromProject', (projectName) => this.sigRemovedFromProject.emit(projectName));
    this.connection.on('ProjectMembersChanged', (projectId) => this.sigProjectMembersChanged.emit(projectId));
    this.connection.on('ProjectSettingsChanged', (projectId) => this.sigProjectSettingsChanged.emit(projectId));
    this.connection.on('UserSubscriptionChanged', (plan) => this.sigUserSubscriptionChanged.emit(plan));
    this.connection.on('ProjectSubscriptionChanged', (projectId, plan) => this.sigProjectSubscriptionChanged.emit(projectId, plan));
    this.connection.on('RemoteSessionChanged', (agentId, session) => this.sigRemoteSession.emit(agentId, session));
    this.connection.on('CommandResult', (agentId, result) => this.sigCommandResult.emit(agentId, result));
    this.connection.on('CommandOutput', (agentId, data) => this.sigCommandOutput.emit(agentId, data));
    this.connection.on('ReceiveDesktopFrame', (agentId, frame) => this.sigDesktopFrame.emit(agentId, frame));
    this.connection.on('ReceiveShellOutput', (agentId, data) => this.sigShellOutput.emit(agentId, data));
    this.connection.on('ReceiveClipboardText', (agentId, data) => this.sigClipboardText.emit(agentId, data));
    this.connection.on('ReceiveFileList', (agentId, data) => this.sigFileList.emit(agentId, data));
    this.connection.on('ReceiveFileData', (agentId, data) => this.sigFileData.emit(agentId, data));
    this.connection.on('ReceiveFileResult', (agentId, data) => this.sigFileResult.emit(agentId, data));

    this.connection.onclose(() => {
      console.log('SignalR: Connection closed');
    });

    this.connection.onreconnecting(() => {
      console.log('SignalR: Reconnecting...');
    });

    this.connection.onreconnected(() => {
      console.log('SignalR: Reconnected');
      // Re-subscribe to agents
      this.subscribedAgents.forEach((agentId) => {
        this.connection?.invoke('SubscribeToAgent', agentId).catch(console.error);
      });
    });

    try {
      await this.connection.start();
      console.log('SignalR: Connected');
    } catch (err) {
      console.error('SignalR: Connection failed', err);
    }
  }

  async stop(): Promise<void> {
    this.subscribedAgents.clear();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connection) {
      await this.connection.stop();
      this.connection = null;
    }
  }

  async subscribeToAgent(agentId: string): Promise<void> {
    if (!this.connection || this.connection.state !== signalR.HubConnectionState.Connected) return;
    if (this.subscribedAgents.has(agentId)) return;

    try {
      await this.connection.invoke('SubscribeToAgent', agentId);
      this.subscribedAgents.add(agentId);
    } catch (err) {
      console.error('SignalR: Failed to subscribe to agent', agentId, err);
    }
  }

  async unsubscribeFromAgent(agentId: string): Promise<void> {
    if (!this.connection || this.connection.state !== signalR.HubConnectionState.Connected) return;
    if (!this.subscribedAgents.has(agentId)) return;

    try {
      await this.connection.invoke('UnsubscribeFromAgent', agentId);
      this.subscribedAgents.delete(agentId);
    } catch (err) {
      console.error('SignalR: Failed to unsubscribe from agent', agentId, err);
    }
  }

  isConnected(): boolean {
    return this.connection?.state === signalR.HubConnectionState.Connected;
  }

  // ─── Multi-subscriber API: every caller gets its own slot, returns unsubscribe fn ───
  onSystemMetrics(cb: SystemMetricsCallback) { return this.sigSystemMetrics.subscribe(cb); }
  onProcessMetrics(cb: ProcessMetricsCallback) { return this.sigProcessMetrics.subscribe(cb); }
  onAgentStatus(cb: AgentStatusCallback) { return this.sigAgentStatus.subscribe(cb); }
  onAgentMode(cb: AgentModeCallback) { return this.sigAgentMode.subscribe(cb); }
  onAgentList(cb: AgentListCallback) { return this.sigAgentList.subscribe(cb); }
  onProjectList(cb: ProjectListCallback) { return this.sigProjectList.subscribe(cb); }
  onProjectInvitation(cb: ProjectInvitationCallback) { return this.sigProjectInvitation.subscribe(cb); }
  onMemberRoleChanged(cb: MemberRoleChangedCallback) { return this.sigMemberRoleChanged.subscribe(cb); }
  onRemovedFromProject(cb: RemovedFromProjectCallback) { return this.sigRemovedFromProject.subscribe(cb); }
  onProjectMembersChanged(cb: ProjectMembersChangedCallback) { return this.sigProjectMembersChanged.subscribe(cb); }
  onProjectSettingsChanged(cb: ProjectSettingsChangedCallback) { return this.sigProjectSettingsChanged.subscribe(cb); }
  onUserSubscriptionChanged(cb: UserSubscriptionChangedCallback) { return this.sigUserSubscriptionChanged.subscribe(cb); }
  onProjectSubscriptionChanged(cb: ProjectSubscriptionChangedCallback) { return this.sigProjectSubscriptionChanged.subscribe(cb); }
  onRemoteSession(cb: RemoteSessionCallback) { return this.sigRemoteSession.subscribe(cb); }
  onCommandResult(cb: CommandResultCallback) { return this.sigCommandResult.subscribe(cb); }
  onCommandOutput(cb: CommandOutputCallback) { return this.sigCommandOutput.subscribe(cb); }
  onDesktopFrame(cb: DesktopFrameCallback) { return this.sigDesktopFrame.subscribe(cb); }
  onShellOutput(cb: ShellOutputCallback) { return this.sigShellOutput.subscribe(cb); }
  onClipboardText(cb: ClipboardTextCallback) { return this.sigClipboardText.subscribe(cb); }
  onFileList(cb: FileListCallback) { return this.sigFileList.subscribe(cb); }
  onFileData(cb: FileDataCallback) { return this.sigFileData.subscribe(cb); }
  onFileResult(cb: FileResultCallback) { return this.sigFileResult.subscribe(cb); }

  // Get the underlying connection for hub invocations
  getConnection(): signalR.HubConnection | null {
    return this.connection;
  }
}

// Singleton instance
export const signalRService = new SignalRService();
