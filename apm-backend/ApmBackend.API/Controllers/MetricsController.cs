using System.Security.Claims;
using ApmBackend.API.DTOs;
using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using Npgsql;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class MetricsController : ControllerBase
{
    private readonly ApmDbContext _context;
    private readonly ILogger<MetricsController> _logger;

    public MetricsController(ApmDbContext context, ILogger<MetricsController> logger)
    {
        _context = context;
        _logger = logger;
    }

    [HttpPost]
    public async Task<IActionResult> PostMetrics([FromBody] MetricsPayloadDto payload)
    {
        try
        {
            var agentDbId = HttpContext.Items["AgentId"] as int?;
            var agentStringId = HttpContext.Items["AgentStringId"] as string;

            if (agentDbId == null || agentStringId == null)
                return Unauthorized(new { error = "Agent authentication required" });

            _logger.LogInformation("Received {Count} metrics from agent {AgentId}",
                payload.Metrics.Count, agentStringId);

            var agent = await _context.Agents.FindAsync(agentDbId.Value);
            if (agent != null)
            {
                agent.LastSeenAt = DateTime.UtcNow;
                agent.IsOnline = true;
                await _context.SaveChangesAsync();
            }

            if (payload.Metrics.Any())
            {
                var now = DateTime.UtcNow;
                var connectionString = _context.Database.GetConnectionString();
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync();

                await using var transaction = await connection.BeginTransactionAsync();

                try
                {
                    foreach (var m in payload.Metrics)
                    {
                        var timestamp = DateTimeOffset.FromUnixTimeSeconds(m.Timestamp).UtcDateTime;
                        var metadataJson = m.Metadata != null ? JsonSerializer.Serialize(m.Metadata) : null;

                        if (metadataJson != null)
                        {
                            await using var cmd = new NpgsqlCommand(
                                @"INSERT INTO system_metrics (id, agent_id, agent_string_id, metric_name, metric_type, value, timestamp, metadata, created_at)
                                  VALUES (nextval('system_metrics_id_seq'), @agent_id, @agent_string_id, @metric_name, @metric_type, @value, @timestamp, @metadata::jsonb, @created_at)",
                                connection, transaction);

                            cmd.Parameters.AddWithValue("agent_id", agentDbId.Value);
                            cmd.Parameters.AddWithValue("agent_string_id", agentStringId);
                            cmd.Parameters.AddWithValue("metric_name", m.MetricName);
                            cmd.Parameters.AddWithValue("metric_type", GetMetricType(m.Type));
                            cmd.Parameters.AddWithValue("value", m.Value);
                            cmd.Parameters.AddWithValue("timestamp", timestamp);
                            cmd.Parameters.AddWithValue("metadata", metadataJson);
                            cmd.Parameters.AddWithValue("created_at", now);

                            await cmd.ExecuteNonQueryAsync();
                        }
                        else
                        {
                            await using var cmd = new NpgsqlCommand(
                                @"INSERT INTO system_metrics (id, agent_id, agent_string_id, metric_name, metric_type, value, timestamp, created_at)
                                  VALUES (nextval('system_metrics_id_seq'), @agent_id, @agent_string_id, @metric_name, @metric_type, @value, @timestamp, @created_at)",
                                connection, transaction);

                            cmd.Parameters.AddWithValue("agent_id", agentDbId.Value);
                            cmd.Parameters.AddWithValue("agent_string_id", agentStringId);
                            cmd.Parameters.AddWithValue("metric_name", m.MetricName);
                            cmd.Parameters.AddWithValue("metric_type", GetMetricType(m.Type));
                            cmd.Parameters.AddWithValue("value", m.Value);
                            cmd.Parameters.AddWithValue("timestamp", timestamp);
                            cmd.Parameters.AddWithValue("created_at", now);

                            await cmd.ExecuteNonQueryAsync();
                        }
                    }

                    await transaction.CommitAsync();
                }
                catch
                {
                    await transaction.RollbackAsync();
                    throw;
                }
            }

            _logger.LogInformation("Successfully saved {Count} metrics from agent {AgentId}",
                payload.Metrics.Count, agentStringId);

            return Ok(new { success = true, received = payload.Metrics.Count });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error saving metrics");
            return StatusCode(500, new { success = false, error = ex.Message });
        }
    }

    [Authorize]
    [HttpGet("{agentId}")]
    public async Task<IActionResult> GetMetrics(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string? metricName = null)
    {
        try
        {
            var userId = int.Parse(User.FindFirstValue("userId")!);

            var agent = await _context.Agents.FirstOrDefaultAsync(a => a.AgentId == agentId);
            if (agent == null)
                return NotFound(new { error = "Agent not found" });

            var hasAccess = agent.OwnerId == userId ||
                (agent.ProjectId.HasValue && await _context.ProjectMembers
                    .AnyAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId));
            if (!hasAccess)
                return NotFound(new { error = "Agent not found" });

            var query = _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId);

            if (from.HasValue)
                query = query.Where(m => m.Timestamp >= from.Value);

            if (to.HasValue)
                query = query.Where(m => m.Timestamp <= to.Value);

            if (!string.IsNullOrEmpty(metricName))
                query = query.Where(m => m.MetricName == metricName);

            var metrics = await query
                .OrderByDescending(m => m.Timestamp)
                .Take(1000)
                .ToListAsync();

            return Ok(metrics);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting metrics for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    private string GetMetricType(int type)
    {
        return type switch
        {
            0 => "CPU",
            1 => "MEMORY",
            2 => "DISK",
            3 => "NETWORK",
            4 => "PROCESS",
            _ => "UNKNOWN"
        };
    }
}
