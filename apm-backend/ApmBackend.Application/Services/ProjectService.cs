using System.Text.RegularExpressions;
using ApmBackend.Application.DTOs;
using ApmBackend.Core.Constants;
using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.Application.Services;

public class ProjectService
{
    private readonly ApmDbContext _db;

    public ProjectService(ApmDbContext db)
    {
        _db = db;
    }

    public async Task<ProjectDto> CreateProjectAsync(int userId, CreateProjectDto dto)
    {
        var slug = GenerateSlug(dto.Name);

        var baseSlug = slug;
        var counter = 1;
        while (await _db.Projects.AnyAsync(p => p.Slug == slug))
        {
            slug = $"{baseSlug}-{counter++}";
        }

        var project = new Project
        {
            Name = dto.Name,
            Slug = slug,
            Description = dto.Description,
            CreatedByUserId = userId,
        };

        _db.Projects.Add(project);
        await _db.SaveChangesAsync();

        var member = new ProjectMember
        {
            ProjectId = project.Id,
            UserId = userId,
            Role = nameof(ProjectRole.Owner),
        };
        _db.ProjectMembers.Add(member);

        var settings = new ProjectSettings { ProjectId = project.Id };
        _db.ProjectSettings.Add(settings);

        await _db.SaveChangesAsync();

        var userSub = await _db.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == userId);

