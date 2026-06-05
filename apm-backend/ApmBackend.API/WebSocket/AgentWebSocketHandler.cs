using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using ApmBackend.API.Hubs;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.WebSocket;

public static class AgentWebSocketHandler
{
    public static void MapAgentWebSocket(this WebApplication app)
    {
        app.Map("/ws/agent", async (HttpContext context,
            AgentConnectionManager connectionManager,
            IServiceProvider serviceProvider,
            ILogger<AgentConnectionManager> logger) =>
        {
            if (!context.WebSockets.IsWebSocketRequest)
            {
                context.Response.StatusCode = 400;
                await context.Response.WriteAsync("WebSocket connection expected");
                return;
            }

            var ws = await context.WebSockets.AcceptWebSocketAsync();
            logger.LogInformation("New WebSocket connection from {RemoteIp}", context.Connection.RemoteIpAddress);

            AgentConnection? agentConn = null;

            try
            {
                var authMessage = await ReceiveMessage(ws, TimeSpan.FromSeconds(10));
                if (authMessage == null)
                {
                    logger.LogWarning("WebSocket: No auth message received, closing");
                    await CloseSocket(ws, "Authentication timeout");
                    return;
                }

                using var scope = serviceProvider.CreateScope();
                var tokenService = scope.ServiceProvider.GetRequiredService<ITokenService>();
                var dbContext = scope.ServiceProvider.GetRequiredService<ApmDbContext>();

                agentConn = await AuthenticateAgent(authMessage, tokenService, dbContext, logger);

                if (agentConn == null)
                {
                    var errorJson = JsonSerializer.Serialize(new { type = "auth.failed", error = "Invalid token" });
                    await SendMessage(ws, errorJson);
                    await CloseSocket(ws, "Authentication failed");
                    return;
                }

                agentConn.Socket = ws;

                var okJson = JsonSerializer.Serialize(new
                {
                    type = "auth.ok",
                    agentId = agentConn.AgentStringId,
                    message = "Connected"
                });
                await SendMessage(ws, okJson);

                connectionManager.AddConnection(agentConn.AgentStringId, ws, agentConn.AgentDbId, agentConn.OwnerId, agentConn.ProjectId);

                await dbContext.Database.ExecuteSqlRawAsync(
                    "UPDATE agents SET last_seen_at = @p0, is_online = true WHERE id = @p1",
                    DateTime.UtcNow, agentConn.AgentDbId);

                var policy = await dbContext.SecurityPolicies
                    .FirstOrDefaultAsync(p => p.AgentIdRef == agentConn.AgentDbId);
                if (policy != null)
                {
                    var policyJson = JsonSerializer.Serialize(new
                    {
                        type = "policy.sync",
                        maxTier = policy.MaxTier,
                        shellEnabled = policy.ShellEnabled,
                        fileWriteEnabled = policy.FileWriteEnabled,
                        fileDeleteEnabled = policy.FileDeleteEnabled,
                        maxSessionMinutes = policy.MaxSessionMinutes,
                        rateLimitPerMinute = policy.RateLimitPerMinute,
                        collectionIntervalSeconds = policy.CollectionIntervalSeconds
                    });
                    await SendMessage(ws, policyJson);
                }

                var hubContext = serviceProvider.GetRequiredService<IHubContext<MonitoringHub, IMonitoringHubClient>>();
                await hubContext.Clients.Group($"user_{agentConn.OwnerId}")
                    .AgentStatusChanged(agentConn.AgentStringId, true);
                await hubContext.Clients.Group($"user_{agentConn.OwnerId}")
                    .AgentListChanged();
                if (agentConn.ProjectId.HasValue)
                {
                    await hubContext.Clients.Group($"project_{agentConn.ProjectId}")
                        .AgentStatusChanged(agentConn.AgentStringId, true);
                    await hubContext.Clients.Group($"project_{agentConn.ProjectId}")
                        .AgentListChanged();
                }

                await ReceiveLoop(ws, agentConn, connectionManager, serviceProvider, logger);
            }
            catch (WebSocketException ex)
            {
                logger.LogWarning(ex, "WebSocket error for agent {AgentId}", agentConn?.AgentStringId ?? "unknown");
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Unexpected error in WebSocket handler for agent {AgentId}", agentConn?.AgentStringId ?? "unknown");
            }
            finally
            {
                if (agentConn != null)
                {
                    connectionManager.RemoveConnection(agentConn.AgentStringId);

                    try
                    {
                        using var scope = serviceProvider.CreateScope();
                        var dbContext = scope.ServiceProvider.GetRequiredService<ApmDbContext>();
                        await dbContext.Database.ExecuteSqlRawAsync(
                            "UPDATE agents SET is_online = false WHERE id = @p0", agentConn.AgentDbId);

                        var hubCtx = scope.ServiceProvider.GetRequiredService<IHubContext<MonitoringHub, IMonitoringHubClient>>();
                        await hubCtx.Clients.Group($"user_{agentConn.OwnerId}")
                            .AgentStatusChanged(agentConn.AgentStringId, false);
                        if (agentConn.ProjectId.HasValue)
                            await hubCtx.Clients.Group($"project_{agentConn.ProjectId}")
                                .AgentStatusChanged(agentConn.AgentStringId, false);
                    }
                    catch (Exception ex)
                    {
                        logger.LogError(ex, "Failed to mark agent {AgentId} offline", agentConn.AgentStringId);
                    }
                }

                if (ws.State == WebSocketState.Open || ws.State == WebSocketState.CloseReceived)
                {
                    try
                    {
                        await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closing", CancellationToken.None);
                    }
                    catch { }
                }

                ws.Dispose();
            }
        });
    }

