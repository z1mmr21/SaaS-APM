using ApmBackend.Core.Entities;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.Infrastructure.Data;

public class ApmDbContext : DbContext
{
    public ApmDbContext(DbContextOptions<ApmDbContext> options) : base(options)
    {
    }

    public DbSet<Agent> Agents { get; set; }
    public DbSet<SystemMetric> SystemMetrics { get; set; }
    public DbSet<ProcessMetric> ProcessMetrics { get; set; }
    public DbSet<AgentMode> AgentModes { get; set; }
    public DbSet<User> Users { get; set; }
    public DbSet<RefreshToken> RefreshTokens { get; set; }
    public DbSet<AuditLog> AuditLogs { get; set; }
    public DbSet<Alert> Alerts { get; set; }
    public DbSet<AlertRule> AlertRules { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // Agents
        modelBuilder.Entity<Agent>(entity =>
        {
            entity.HasIndex(e => e.AgentId).IsUnique();
            entity.HasIndex(e => e.LastSeenAt);
            entity.HasIndex(e => e.IsOnline);

            entity.HasOne(e => e.AgentMode)
                  .WithOne(m => m.Agent)
                  .HasForeignKey<AgentMode>(m => m.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // SystemMetrics
        modelBuilder.Entity<SystemMetric>(entity =>
        {
            entity.HasKey(e => new { e.Id, e.Timestamp });
            entity.HasIndex(e => new { e.AgentIdRef, e.Timestamp });
            entity.HasIndex(e => e.MetricName);
            entity.HasIndex(e => e.Timestamp);

            entity.HasOne(e => e.Agent)
                  .WithMany(a => a.SystemMetrics)
                  .HasForeignKey(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // ProcessMetrics
        modelBuilder.Entity<ProcessMetric>(entity =>
        {
            entity.HasKey(e => new { e.Id, e.Timestamp });
            entity.HasIndex(e => new { e.AgentIdRef, e.Timestamp });
            entity.HasIndex(e => new { e.Pid, e.Timestamp });
            entity.HasIndex(e => e.ProcessName);
            entity.HasIndex(e => e.Timestamp);

            entity.HasOne(e => e.Agent)
                  .WithMany(a => a.ProcessMetrics)
                  .HasForeignKey(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // AgentModes
        modelBuilder.Entity<AgentMode>(entity =>
        {
            entity.HasIndex(e => e.AgentIdRef).IsUnique();
            entity.HasIndex(e => e.Mode);
        });

        // Users
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasIndex(e => e.Email).IsUnique();
            entity.HasIndex(e => e.Role);
            entity.HasIndex(e => e.IsActive);

            entity.HasMany(e => e.RefreshTokens)
                  .WithOne(t => t.User)
                  .HasForeignKey(t => t.UserId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasMany(e => e.AuditLogs)
                  .WithOne(a => a.User)
                  .HasForeignKey(a => a.UserId)
                  .OnDelete(DeleteBehavior.SetNull);
        });

        // RefreshTokens
        modelBuilder.Entity<RefreshToken>(entity =>
        {
            entity.HasIndex(e => e.Token);
            entity.HasIndex(e => e.ExpiresAt);
            entity.HasIndex(e => new { e.UserId, e.ExpiresAt });
        });

        // AuditLogs
        modelBuilder.Entity<AuditLog>(entity =>
        {
            entity.HasIndex(e => e.UserId);
            entity.HasIndex(e => e.Action);
            entity.HasIndex(e => e.CreatedAt);
            entity.HasIndex(e => new { e.EntityType, e.EntityId });
        });

        // Alerts
        modelBuilder.Entity<Alert>(entity =>
        {
            entity.HasIndex(e => e.AgentIdRef);
            entity.HasIndex(e => e.Severity);
            entity.HasIndex(e => e.IsAcknowledged);
            entity.HasIndex(e => e.CreatedAt);
            entity.HasIndex(e => new { e.AgentIdRef, e.CreatedAt });

            entity.HasOne(e => e.Agent)
                  .WithMany()
                  .HasForeignKey(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.AcknowledgedByUser)
                  .WithMany()
                  .HasForeignKey(e => e.AcknowledgedBy)
                  .OnDelete(DeleteBehavior.SetNull);
        });

        // AlertRules
        modelBuilder.Entity<AlertRule>(entity =>
        {
            entity.HasIndex(e => e.AgentIdRef);
            entity.HasIndex(e => e.MetricName);
            entity.HasIndex(e => e.IsEnabled);

            entity.HasOne(e => e.Agent)
                  .WithMany()
                  .HasForeignKey(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.Creator)
                  .WithMany()
                  .HasForeignKey(e => e.CreatedBy)
                  .OnDelete(DeleteBehavior.Restrict);
        });
    }
}