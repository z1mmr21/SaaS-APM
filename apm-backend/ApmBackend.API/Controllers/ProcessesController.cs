using ApmBackend.API.DTOs;
using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using System.Text;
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
            _logger.LogInformation("Received snapshot with {Count} process metrics from agent {AgentId} (mode: {Mode})",
                payload.Processes.Count, payload.AgentId, payload.Mode);

            // Найти агента
            var agent = await _context.Agents
                .AsNoTracking()
                .FirstOrDefaultAsync(a => a.AgentId == payload.AgentId);

            if (agent == null)
            {
                _logger.LogWarning("Agent {AgentId} not found", payload.AgentId);
                return NotFound(new { error = "Agent not found" });
            }

            // Обновить last seen
            await _context.Database.ExecuteSqlRawAsync(
                "UPDATE agents SET last_seen_at = @p0, is_online = true WHERE agent_id = @p1",
                DateTime.UtcNow, payload.AgentId);

            // Конвертировать и сохранить метрики процессов
            if (payload.Processes.Any())
            {
                // Получаем максимальный ID
                var maxIdResult = await _context.Database
                    .SqlQuery<long>($"SELECT COALESCE(MAX(id), 0) as Value FROM process_metrics")
                    .ToListAsync();
                var maxId = maxIdResult.FirstOrDefault();
                
                var now = DateTime.UtcNow;
                long currentId = maxId + 1;
                
                // Используем прямое подключение к базе данных через Npgsql
                var connectionString = _context.Database.GetConnectionString();
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync();
                
                await using var transaction = await connection.BeginTransactionAsync();
                
                try
                {
                    foreach (var process in payload.Processes)
                    {
                        var metadata = process.Metadata ?? new Dictionary<string, object>();

                        // Безопасное извлечение значений из metadata
                        int pid = 0;
                        string processName = "";
                        string? username = null;

                        if (metadata.ContainsKey("pid"))
                        {
                            var pidValue = metadata["pid"];
                            if (pidValue is JsonElement jsonElement)
                            {
                                pid = jsonElement.GetInt32();
                            }
                            else if (pidValue is int intValue)
                            {
                                pid = intValue;
                            }
                        }

                        if (metadata.ContainsKey("name"))
                        {
                            var nameValue = metadata["name"];
                            if (nameValue is JsonElement jsonElement)
                            {
                                processName = jsonElement.GetString() ?? "";
                            }
                            else if (nameValue is string strValue)
                            {
                                processName = strValue;
                            }
                        }

                        if (metadata.ContainsKey("username"))
                        {
                            var userValue = metadata["username"];
                            if (userValue is JsonElement jsonElement)
                            {
                                username = jsonElement.GetString();
                            }
                            else if (userValue is string strValue)
                            {
                                username = strValue;
                            }
                        }

                        var timestamp = DateTimeOffset.FromUnixTimeSeconds(process.Timestamp).UtcDateTime;
                        var metadataJson = JsonSerializer.Serialize(metadata);
                        
                        // Используем параметризованный запрос
                        await using var cmd = new NpgsqlCommand(
                            @"INSERT INTO process_metrics (id, agent_id, agent_string_id, pid, process_name, username, metric_name, value, timestamp, metadata, created_at)
                              VALUES (@id, @agent_id, @agent_string_id, @pid, @process_name, @username, @metric_name, @value, @timestamp, @metadata::jsonb, @created_at)",
                            connection, transaction);
                        
                        cmd.Parameters.AddWithValue("id", currentId);
                        cmd.Parameters.AddWithValue("agent_id", agent.Id);
                        cmd.Parameters.AddWithValue("agent_string_id", payload.AgentId);
                        cmd.Parameters.AddWithValue("pid", pid);
                        cmd.Parameters.AddWithValue("process_name", processName);
                        cmd.Parameters.AddWithValue("username", (object?)username ?? DBNull.Value);
                        cmd.Parameters.AddWithValue("metric_name", process.MetricName);
                        cmd.Parameters.AddWithValue("value", process.Value);
                        cmd.Parameters.AddWithValue("timestamp", timestamp);
                        cmd.Parameters.AddWithValue("metadata", metadataJson);
                        cmd.Parameters.AddWithValue("created_at", now);
                        
                        await cmd.ExecuteNonQueryAsync();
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

            _logger.LogInformation("Successfully saved {Count} process metrics from agent {AgentId}",
                payload.Processes.Count, payload.AgentId);

            return Ok(new { success = true, received = payload.Processes.Count });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error saving process snapshot from agent {AgentId}", payload.AgentId);
            return StatusCode(500, new { success = false, error = ex.Message });
        }
    }

    [HttpGet("{agentId}")]
    public async Task<IActionResult> GetLatestSnapshot(string agentId)
    {
        try
        {
            // Получаем последнюю метку времени
            var latestTimestamp = await _context.ProcessMetrics
                .Where(m => m.AgentStringId == agentId)
                .MaxAsync(m => (DateTime?)m.Timestamp);

            if (!latestTimestamp.HasValue)
            {
                return Ok(new { processes = new List<object>(), timestamp = (DateTime?)null });
            }

            // Получаем все метрики процессов с этой меткой
            var processMetrics = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId && m.Timestamp == latestTimestamp.Value)
                .ToListAsync();

            // Группируем по процессам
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