    private static async Task<AgentConnection?> AuthenticateAgent(
        string authMessage,
        ITokenService tokenService,
        ApmDbContext dbContext,
        ILogger logger)
    {
        try
        {
            using var doc = JsonDocument.Parse(authMessage);
            var root = doc.RootElement;

            var type = root.GetProperty("type").GetString();
            if (type != "auth")
            {
                logger.LogWarning("WebSocket: Expected 'auth' message, got '{Type}'", type);
                return null;
            }

            var token = root.GetProperty("token").GetString();
            if (string.IsNullOrEmpty(token))
            {
                logger.LogWarning("WebSocket: Empty token in auth message");
                return null;
            }

            var agent = await tokenService.ValidateAgentTokenAsync(token);
            if (agent == null)
            {
                logger.LogWarning("WebSocket: Invalid agent token");
                return null;
            }

            logger.LogInformation("WebSocket: Agent {AgentId} authenticated (project: {ProjectId})",
                agent.AgentId, agent.ProjectId);

            return new AgentConnection
            {
                AgentDbId = agent.Id,
                AgentStringId = agent.AgentId,
                OwnerId = agent.OwnerId,
                ProjectId = agent.ProjectId,
                ConnectedAt = DateTime.UtcNow,
                LastActivity = DateTime.UtcNow
            };
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "WebSocket: Failed to parse auth message");
            return null;
        }
    }

    private static async Task ReceiveLoop(
        System.Net.WebSockets.WebSocket ws,
        AgentConnection conn,
        AgentConnectionManager connectionManager,
        IServiceProvider serviceProvider,
        ILogger logger)
    {
        var buffer = new byte[64 * 1024]; // 64KB buffer
        var messageBuilder = new StringBuilder();

        while (ws.State == WebSocketState.Open)
        {
            try
            {
                var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);

                if (result.MessageType == WebSocketMessageType.Close)
                {
                    logger.LogInformation("WebSocket: Agent {AgentId} initiated close", conn.AgentStringId);
                    break;
                }

                if (result.MessageType == WebSocketMessageType.Text)
                {
                    messageBuilder.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));

                    if (result.EndOfMessage)
                    {
                        var message = messageBuilder.ToString();
                        messageBuilder.Clear();

                        using var scope = serviceProvider.CreateScope();
                        var router = scope.ServiceProvider.GetRequiredService<WebSocketMessageRouter>();
                        await router.RouteMessage(conn, message);
                    }
                }
            }
            catch (WebSocketException ex) when (ex.WebSocketErrorCode == WebSocketError.ConnectionClosedPrematurely)
            {
                logger.LogInformation("WebSocket: Agent {AgentId} connection closed prematurely", conn.AgentStringId);
                break;
            }
        }
    }

    private static async Task<string?> ReceiveMessage(System.Net.WebSockets.WebSocket ws, TimeSpan timeout)
    {
        var buffer = new byte[8192];
        var messageBuilder = new StringBuilder();
        using var cts = new CancellationTokenSource(timeout);

        try
        {
            while (true)
            {
                var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), cts.Token);

                if (result.MessageType == WebSocketMessageType.Close)
                    return null;

                messageBuilder.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));

                if (result.EndOfMessage)
                    return messageBuilder.ToString();
            }
        }
        catch (OperationCanceledException)
        {
            return null;
        }
    }

    private static async Task SendMessage(System.Net.WebSockets.WebSocket ws, string message)
    {
        var bytes = Encoding.UTF8.GetBytes(message);
        await ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None);
    }

    private static async Task CloseSocket(System.Net.WebSockets.WebSocket ws, string reason)
    {
        try
        {
            if (ws.State == WebSocketState.Open)
            {
                await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, reason, CancellationToken.None);
            }
        }
        catch { }
    }
}
