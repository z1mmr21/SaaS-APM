using ApmBackend.API.DTOs;
using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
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
            _logger.LogInformation("Received {Count} metrics from agent {AgentId}",
                payload.Metrics.Count, payload.AgentId);

            // Найти или создать агента
            var agent = await GetOrCreateAgent(payload.AgentId);

            // Обновить last seen
            agent.LastSeenAt = DateTime.UtcNow;
            agent.IsOnline = true;
            await _context.SaveChangesAsync();

            // Сохранить метрики через Npgsql напрямую
            if (payload.Metrics.Any())
            {
                // Получаем максимальный ID
                var maxIdResult = await _context.Database
                    .SqlQuery<long>($"SELECT COALESCE(MAX(id), 0) as Value FROM system_metrics")
                    .ToListAsync();
                var maxId = maxIdResult.FirstOrDefault();
                
                var now = DateTime.UtcNow;
                long currentId = maxId + 1;
                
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
                                  VALUES (@id, @agent_id, @agent_string_id, @metric_name, @metric_type, @value, @timestamp, @metadata::jsonb, @created_at)",
                                connection, transaction);
                            
                            cmd.Parameters.AddWithValue("id", currentId);
                            cmd.Parameters.AddWithValue("agent_id", agent.Id);
                            cmd.Parameters.AddWithValue("agent_string_id", payload.AgentId);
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
                                  VALUES (@id, @agent_id, @agent_string_id, @metric_name, @metric_type, @value, @timestamp, @created_at)",
                                connection, transaction);
                            
                            cmd.Parameters.AddWithValue("id", currentId);
                            cmd.Parameters.AddWithValue("agent_id", agent.Id);
                            cmd.Parameters.AddWithValue("agent_string_id", payload.AgentId);
                            cmd.Parameters.AddWithValue("metric_name", m.MetricName);
                            cmd.Parameters.AddWithValue("metric_type", GetMetricType(m.Type));
                            cmd.Parameters.AddWithValue("value", m.Value);
                            cmd.Parameters.AddWithValue("timestamp", timestamp);
                            cmd.Parameters.AddWithValue("created_at", now);
                            
                            await cmd.ExecuteNonQueryAsync();
                        }
                        
                        currentId++;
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
                payload.Metrics.Count, payload.AgentId);

            return Ok(new { success = true, received = payload.Metrics.Count });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error saving metrics from agent {AgentId}", payload.AgentId);
            return StatusCode(500, new { success = false, error = ex.Message });
        }
    }

    [HttpGet("{agentId}")]
    public async Task<IActionResult> GetMetrics(
        string agentId,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string? metricName = null)
    {
        try
        {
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

    private async Task<Agent> GetOrCreateAgent(string agentId)
    {
        var agent = await _context.Agents
            .FirstOrDefaultAsync(a => a.AgentId == agentId);

        if (agent == null)
        {
            agent = new Agent
            {
                AgentId = agentId,
                Name = $"Agent-{agentId}",
                FirstSeenAt = DateTime.UtcNow,
                LastSeenAt = DateTime.UtcNow,
                IsOnline = true,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            _context.Agents.Add(agent);
            await _context.SaveChangesAsync();

            // Создать режим по умолчанию
            var agentMode = new AgentMode
            {
                AgentIdRef = agent.Id,
                Mode = "passive",
                IntervalSeconds = 60,
                TopProcessCount = 20,
                UpdatedAt = DateTime.UtcNow
            };

            _context.AgentModes.Add(agentMode);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Created new agent: {AgentId}", agentId);
        }

        return agent;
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
