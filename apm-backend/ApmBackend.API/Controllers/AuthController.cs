using System.Security.Claims;
using ApmBackend.API.Hubs;
using ApmBackend.Application.DTOs;
using ApmBackend.Application.Services;
using ApmBackend.Core.Constants;
using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    private readonly AuthService _authService;
    private readonly ApmDbContext _context;
    private readonly IHubContext<MonitoringHub, IMonitoringHubClient> _hubContext;
    private readonly ILogger<AuthController> _logger;

    public AuthController(
        AuthService authService,
        ApmDbContext context,
        IHubContext<MonitoringHub, IMonitoringHubClient> hubContext,
        ILogger<AuthController> logger)
    {
        _authService = authService;
        _context = context;
        _hubContext = hubContext;
        _logger = logger;
    }

    private int GetUserId() => int.Parse(User.FindFirst("userId")!.Value);

    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginDto dto)
    {
        try
        {
            var result = await _authService.LoginAsync(dto);
            if (result == null)
                return Unauthorized(new { error = "Invalid username or password" });

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error during login");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterDto dto)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(dto.Username) || dto.Username.Length < 3)
                return BadRequest(new { error = "Username must be at least 3 characters" });

            if (string.IsNullOrWhiteSpace(dto.Password) || dto.Password.Length < 6)
                return BadRequest(new { error = "Password must be at least 6 characters" });

            if (string.IsNullOrWhiteSpace(dto.Email) || !dto.Email.Contains('@'))
                return BadRequest(new { error = "Valid email is required" });

            var result = await _authService.RegisterAsync(dto);
            if (result == null)
                return Conflict(new { error = "Username or email already exists" });

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error during registration");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [Authorize]
    [HttpPut("password")]
    public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordDto dto)
    {
        try
        {
            var userIdClaim = User.FindFirstValue("userId");
            if (userIdClaim == null || !int.TryParse(userIdClaim, out var userId))
                return Unauthorized();

            if (string.IsNullOrWhiteSpace(dto.NewPassword) || dto.NewPassword.Length < 6)
                return BadRequest(new { error = "New password must be at least 6 characters" });

            var result = await _authService.ChangePasswordAsync(userId, dto.CurrentPassword, dto.NewPassword);
            if (!result)
                return BadRequest(new { error = "Current password is incorrect" });

            return Ok(new { success = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error changing password");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<IActionResult> GetMe()
    {
        try
        {
            var userIdClaim = User.FindFirstValue("userId");
            if (userIdClaim == null || !int.TryParse(userIdClaim, out var userId))
                return Unauthorized();

            var user = await _authService.GetUserByIdAsync(userId);
            if (user == null)
                return NotFound();

            return Ok(user);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting current user");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [Authorize]
    [HttpGet("subscription")]
    public async Task<IActionResult> GetSubscription()
    {
        try
        {
            var userId = GetUserId();
            var sub = await _context.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == userId);
            if (sub == null) return NotFound(new { error = "No subscription found" });

            var agentCount = await _context.Agents.CountAsync(a => a.OwnerId == userId);
            var plan = sub.PlanEnum;
            var limits = PlanLimits.GetLimits(plan);

            return Ok(new
            {
                plan = sub.Plan,
                maxAgents = sub.MaxAgents,
                retentionDays = sub.RetentionDays,
                currentAgentCount = agentCount,
                startedAt = sub.StartedAt,
                expiresAt = sub.ExpiresAt,
                features = new
                {
                    processKill = limits.ProcessKill,
                    serviceManagement = limits.ServiceManagement,
                    eventLog = limits.EventLog,
                    scheduledTasks = limits.ScheduledTasks,
                    fileManagerRead = limits.FileManagerRead,
                    fileManagerWrite = limits.FileManagerWrite,
                    remoteShell = limits.RemoteShell,
                    remoteDesktop = limits.RemoteDesktop,
                    webhookAlerts = limits.WebhookAlerts,
                    emailAlerts = limits.EmailAlerts,
                    telegramAlerts = limits.TelegramAlerts,
                    discordAlerts = limits.DiscordAlerts,
                    batchOps = limits.BatchOps,
                    auditLog = limits.AuditLog,
                }
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting subscription");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }

    [Authorize]
    [HttpPut("subscription")]
    public async Task<IActionResult> ChangePlan([FromBody] ChangePlanDto dto)
    {
        try
        {
            var userId = GetUserId();

            if (!Enum.TryParse<SubscriptionPlan>(dto.Plan, out var plan))
                return BadRequest(new { error = "Invalid plan" });

            var sub = await _context.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == userId);
            if (sub == null) return NotFound(new { error = "No subscription found" });

            var limits = PlanLimits.GetLimits(plan);
            sub.Plan = dto.Plan;
            sub.MaxAgents = limits.MaxAgents;
            sub.RetentionDays = limits.RetentionDays;
            sub.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            try
            {
                await _hubContext.Clients.Group($"user_{userId}").UserSubscriptionChanged(sub.Plan);
            }
            catch (Exception broadcastEx)
            {
                _logger.LogWarning(broadcastEx, "Failed to broadcast UserSubscriptionChanged");
            }

            return Ok(new { success = true, plan = sub.Plan });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error changing plan");
            return StatusCode(500, new { error = "Internal server error" });
        }
    }
}

public record ChangePlanDto(string Plan);
