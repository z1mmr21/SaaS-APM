using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("remote_sessions")]
public class RemoteSession
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("agent_id")]
    public int AgentIdRef { get; set; }

    [Required]
    [Column("agent_string_id")]
    [MaxLength(100)]
    public string AgentStringId { get; set; } = string.Empty;

    [Required]
    [Column("user_id")]
    public int UserId { get; set; }

    [Required]
    [MaxLength(20)]
    [Column("status")]
    public string Status { get; set; } = "active"; 

    [Column("max_tier")]
    public int MaxTier { get; set; } = 1;

    [Column("duration_minutes")]
    public int DurationMinutes { get; set; } = 60;

    [Column("started_at")]
    public DateTime StartedAt { get; set; } = DateTime.UtcNow;

    [Column("expires_at")]
    public DateTime ExpiresAt { get; set; }

    [Column("ended_at")]
    public DateTime? EndedAt { get; set; }

    [Column("commands_executed")]
    public int CommandsExecuted { get; set; } = 0;

    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }

    [ForeignKey("UserId")]
    public virtual User? User { get; set; }

    public virtual ICollection<Command> Commands { get; set; } = new List<Command>();
}
