using System.Security.Claims;
using ApmBackend.Application.Services;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AnalyticsController : ControllerBase
{
    private readonly IAnalyticsService _analyticsService;
    private readonly ApmDbContext _context;
    private readonly ILogger<AnalyticsController> _logger;

    public AnalyticsController(IAnalyticsService analyticsService, ApmDbContext context, ILogger<AnalyticsController> logger)
    {
        _analyticsService = analyticsService;
        _context = context;
        _logger = logger;
    }

    private int GetUserId() => int.Parse(User.FindFirstValue("userId")!);

    private async Task<bool> UserHasAccessToAgent(string agentId)
    {
        var userId = GetUserId();
        var agent = await _context.Agents.FirstOrDefaultAsync(a => a.AgentId == agentId);
        if (agent == null) return false;

        if (agent.OwnerId == userId) return true;

        if (agent.ProjectId.HasValue)
            return await _context.ProjectMembers.AnyAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId);

        return false;
    }

    [HttpGet("dashboard/{agentId}")]
    public async Task<IActionResult> GetDashboard(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null)
    {
        try
        {
            if (!await UserHasAccessToAgent(agentId))
                return NotFound(new { error = "Agent not found" });

            var dashboard = await _analyticsService.GetDashboardDataAsync(agentId, from, to);
            return Ok(dashboard);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting dashboard for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpGet("cpu/{agentId}")]
    public async Task<IActionResult> GetCpuTimeSeries(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string interval = "1m")
    {
        try
        {
            if (!await UserHasAccessToAgent(agentId))
                return NotFound(new { error = "Agent not found" });

            var toDate = to ?? DateTime.UtcNow;
            var fromDate = from ?? toDate.AddHours(-1);

            var timeSeries = await _analyticsService.GetCpuTimeSeriesAsync(agentId, fromDate, toDate, interval);
            return Ok(timeSeries);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting CPU time series for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpGet("memory/{agentId}")]
    public async Task<IActionResult> GetMemoryTimeSeries(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string interval = "1m")
    {
        try
        {
            if (!await UserHasAccessToAgent(agentId))
                return NotFound(new { error = "Agent not found" });

            var toDate = to ?? DateTime.UtcNow;
            var fromDate = from ?? toDate.AddHours(-1);

            var timeSeries = await _analyticsService.GetMemoryTimeSeriesAsync(agentId, fromDate, toDate, interval);
            return Ok(timeSeries);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting memory time series for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpGet("processes/top/{agentId}")]
    public async Task<IActionResult> GetTopProcesses(
        string agentId,
        [FromQuery] int limit = 10)
    {
        try
        {
            if (!await UserHasAccessToAgent(agentId))
                return NotFound(new { error = "Agent not found" });

            var processes = await _analyticsService.GetTopProcessesAsync(agentId, limit);
            return Ok(processes);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting top processes for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpGet("metric/{agentId}/{metricName}")]
    public async Task<IActionResult> GetMetricStats(
        string agentId,
        string metricName,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null)
    {
        try
        {
            if (!await UserHasAccessToAgent(agentId))
                return NotFound(new { error = "Agent not found" });

            var stats = await _analyticsService.GetMetricStatsAsync(agentId, metricName, from, to);
            return Ok(stats);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting metric stats for {MetricName}", metricName);
            return StatusCode(500, new { error = ex.Message });
        }
    }
}
