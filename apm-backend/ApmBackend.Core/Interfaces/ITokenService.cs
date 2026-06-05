using ApmBackend.Core.Entities;

namespace ApmBackend.Core.Interfaces;

public interface ITokenService
{
    Task<string> GenerateAgentTokenAsync(int agentId);
    Task<Agent?> ValidateAgentTokenAsync(string token);
    string GenerateJwtToken(User user);
    Task RevokeAgentTokensAsync(int agentId);
}
