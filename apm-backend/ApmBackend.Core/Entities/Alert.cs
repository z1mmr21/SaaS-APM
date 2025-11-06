using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("alerts")]
public class Alert
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Column("agent_id_ref")]
    public int? AgentIdRef { get; set; }

    [Required]
    [MaxLength(50)]
    [Column("alert_type")]
    public string AlertType { get; set; } = string.Empty; // CPU, Memory, Disk, Network, Process

    [Required]
    [MaxLength(20)]
    [Column("severity")]
    public string Severity { get; set; } = string.Empty; // Info, Warning, Error, Critical

    [MaxLength(100)]
    [Column("metric_name")]
    public string? MetricName { get; set; }

    [Column("threshold_value")]
    public double? ThresholdValue { get; set; }

    [Column("actual_value")]
    public double? ActualValue { get; set; }

    [Column("message")]
    public string? Message { get; set; }

    [Column("is_acknowledged")]
    public bool IsAcknowledged { get; set; } = false;

    [Column("acknowledged_at")]
    public DateTime? AcknowledgedAt { get; set; }

    [Column("acknowledged_by")]
    public int? AcknowledgedBy { get; set; }

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("resolved_at")]
    public DateTime? ResolvedAt { get; set; }

    [Column("metadata", TypeName = "jsonb")]
    public string? Metadata { get; set; }

    // Navigation properties
    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }

    [ForeignKey("AcknowledgedBy")]
    public virtual User? AcknowledgedByUser { get; set; }
}
