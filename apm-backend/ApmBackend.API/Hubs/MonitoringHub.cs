using System.Security.Claims;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Hubs;

[Authorize]
public class MonitoringHub : Hub<IMonitoringHubClient>
{
    private readonly ILogger<MonitoringHub> _logger;
    private readonly ApmDbContext _dbContext;

    public MonitoringHub(ILogger<MonitoringHub> logger, ApmDbContext dbContext)
    {
        _logger = logger;
        _dbContext = dbContext;
    }

    private int? GetUserId()
    {
        var claim = Context.User?.FindFirst("userId")?.Value;
        return claim != null ? int.Parse(claim) : null;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = GetUserId();
        if (userId != null)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user_{userId}");
            var projectIds = await _dbContext.ProjectMembers
                .Where(m => m.UserId == userId.Value)
                .Select(m => m.ProjectId)
                .ToListAsync();

            foreach (var projectId in projectIds)
            {
                await Groups.AddToGroupAsync(Context.ConnectionId, $"project_{projectId}");
            }

            _logger.LogInformation("SignalR: User {UserId} connected (conn: {ConnId}, projects: {Count})",
                userId, Context.ConnectionId, projectIds.Count);
        }

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var userId = GetUserId();
        _logger.LogInformation("SignalR: User {UserId} disconnected (conn: {ConnId})", userId, Context.ConnectionId);
        await base.OnDisconnectedAsync(exception);
    }

    private async Task<bool> UserHasAccessToAgent(int userId, string agentId)
    {
        var agent = await _dbContext.Agents.FirstOrDefaultAsync(a => a.AgentId == agentId);
        if (agent == null) return false;

        if (agent.OwnerId == userId) return true;

        if (agent.ProjectId.HasValue)
            return await _dbContext.ProjectMembers
                .AnyAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId);

        return false;
    }

    private async Task<int> GetUserRoleLevel(int userId, string agentId)
    {
        var agent = await _dbContext.Agents.FirstOrDefaultAsync(a => a.AgentId == agentId);
        if (agent == null) return -1;

        if (agent.OwnerId == userId) return 99;

        if (!agent.ProjectId.HasValue) return -1;

        var member = await _dbContext.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId);
        if (member == null) return -1;

        return member.Role switch
        {
            "Owner" => 3,
            "Admin" => 2,
            "Operator" => 1,
            "Viewer" => 0,
            _ => 0
        };
    }

    private async Task<int> GetMinRoleLevelForPermission(string agentId, string permission, int defaultLevel = 1)
    {
        var agent = await _dbContext.Agents.FirstOrDefaultAsync(a => a.AgentId == agentId);
        if (agent?.ProjectId == null) return defaultLevel;

        var settings = await _dbContext.ProjectSettings
            .FirstOrDefaultAsync(s => s.ProjectId == agent.ProjectId.Value);
        if (settings == null) return defaultLevel;

        var roleName = permission switch
        {
            "Shell" => settings.MinRoleForShell,
            "RemoteDesktopInput" => settings.MinRoleForRemoteDesktopInput,
            _ => "Operator"
        };

        return roleName switch
        {
            "Owner" => 3,
            "Admin" => 2,
            "Operator" => 1,
            "Viewer" => 0,
            _ => defaultLevel
        };
    }

    public async Task JoinProjectGroup(int projectId)
    {
        var userId = GetUserId();
        if (userId == null) return;

        var isMember = await _dbContext.ProjectMembers
            .AnyAsync(m => m.ProjectId == projectId && m.UserId == userId.Value);
        if (!isMember)
        {
            _logger.LogWarning("SignalR: JoinProjectGroup denied — user {UserId} is not a member of project {ProjectId}",
                userId, projectId);
            return;
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, $"project_{projectId}");
        _logger.LogInformation("SignalR: User {UserId} joined project_{ProjectId} group", userId, projectId);
    }

    public async Task LeaveProjectGroup(int projectId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"project_{projectId}");
        _logger.LogDebug("SignalR: Connection {ConnId} left project_{ProjectId} group", Context.ConnectionId, projectId);
    }

    public async Task SubscribeToAgent(string agentId)
    {
        var userId = GetUserId();
        if (userId == null)
        {
            _logger.LogWarning("SignalR: SubscribeToAgent denied — no userId in token");
            return;
        }

        if (!await UserHasAccessToAgent(userId.Value, agentId))
        {
            _logger.LogWarning("SignalR: User {UserId} tried to subscribe to agent {AgentId} without access",
                userId, agentId);
            return;
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, $"agent_{agentId}");
        _logger.LogDebug("SignalR: User {UserId} subscribed to agent {AgentId}", userId, agentId);
    }

    public async Task UnsubscribeFromAgent(string agentId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"agent_{agentId}");
        _logger.LogDebug("SignalR: Connection {ConnId} unsubscribed from agent {AgentId}", Context.ConnectionId, agentId);
    }

    public async Task StartDesktop(string agentId, int quality = 50, float scale = 0.5f)
    {
        var userId = GetUserId();
        if (userId == null) return;

        var roleLevel = await GetUserRoleLevel(userId.Value, agentId);
        if (roleLevel < 1)
        {
            _logger.LogWarning("SignalR: StartDesktop denied — user {UserId} has insufficient role for agent {AgentId}", userId, agentId);
            return;
        }

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId))
        {
            _logger.LogWarning("SignalR: StartDesktop denied — agent {AgentId} is offline", agentId);
            return;
        }

        var message = System.Text.Json.JsonSerializer.Serialize(new
        {
            type = "desktop.start",
            quality,
            scale
        });
        await connectionManager.SendToAgent(agentId, message);
        _logger.LogInformation("SignalR: Desktop start sent to agent {AgentId} (q={Quality}, scale={Scale})",
            agentId, quality, scale);
    }

    public async Task StopDesktop(string agentId)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "desktop.stop" });
        await connectionManager.SendToAgent(agentId, message);
        _logger.LogInformation("SignalR: Desktop stop sent to agent {AgentId}", agentId);
    }

    public async Task UpdateDesktopSettings(string agentId, int? quality = null, float? scale = null)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var settings = new Dictionary<string, object> { ["type"] = "desktop.settings" };
        if (quality.HasValue) settings["quality"] = quality.Value;
        if (scale.HasValue) settings["scale"] = scale.Value;

        var message = System.Text.Json.JsonSerializer.Serialize(settings);
        await connectionManager.SendToAgent(agentId, message);
        _logger.LogDebug("SignalR: Desktop settings sent to agent {AgentId}", agentId);
    }

    public async Task StartShell(string agentId, int cols = 120, int rows = 30)
    {
        var userId = GetUserId();
        if (userId == null) return;

        var roleLevel = await GetUserRoleLevel(userId.Value, agentId);
        var minLevel = await GetMinRoleLevelForPermission(agentId, "Shell");
        if (roleLevel < minLevel)
        {
            _logger.LogWarning("SignalR: StartShell denied — user {UserId} role {Role} < min {Min} for agent {AgentId}",
                userId, roleLevel, minLevel, agentId);
            return;
        }

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "shell.start", cols, rows });
        await connectionManager.SendToAgent(agentId, message);
        _logger.LogInformation("SignalR: Shell start sent to agent {AgentId} ({Cols}x{Rows})", agentId, cols, rows);
    }

    public async Task ResizeShell(string agentId, int cols, int rows)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "shell.resize", cols, rows });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task SendShellInput(string agentId, string data)
    {
        var userId = GetUserId();
        if (userId == null) return;

        var roleLevel = await GetUserRoleLevel(userId.Value, agentId);
        var minLevel = await GetMinRoleLevelForPermission(agentId, "Shell");
        if (roleLevel < minLevel) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "shell.input", data });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task StopShell(string agentId)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "shell.end" });
        await connectionManager.SendToAgent(agentId, message);
        _logger.LogInformation("SignalR: Shell stop sent to agent {AgentId}", agentId);
    }

    public async Task GetRemoteClipboard(string agentId)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "desktop.clipboard.get" });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task SetRemoteClipboard(string agentId, string text)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "desktop.clipboard.set", text });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task BrowseRemoteFiles(string agentId, string path)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "desktop.file.browse", path });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task DownloadRemoteFile(string agentId, string path)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "desktop.file.download", path });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task UploadRemoteFile(string agentId, string path, string data)
    {
        var userId = GetUserId();
        if (userId == null) return;

        if (!await UserHasAccessToAgent(userId.Value, agentId)) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null || !connectionManager.IsOnline(agentId)) return;

        var message = System.Text.Json.JsonSerializer.Serialize(new { type = "desktop.file.upload", path, data });
        await connectionManager.SendToAgent(agentId, message);
    }

    public async Task SendDesktopInput(string agentId, object inputData)
    {
        var userId = GetUserId();
        if (userId == null) return;

        var roleLevel = await GetUserRoleLevel(userId.Value, agentId);
        var minLevel = await GetMinRoleLevelForPermission(agentId, "RemoteDesktopInput");
        if (roleLevel < minLevel) return;

        var connectionManager = Context.GetHttpContext()?.RequestServices.GetRequiredService<ApmBackend.API.WebSocket.AgentConnectionManager>();
        if (connectionManager == null) return;

        var inputJson = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(
            System.Text.Json.JsonSerializer.Serialize(inputData));

        var message = System.Text.Json.JsonSerializer.Serialize(new
        {
            type = "desktop.input",
            inputType = inputJson.GetProperty("inputType").GetString(),
            x = inputJson.TryGetProperty("x", out var xVal) ? xVal.GetInt32() : 0,
            y = inputJson.TryGetProperty("y", out var yVal) ? yVal.GetInt32() : 0,
            button = inputJson.TryGetProperty("button", out var btnVal) ? btnVal.GetInt32() : 0,
            deltaY = inputJson.TryGetProperty("deltaY", out var dyVal) ? dyVal.GetInt32() : 0,
            keyCode = inputJson.TryGetProperty("keyCode", out var kcVal) ? kcVal.GetInt32() : 0
        });
        await connectionManager.SendToAgent(agentId, message);
    }
}
