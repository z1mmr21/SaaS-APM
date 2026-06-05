namespace ApmBackend.Application.DTOs;


public record CreateProjectDto(string Name, string? Description = null);

public record UpdateProjectDto(string Name, string? Description = null);

public record ProjectDto(
    int Id,
    string Name,
    string Slug,
    string? Description,
    string MyRole,
    int MemberCount,
    int AgentCount,
    SubscriptionSummaryDto Subscription,
    DateTime CreatedAt
);

public record ProjectSummaryDto(
    int Id,
    string Name,
    string Slug,
    string Role,
    string? Description,
    int MemberCount,
    int AgentCount
);


public record AddMemberDto(string Email, string Role);

public record UpdateMemberRoleDto(string Role);

public record ProjectMemberDto(
    int UserId,
    string Username,
    string Email,
    string Role,
    DateTime JoinedAt,
    string? InvitedBy = null
);


public record SubscriptionSummaryDto(
    string Plan,
    int MaxAgents,
    int RetentionDays,
    DateTime? ExpiresAt
);

public record SubscriptionDto(
    string Plan,
    int MaxAgents,
    int RetentionDays,
    int CurrentAgents,
    DateTime StartedAt,
    DateTime? ExpiresAt,
    FeaturesDto Features
);

public record ChangePlanDto(string Plan);


public record ProjectSettingsDto(
    string MinRoleForShell,
    string MinRoleForServiceControl,
    string MinRoleForFileDelete,
    string MinRoleForKillProcess,
    string MinRoleForRemoteDesktopInput,
    string MinRoleForAgentConfig
);

public record UpdateProjectSettingsDto(
    string? MinRoleForShell = null,
    string? MinRoleForServiceControl = null,
    string? MinRoleForFileDelete = null,
    string? MinRoleForKillProcess = null,
    string? MinRoleForRemoteDesktopInput = null,
    string? MinRoleForAgentConfig = null
);

public record FeaturesDto(
    bool ProcessKill,
    bool ServiceManagement,
    bool EventLog,
    bool ScheduledTasks,
    bool FileManagerRead,
    bool FileManagerWrite,
    bool RemoteShell,
    bool RemoteDesktop,
    bool WebhookAlerts,
    bool EmailAlerts,
    bool TelegramAlerts,
    bool DiscordAlerts,
    bool BatchOps,
    bool AuditLog
);
