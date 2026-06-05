using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;

namespace ApmBackend.API.WebSocket;

public class AgentConnection
{
    public System.Net.WebSockets.WebSocket Socket { get; set; } = null!;
    public int AgentDbId { get; set; }
    public string AgentStringId { get; set; } = "";
    public int OwnerId { get; set; }
    public int? ProjectId { get; set; }
    public DateTime ConnectedAt { get; set; }
    public DateTime LastActivity { get; set; }
}

public class AgentConnectionManager
{
    private readonly ConcurrentDictionary<string, AgentConnection> _connections = new();
    private readonly ILogger<AgentConnectionManager> _logger;

    public AgentConnectionManager(ILogger<AgentConnectionManager> logger)
    {
        _logger = logger;
    }

    public void AddConnection(string agentStringId, System.Net.WebSockets.WebSocket socket, int agentDbId, int ownerId, int? projectId = null)
    {
        var conn = new AgentConnection
        {
            Socket = socket,
            AgentDbId = agentDbId,
            AgentStringId = agentStringId,
            OwnerId = ownerId,
            ProjectId = projectId,
            ConnectedAt = DateTime.UtcNow,
            LastActivity = DateTime.UtcNow
        };

        if (_connections.TryRemove(agentStringId, out var existing))
        {
            _logger.LogWarning("Replacing existing WebSocket connection for agent {AgentId}", agentStringId);
            try
            {
                if (existing.Socket.State == WebSocketState.Open)
                {
                    _ = existing.Socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Replaced by new connection", CancellationToken.None);
                }
            }
            catch { }
        }

        _connections[agentStringId] = conn;
        _logger.LogInformation("Agent {AgentId} connected via WebSocket (owner: {ProjectId})", agentStringId, projectId);
    }

    public void RemoveConnection(string agentStringId)
    {
        if (_connections.TryRemove(agentStringId, out _))
        {
            _logger.LogInformation("Agent {AgentId} disconnected from WebSocket", agentStringId);
        }
    }

    public AgentConnection? GetConnection(string agentStringId)
    {
        _connections.TryGetValue(agentStringId, out var conn);
        return conn;
    }

    public bool IsOnline(string agentStringId)
    {
        return _connections.TryGetValue(agentStringId, out var conn)
            && conn.Socket.State == WebSocketState.Open;
    }

    public List<string> GetOnlineAgentIds()
    {
        return _connections
            .Where(kv => kv.Value.Socket.State == WebSocketState.Open)
            .Select(kv => kv.Key)
            .ToList();
    }

    public async Task<bool> SendToAgent(string agentStringId, string message)
    {
        if (!_connections.TryGetValue(agentStringId, out var conn))
            return false;

        if (conn.Socket.State != WebSocketState.Open)
        {
            RemoveConnection(agentStringId);
            return false;
        }

        try
        {
            var bytes = Encoding.UTF8.GetBytes(message);
            await conn.Socket.SendAsync(
                new ArraySegment<byte>(bytes),
                WebSocketMessageType.Text,
                true,
                CancellationToken.None);
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to send WebSocket message to agent {AgentId}", agentStringId);
            RemoveConnection(agentStringId);
            return false;
        }
    }

    public void UpdateActivity(string agentStringId)
    {
        if (_connections.TryGetValue(agentStringId, out var conn))
        {
            conn.LastActivity = DateTime.UtcNow;
        }
    }

    public void UpdateProjectId(string agentStringId, int? projectId)
    {
        if (_connections.TryGetValue(agentStringId, out var conn))
        {
            conn.ProjectId = projectId;
            _logger.LogInformation("Agent {AgentId} project updated to {ProjectId}", agentStringId, projectId);
        }
    }

    public int ConnectionCount => _connections.Count;
}
