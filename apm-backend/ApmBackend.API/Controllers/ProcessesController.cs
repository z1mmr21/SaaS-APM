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
public class ProcessesController : ControllerBase
{
    private readonly ApmDbContext _context;
    private readonly ILogger<ProcessesController> _logger;

    public ProcessesController(ApmDbContext context, ILogger<ProcessesController> logger)
    {
        _context = context;
        _logger = logger;
    }

    [HttpPost("snapshot")]
    public async Task<IActionResult> PostSnapshot([FromBody] ProcessSnapshotDto payload)
    {
        try
        {
            var agentDbId = HttpContext.Items["AgentId"] as int?;
            var agentStringId = HttpContext.Items["AgentStringId"] as string;

            if (agentDbId == null || agentStringId == null)
                return Unauthorized(new { error = "Agent authentication required" });

            _logger.LogInformation("Received snapshot with {Count} process metrics from agent {AgentId} (mode: {Mode})",
                payload.Processes.Count, agentStringId, payload.Mode);

            await _context.Database.ExecuteSqlRawAsync(
                "UPDATE agents SET last_seen_at = @p0, is_online = true WHERE id = @p1",
                DateTime.UtcNow, agentDbId.Value);

            if (payload.Processes.Any())
            {
                var now = DateTime.UtcNow;
                var connectionString = _context.Database.GetConnectionString();
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync();

                await using var transaction = await connection.BeginTransactionAsync();

                try
                {
                    foreach (var process in payload.Processes)
                    {
                        var metadata = process.Metadata ?? new Dictionary<string, object>();

                        int pid = 0;
                        string processName = "";
                        string? username = null;

                        if (metadata.TryGetValue("pid", out var pidValue))
                        {
                            pid = pidValue is JsonElement jsonPid ? jsonPid.GetInt32() :
                                  pidValue is int intPid ? intPid : 0;
                        }

                        if (metadata.TryGetValue("name", out var nameValue))
                        {
                            processName = nameValue is JsonElement jsonName ? jsonName.GetString() ?? "" :
                                          nameValue is string strName ? strName : "";
                        }

                        if (metadata.TryGetValue("username", out var userValue))
                        {
                            username = userValue is JsonElement jsonUser ? jsonUser.GetString() :
                                       userValue is string strUser ? strUser : null;
                        }

                        var timestamp = DateTimeOffset.FromUnixTimeSeconds(process.Timestamp).UtcDateTime;
                        var metadataJson = JsonSerializer.Serialize(metadata);

                        await using var cmd = new NpgsqlCommand(
                            @"INSERT INTO process_metrics (id, agent_id, agent_string_id, pid, process_name, username, metric_name, value, timestamp, metadata, created_at)
                              VALUES (nextval('process_metrics_id_seq'), @agent_id, @agent_string_id, @pid, @process_name, @username, @metric_name, @value, @timestamp, @metadata::jsonb, @created_at)",
                            connection, transaction);

                        cmd.Parameters.AddWithValue("agent_id", agentDbId.Value);
                        cmd.Parameters.AddWithValue("agent_string_id", agentStringId);
                        cmd.Parameters.AddWithValue("pid", pid);
                        cmd.Parameters.AddWithValue("process_name", processName);
                        cmd.Parameters.AddWithValue("username", (object?)username ?? DBNull.Value);
                        cmd.Parameters.AddWithValue("metric_name", process.MetricName);
                        cmd.Parameters.AddWithValue("value", process.Value);
                        cmd.Parameters.AddWithValue("timestamp", timestamp);
                        cmd.Parameters.AddWithValue("metadata", metadataJson);
                        cmd.Parameters.AddWithValue("created_at", now);

                        await cmd.ExecuteNonQueryAsync();
                    }

                    await transaction.CommitAsync();
                }
                catch
                {
                    await transaction.RollbackAsync();
                    throw;
                }
            }

            _logger.LogInformation("Successfully saved {Count} process metrics from agent {AgentId}",
                payload.Processes.Count, agentStringId);

            return Ok(new { success = true, received = payload.Processes.Count });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error saving process snapshot");
            return StatusCode(500, new { success = false, error = ex.Message });
        }
    }

    [Authorize]
    [HttpGet("{agentId}")]
    public async Task<IActionResult> GetLatestSnapshot(string agentId)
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

            var latestTimestamp = await _context.ProcessMetrics
                .Where(m => m.AgentStringId == agentId)
                .MaxAsync(m => (DateTime?)m.Timestamp);

            if (!latestTimestamp.HasValue)
            {
                return Ok(new { processes = new List<object>(), timestamp = (DateTime?)null });
            }

            var processMetrics = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId && m.Timestamp == latestTimestamp.Value)
                .ToListAsync();

            var processes = processMetrics
                .GroupBy(m => new { m.Pid, m.ProcessName })
                .Select(g => new
                {
                    pid = g.Key.Pid,
                    name = g.Key.ProcessName,
                    metrics = g.ToDictionary(m => m.MetricName, m => m.Value),
                    metadata = g.FirstOrDefault()?.Metadata,
                    timestamp = g.First().Timestamp
                })
                .ToList();

            return Ok(new
            {
                agentId,
                timestamp = latestTimestamp.Value,
                processCount = processes.Count,
                processes
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting process snapshot for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }
}
