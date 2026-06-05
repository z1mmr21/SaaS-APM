using System.Security.Claims;
using System.Text.Json;
using ApmBackend.API.DTOs;
using ApmBackend.API.Hubs;
using ApmBackend.API.Middleware;
using ApmBackend.API.WebSocket;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AgentsController : ControllerBase
{
    private readonly ApmDbContext _context;
    private readonly ITokenService _tokenService;
    private readonly AgentConnectionManager _connectionManager;
    private readonly IHubContext<MonitoringHub, IMonitoringHubClient> _hubContext;
    private readonly ILogger<AgentsController> _logger;

    public AgentsController(ApmDbContext context, ITokenService tokenService, AgentConnectionManager connectionManager, IHubContext<MonitoringHub, IMonitoringHubClient> hubContext, ILogger<AgentsController> logger)
    {
        _context = context;
        _tokenService = tokenService;
        _connectionManager = connectionManager;
        _hubContext = hubContext;
        _logger = logger;
    }

    private int GetUserId() => int.Parse(User.FindFirst("userId")!.Value);

    [HttpGet]
    public async Task<IActionResult> GetAgents([FromQuery] int? projectId)
    {
        try
        {
            var userId = GetUserId();

            IQueryable<Core.Entities.Agent> query;

            if (projectId.HasValue)
            {
                var isMember = await _context.ProjectMembers
                    .AnyAsync(m => m.ProjectId == projectId.Value && m.UserId == userId);
                if (!isMember)
                    return Forbid();

                query = _context.Agents
                    .Include(a => a.AgentMode)
                    .Include(a => a.Owner)
                    .Where(a => a.ProjectId == projectId.Value);
            }
            else
            {
                query = _context.Agents
                    .Include(a => a.AgentMode)
                    .Where(a => a.OwnerId == userId && a.ProjectId == null);
            }

            var agents = await query
                .OrderByDescending(a => a.LastSeenAt)
                .ToListAsync();

            foreach (var agent in agents)
            {
                if (_connectionManager.IsOnline(agent.AgentId))
                    agent.IsOnline = true;
                if (agent.Owner != null)
                    agent.OwnerUsername = agent.Owner.Username;
            }

            return Ok(agents);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting agents list");
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpGet("{agentId}")]
    public async Task<IActionResult> GetAgent(string agentId)
    {
        try
        {
            var userId = GetUserId();
            var agent = await GetAgentForUser(agentId, userId);
            if (agent == null) return NotFound(new { error = "Agent not found" });
            return Ok(agent);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [AllowAnonymous]
    [HttpGet("{agentId}/mode")]
    public async Task<IActionResult> GetAgentMode(string agentId)
    {
        try
        {
            var agentStringId = HttpContext.Items["AgentStringId"] as string;
            if (agentStringId != null)
            {
                if (agentStringId != agentId) return Forbid();
            }
            else
            {
                var userIdClaim = User.FindFirstValue("userId");
                if (userIdClaim == null) return Unauthorized(new { error = "Authentication required" });
                var userId = int.Parse(userIdClaim);
                var agent = await GetAgentForUser(agentId, userId);
                if (agent == null) return NotFound(new { error = "Agent not found" });
            }

            var a = await _context.Agents
                .Include(a => a.AgentMode)
                .FirstOrDefaultAsync(a => a.AgentId == agentId);

            if (a == null) return NotFound(new { error = "Agent not found" });

            var mode = a.AgentMode ?? new Core.Entities.AgentMode
            {
                Mode = "passive",
                IntervalSeconds = 60,
                TopProcessCount = 20
            };

            return Ok(new AgentModeDto
            {
                Mode = mode.Mode,
                Interval = mode.IntervalSeconds,
                TopProcessCount = mode.TopProcessCount
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting mode for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpPut("{agentId}/mode")]
    public async Task<IActionResult> UpdateAgentMode(string agentId, [FromBody] AgentModeDto modeDto)
    {
        try
        {
            var userId = GetUserId();
            var agent = await GetAgentForUser(agentId, userId);
            if (agent == null) return NotFound(new { error = "Agent not found" });

            if (agent.AgentMode == null)
            {
                agent.AgentMode = new Core.Entities.AgentMode { AgentIdRef = agent.Id };
                _context.AgentModes.Add(agent.AgentMode);
            }

            agent.AgentMode.Mode = modeDto.Mode;
            agent.AgentMode.IntervalSeconds = modeDto.Interval;
            agent.AgentMode.TopProcessCount = modeDto.TopProcessCount;
            agent.AgentMode.UpdatedAt = DateTime.UtcNow;

            if (modeDto.Mode == "active")
            {
                agent.AgentMode.ActivatedAt = DateTime.UtcNow;
                agent.AgentMode.ActivatedBy = User.FindFirstValue(ClaimTypes.Name) ?? "Dashboard";
            }

            await _context.SaveChangesAsync();

            if (_connectionManager.IsOnline(agentId))
            {
                var modeMessage = JsonSerializer.Serialize(new
                {
                    type = "mode.change",
                    mode = modeDto.Mode,
                    interval = modeDto.Interval,
                    topProcessCount = modeDto.TopProcessCount
                });
                await _connectionManager.SendToAgent(agentId, modeMessage);
            }

            return Ok(new { success = true, mode = modeDto });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error updating mode for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpDelete("{agentId}")]
    public async Task<IActionResult> DeleteAgent(string agentId)
    {
        try
        {
            var userId = GetUserId();
            var agent = await _context.Agents
                .FirstOrDefaultAsync(a => a.AgentId == agentId);

            if (agent == null) return NotFound(new { error = "Agent not found" });

            if (agent.OwnerId != userId)
            {
                if (!agent.ProjectId.HasValue)
                    return StatusCode(403, new { error = "Only the agent owner can delete it" });

                var member = await _context.ProjectMembers
                    .FirstOrDefaultAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId);
                if (member == null || member.RoleEnum < Core.Entities.ProjectRole.Admin)
                    return StatusCode(403, new { error = "Insufficient permissions" });
            }

            var ownerId = agent.OwnerId;
            var projectId = agent.ProjectId;

            if (_connectionManager.IsOnline(agentId))
            {
                try
                {
                    var deregMsg = JsonSerializer.Serialize(new { type = "agent.deregistered" });
                    await _connectionManager.SendToAgent(agentId, deregMsg);
                    await Task.Delay(200);
                }
                catch (Exception ex)
                {
                    _logger.LogDebug(ex, "Could not notify agent {AgentId} about deregistration", agentId);
                }
            }

            _connectionManager.RemoveConnection(agentId);

            _context.Agents.Remove(agent);
            await _context.SaveChangesAsync();

            await _hubContext.Clients.Group($"user_{ownerId}").AgentListChanged();
            if (projectId.HasValue)
                await _hubContext.Clients.Group($"project_{projectId.Value}").AgentListChanged();

            return Ok(new { success = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error deleting agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpPut("{agentId}/name")]
    public async Task<IActionResult> RenameAgent(string agentId, [FromBody] RenameAgentDto dto)
    {
        try
        {
            var userId = GetUserId();
            var agent = await GetAgentForUser(agentId, userId, Core.Entities.ProjectRole.Operator);
            if (agent == null) return NotFound(new { error = "Agent not found" });

            agent.Name = dto.Name;
            agent.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            try
            {
                await _hubContext.Clients.Group($"user_{agent.OwnerId}").AgentListChanged();
                if (agent.ProjectId.HasValue)
                    await _hubContext.Clients.Group($"project_{agent.ProjectId.Value}").AgentListChanged();
            }
            catch { /* non-fatal */ }

            return Ok(new { success = true, name = dto.Name });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error renaming agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [AllowAnonymous]
    [HttpGet("{agentId}/poll")]
    public async Task<IActionResult> PollForAgent(string agentId)
    {
        try
        {
            var agentStringId = HttpContext.Items["AgentStringId"] as string;
            if (agentStringId == null || agentStringId != agentId)
                return Unauthorized(new { error = "Agent authentication required" });

            var agent = await _context.Agents
                .Include(a => a.AgentMode)
                .Include(a => a.SecurityPolicy)
                .FirstOrDefaultAsync(a => a.AgentId == agentId);

            if (agent == null) return NotFound(new { error = "Agent not found" });

            agent.LastSeenAt = DateTime.UtcNow;
            agent.IsOnline = true;

            var pendingCommands = await _context.Commands
                .Where(c => c.AgentStringId == agentId && c.Status == "pending")
                .OrderBy(c => c.CreatedAt)
                .Select(c => new { commandId = c.Id, commandType = c.CommandType, payload = c.Payload, timeoutSeconds = c.TimeoutSeconds })
                .ToListAsync();

            if (pendingCommands.Any())
            {
                await _context.Commands
                    .Where(c => c.AgentStringId == agentId && c.Status == "pending")
                    .ExecuteUpdateAsync(c => c.SetProperty(x => x.Status, "sent"));
            }

            var activeSession = await _context.RemoteSessions
                .Where(s => s.AgentStringId == agentId && s.Status == "active" && s.ExpiresAt > DateTime.UtcNow)
                .Select(s => new { maxTier = s.MaxTier, expiresAt = s.ExpiresAt })
                .FirstOrDefaultAsync();

            var mode = agent.AgentMode;
            var policy = agent.SecurityPolicy;
            await _context.SaveChangesAsync();

            return Ok(new
            {
                mode = mode != null ? new { mode = mode.Mode, interval = mode.IntervalSeconds, topProcessCount = mode.TopProcessCount } : null,
                policy = policy != null ? new { maxTier = policy.MaxTier, shellEnabled = policy.ShellEnabled, fileWriteEnabled = policy.FileWriteEnabled, fileDeleteEnabled = policy.FileDeleteEnabled, collectionIntervalSeconds = policy.CollectionIntervalSeconds } : null,
                session = activeSession,
                commands = pendingCommands
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error polling for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [AllowAnonymous]
    [HttpPost("sysinfo")]
    public async Task<IActionResult> ReportSystemInfo([FromBody] AgentSysInfoDto dto)
    {
        try
        {
            var agentStringId = HttpContext.Items["AgentStringId"] as string;
            if (agentStringId == null) return Unauthorized(new { error = "Agent authentication required" });

            var agent = await _context.Agents.FirstOrDefaultAsync(a => a.AgentId == agentStringId);
            if (agent == null) return NotFound(new { error = "Agent not found" });

            if (!string.IsNullOrEmpty(dto.Hostname)) agent.Hostname = dto.Hostname;
            if (!string.IsNullOrEmpty(dto.OsVersion)) agent.OsVersion = dto.OsVersion;
            if (!string.IsNullOrEmpty(dto.Architecture)) agent.Architecture = dto.Architecture;
            if (dto.CpuCores.HasValue) agent.CpuCores = dto.CpuCores.Value;
            if (dto.TotalMemoryMb.HasValue) agent.TotalMemoryMb = dto.TotalMemoryMb.Value;
            if (!string.IsNullOrEmpty(dto.IpAddress)) agent.IpAddress = dto.IpAddress;

            agent.LastSeenAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            return Ok(new { success = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error saving system info");
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpPut("{agentId}/project")]
    public async Task<IActionResult> AssignToProject(string agentId, [FromBody] AssignProjectDto dto)
    {
        try
        {
            var userId = GetUserId();
            var agent = await _context.Agents.FirstOrDefaultAsync(a => a.AgentId == agentId);
            if (agent == null) return NotFound(new { error = "Agent not found" });

            if (agent.OwnerId != userId)
                return StatusCode(403, new { error = "Only the agent owner can assign it to a project" });

            var oldProjectId = agent.ProjectId;
            var newProjectId = dto.ProjectId;

            if (oldProjectId == newProjectId)
                return Ok(new { success = true, projectId = agent.ProjectId });

            if (newProjectId.HasValue)
            {
                var isMember = await _context.ProjectMembers
                    .AnyAsync(m => m.ProjectId == newProjectId.Value && m.UserId == userId);
                if (!isMember)
                    return BadRequest(new { error = "You must be a member of the project" });

                agent.ProjectId = newProjectId.Value;
            }
            else
            {
                agent.ProjectId = null;
            }

            agent.UpdatedAt = DateTime.UtcNow;

            var activeSessions = await _context.RemoteSessions
                .Where(s => s.AgentIdRef == agent.Id
                            && s.UserId != agent.OwnerId
                            && s.Status == "active")
                .ToListAsync();

            if (activeSessions.Count > 0)
            {
                HashSet<int> newProjectMemberIds;
                if (newProjectId.HasValue)
                {
                    newProjectMemberIds = (await _context.ProjectMembers
                        .Where(m => m.ProjectId == newProjectId.Value)
                        .Select(m => m.UserId)
                        .ToListAsync()).ToHashSet();
                }
                else
                {
                    newProjectMemberIds = new HashSet<int>();
                }

                foreach (var session in activeSessions)
                {
                    if (!newProjectMemberIds.Contains(session.UserId))
                    {
                        session.Status = "ended";
                        session.EndedAt = DateTime.UtcNow;
                        _logger.LogInformation(
                            "Terminating remote session {SessionId} for user {UserId} on agent {AgentId}: lost access after project change",
                            session.Id, session.UserId, agentId);
                    }
                }
            }

            await _context.SaveChangesAsync();

            _connectionManager.UpdateProjectId(agentId, agent.ProjectId);

            await _hubContext.Clients.Group($"user_{agent.OwnerId}").AgentListChanged();

            if (oldProjectId.HasValue)
                await _hubContext.Clients.Group($"project_{oldProjectId.Value}").AgentListChanged();

            if (agent.ProjectId.HasValue)
                await _hubContext.Clients.Group($"project_{agent.ProjectId.Value}").AgentListChanged();

            return Ok(new { success = true, projectId = agent.ProjectId });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error assigning agent {AgentId} to project", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    private async Task<Core.Entities.Agent?> GetAgentForUser(string agentId, int userId, Core.Entities.ProjectRole minRole = Core.Entities.ProjectRole.Viewer)
    {
        var agent = await _context.Agents
            .Include(a => a.AgentMode)
            .FirstOrDefaultAsync(a => a.AgentId == agentId);

        if (agent == null) return null;

        if (agent.OwnerId == userId) return agent;

        if (agent.ProjectId.HasValue)
        {
            var member = await _context.ProjectMembers
                .FirstOrDefaultAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId);

            if (member != null && member.RoleEnum >= minRole) return agent;
        }

        return null;
    }
}

public record RenameAgentDto(string Name);
public record AssignProjectDto(int? ProjectId);

public record AgentSysInfoDto(
    string? AgentId,
    string? Hostname,
    string? OsVersion,
    string? Architecture,
    int? CpuCores,
    long? TotalMemoryMb,
    string? IpAddress
);
