using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("agent_tokens")]
public class AgentToken
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("agent_id")]
    public int AgentId { get; set; }

    [Required]
    [MaxLength(128)]
    [Column("token_hash")]
    public string TokenHash { get; set; } = string.Empty;

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("last_used_at")]
    public DateTime? LastUsedAt { get; set; }

    [Column("is_revoked")]
    public bool IsRevoked { get; set; } = false;

    [Column("revoked_at")]
    public DateTime? RevokedAt { get; set; }

    [ForeignKey("AgentId")]
    public virtual Agent? Agent { get; set; }
}
