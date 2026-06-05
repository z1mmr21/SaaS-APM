using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Services;

public class CleanupService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IConfiguration _configuration;
    private readonly ILogger<CleanupService> _logger;
    private readonly TimeSpan _interval = TimeSpan.FromMinutes(30);

    public CleanupService(
        IServiceScopeFactory scopeFactory,
        IConfiguration configuration,
        ILogger<CleanupService> logger)
    {
        _scopeFactory = scopeFactory;
        _configuration = configuration;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("CleanupService started (interval: {Interval} min)", _interval.TotalMinutes);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await DoCleanup(stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "CleanupService error during cleanup cycle");
            }

            await Task.Delay(_interval, stoppingToken);
        }
    }

    private async Task DoCleanup(CancellationToken ct)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApmDbContext>();
        var now = DateTime.UtcNow;

        var expiredCodes = await db.ConnectionCodes
            .Where(c => !c.IsUsed && c.ExpiresAt < now.AddHours(-1))
            .ExecuteDeleteAsync(ct);

        if (expiredCodes > 0)
            _logger.LogInformation("Cleaned up {Count} expired connection codes", expiredCodes);

        var userSubscriptions = await db.UserSubscriptions
            .Include(s => s.User!)
                .ThenInclude(u => u.Agents)
            .ToListAsync(ct);

        var totalSystemDeleted = 0;
        var totalProcessDeleted = 0;

        foreach (var sub in userSubscriptions)
        {
            var retentionDays = sub.RetentionDays;
            var cutoff = now.AddDays(-retentionDays);
            var agentIds = sub.User!.Agents.Select(a => a.Id).ToList();

            if (agentIds.Count == 0) continue;

            var sysDeleted = await db.Database.ExecuteSqlInterpolatedAsync(
                $"DELETE FROM system_metrics WHERE agent_id = ANY({agentIds.ToArray()}) AND timestamp < {cutoff}", ct);
            var procDeleted = await db.Database.ExecuteSqlInterpolatedAsync(
                $"DELETE FROM process_metrics WHERE agent_id = ANY({agentIds.ToArray()}) AND timestamp < {cutoff}", ct);

            totalSystemDeleted += sysDeleted;
            totalProcessDeleted += procDeleted;

            if (sysDeleted > 0 || procDeleted > 0)
                _logger.LogDebug("User {UserId}: cleaned {Sys} system, {Proc} process metrics (retention: {Days}d)",
                    sub.UserId, sysDeleted, procDeleted, retentionDays);
        }

        if (totalSystemDeleted > 0 || totalProcessDeleted > 0)
            _logger.LogInformation("Cleaned up metrics: {System} system, {Process} process (per-user retention)",
                totalSystemDeleted, totalProcessDeleted);

        var staleSessions = await db.RemoteSessions
            .Where(s => s.Status == "active" && s.ExpiresAt < now)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.Status, "expired")
                .SetProperty(x => x.EndedAt, now),
            ct);

        if (staleSessions > 0)
            _logger.LogInformation("Closed {Count} stale remote sessions", staleSessions);

        var offlineThreshold = now.AddMinutes(-5);
        var staleAgents = await db.Agents
            .Where(a => a.IsOnline && a.LastSeenAt < offlineThreshold)
            .ExecuteUpdateAsync(a => a
                .SetProperty(x => x.IsOnline, false),
            ct);

        if (staleAgents > 0)
            _logger.LogInformation("Marked {Count} stale agents as offline", staleAgents);
    }
}
