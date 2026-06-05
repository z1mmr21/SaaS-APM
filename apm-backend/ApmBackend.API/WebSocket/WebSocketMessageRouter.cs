using System.Text.Json;
using ApmBackend.API.Hubs;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace ApmBackend.API.WebSocket;

public class WebSocketMessageRouter
{
    private readonly ApmDbContext _context;
    private readonly AgentConnectionManager _connectionManager;
    private readonly IHubContext<MonitoringHub, IMonitoringHubClient> _hubContext;
    private readonly ILogger<WebSocketMessageRouter> _logger;
    private readonly CommandAwaiter _commandAwaiter;

    public WebSocketMessageRouter(
        ApmDbContext context,
        AgentConnectionManager connectionManager,
        IHubContext<MonitoringHub, IMonitoringHubClient> hubContext,
        ILogger<WebSocketMessageRouter> logger,
        CommandAwaiter commandAwaiter)
    {
        _context = context;
        _connectionManager = connectionManager;
        _hubContext = hubContext;
        _logger = logger;
        _commandAwaiter = commandAwaiter;
    }

    public async Task RouteMessage(AgentConnection conn, string message)
    {
        try
        {
            using var doc = JsonDocument.Parse(message);
            var root = doc.RootElement;

            if (!root.TryGetProperty("type", out var typeElement))
            {
                _logger.LogWarning("WebSocket message without type from agent {AgentId}", conn.AgentStringId);
                return;
            }

            var type = typeElement.GetString();
            _connectionManager.UpdateActivity(conn.AgentStringId);

            switch (type)
            {
                case "metrics.system":
                    await HandleSystemMetrics(conn, root);
                    break;

                case "metrics.process":
                    await HandleProcessMetrics(conn, root);
                    break;

                case "heartbeat":
                    await HandleHeartbeat(conn);
                    break;

                case "command.result":
                    await HandleCommandResult(conn, root);
                    break;

                case "command.output":
                    await HandleCommandOutput(conn, root);
                    break;

                case "policy.ack":
                    _logger.LogInformation("Agent {AgentId} acknowledged policy update", conn.AgentStringId);
                    break;

                case "session.ack":
                    _logger.LogInformation("Agent {AgentId} acknowledged session change", conn.AgentStringId);
                    break;

                case "desktop.frame":
                    await HandleDesktopFrame(conn, root);
                    break;

                case "shell.output":
                    await HandleShellOutput(conn, root);
                    break;

                case "desktop.clipboard.text":
                    await RelayToSignalR(conn, root, (hub, agentId, data) => hub.ReceiveClipboardText(agentId, data));
                    break;

                case "desktop.file.list":
                    await RelayToSignalR(conn, root, (hub, agentId, data) => hub.ReceiveFileList(agentId, data));
                    break;

                case "desktop.file.data":
                    await RelayToSignalR(conn, root, (hub, agentId, data) => hub.ReceiveFileData(agentId, data));
                    break;

                case "desktop.file.result":
                    await RelayToSignalR(conn, root, (hub, agentId, data) => hub.ReceiveFileResult(agentId, data));
                    break;

                default:
                    _logger.LogDebug("Unknown message type '{Type}' from agent {AgentId}", type, conn.AgentStringId);
                    break;
            }
        }
        catch (JsonException ex)
        {
            _logger.LogError(ex, "Invalid JSON from agent {AgentId}", conn.AgentStringId);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error routing message from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task HandleSystemMetrics(AgentConnection conn, JsonElement root)
    {
        if (!root.TryGetProperty("metrics", out var metricsArray))
            return;

        var metricsCount = metricsArray.GetArrayLength();
        _logger.LogInformation("WS: Received {Count} system metrics from agent {AgentId}", metricsCount, conn.AgentStringId);

        await _context.Database.ExecuteSqlRawAsync(
            "UPDATE agents SET last_seen_at = @p0, is_online = true WHERE id = @p1",
            DateTime.UtcNow, conn.AgentDbId);

        if (metricsCount == 0) return;

        var now = DateTime.UtcNow;
        var connectionString = _context.Database.GetConnectionString();
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var transaction = await connection.BeginTransactionAsync();

        try
        {
            foreach (var m in metricsArray.EnumerateArray())
            {
                var metricName = m.TryGetProperty("metricName", out var mn) ? mn.GetString()
                    : m.TryGetProperty("name", out var n) ? n.GetString()
                    : "unknown";
                string metricType = "gauge";
                if (m.TryGetProperty("type", out var mt))
                {
                    if (mt.ValueKind == JsonValueKind.Number)
                        metricType = mt.GetInt32() switch { 0 => "cpu", 1 => "memory", 2 => "disk", 3 => "network", 4 => "process", _ => "gauge" };
                    else
                        metricType = mt.GetString() ?? "gauge";
                }
                var value = m.TryGetProperty("value", out var v) ? v.GetDouble() : 0.0;
                var timestamp = m.TryGetProperty("timestamp", out var ts)
                    ? DateTimeOffset.FromUnixTimeSeconds(ts.GetInt64()).UtcDateTime
                    : now;
                var metadata = m.TryGetProperty("metadata", out var md) ? md.GetRawText() : null;

                var sql = metadata != null
                    ? @"INSERT INTO system_metrics (id, agent_id, agent_string_id, metric_name, metric_type, value, timestamp, metadata, created_at)
                       VALUES (nextval('system_metrics_id_seq'), @p1, @p2, @p3, @p4, @p5, @p6, @p7::jsonb, @p8)"
                    : @"INSERT INTO system_metrics (id, agent_id, agent_string_id, metric_name, metric_type, value, timestamp, created_at)
                       VALUES (nextval('system_metrics_id_seq'), @p1, @p2, @p3, @p4, @p5, @p6, @p7)";

                await using var cmd = new NpgsqlCommand(sql, connection, transaction);
                cmd.Parameters.AddWithValue("p1", conn.AgentDbId);
                cmd.Parameters.AddWithValue("p2", conn.AgentStringId);
                cmd.Parameters.AddWithValue("p3", metricName ?? "unknown");
                cmd.Parameters.AddWithValue("p4", metricType ?? "gauge");
                cmd.Parameters.AddWithValue("p5", value);
                cmd.Parameters.AddWithValue("p6", timestamp);
                if (metadata != null)
                {
                    cmd.Parameters.AddWithValue("p7", NpgsqlTypes.NpgsqlDbType.Jsonb, metadata);
                    cmd.Parameters.AddWithValue("p8", now);
                }
                else
                {
                    cmd.Parameters.AddWithValue("p7", now);
                }

                await cmd.ExecuteNonQueryAsync();
            }

            await transaction.CommitAsync();
            _logger.LogInformation("WS: Saved {Count} system metrics from agent {AgentId}", metricsCount, conn.AgentStringId);

            await BroadcastSystemMetrics(conn, root);
        }
        catch (Exception ex)
        {
            await transaction.RollbackAsync();
            _logger.LogError(ex, "WS: Failed to save system metrics from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task HandleProcessMetrics(AgentConnection conn, JsonElement root)
    {
        if (!root.TryGetProperty("metrics", out var metricsArray))
            return;

        var metricsCount = metricsArray.GetArrayLength();
        _logger.LogInformation("WS: Received {Count} process metrics from agent {AgentId}", metricsCount, conn.AgentStringId);

        await _context.Database.ExecuteSqlRawAsync(
            "UPDATE agents SET last_seen_at = @p0, is_online = true WHERE id = @p1",
            DateTime.UtcNow, conn.AgentDbId);

        if (metricsCount == 0) return;

        var now = DateTime.UtcNow;
        var connectionString = _context.Database.GetConnectionString();
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var transaction = await connection.BeginTransactionAsync();

        try
        {
            foreach (var m in metricsArray.EnumerateArray())
            {
                var metricName = m.TryGetProperty("metricName", out var mn) ? mn.GetString()
                    : m.TryGetProperty("name", out var n) ? n.GetString()
                    : "unknown";
                var value = m.TryGetProperty("value", out var v) ? v.GetDouble() : 0.0;
                var timestamp = m.TryGetProperty("timestamp", out var ts)
                    ? DateTimeOffset.FromUnixTimeSeconds(ts.GetInt64()).UtcDateTime
                    : now;
                var metadata = m.TryGetProperty("metadata", out var md) ? md.GetRawText() : null;

                int pid = 0;
                string processName = "unknown";
                string username = "";
                if (metadata != null)
                {
                    using var metaDoc = JsonDocument.Parse(metadata);
                    var metaRoot = metaDoc.RootElement;
                    if (metaRoot.TryGetProperty("pid", out var pidEl)) pid = pidEl.GetInt32();
                    if (metaRoot.TryGetProperty("name", out var nameEl)) processName = nameEl.GetString() ?? "unknown";
                    if (metaRoot.TryGetProperty("username", out var userEl)) username = userEl.GetString() ?? "";
                }

                var sql = @"INSERT INTO process_metrics (id, agent_id, agent_string_id, pid, process_name, username, metric_name, value, timestamp, metadata, created_at)
                           VALUES (nextval('process_metrics_id_seq'), @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9::jsonb, @p10)";

                await using var cmd = new NpgsqlCommand(sql, connection, transaction);
                cmd.Parameters.AddWithValue("p1", conn.AgentDbId);
                cmd.Parameters.AddWithValue("p2", conn.AgentStringId);
                cmd.Parameters.AddWithValue("p3", pid);
                cmd.Parameters.AddWithValue("p4", processName);
                cmd.Parameters.AddWithValue("p5", username);
                cmd.Parameters.AddWithValue("p6", metricName ?? "unknown");
                cmd.Parameters.AddWithValue("p7", value);
                cmd.Parameters.AddWithValue("p8", timestamp);
                cmd.Parameters.AddWithValue("p9", NpgsqlTypes.NpgsqlDbType.Jsonb, metadata ?? "{}");
                cmd.Parameters.AddWithValue("p10", now);

                await cmd.ExecuteNonQueryAsync();
            }

            await transaction.CommitAsync();
            _logger.LogInformation("WS: Saved {Count} process metrics from agent {AgentId}", metricsCount, conn.AgentStringId);

            await BroadcastProcessMetrics(conn, root);
        }
        catch (Exception ex)
        {
            await transaction.RollbackAsync();
            _logger.LogError(ex, "WS: Failed to save process metrics from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task HandleHeartbeat(AgentConnection conn)
    {
        await _context.Database.ExecuteSqlRawAsync(
            "UPDATE agents SET last_seen_at = @p0, is_online = true WHERE id = @p1",
            DateTime.UtcNow, conn.AgentDbId);

        var ack = JsonSerializer.Serialize(new { type = "heartbeat.ack" });
        await _connectionManager.SendToAgent(conn.AgentStringId, ack);
    }

    private async Task HandleCommandResult(AgentConnection conn, JsonElement root)
    {
        try
        {
            var commandId = root.GetProperty("commandId").GetInt32();
            var status = root.TryGetProperty("status", out var st) ? st.GetString() : "completed";
            var output = root.TryGetProperty("output", out var op) ? op.GetString() : null;
            var exitCode = root.TryGetProperty("exitCode", out var ec) ? ec.GetInt32() : (int?)null;
            var error = root.TryGetProperty("error", out var err) ? err.GetString() : null;

            _commandAwaiter.TryComplete(commandId, new CommandAwaitResult
            {
                Status = status ?? "completed",
                Output = output,
                ExitCode = exitCode,
                Error = error
            });

            var command = await _context.Commands.FindAsync(commandId);
            if (command != null && command.AgentStringId == conn.AgentStringId)
            {
                command.Status = status ?? "completed";
                command.Output = output;
                command.ExitCode = exitCode;
                command.Error = error;
                command.CompletedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();

                var result = new
                {
                    commandId,
                    commandType = command.CommandType,
                    status = command.Status,
                    output,
                    exitCode,
                    error,
                    completedAt = command.CompletedAt
                };

                await _hubContext.Clients.Group($"agent_{conn.AgentStringId}")
                    .CommandResult(conn.AgentStringId, result);
                await _hubContext.Clients.Group($"user_{conn.OwnerId}")
                    .CommandResult(conn.AgentStringId, result);

                _logger.LogInformation("Command {CommandId} result from agent {AgentId}: {Status}",
                    commandId, conn.AgentStringId, status);
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error handling command result from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task HandleCommandOutput(AgentConnection conn, JsonElement root)
    {
        try
        {
            var commandId = root.GetProperty("commandId").GetInt32();
            var chunk = root.TryGetProperty("output", out var op) ? op.GetString() : "";

            var payload = new { commandId, output = chunk, streaming = true };
            await _hubContext.Clients.Group($"agent_{conn.AgentStringId}")
                .CommandResult(conn.AgentStringId, payload);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error handling command output from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task BroadcastSystemMetrics(AgentConnection conn, JsonElement root)
    {
        try
        {
            var metricsData = root.TryGetProperty("metrics", out var arr) ? arr : default;
            var payload = new { metrics = metricsData };

            await _hubContext.Clients.Group($"agent_{conn.AgentStringId}")
                .ReceiveSystemMetrics(conn.AgentStringId, payload);

            await _hubContext.Clients.Group($"user_{conn.OwnerId}")
                .ReceiveSystemMetrics(conn.AgentStringId, payload);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "SignalR: Failed to broadcast system metrics for agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task HandleDesktopFrame(AgentConnection conn, JsonElement root)
    {
        try
        {
            var frameDict = new Dictionary<string, object?>();

            frameDict["frameType"] = root.TryGetProperty("frameType", out var ft) ? ft.GetString() : "full";
            frameDict["width"] = root.TryGetProperty("width", out var w) ? w.GetInt32() : 0;
            frameDict["height"] = root.TryGetProperty("height", out var h) ? h.GetInt32() : 0;
            frameDict["sequence"] = root.TryGetProperty("sequence", out var s) ? s.GetUInt64() : 0UL;
            frameDict["quality"] = root.TryGetProperty("quality", out var q) ? q.GetInt32() : 50;

            if (root.TryGetProperty("data", out var d))
                frameDict["data"] = d.GetString();

            if (root.TryGetProperty("tiles", out var tiles))
            {
                var tilesList = new List<object>();
                foreach (var tile in tiles.EnumerateArray())
                {
                    tilesList.Add(new
                    {
                        x = tile.GetProperty("x").GetInt32(),
                        y = tile.GetProperty("y").GetInt32(),
                        w = tile.GetProperty("w").GetInt32(),
                        h = tile.GetProperty("h").GetInt32(),
                        data = tile.GetProperty("data").GetString()
                    });
                }
                frameDict["tiles"] = tilesList;
                frameDict["tileCount"] = root.TryGetProperty("tileCount", out var tc) ? tc.GetInt32() : tilesList.Count;
            }

            if (root.TryGetProperty("cursor", out var cursor))
            {
                frameDict["cursor"] = new
                {
                    x = cursor.GetProperty("x").GetInt32(),
                    y = cursor.GetProperty("y").GetInt32(),
                    visible = cursor.GetProperty("visible").GetBoolean(),
                    type = cursor.TryGetProperty("type", out var ct) ? ct.GetString() : "arrow"
                };
            }

            await _hubContext.Clients.Group($"agent_{conn.AgentStringId}")
                .ReceiveDesktopFrame(conn.AgentStringId, frameDict);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error relaying desktop frame from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task HandleShellOutput(AgentConnection conn, JsonElement root)
    {
        try
        {
            var data = root.TryGetProperty("data", out var d) ? d.GetString() : "";
            await _hubContext.Clients.Group($"agent_{conn.AgentStringId}")
                .ReceiveShellOutput(conn.AgentStringId, new { data });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error relaying shell output from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task RelayToSignalR(AgentConnection conn, JsonElement root,
        Func<IMonitoringHubClient, string, object, Task> sendMethod)
    {
        try
        {
            var payload = JsonSerializer.Deserialize<Dictionary<string, object>>(root.GetRawText());
            await sendMethod(
                _hubContext.Clients.Group($"agent_{conn.AgentStringId}"),
                conn.AgentStringId,
                payload!);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error relaying message from agent {AgentId}", conn.AgentStringId);
        }
    }

    private async Task BroadcastProcessMetrics(AgentConnection conn, JsonElement root)
    {
        try
        {
            var metricsData = root.TryGetProperty("metrics", out var arr) ? arr : default;
            var payload = new { processes = metricsData };

            await _hubContext.Clients.Group($"agent_{conn.AgentStringId}")
                .ReceiveProcessMetrics(conn.AgentStringId, payload);

            await _hubContext.Clients.Group($"user_{conn.OwnerId}")
                .ReceiveProcessMetrics(conn.AgentStringId, payload);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "SignalR: Failed to broadcast process metrics for agent {AgentId}", conn.AgentStringId);
        }
    }
}
