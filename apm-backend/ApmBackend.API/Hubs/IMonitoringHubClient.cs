namespace ApmBackend.API.Hubs;

public interface IMonitoringHubClient
{
    Task ReceiveSystemMetrics(string agentId, object metrics);
    Task ReceiveProcessMetrics(string agentId, object processes);
    Task AgentStatusChanged(string agentId, bool isOnline);
    Task AgentModeChanged(string agentId, string mode, int intervalSeconds);
    Task CommandResult(string agentId, object result);
    Task RemoteSessionChanged(string agentId, object session);
    Task PolicyUpdated(string agentId, object policy);
    Task AgentListChanged();
    Task ProjectListChanged();
    Task ProjectInvitation(string projectName, string invitedBy, string role);
    Task ReceiveDesktopFrame(string agentId, object frame);
    Task ReceiveShellOutput(string agentId, object data);
    Task ReceiveClipboardText(string agentId, object data);
    Task ReceiveFileList(string agentId, object data);
    Task ReceiveFileData(string agentId, object data);
    Task ReceiveFileResult(string agentId, object data);
    Task MemberRoleChanged(string projectName, string newRole);
    Task RemovedFromProject(string projectName);
    Task ProjectMembersChanged(int projectId);
    Task ProjectSettingsChanged(int projectId);
    Task UserSubscriptionChanged(string plan);
    Task ProjectSubscriptionChanged(int projectId, string plan);
}
