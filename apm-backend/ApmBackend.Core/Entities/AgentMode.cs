using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("agent_modes")]
public class AgentMode
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("agent_id")]
    public int AgentIdRef { get; set; }

    [Required]
    [MaxLength(20)]
    [Column("mode")]
    public string Mode { get; set; } = "passive"; // "active" или "passive"

    [Column("interval_seconds")]
    public int IntervalSeconds { get; set; } = 60;

    [Column("top_process_count")]
    public int TopProcessCount { get; set; } = 20;

    [Column("activated_at")]
    public DateTime? ActivatedAt { get; set; }

    [Column("activated_by")]
    [MaxLength(100)]
    public string? ActivatedBy { get; set; }

    [Column("updated_at")]
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    // Navigation property
    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }
}