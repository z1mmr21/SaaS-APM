using System.Security.Claims;
using ApmBackend.API.Hubs;
using ApmBackend.Application.DTOs;
using ApmBackend.Application.Services;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class RegistrationController : ControllerBase
{
    private readonly IConnectionCodeService _connectionCodeService;
    private readonly ProjectService _projectService;
    private readonly ApmDbContext _context;
    private readonly IHubContext<MonitoringHub, IMonitoringHubClient> _hubContext;
    private readonly ILogger<RegistrationController> _logger;

    public RegistrationController(
        IConnectionCodeService connectionCodeService,
        ProjectService projectService,
        ApmDbContext context,
        IHubContext<MonitoringHub, IMonitoringHubClient> hubContext,
        ILogger<RegistrationController> logger)
    {
        _context = context;
        _connectionCodeService = connectionCodeService;
        _projectService = projectService;
        _hubContext = hubContext;
        _logger = logger;
    }

    [Authorize]
    [HttpPost("code")]
    public async Task<IActionResult> CreateConnectionCode([FromBody] CreateConnectionCodeDto dto)
    {
        try
        {
            var userIdClaim = User.FindFirstValue("userId");
            if (userIdClaim == null || !int.TryParse(userIdClaim, out var userId))
                return Unauthorized();

            if (string.IsNullOrWhiteSpace(dto.AgentName))
                return BadRequest(new { error = "Agent name is required" });

            if (dto.ProjectId.HasValue)
            {
                var membership = await _projectService.GetMembershipAsync(dto.ProjectId.Value, userId);
                if (membership == null || membership.RoleEnum < Core.Entities.ProjectRole.Admin)
                    return Forbid();
            }

            var userSub = await _context.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == userId);
            var maxAgents = userSub?.MaxAgents ?? 1;
            var currentAgents = await _context.Agents.CountAsync(a => a.OwnerId == userId);
            if (currentAgents >= maxAgents)
                return BadRequest(new { error = "Agent limit reached for your current plan. Upgrade to add more agents." });

            var result = await _connectionCodeService.GenerateCodeAsync(dto.AgentName, userId, dto.ProjectId);

            return Ok(new ConnectionCodeResponseDto(
                result.Code,
                dto.AgentName,
                dto.ProjectId,
                result.ExpiresAt,
                DateTime.UtcNow
            ));
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error creating connection code");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [AllowAnonymous]
    [HttpPost("activate")]
    public async Task<IActionResult> ActivateAgent([FromBody] ActivateAgentDto dto)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(dto.Code) || string.IsNullOrWhiteSpace(dto.HardwareId))
                return BadRequest(new { error = "Code and hardware ID are required" });

            var result = await _connectionCodeService.ActivateAgentAsync(dto.Code, dto.HardwareId);
            if (result == null)
                return BadRequest(new { error = "Invalid or expired connection code" });

            try
            {
                await _hubContext.Clients.Group($"user_{result.OwnerId}").AgentListChanged();

                if (result.ProjectId.HasValue)
                    await _hubContext.Clients.Group($"project_{result.ProjectId.Value}").AgentListChanged();

                if (result.PreviousProjectId.HasValue && result.PreviousProjectId != result.ProjectId)
                    await _hubContext.Clients.Group($"project_{result.PreviousProjectId.Value}").AgentListChanged();
            }
            catch (Exception broadcastEx)
            {
                _logger.LogWarning(broadcastEx, "Failed to broadcast AgentListChanged after activation");
            }

            return Ok(new ActivateAgentResponseDto(
                result.Token,
                result.AgentId,
                "Agent registered successfully"
            ));
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error activating agent");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [Authorize]
    [HttpGet("codes")]
    public async Task<IActionResult> GetCodes([FromQuery] int? projectId)
    {
        try
        {
            var userIdClaim = User.FindFirstValue("userId");
            if (userIdClaim == null || !int.TryParse(userIdClaim, out var userId))
                return Unauthorized();

            var codes = await _connectionCodeService.GetUserCodesAsync(userId, projectId);

            var result = codes.Select(c => new
            {
                c.Code,
                c.AgentName,
                c.ProjectId,
                c.CreatedAt,
                c.ExpiresAt,
                c.IsUsed,
                c.UsedAt,
                IsExpired = !c.IsUsed && c.ExpiresAt <= DateTime.UtcNow
            });

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting connection codes");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }
}
