using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("agents")]
public class Agent
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [MaxLength(100)]
    [Column("agent_id")]
    public string AgentId { get; set; } = string.Empty;

    [Required]
    [MaxLength(200)]
    [Column("name")]
    public string Name { get; set; } = string.Empty;

    [MaxLength(100)]
    [Column("hostname")]
    public string? Hostname { get; set; }

    [MaxLength(50)]
    [Column("os_version")]
    public string? OsVersion { get; set; }

    [MaxLength(20)]
    [Column("architecture")]
    public string? Architecture { get; set; }

    [Column("cpu_cores")]
    public int? CpuCores { get; set; }

    [Column("total_memory_mb")]
    public long? TotalMemoryMb { get; set; }

    [MaxLength(50)]
    [Column("ip_address")]
    public string? IpAddress { get; set; }

    [Column("first_seen_at")]
    public DateTime FirstSeenAt { get; set; } = DateTime.UtcNow;

    [Column("last_seen_at")]
    public DateTime LastSeenAt { get; set; } = DateTime.UtcNow;

    [Column("is_online")]
    public bool IsOnline { get; set; } = true;

    [Column("is_registered")]
    public bool IsRegistered { get; set; } = false;

    [Column("registered_at")]
    public DateTime? RegisteredAt { get; set; }

    [Required]
    [Column("owner_id")]
    public int OwnerId { get; set; }

    [Column("project_id")]
    public int? ProjectId { get; set; }

    [Column("connection_code_id")]
    public int? ConnectionCodeId { get; set; }

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("updated_at")]
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    [NotMapped]
    public string? OwnerUsername { get; set; }

    [ForeignKey("OwnerId")]
    [System.Text.Json.Serialization.JsonIgnore]
    public virtual User? Owner { get; set; }

    [ForeignKey("ProjectId")]
    public virtual Project? Project { get; set; }

    public virtual AgentMode? AgentMode { get; set; }
    public virtual ICollection<AgentToken> Tokens { get; set; } = new List<AgentToken>();
    public virtual ICollection<SystemMetric> SystemMetrics { get; set; } = new List<SystemMetric>();
    public virtual ICollection<ProcessMetric> ProcessMetrics { get; set; } = new List<ProcessMetric>();
    public virtual SecurityPolicy? SecurityPolicy { get; set; }
    public virtual ICollection<RemoteSession> RemoteSessions { get; set; } = new List<RemoteSession>();
    public virtual ICollection<Command> Commands { get; set; } = new List<Command>();
}