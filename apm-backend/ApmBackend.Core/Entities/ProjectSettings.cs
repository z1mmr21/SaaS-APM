using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace ApmBackend.Core.Entities;

[Table("project_settings")]
public class ProjectSettings
{
    [Key]
    [Column("id")]
    public int Id { get; set; }

    [Required]
    [Column("project_id")]
    public int ProjectId { get; set; }

    [MaxLength(20)]
    [Column("min_role_for_shell")]
    public string MinRoleForShell { get; set; } = "Operator";

    [MaxLength(20)]
    [Column("min_role_for_service_control")]
    public string MinRoleForServiceControl { get; set; } = "Operator";

    [MaxLength(20)]
    [Column("min_role_for_file_delete")]
    public string MinRoleForFileDelete { get; set; } = "Admin";

    [MaxLength(20)]
    [Column("min_role_for_kill_process")]
    public string MinRoleForKillProcess { get; set; } = "Operator";

    [MaxLength(20)]
    [Column("min_role_for_remote_desktop_input")]
    public string MinRoleForRemoteDesktopInput { get; set; } = "Operator";

    [MaxLength(20)]
    [Column("min_role_for_agent_config")]
    public string MinRoleForAgentConfig { get; set; } = "Admin";

    [ForeignKey("ProjectId")]
    public virtual Project? Project { get; set; }
}
