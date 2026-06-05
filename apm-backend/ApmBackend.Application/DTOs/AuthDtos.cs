namespace ApmBackend.Application.DTOs;


public record LoginDto(string Username, string Password);

public record RegisterDto(string Username, string Email, string Password);

public record AuthResponseDto(
    int UserId,
    string Token,
    string Username,
    string Email,
    List<ProjectSummaryDto> Projects,
    UserSubscriptionDto Subscription,
    DateTime ExpiresAt
);

public record UserDto(
    int Id,
    string Username,
    string Email,
    DateTime CreatedAt,
    DateTime? LastLoginAt,
    bool IsActive,
    List<ProjectSummaryDto>? Projects = null,
    UserSubscriptionDto? Subscription = null
);

public record UserSubscriptionDto(
    string Plan,
    int MaxAgents,
    int RetentionDays,
    int CurrentAgentCount
);

public record ChangePasswordDto(string CurrentPassword, string NewPassword);


public record CreateConnectionCodeDto(string AgentName, int? ProjectId = null);

public record ConnectionCodeResponseDto(
    string Code,
    string AgentName,
    int? ProjectId,
    DateTime ExpiresAt,
    DateTime CreatedAt
);

public record ActivateAgentDto(string Code, string HardwareId);

public record ActivateAgentResponseDto(
    string Token,
    string AgentId,
    string Message
);
