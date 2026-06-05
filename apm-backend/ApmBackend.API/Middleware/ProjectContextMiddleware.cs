using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Middleware;

public interface IProjectContext
{
    int ProjectId { get; }
    int UserId { get; }
    ProjectRole UserRole { get; }
    SubscriptionPlan Plan { get; }
    bool IsResolved { get; }
    bool HasFeature(string feature);
}

public class ProjectContext : IProjectContext
{
    public int ProjectId { get; set; }
    public int UserId { get; set; }
    public ProjectRole UserRole { get; set; }
    public SubscriptionPlan Plan { get; set; }
    public bool IsResolved { get; set; }

    public bool HasFeature(string feature) =>
        Core.Constants.PlanLimits.HasFeature(Plan, feature);
}

public class ProjectContextMiddleware
{
    private readonly RequestDelegate _next;

    public ProjectContextMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    public async Task InvokeAsync(HttpContext context, ApmDbContext db, IProjectContext projectContext)
    {
        var ctx = (ProjectContext)projectContext;

        var path = context.Request.Path.Value ?? "";
        if (!path.StartsWith("/api/") || path.StartsWith("/api/auth/") || path.StartsWith("/api/registration/activate"))
        {
            await _next(context);
            return;
        }

        if (context.Items.ContainsKey("AgentId"))
        {
            var ownerId = context.Items.TryGetValue("OwnerId", out var oid) ? (int?)oid : null;
            var projectId = context.Items.TryGetValue("ProjectId", out var pid) ? (int?)pid : null;

            if (ownerId.HasValue)
            {
                var ownerSub = await db.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == ownerId.Value);
                if (ownerSub != null) ctx.Plan = ownerSub.PlanEnum;
            }

            if (projectId.HasValue)
            {
                ctx.ProjectId = projectId.Value;
                ctx.IsResolved = true;
                var project = await db.Projects.FindAsync(projectId.Value);
                if (project != null)
                {
                    var creatorSub = await db.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == project.CreatedByUserId);
                    if (creatorSub != null) ctx.Plan = creatorSub.PlanEnum;
                }
            }
            else
            {
                ctx.IsResolved = ownerId.HasValue;
            }
            await _next(context);
            return;
        }

        var userIdClaim = context.User.FindFirst("userId")?.Value;
        if (string.IsNullOrEmpty(userIdClaim) || !int.TryParse(userIdClaim, out var userId))
        {
            await _next(context);
            return;
        }

        ctx.UserId = userId;

        int? resolvedProjectId = null;

        if (context.Request.RouteValues.TryGetValue("projectId", out var routeVal) && int.TryParse(routeVal?.ToString(), out var rpid))
            resolvedProjectId = rpid;
        else if (context.Request.Query.TryGetValue("projectId", out var qVal) && int.TryParse(qVal.FirstOrDefault(), out var qpid))
            resolvedProjectId = qpid;
        else if (context.Request.Headers.TryGetValue("X-Project-Id", out var hVal) && int.TryParse(hVal.FirstOrDefault(), out var hpid))
            resolvedProjectId = hpid;

        if (resolvedProjectId.HasValue)
        {
            var member = await db.ProjectMembers
                .FirstOrDefaultAsync(m => m.ProjectId == resolvedProjectId.Value && m.UserId == userId);

            if (member != null)
            {
                ctx.ProjectId = resolvedProjectId.Value;
                ctx.UserRole = member.RoleEnum;
                ctx.IsResolved = true;

                var project = await db.Projects.FindAsync(resolvedProjectId.Value);
                if (project != null)
                {
                    var creatorSub = await db.UserSubscriptions.FirstOrDefaultAsync(s => s.UserId == project.CreatedByUserId);
                    if (creatorSub != null) ctx.Plan = creatorSub.PlanEnum;
                }
            }
        }

        await _next(context);
    }
}

public static class ProjectContextMiddlewareExtensions
{
    public static IApplicationBuilder UseProjectContext(this IApplicationBuilder builder)
    {
        return builder.UseMiddleware<ProjectContextMiddleware>();
    }
}