        return ToProjectDto(project, member, userSub, 1, 0);
    }

    public async Task<List<ProjectSummaryDto>> GetUserProjectsAsync(int userId)
    {
        return await _db.ProjectMembers
            .Where(m => m.UserId == userId)
            .Include(m => m.Project)
            .Select(m => new ProjectSummaryDto(
                m.Project!.Id,
                m.Project.Name,
                m.Project.Slug,
                m.Role,
                m.Project.Description,
                _db.ProjectMembers.Count(pm => pm.ProjectId == m.ProjectId),
                _db.Agents.Count(a => a.ProjectId == m.ProjectId)
            ))
            .ToListAsync();
    }

    public async Task<ProjectDto?> GetProjectAsync(int projectId, int userId)
    {
        var member = await _db.ProjectMembers
            .Include(m => m.Project)
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId);

        if (member?.Project == null) return null;

        var creatorSub = await _db.UserSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == member.Project.CreatedByUserId);

        var memberCount = await _db.ProjectMembers.CountAsync(m => m.ProjectId == projectId);
        var agentCount = await _db.Agents.CountAsync(a => a.ProjectId == projectId);

        return ToProjectDto(member.Project, member, creatorSub, memberCount, agentCount);
    }

    public async Task<ProjectDto?> UpdateProjectAsync(int projectId, int userId, UpdateProjectDto dto)
    {
        var member = await _db.ProjectMembers
            .Include(m => m.Project)
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId);

        if (member == null || member.RoleEnum < ProjectRole.Admin) return null;

        var project = member.Project!;
        project.Name = dto.Name;
        if (dto.Description != null) project.Description = dto.Description;
        project.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();
        return await GetProjectAsync(projectId, userId);
    }

    public async Task<bool> DeleteProjectAsync(int projectId, int userId)
    {
        var member = await _db.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId);

        if (member == null || member.RoleEnum != ProjectRole.Owner) return false;

        var project = await _db.Projects.FindAsync(projectId);
        if (project == null) return false;

        _db.Projects.Remove(project);
        await _db.SaveChangesAsync();
        return true;
    }


    public async Task<List<ProjectMemberDto>> GetMembersAsync(int projectId)
    {
        return await _db.ProjectMembers
            .Where(m => m.ProjectId == projectId)
            .Include(m => m.User)
            .Include(m => m.InvitedByUser)
            .Select(m => new ProjectMemberDto(
                m.UserId,
                m.User!.Username,
                m.User.Email,
                m.Role,
                m.JoinedAt,
                m.InvitedByUser != null ? m.InvitedByUser.Username : null
            ))
            .ToListAsync();
    }

    public async Task<ProjectMemberDto?> AddMemberAsync(int projectId, int inviterId, AddMemberDto dto)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == dto.Email && u.IsActive);
        if (user == null) return null;

        if (await _db.ProjectMembers.AnyAsync(m => m.ProjectId == projectId && m.UserId == user.Id))
            return null;

        if (!Enum.TryParse<ProjectRole>(dto.Role, out var role) || role == ProjectRole.Owner)
            return null;

        var member = new ProjectMember
        {
            ProjectId = projectId,
            UserId = user.Id,
            Role = dto.Role,
            InvitedByUserId = inviterId,
        };

        _db.ProjectMembers.Add(member);
        await _db.SaveChangesAsync();

        return new ProjectMemberDto(user.Id, user.Username, user.Email, dto.Role, member.JoinedAt);
    }

    public async Task<bool> UpdateMemberRoleAsync(int projectId, int targetUserId, int actorUserId, string newRole)
    {
        if (!Enum.TryParse<ProjectRole>(newRole, out var role)) return false;

        var member = await _db.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == targetUserId);
        if (member == null) return false;

        if (member.RoleEnum == ProjectRole.Owner) return false;
        if (role == ProjectRole.Owner) return false;

        member.Role = newRole;
        await _db.SaveChangesAsync();
        return true;
    }

    public async Task<bool> RemoveMemberAsync(int projectId, int targetUserId, int actorUserId)
    {
        var member = await _db.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == targetUserId);
        if (member == null) return false;

        if (member.RoleEnum == ProjectRole.Owner) return false;

        _db.ProjectMembers.Remove(member);
        await _db.SaveChangesAsync();
        return true;
    }

    public async Task<SubscriptionDto?> GetSubscriptionAsync(int projectId)
    {
        var project = await _db.Projects.FindAsync(projectId);
        if (project == null) return null;

        var sub = await _db.UserSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == project.CreatedByUserId);
        if (sub == null) return null;

        var agentCount = await _db.Agents.CountAsync(a => a.ProjectId == projectId);
        var plan = sub.PlanEnum;
        var limits = PlanLimits.GetLimits(plan);

        return new SubscriptionDto(
            sub.Plan,
            sub.MaxAgents,
            sub.RetentionDays,
            agentCount,
            sub.StartedAt,
            sub.ExpiresAt,
            new FeaturesDto(
                limits.ProcessKill, limits.ServiceManagement, limits.EventLog,
                limits.ScheduledTasks, limits.FileManagerRead, limits.FileManagerWrite,
                limits.RemoteShell, limits.RemoteDesktop, limits.WebhookAlerts,
                limits.EmailAlerts, limits.TelegramAlerts, limits.DiscordAlerts,
                limits.BatchOps, limits.AuditLog
            )
        );
    }

    public async Task<SubscriptionDto?> ChangePlanAsync(int projectId, int userId, string planName)
    {
        if (!Enum.TryParse<SubscriptionPlan>(planName, out var plan)) return null;

        var member = await _db.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId);
        if (member == null || member.RoleEnum != ProjectRole.Owner) return null;

        var sub = await _db.UserSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == userId);
        if (sub == null) return null;

        var limits = PlanLimits.GetLimits(plan);
        sub.Plan = planName;
        sub.MaxAgents = limits.MaxAgents;
        sub.RetentionDays = limits.RetentionDays;
        sub.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();
        return await GetSubscriptionAsync(projectId);
    }

    public async Task<bool> CanUserAddAgentAsync(int userId)
    {
        var sub = await _db.UserSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == userId);
        if (sub == null) return false;

        var agentCount = await _db.Agents.CountAsync(a => a.OwnerId == userId);
        return agentCount < sub.MaxAgents;
    }


    public async Task<ProjectMember?> GetMembershipAsync(int projectId, int userId)
    {
        return await _db.ProjectMembers
            .FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId);
    }

    public async Task<int?> GetProjectIdForAgentAsync(string agentStringId)
    {
        var agent = await _db.Agents.FirstOrDefaultAsync(a => a.AgentId == agentStringId);
        return agent?.ProjectId;
    }


    private static string GenerateSlug(string name)
    {
        var slug = name.ToLowerInvariant().Trim();
        slug = Regex.Replace(slug, @"[^a-z0-9\s-]", "");
        slug = Regex.Replace(slug, @"\s+", "-");
        slug = Regex.Replace(slug, @"-+", "-");
        slug = slug.Trim('-');
        return string.IsNullOrEmpty(slug) ? "project" : slug;
    }

    private static ProjectDto ToProjectDto(
        Project project, ProjectMember member, UserSubscription? sub,
        int memberCount, int agentCount)
    {
        return new ProjectDto(
            project.Id,
            project.Name,
            project.Slug,
            project.Description,
            member.Role,
            memberCount,
            agentCount,
            sub != null
                ? new SubscriptionSummaryDto(sub.Plan, sub.MaxAgents, sub.RetentionDays, sub.ExpiresAt)
                : new SubscriptionSummaryDto("Free", 1, 7, null),
            project.CreatedAt
        );
    }
}
