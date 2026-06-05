using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("connection_codes")]
public class ConnectionCode
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [MaxLength(6)]
    [Column("code")]
    public string Code { get; set; } = string.Empty;

    [Required]
    [MaxLength(200)]
    [Column("agent_name")]
    public string AgentName { get; set; } = string.Empty;

    [Required]
    [Column("created_by_user_id")]
    public int CreatedByUserId { get; set; }

    [Column("project_id")]
    public int? ProjectId { get; set; }

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("expires_at")]
    public DateTime ExpiresAt { get; set; }

    [Column("used_at")]
    public DateTime? UsedAt { get; set; }

    [Column("used_by_agent_id")]
    public int? UsedByAgentId { get; set; }

    [Column("is_used")]
    public bool IsUsed { get; set; } = false;

    [ForeignKey("CreatedByUserId")]
    public virtual User? CreatedByUser { get; set; }

    [ForeignKey("UsedByAgentId")]
    public virtual Agent? UsedByAgent { get; set; }

    [ForeignKey("ProjectId")]
    public virtual Project? Project { get; set; }
}
