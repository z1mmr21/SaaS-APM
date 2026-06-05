using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("project_members")]
public class ProjectMember
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("project_id")]
    public int ProjectId { get; set; }

    [Required]
    [Column("user_id")]
    public int UserId { get; set; }

    [Required]
    [MaxLength(20)]
    [Column("role")]
    public string Role { get; set; } = nameof(ProjectRole.Viewer);

    [Column("joined_at")]
    public DateTime JoinedAt { get; set; } = DateTime.UtcNow;

    [Column("invited_by_user_id")]
    public int? InvitedByUserId { get; set; }

    [ForeignKey("ProjectId")]
    public virtual Project? Project { get; set; }

    [ForeignKey("UserId")]
    public virtual User? User { get; set; }

    [ForeignKey("InvitedByUserId")]
    public virtual User? InvitedByUser { get; set; }

    [NotMapped]
    public ProjectRole RoleEnum
    {
        get => Enum.TryParse<ProjectRole>(Role, out var r) ? r : ProjectRole.Viewer;
        set => Role = value.ToString();
    }
}
