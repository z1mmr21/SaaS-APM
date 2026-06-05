using ApmBackend.Core.Entities;

namespace ApmBackend.Core.Constants;

public static class PlanLimits
{
    public record PlanDefinition(
        int MaxAgents,
        int RetentionDays,
        bool ProcessKill,
        bool ServiceManagement,
        bool EventLog,
        bool ScheduledTasks,
        bool FileManagerRead,
        bool FileManagerWrite,
        bool RemoteShell,
        bool RemoteDesktop,
        bool WebhookAlerts,
        bool EmailAlerts,
        bool TelegramAlerts,
        bool DiscordAlerts,
        bool BatchOps,
        bool AuditLog
    );

    private static readonly Dictionary<SubscriptionPlan, PlanDefinition> Plans = new()
    {
        [SubscriptionPlan.Free] = new PlanDefinition(
            MaxAgents: 1,
            RetentionDays: 7,
            ProcessKill: false,
            ServiceManagement: false,
            EventLog: false,
            ScheduledTasks: false,
            FileManagerRead: false,
            FileManagerWrite: false,
            RemoteShell: false,
            RemoteDesktop: false,
            WebhookAlerts: false,
            EmailAlerts: false,
            TelegramAlerts: false,
            DiscordAlerts: false,
            BatchOps: false,
            AuditLog: false
        ),
        [SubscriptionPlan.Pro] = new PlanDefinition(
            MaxAgents: 10,
            RetentionDays: 30,
            ProcessKill: true,
            ServiceManagement: true,
            EventLog: true,
            ScheduledTasks: true,
            FileManagerRead: true,
            FileManagerWrite: false,
            RemoteShell: true,
            RemoteDesktop: false,
            WebhookAlerts: true,
            EmailAlerts: false,
            TelegramAlerts: false,
            DiscordAlerts: false,
            BatchOps: false,
            AuditLog: false
        ),
        [SubscriptionPlan.Business] = new PlanDefinition(
            MaxAgents: 50,
            RetentionDays: 90,
            ProcessKill: true,
            ServiceManagement: true,
            EventLog: true,
            ScheduledTasks: true,
            FileManagerRead: true,
            FileManagerWrite: true,
            RemoteShell: true,
            RemoteDesktop: true,
            WebhookAlerts: true,
            EmailAlerts: true,
            TelegramAlerts: true,
            DiscordAlerts: true,
            BatchOps: true,
            AuditLog: true
        ),
    };

    public static PlanDefinition GetLimits(SubscriptionPlan plan) =>
        Plans.TryGetValue(plan, out var def) ? def : Plans[SubscriptionPlan.Free];

    public static bool HasFeature(SubscriptionPlan plan, string feature) =>
        feature switch
        {
            "ProcessKill" => GetLimits(plan).ProcessKill,
            "ServiceManagement" => GetLimits(plan).ServiceManagement,
            "EventLog" => GetLimits(plan).EventLog,
            "ScheduledTasks" => GetLimits(plan).ScheduledTasks,
            "FileManagerRead" => GetLimits(plan).FileManagerRead,
            "FileManagerWrite" => GetLimits(plan).FileManagerWrite,
            "RemoteShell" => GetLimits(plan).RemoteShell,
            "RemoteDesktop" => GetLimits(plan).RemoteDesktop,
            "WebhookAlerts" => GetLimits(plan).WebhookAlerts,
            "EmailAlerts" => GetLimits(plan).EmailAlerts,
            "TelegramAlerts" => GetLimits(plan).TelegramAlerts,
            "DiscordAlerts" => GetLimits(plan).DiscordAlerts,
            "BatchOps" => GetLimits(plan).BatchOps,
            "AuditLog" => GetLimits(plan).AuditLog,
            _ => false
        };

    public static string[] GetRequiredPlan(string feature) =>
        feature switch
        {
            "ProcessKill" or "ServiceManagement" or "EventLog" or "ScheduledTasks"
                or "FileManagerRead" or "RemoteShell" or "WebhookAlerts"
                => ["Pro", "Business"],
            "FileManagerWrite" or "RemoteDesktop" or "EmailAlerts" or "TelegramAlerts"
                or "DiscordAlerts" or "BatchOps" or "AuditLog"
                => ["Business"],
            _ => ["Business"]
        };
}
