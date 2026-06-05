using ApmBackend.Core.Entities;

namespace ApmBackend.Core.Interfaces;

public record ConnectionCodeResult(string Code, DateTime ExpiresAt);
public record AgentActivationResult(string Token, string AgentId, int AgentDbId, int OwnerId, int? ProjectId, int? PreviousProjectId);

public interface IConnectionCodeService
{
    Task<ConnectionCodeResult> GenerateCodeAsync(string agentName, int userId, int? projectId = null);
    Task<ConnectionCode?> ValidateCodeAsync(string code);
    Task<AgentActivationResult?> ActivateAgentAsync(string code, string hardwareId);
    Task<List<ConnectionCode>> GetUserCodesAsync(int userId, int? projectId = null);
}
