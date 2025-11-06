using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("process_metrics")]
public class ProcessMetric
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

    [Column("pid")]
    public int Pid { get; set; }

    [Required]
    [MaxLength(200)]
    [Column("process_name")]
    public string ProcessName { get; set; } = string.Empty;

    [MaxLength(200)]
    [Column("username")]
    public string? Username { get; set; }

    [Required]
    [MaxLength(100)]
    [Column("metric_name")]
    public string MetricName { get; set; } = string.Empty;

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