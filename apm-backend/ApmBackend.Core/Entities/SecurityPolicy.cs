using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("security_policies")]
public class SecurityPolicy
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("agent_id")]
    public int AgentIdRef { get; set; }

    [Column("max_tier")]
    public int MaxTier { get; set; } = 1; 

    [Column("shell_enabled")]
    public bool ShellEnabled { get; set; } = false;

    [Column("file_write_enabled")]
    public bool FileWriteEnabled { get; set; } = false;

    [Column("file_delete_enabled")]
    public bool FileDeleteEnabled { get; set; } = false;

    [Column("max_session_minutes")]
    public int MaxSessionMinutes { get; set; } = 60;

    [Column("rate_limit_per_minute")]
    public int RateLimitPerMinute { get; set; } = 10;

    [Column("collection_interval_seconds")]
    public int CollectionIntervalSeconds { get; set; } = 5;

    [Column("updated_at")]
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    [Column("updated_by")]
    [MaxLength(100)]
    public string? UpdatedBy { get; set; }

    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }
}
