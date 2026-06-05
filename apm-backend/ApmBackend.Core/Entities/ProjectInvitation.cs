namespace ApmBackend.Core.Entities;

public class ProjectInvitation
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public int UserId { get; set; }
    public string Role { get; set; } = "Viewer";
    public int InvitedByUserId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Project? Project { get; set; }
    public User? User { get; set; }
    public User? InvitedBy { get; set; }
}
