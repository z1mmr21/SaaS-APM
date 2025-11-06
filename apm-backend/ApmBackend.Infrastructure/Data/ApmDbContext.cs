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
    }
}