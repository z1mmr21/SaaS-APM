using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("alert_rules")]
public class AlertRule
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [MaxLength(200)]
    [Column("name")]
    public string Name { get; set; } = string.Empty;

    [Column("description")]
    public string? Description { get; set; }

    [Column("agent_id_ref")]
    public int? AgentIdRef { get; set; } // null means applies to all agents

    [Required]
    [MaxLength(100)]
    [Column("metric_name")]
    public string MetricName { get; set; } = string.Empty;

    [Required]
    [MaxLength(20)]
    [Column("condition")]
    public string Condition { get; set; } = string.Empty; // GreaterThan, LessThan, Equals

    [Required]
    [Column("threshold")]
    public double Threshold { get; set; }

    [Required]
    [MaxLength(20)]
    [Column("severity")]
    public string Severity { get; set; } = "Warning";

    [Column("duration_seconds")]
    public int DurationSeconds { get; set; } = 60; // Alert if condition persists for X seconds

    [Column("is_enabled")]
    public bool IsEnabled { get; set; } = true;

    [Column("notification_channels", TypeName = "jsonb")]
    public string? NotificationChannels { get; set; } // JSON array: ["email", "telegram", "slack"]

    [Column("created_by")]
    public int CreatedBy { get; set; }

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("updated_at")]
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    // Navigation properties
    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }

    [ForeignKey("CreatedBy")]
    public virtual User? Creator { get; set; }
}
