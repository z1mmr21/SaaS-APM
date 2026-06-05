using ApmBackend.API.Middleware;
using ApmBackend.Core.Entities;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace ApmBackend.API.Filters;

[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public class RequireProjectRoleAttribute : Attribute, IAsyncActionFilter
{
    private readonly ProjectRole _minRole;

    public RequireProjectRoleAttribute(ProjectRole minRole)
    {
        _minRole = minRole;
    }

    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var projectContext = context.HttpContext.RequestServices.GetRequiredService<IProjectContext>();

        if (!projectContext.IsResolved)
        {
            context.Result = new ObjectResult(new { error = "Project context required" }) { StatusCode = 400 };
            return;
        }

        if (projectContext.UserRole < _minRole)
        {
            context.Result = new ObjectResult(new
            {
                error = $"This action requires {_minRole} role or higher",
                currentRole = projectContext.UserRole.ToString(),
                requiredRole = _minRole.ToString()
            })
            { StatusCode = 403 };
            return;
        }

        await next();
    }
}
