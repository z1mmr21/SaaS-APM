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
    public DbSet<ConnectionCode> ConnectionCodes { get; set; }
    public DbSet<AgentToken> AgentTokens { get; set; }
    public DbSet<SecurityPolicy> SecurityPolicies { get; set; }
    public DbSet<RemoteSession> RemoteSessions { get; set; }
    public DbSet<Command> Commands { get; set; }
    public DbSet<Project> Projects { get; set; }
    public DbSet<ProjectMember> ProjectMembers { get; set; }
    public DbSet<ProjectSubscription> ProjectSubscriptions { get; set; }
    public DbSet<UserSubscription> UserSubscriptions { get; set; }
    public DbSet<ProjectInvitation> ProjectInvitations { get; set; }
    public DbSet<ProjectSettings> ProjectSettings { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // Users
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasIndex(e => e.Username).IsUnique();
            entity.HasIndex(e => e.Email).IsUnique();
            entity.HasIndex(e => e.IsActive);
        });

        // Projects
        modelBuilder.Entity<Project>(entity =>
        {
            entity.HasIndex(e => e.Slug).IsUnique();
            entity.HasIndex(e => e.CreatedByUserId);

            entity.HasOne(e => e.CreatedByUser)
                  .WithMany()
                  .HasForeignKey(e => e.CreatedByUserId)
                  .OnDelete(DeleteBehavior.Restrict);
        });

        // ProjectMembers
        modelBuilder.Entity<ProjectMember>(entity =>
        {
            entity.HasIndex(e => new { e.ProjectId, e.UserId }).IsUnique();
            entity.HasIndex(e => e.UserId);

            entity.HasOne(e => e.Project)
                  .WithMany(p => p.Members)
                  .HasForeignKey(e => e.ProjectId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.User)
                  .WithMany(u => u.ProjectMemberships)
                  .HasForeignKey(e => e.UserId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.InvitedByUser)
                  .WithMany()
                  .HasForeignKey(e => e.InvitedByUserId)
                  .OnDelete(DeleteBehavior.SetNull);
        });

        // ProjectInvitations
        modelBuilder.Entity<ProjectInvitation>(entity =>
        {
            entity.HasIndex(e => new { e.ProjectId, e.UserId }).IsUnique();

            entity.HasOne(e => e.Project)
                  .WithMany()
                  .HasForeignKey(e => e.ProjectId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.User)
                  .WithMany()
                  .HasForeignKey(e => e.UserId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.InvitedBy)
                  .WithMany()
                  .HasForeignKey(e => e.InvitedByUserId)
                  .OnDelete(DeleteBehavior.Restrict);
        });

        // UserSubscriptions
        modelBuilder.Entity<UserSubscription>(entity =>
        {
            entity.HasIndex(e => e.UserId).IsUnique();

            entity.HasOne(e => e.User)
                  .WithOne(u => u.Subscription)
                  .HasForeignKey<UserSubscription>(e => e.UserId)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // ProjectSubscriptions (legacy, kept for migration compatibility)
        modelBuilder.Entity<ProjectSubscription>(entity =>
        {
            entity.HasIndex(e => e.ProjectId).IsUnique();
        });

        // ProjectSettings
        modelBuilder.Entity<ProjectSettings>(entity =>
        {
            entity.HasIndex(e => e.ProjectId).IsUnique();

            entity.HasOne(e => e.Project)
                  .WithMany()
                  .HasForeignKey(e => e.ProjectId)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // Agents
        modelBuilder.Entity<Agent>(entity =>
        {
            entity.HasIndex(e => e.AgentId).IsUnique();
            entity.HasIndex(e => e.LastSeenAt);
            entity.HasIndex(e => e.IsOnline);
            entity.HasIndex(e => e.OwnerId);
            entity.HasIndex(e => e.ProjectId);

            entity.HasOne(e => e.Owner)
                  .WithMany(u => u.Agents)
                  .HasForeignKey(e => e.OwnerId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.Project)
                  .WithMany(p => p.Agents)
                  .HasForeignKey(e => e.ProjectId)
                  .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(e => e.AgentMode)
                  .WithOne(m => m.Agent)
                  .HasForeignKey<AgentMode>(m => m.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // ConnectionCodes
        modelBuilder.Entity<ConnectionCode>(entity =>
        {
            entity.HasIndex(e => e.Code);
            entity.HasIndex(e => e.CreatedByUserId);
            entity.HasIndex(e => new { e.IsUsed, e.ExpiresAt });

            entity.HasOne(e => e.CreatedByUser)
                  .WithMany(u => u.ConnectionCodes)
                  .HasForeignKey(e => e.CreatedByUserId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.Project)
                  .WithMany(p => p.ConnectionCodes)
                  .HasForeignKey(e => e.ProjectId)
                  .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(e => e.UsedByAgent)
                  .WithMany()
                  .HasForeignKey(e => e.UsedByAgentId)
                  .OnDelete(DeleteBehavior.SetNull);
        });

        // AgentTokens
        modelBuilder.Entity<AgentToken>(entity =>
        {
            entity.HasIndex(e => e.TokenHash).IsUnique();
            entity.HasIndex(e => e.AgentId);
            entity.HasIndex(e => e.IsRevoked);

            entity.HasOne(e => e.Agent)
                  .WithMany(a => a.Tokens)
                  .HasForeignKey(e => e.AgentId)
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

        // SecurityPolicies
        modelBuilder.Entity<SecurityPolicy>(entity =>
        {
            entity.HasIndex(e => e.AgentIdRef).IsUnique();

            entity.HasOne(e => e.Agent)
                  .WithOne(a => a.SecurityPolicy)
                  .HasForeignKey<SecurityPolicy>(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // RemoteSessions
        modelBuilder.Entity<RemoteSession>(entity =>
        {
            entity.HasIndex(e => new { e.AgentIdRef, e.Status });
            entity.HasIndex(e => e.UserId);
            entity.HasIndex(e => e.ExpiresAt);

            entity.HasOne(e => e.Agent)
                  .WithMany(a => a.RemoteSessions)
                  .HasForeignKey(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.User)
                  .WithMany(u => u.RemoteSessions)
                  .HasForeignKey(e => e.UserId)
                  .OnDelete(DeleteBehavior.Cascade);
        });

        // Commands
        modelBuilder.Entity<Command>(entity =>
        {
            entity.HasIndex(e => new { e.AgentIdRef, e.Status });
            entity.HasIndex(e => e.SessionId);
            entity.HasIndex(e => e.UserId);
            entity.HasIndex(e => e.CreatedAt);

            entity.HasOne(e => e.Agent)
                  .WithMany(a => a.Commands)
                  .HasForeignKey(e => e.AgentIdRef)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.User)
                  .WithMany(u => u.Commands)
                  .HasForeignKey(e => e.UserId)
                  .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.Session)
                  .WithMany(s => s.Commands)
                  .HasForeignKey(e => e.SessionId)
                  .OnDelete(DeleteBehavior.SetNull);
        });
    }
}
