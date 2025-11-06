using ApmBackend.Application.Services;
using Microsoft.AspNetCore.Mvc;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AnalyticsController : ControllerBase
{
    private readonly IAnalyticsService _analyticsService;
    private readonly ILogger<AnalyticsController> _logger;

    public AnalyticsController(IAnalyticsService analyticsService, ILogger<AnalyticsController> logger)
    {
        _analyticsService = analyticsService;
        _logger = logger;
    }

    /// <summary>
    /// Получить все данные для дашборда
    /// </summary>
    [HttpGet("dashboard/{agentId}")]
    public async Task<IActionResult> GetDashboard(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null)
    {
        try
        {
            var dashboard = await _analyticsService.GetDashboardDataAsync(agentId, from, to);
            return Ok(dashboard);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting dashboard for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    /// <summary>
    /// Получить временной ряд CPU
    /// </summary>
    [HttpGet("cpu/{agentId}")]
    public async Task<IActionResult> GetCpuTimeSeries(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string interval = "1m")
    {
        try
        {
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

    /// <summary>
    /// Получить временной ряд Memory
    /// </summary>
    [HttpGet("memory/{agentId}")]
    public async Task<IActionResult> GetMemoryTimeSeries(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string interval = "1m")
    {
        try
        {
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

    /// <summary>
    /// Получить топ процессов
    /// </summary>
    [HttpGet("processes/top/{agentId}")]
    public async Task<IActionResult> GetTopProcesses(
        string agentId,
        [FromQuery] int limit = 10)
    {
        try
        {
            var processes = await _analyticsService.GetTopProcessesAsync(agentId, limit);
            return Ok(processes);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting top processes for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    /// <summary>
    /// Получить статистику по метрике
    /// </summary>
    [HttpGet("metric/{agentId}/{metricName}")]
    public async Task<IActionResult> GetMetricStats(
        string agentId,
        string metricName,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null)
    {
        try
        {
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