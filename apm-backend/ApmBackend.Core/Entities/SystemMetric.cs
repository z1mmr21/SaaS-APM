using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("system_metrics")]
public class SystemMetric
{
    [Column("id")]
    public long Id { get; set; }

    [Required]
    [Column("agent_id")]
    public int AgentIdRef { get; set; }

    [Required]
    [MaxLength(100)]
    [Column("agent_string_id")]
    public string AgentStringId { get; set; } = string.Empty;

    [Required]
    [MaxLength(100)]
    [Column("metric_name")]
    public string MetricName { get; set; } = string.Empty;

    [Required]
    [MaxLength(50)]
    [Column("metric_type")]
    public string MetricType { get; set; } = string.Empty;

    [Column("value")]
    public double Value { get; set; }

    [Column("timestamp")]
    public DateTime Timestamp { get; set; }

    [Column("metadata", TypeName = "jsonb")]
    public string? Metadata { get; set; }

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    // Navigation property
    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }
}