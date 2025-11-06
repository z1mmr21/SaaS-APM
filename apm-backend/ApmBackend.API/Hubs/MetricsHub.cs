using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace ApmBackend.API.Hubs;

[Authorize]
public class MetricsHub : Hub
{
    private readonly ILogger<MetricsHub> _logger;

    public MetricsHub(ILogger<MetricsHub> logger)
    {
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.UserIdentifier;
        _logger.LogInformation("Client connected to MetricsHub: {ConnectionId}, User: {UserId}",
            Context.ConnectionId, userId);

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        _logger.LogInformation("Client disconnected from MetricsHub: {ConnectionId}",
            Context.ConnectionId);

        if (exception != null)
        {
            _logger.LogError(exception, "MetricsHub disconnection error");
        }

        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Subscribe to metrics for specific agent
    /// </summary>
    public async Task SubscribeToAgent(string agentId)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"agent_{agentId}");
        _logger.LogInformation("Client {ConnectionId} subscribed to agent {AgentId}",
            Context.ConnectionId, agentId);
    }

    /// <summary>
    /// Unsubscribe from metrics for specific agent
    /// </summary>
    public async Task UnsubscribeFromAgent(string agentId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"agent_{agentId}");
        _logger.LogInformation("Client {ConnectionId} unsubscribed from agent {AgentId}",
            Context.ConnectionId, agentId);
    }

    /// <summary>
    /// Subscribe to all agents metrics
    /// </summary>
    public async Task SubscribeToAllAgents()
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, "all_agents");
        _logger.LogInformation("Client {ConnectionId} subscribed to all agents",
            Context.ConnectionId);
    }

    /// <summary>
    /// Send metrics update to subscribed clients
    /// </summary>
    public async Task SendMetricsUpdate(string agentId, object metrics)
    {
        await Clients.Group($"agent_{agentId}").SendAsync("ReceiveMetrics", metrics);
        await Clients.Group("all_agents").SendAsync("ReceiveMetrics", metrics);
    }
}
