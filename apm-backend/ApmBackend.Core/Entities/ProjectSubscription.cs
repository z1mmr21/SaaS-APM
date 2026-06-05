using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("project_subscriptions")]
public class ProjectSubscription
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("project_id")]
    public int ProjectId { get; set; }

    [Required]
    [MaxLength(20)]
    [Column("plan")]
    public string Plan { get; set; } = nameof(SubscriptionPlan.Free);

    [Column("max_agents")]
    public int MaxAgents { get; set; } = 1;

    [Column("retention_days")]
    public int RetentionDays { get; set; } = 7;

    [Column("started_at")]
    public DateTime StartedAt { get; set; } = DateTime.UtcNow;

    [Column("expires_at")]
    public DateTime? ExpiresAt { get; set; }

    [Column("updated_at")]
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    [ForeignKey("ProjectId")]
    public virtual Project? Project { get; set; }

    [NotMapped]
    public SubscriptionPlan PlanEnum
    {
        get => Enum.TryParse<SubscriptionPlan>(Plan, out var p) ? p : SubscriptionPlan.Free;
        set => Plan = value.ToString();
    }
}
