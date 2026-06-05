using ApmBackend.API.Hubs;
using ApmBackend.Application.DTOs;
using ApmBackend.Application.Services;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class ProjectsController : ControllerBase
{
    private readonly ProjectService _projectService;
    private readonly ApmDbContext _context;
    private readonly IHubContext<MonitoringHub, IMonitoringHubClient> _hubContext;

    public ProjectsController(ProjectService projectService, ApmDbContext context, IHubContext<MonitoringHub, IMonitoringHubClient> hubContext)
    {
        _projectService = projectService;
        _context = context;
        _hubContext = hubContext;
    }

    private int GetUserId() => int.Parse(User.FindFirst("userId")!.Value);

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateProjectDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Name) || dto.Name.Length < 2)
            return BadRequest(new { error = "Project name must be at least 2 characters" });

        var project = await _projectService.CreateProjectAsync(GetUserId(), dto);
        return Ok(project);
    }

    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        var projects = await _projectService.GetUserProjectsAsync(GetUserId());
        return Ok(projects);
    }

    [HttpGet("{projectId:int}")]
    public async Task<IActionResult> Get(int projectId)
    {
        var project = await _projectService.GetProjectAsync(projectId, GetUserId());
        if (project == null) return NotFound(new { error = "Project not found or access denied" });
        return Ok(project);
    }

    [HttpPut("{projectId:int}")]
    public async Task<IActionResult> Update(int projectId, [FromBody] UpdateProjectDto dto)
    {
        var project = await _projectService.UpdateProjectAsync(projectId, GetUserId(), dto);
        if (project == null) return Forbid();
        return Ok(project);
    }

    [HttpDelete("{projectId:int}")]
    public async Task<IActionResult> Delete(int projectId)
    {
        var userId = GetUserId();

        var memberUserIds = await _context.ProjectMembers
            .Where(m => m.ProjectId == projectId)
            .Select(m => m.UserId)
            .ToListAsync();

        var projectAgents = await _context.Agents
            .Where(a => a.ProjectId == projectId)
            .ToListAsync();

        foreach (var agent in projectAgents)
        {
            agent.ProjectId = null;
            agent.UpdatedAt = DateTime.UtcNow;
        }
        await _context.SaveChangesAsync();

        var success = await _projectService.DeleteProjectAsync(projectId, userId);
        if (!success) return Forbid();

        foreach (var memberId in memberUserIds)
        {
            await _hubContext.Clients.Group($"user_{memberId}").ProjectListChanged();
            await _hubContext.Clients.Group($"user_{memberId}").AgentListChanged();
        }

        foreach (var agent in projectAgents)
        {
            if (!memberUserIds.Contains(agent.OwnerId))
                await _hubContext.Clients.Group($"user_{agent.OwnerId}").AgentListChanged();
        }

        return Ok(new { message = "Project deleted" });
    }


    [HttpGet("{projectId:int}/members")]
    public async Task<IActionResult> GetMembers(int projectId)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null) return NotFound(new { error = "Project not found or access denied" });

        var members = await _projectService.GetMembersAsync(projectId);
        return Ok(members);
    }

    [HttpPost("{projectId:int}/members")]
    public async Task<IActionResult> AddMember(int projectId, [FromBody] AddMemberDto dto)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null || membership.RoleEnum < Core.Entities.ProjectRole.Admin)
            return Forbid();

        var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == dto.Email);
        if (user == null) return BadRequest(new { error = "User not found" });

        var existing = await _context.ProjectMembers
            .AnyAsync(m => m.ProjectId == projectId && m.UserId == user.Id);
        if (existing) return BadRequest(new { error = "User is already a member" });

        var pendingInvite = await _context.ProjectInvitations
            .AnyAsync(i => i.ProjectId == projectId && i.UserId == user.Id);
        if (pendingInvite) return BadRequest(new { error = "Invitation already sent" });

        var invitation = new Core.Entities.ProjectInvitation
        {
            ProjectId = projectId,
            UserId = user.Id,
            Role = dto.Role,
            InvitedByUserId = GetUserId(),
            CreatedAt = DateTime.UtcNow,
        };
        _context.ProjectInvitations.Add(invitation);
        await _context.SaveChangesAsync();

        var project = await _context.Projects.FindAsync(projectId);
        var inviter = await _context.Users.FindAsync(GetUserId());

        await _hubContext.Clients.Group($"user_{user.Id}").ProjectInvitation(
            project?.Name ?? "Unknown",
            inviter?.Username ?? "Unknown",
            dto.Role
        );

        return Ok(new { message = "Invitation sent", userId = user.Id, email = user.Email, role = dto.Role });
    }


    [HttpGet("invitations")]
    public async Task<IActionResult> GetMyInvitations()
    {
        var userId = GetUserId();
        var invitations = await _context.ProjectInvitations
            .Where(i => i.UserId == userId)
            .Include(i => i.Project)
            .Include(i => i.InvitedBy)
            .OrderByDescending(i => i.CreatedAt)
            .Select(i => new
            {
                i.Id,
                i.ProjectId,
                projectName = i.Project!.Name,
                invitedBy = i.InvitedBy!.Username,
                i.Role,
                i.CreatedAt,
            })
            .ToListAsync();

        return Ok(invitations);
    }

    [HttpPost("invitations/{invitationId:int}/accept")]
    public async Task<IActionResult> AcceptInvitation(int invitationId)
    {
        var userId = GetUserId();
        var invitation = await _context.ProjectInvitations
            .FirstOrDefaultAsync(i => i.Id == invitationId && i.UserId == userId);
        if (invitation == null) return NotFound(new { error = "Invitation not found" });

        if (!Enum.TryParse<Core.Entities.ProjectRole>(invitation.Role, out var role))
            role = Core.Entities.ProjectRole.Viewer;

        var member = new Core.Entities.ProjectMember
        {
            ProjectId = invitation.ProjectId,
            UserId = userId,
            Role = invitation.Role,
            RoleEnum = role,
            JoinedAt = DateTime.UtcNow,
        };
        _context.ProjectMembers.Add(member);
        _context.ProjectInvitations.Remove(invitation);
        await _context.SaveChangesAsync();

        await _hubContext.Clients.Group($"user_{userId}").ProjectListChanged();
        await _hubContext.Clients.Group($"user_{userId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{invitation.ProjectId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{invitation.ProjectId}").ProjectMembersChanged(invitation.ProjectId);

        return Ok(new { message = "Invitation accepted", projectId = invitation.ProjectId });
    }

    [HttpPost("invitations/{invitationId:int}/decline")]
    public async Task<IActionResult> DeclineInvitation(int invitationId)
    {
        var userId = GetUserId();
        var invitation = await _context.ProjectInvitations
            .FirstOrDefaultAsync(i => i.Id == invitationId && i.UserId == userId);
        if (invitation == null) return NotFound(new { error = "Invitation not found" });

        _context.ProjectInvitations.Remove(invitation);
        await _context.SaveChangesAsync();

        return Ok(new { message = "Invitation declined" });
    }

    [HttpPut("{projectId:int}/members/{userId:int}")]
    public async Task<IActionResult> UpdateMemberRole(int projectId, int userId, [FromBody] UpdateMemberRoleDto dto)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null || membership.RoleEnum < Core.Entities.ProjectRole.Admin)
            return Forbid();

        var target = await _projectService.GetMembershipAsync(projectId, userId);
        if (target != null && membership.RoleEnum <= target.RoleEnum && membership.RoleEnum != Core.Entities.ProjectRole.Owner)
            return Forbid();

        if (membership.RoleEnum < Core.Entities.ProjectRole.Owner &&
            Enum.TryParse<Core.Entities.ProjectRole>(dto.Role, out var newRole) &&
            newRole >= Core.Entities.ProjectRole.Admin)
            return Forbid();

        var success = await _projectService.UpdateMemberRoleAsync(projectId, userId, GetUserId(), dto.Role);
        if (!success) return BadRequest(new { error = "Cannot change this member's role" });

        var project = await _context.Projects.FindAsync(projectId);
        await _hubContext.Clients.Group($"user_{userId}").MemberRoleChanged(
            project?.Name ?? "Unknown", dto.Role);
        await _hubContext.Clients.Group($"user_{userId}").ProjectListChanged();

        await _hubContext.Clients.Group($"project_{projectId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{projectId}").ProjectMembersChanged(projectId);

        return Ok(new { message = "Role updated" });
    }

    [HttpDelete("{projectId:int}/members/{userId:int}")]
    public async Task<IActionResult> RemoveMember(int projectId, int userId)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null || membership.RoleEnum < Core.Entities.ProjectRole.Admin)
            return Forbid();

        var project = await _context.Projects.FindAsync(projectId);
        var projectName = project?.Name ?? "Unknown";

        var targetAgentsInProject = await _context.Agents
            .Where(a => a.ProjectId == projectId && a.OwnerId == userId)
            .ToListAsync();
        foreach (var agent in targetAgentsInProject)
        {
            agent.ProjectId = null;
        }
        if (targetAgentsInProject.Count > 0)
        {
            await _context.SaveChangesAsync();
        }

        var success = await _projectService.RemoveMemberAsync(projectId, userId, GetUserId());
        if (!success) return BadRequest(new { error = "Cannot remove this member" });

        await _hubContext.Clients.Group($"user_{userId}").RemovedFromProject(projectName);
        await _hubContext.Clients.Group($"user_{userId}").ProjectListChanged();
        await _hubContext.Clients.Group($"user_{userId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{projectId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{projectId}").ProjectMembersChanged(projectId);

        return Ok(new { message = "Member removed" });
    }

    [HttpDelete("{projectId:int}/members/me")]
    public async Task<IActionResult> LeaveProject(int projectId)
    {
        var userId = GetUserId();
        var membership = await _projectService.GetMembershipAsync(projectId, userId);
        if (membership == null) return NotFound(new { error = "Not a member of this project" });
        if (membership.RoleEnum == Core.Entities.ProjectRole.Owner)
            return BadRequest(new { error = "Owner cannot leave the project. Transfer ownership or delete the project." });

        var userAgentsInProject = await _context.Agents
            .Where(a => a.ProjectId == projectId && a.OwnerId == userId)
            .ToListAsync();
        foreach (var agent in userAgentsInProject)
        {
            agent.ProjectId = null;
        }

        var memberEntity = await _context.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId);
        if (memberEntity != null)
        {
            _context.ProjectMembers.Remove(memberEntity);
        }

        if (userAgentsInProject.Count > 0 || memberEntity != null)
        {
            await _context.SaveChangesAsync();
        }

        await _hubContext.Clients.Group($"user_{userId}").ProjectListChanged();
        await _hubContext.Clients.Group($"user_{userId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{projectId}").AgentListChanged();
        await _hubContext.Clients.Group($"project_{projectId}").ProjectMembersChanged(projectId);

        return Ok(new { message = "Left project" });
    }


    [HttpGet("{projectId:int}/settings")]
    public async Task<IActionResult> GetSettings(int projectId)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null) return NotFound(new { error = "Project not found or access denied" });

        var settings = await _context.ProjectSettings
            .FirstOrDefaultAsync(s => s.ProjectId == projectId);

        if (settings == null)
        {
            settings = new Core.Entities.ProjectSettings { ProjectId = projectId };
            _context.ProjectSettings.Add(settings);
            await _context.SaveChangesAsync();
        }

        return Ok(new ProjectSettingsDto(
            settings.MinRoleForShell,
            settings.MinRoleForServiceControl,
            settings.MinRoleForFileDelete,
            settings.MinRoleForKillProcess,
            settings.MinRoleForRemoteDesktopInput,
            settings.MinRoleForAgentConfig
        ));
    }

    [HttpPut("{projectId:int}/settings")]
    public async Task<IActionResult> UpdateSettings(int projectId, [FromBody] UpdateProjectSettingsDto dto)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null || membership.RoleEnum < Core.Entities.ProjectRole.Owner)
            return Forbid();

        var settings = await _context.ProjectSettings
            .FirstOrDefaultAsync(s => s.ProjectId == projectId);

        if (settings == null)
        {
            settings = new Core.Entities.ProjectSettings { ProjectId = projectId };
            _context.ProjectSettings.Add(settings);
        }

        var validRoles = new HashSet<string> { "Viewer", "Operator", "Admin", "Owner" };

        if (dto.MinRoleForShell != null && validRoles.Contains(dto.MinRoleForShell))
            settings.MinRoleForShell = dto.MinRoleForShell;
        if (dto.MinRoleForServiceControl != null && validRoles.Contains(dto.MinRoleForServiceControl))
            settings.MinRoleForServiceControl = dto.MinRoleForServiceControl;
        if (dto.MinRoleForFileDelete != null && validRoles.Contains(dto.MinRoleForFileDelete))
            settings.MinRoleForFileDelete = dto.MinRoleForFileDelete;
        if (dto.MinRoleForKillProcess != null && validRoles.Contains(dto.MinRoleForKillProcess))
            settings.MinRoleForKillProcess = dto.MinRoleForKillProcess;
        if (dto.MinRoleForRemoteDesktopInput != null && validRoles.Contains(dto.MinRoleForRemoteDesktopInput))
            settings.MinRoleForRemoteDesktopInput = dto.MinRoleForRemoteDesktopInput;
        if (dto.MinRoleForAgentConfig != null && validRoles.Contains(dto.MinRoleForAgentConfig))
            settings.MinRoleForAgentConfig = dto.MinRoleForAgentConfig;

        await _context.SaveChangesAsync();

        await _hubContext.Clients.Group($"project_{projectId}").ProjectSettingsChanged(projectId);

        return Ok(new ProjectSettingsDto(
            settings.MinRoleForShell,
            settings.MinRoleForServiceControl,
            settings.MinRoleForFileDelete,
            settings.MinRoleForKillProcess,
            settings.MinRoleForRemoteDesktopInput,
            settings.MinRoleForAgentConfig
        ));
    }


    [HttpGet("{projectId:int}/subscription")]
    public async Task<IActionResult> GetSubscription(int projectId)
    {
        var membership = await _projectService.GetMembershipAsync(projectId, GetUserId());
        if (membership == null) return NotFound();

        var sub = await _projectService.GetSubscriptionAsync(projectId);
        if (sub == null) return NotFound();
        return Ok(sub);
    }

    [HttpPut("{projectId:int}/subscription")]
    public async Task<IActionResult> ChangePlan(int projectId, [FromBody] ChangePlanDto dto)
    {
        var sub = await _projectService.ChangePlanAsync(projectId, GetUserId(), dto.Plan);
        if (sub == null) return Forbid();

        try
        {
            await _hubContext.Clients.Group($"project_{projectId}").ProjectSubscriptionChanged(projectId, dto.Plan);
            await _hubContext.Clients.Group($"project_{projectId}").ProjectListChanged();
        }
        catch { /* non-fatal */ }

        return Ok(sub);
    }
}
