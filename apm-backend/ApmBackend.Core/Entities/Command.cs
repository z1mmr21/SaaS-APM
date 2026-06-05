using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("commands")]
public class Command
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

    [Column("session_id")]
    public int? SessionId { get; set; }

    [Required]
    [Column("user_id")]
    public int UserId { get; set; }

    [Required]
    [MaxLength(50)]
    [Column("command_type")]
    public string CommandType { get; set; } = string.Empty; 

    [Column("tier")]
    public int Tier { get; set; } = 1;

    [Column("payload", TypeName = "jsonb")]
    public string? Payload { get; set; } 

    [Required]
    [MaxLength(20)]
    [Column("status")]
    public string Status { get; set; } = "pending"; 

    [Column("output", TypeName = "text")]
    public string? Output { get; set; }

    [Column("exit_code")]
    public int? ExitCode { get; set; }

    [Column("error")]
    [MaxLength(1000)]
    public string? Error { get; set; }

    [Column("timeout_seconds")]
    public int TimeoutSeconds { get; set; } = 30;

    [Column("created_at")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("sent_at")]
    public DateTime? SentAt { get; set; }

    [Column("completed_at")]
    public DateTime? CompletedAt { get; set; }

    [ForeignKey("AgentIdRef")]
    public virtual Agent? Agent { get; set; }

    [ForeignKey("UserId")]
    public virtual User? User { get; set; }

    [ForeignKey("SessionId")]
    public virtual RemoteSession? Session { get; set; }
}
