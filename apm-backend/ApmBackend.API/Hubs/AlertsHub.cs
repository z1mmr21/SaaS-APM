using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace ApmBackend.API.Hubs;

[Authorize]
public class AlertsHub : Hub
{
    private readonly ILogger<AlertsHub> _logger;

    public AlertsHub(ILogger<AlertsHub> logger)
    {
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.UserIdentifier;
        _logger.LogInformation("Client connected to AlertsHub: {ConnectionId}, User: {UserId}",
            Context.ConnectionId, userId);

        // Auto-subscribe to user's alerts
        if (userId != null)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user_{userId}");
        }

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        _logger.LogInformation("Client disconnected from AlertsHub: {ConnectionId}",
            Context.ConnectionId);

        if (exception != null)
        {
            _logger.LogError(exception, "AlertsHub disconnection error");
        }

        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Subscribe to alerts for specific agent
    /// </summary>
    public async Task SubscribeToAgent(string agentId)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"agent_{agentId}");
        _logger.LogInformation("Client {ConnectionId} subscribed to alerts for agent {AgentId}",
            Context.ConnectionId, agentId);
    }

    /// <summary>
    /// Unsubscribe from alerts for specific agent
    /// </summary>
    public async Task UnsubscribeFromAgent(string agentId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"agent_{agentId}");
        _logger.LogInformation("Client {ConnectionId} unsubscribed from alerts for agent {AgentId}",
            Context.ConnectionId, agentId);
    }

    /// <summary>
    /// Subscribe to all alerts
    /// </summary>
    public async Task SubscribeToAllAlerts()
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, "all_alerts");
        _logger.LogInformation("Client {ConnectionId} subscribed to all alerts",
            Context.ConnectionId);
    }

    /// <summary>
    /// Send new alert to subscribed clients
    /// </summary>
    public async Task SendNewAlert(string agentId, object alert)
    {
        await Clients.Group($"agent_{agentId}").SendAsync("ReceiveAlert", alert);
        await Clients.Group("all_alerts").SendAsync("ReceiveAlert", alert);
    }

    /// <summary>
    /// Acknowledge an alert
    /// </summary>
    public async Task AcknowledgeAlert(int alertId)
    {
        _logger.LogInformation("Alert {AlertId} acknowledged by {ConnectionId}",
            alertId, Context.ConnectionId);

        // Notify all clients that alert was acknowledged
        await Clients.All.SendAsync("AlertAcknowledged", alertId);
    }
}
