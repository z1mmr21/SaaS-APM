using System.Security.Cryptography;
using ApmBackend.Core.Entities;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ApmBackend.Application.Services;

public class ConnectionCodeService : IConnectionCodeService
{
    private readonly ApmDbContext _context;
    private readonly ITokenService _tokenService;
    private readonly ILogger<ConnectionCodeService> _logger;

    private const string CodeChars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private const int CodeLength = 6;
    private const int ExpirationMinutes = 10;

    public ConnectionCodeService(
        ApmDbContext context,
        ITokenService tokenService,
        ILogger<ConnectionCodeService> logger)
    {
        _context = context;
        _tokenService = tokenService;
        _logger = logger;
    }

    public async Task<ConnectionCodeResult> GenerateCodeAsync(string agentName, int userId, int? projectId = null)
    {
        string code;
        do
        {
            code = GenerateRandomCode();
        } while (await _context.ConnectionCodes.AnyAsync(c => c.Code == code && !c.IsUsed && c.ExpiresAt > DateTime.UtcNow));

        var connectionCode = new ConnectionCode
        {
            Code = code,
            AgentName = agentName,
            CreatedByUserId = userId,
            ProjectId = projectId,
            CreatedAt = DateTime.UtcNow,
            ExpiresAt = DateTime.UtcNow.AddMinutes(ExpirationMinutes)
        };

        _context.ConnectionCodes.Add(connectionCode);
        await _context.SaveChangesAsync();

        _logger.LogInformation("Generated connection code {Code} for user {UserId}, project {ProjectId}, agent: {AgentName}",
            code, userId, projectId, agentName);

        return new ConnectionCodeResult(code, connectionCode.ExpiresAt);
    }

    public async Task<ConnectionCode?> ValidateCodeAsync(string code)
    {
        return await _context.ConnectionCodes
            .Include(c => c.CreatedByUser)
            .FirstOrDefaultAsync(c =>
                c.Code == code.ToUpperInvariant() &&
                !c.IsUsed &&
                c.ExpiresAt > DateTime.UtcNow);
    }

    public async Task<AgentActivationResult?> ActivateAgentAsync(string code, string hardwareId)
    {
        var connectionCode = await ValidateCodeAsync(code);
        if (connectionCode == null)
        {
            _logger.LogWarning("Agent activation failed: invalid or expired code {Code}", code);
            return null;
        }

        var existingAgent = await _context.Agents
            .FirstOrDefaultAsync(a => a.AgentId == hardwareId && a.OwnerId == connectionCode.CreatedByUserId);

        Agent agent;
        int? previousProjectId = null;
        if (existingAgent != null)
        {
            agent = existingAgent;
            previousProjectId = agent.ProjectId;
            agent.Name = connectionCode.AgentName;
            agent.ProjectId = connectionCode.ProjectId;
            agent.IsRegistered = true;
            agent.RegisteredAt = DateTime.UtcNow;
            agent.UpdatedAt = DateTime.UtcNow;
            await _tokenService.RevokeAgentTokensAsync(agent.Id);
        }
        else
        {
            agent = new Agent
            {
                AgentId = hardwareId,
                Name = connectionCode.AgentName,
                OwnerId = connectionCode.CreatedByUserId,
                ProjectId = connectionCode.ProjectId,
                ConnectionCodeId = connectionCode.Id,
                IsRegistered = true,
                RegisteredAt = DateTime.UtcNow,
                FirstSeenAt = DateTime.UtcNow,
                LastSeenAt = DateTime.UtcNow,
                IsOnline = false,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            _context.Agents.Add(agent);
            await _context.SaveChangesAsync();

            var agentMode = new AgentMode
            {
                AgentIdRef = agent.Id,
                Mode = "passive",
                IntervalSeconds = 60,
                TopProcessCount = 20,
                UpdatedAt = DateTime.UtcNow
            };
            _context.AgentModes.Add(agentMode);
        }

        connectionCode.IsUsed = true;
        connectionCode.UsedAt = DateTime.UtcNow;
        connectionCode.UsedByAgentId = agent.Id;

        await _context.SaveChangesAsync();

        var token = await _tokenService.GenerateAgentTokenAsync(agent.Id);

        _logger.LogInformation("Agent {AgentId} activated with code {Code} in project {ProjectId}",
            agent.AgentId, code, connectionCode.ProjectId);

        return new AgentActivationResult(token, agent.AgentId, agent.Id, agent.OwnerId, agent.ProjectId, previousProjectId);
    }

    public async Task<List<ConnectionCode>> GetUserCodesAsync(int userId, int? projectId = null)
    {
        var query = _context.ConnectionCodes.AsQueryable();

        if (projectId.HasValue)
        {
            query = query.Where(c => c.ProjectId == projectId.Value);
        }
        else
        {
            query = query.Where(c => c.CreatedByUserId == userId);
        }

        return await query
            .OrderByDescending(c => c.CreatedAt)
            .ToListAsync();
    }

    private static string GenerateRandomCode()
    {
        var bytes = RandomNumberGenerator.GetBytes(CodeLength);
        var chars = new char[CodeLength];
        for (int i = 0; i < CodeLength; i++)
        {
            chars[i] = CodeChars[bytes[i] % CodeChars.Length];
        }
        return new string(chars);
    }
}
