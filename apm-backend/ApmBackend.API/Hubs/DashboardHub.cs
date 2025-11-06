using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace ApmBackend.API.Hubs;

[Authorize]
public class DashboardHub : Hub
{
    private readonly ILogger<DashboardHub> _logger;

    public DashboardHub(ILogger<DashboardHub> logger)
    {
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.UserIdentifier;
        _logger.LogInformation("Client connected to DashboardHub: {ConnectionId}, User: {UserId}",
            Context.ConnectionId, userId);

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        _logger.LogInformation("Client disconnected from DashboardHub: {ConnectionId}",
            Context.ConnectionId);

        if (exception != null)
        {
            _logger.LogError(exception, "DashboardHub disconnection error");
        }

        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Send dashboard summary update
    /// </summary>
    public async Task SendDashboardUpdate(object summary)
    {
        await Clients.All.SendAsync("ReceiveDashboardUpdate", summary);
    }

    /// <summary>
    /// Send agent status change
    /// </summary>
    public async Task SendAgentStatusChange(string agentId, bool isOnline)
    {
        await Clients.All.SendAsync("AgentStatusChanged", new { agentId, isOnline, timestamp = DateTime.UtcNow });
        _logger.LogInformation("Agent {AgentId} status changed to {Status}", agentId, isOnline ? "online" : "offline");
    }

    /// <summary>
    /// Send system health update
    /// </summary>
    public async Task SendSystemHealthUpdate(object healthData)
    {
        await Clients.All.SendAsync("ReceiveSystemHealth", healthData);
    }

    /// <summary>
    /// Request live dashboard data
    /// </summary>
    public async Task RequestDashboardData()
    {
        _logger.LogInformation("Dashboard data requested by {ConnectionId}", Context.ConnectionId);
        // This will be handled by backend service
        await Task.CompletedTask;
    }
}
