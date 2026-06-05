using ApmBackend.API.Middleware;
using ApmBackend.Core.Constants;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace ApmBackend.API.Filters;

[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class, AllowMultiple = true)]
public class SubscriptionGuardAttribute : Attribute, IAsyncActionFilter
{
    private readonly string _feature;

    public SubscriptionGuardAttribute(string feature)
    {
        _feature = feature;
    }

    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var projectContext = context.HttpContext.RequestServices.GetRequiredService<IProjectContext>();

        if (!projectContext.IsResolved)
        {
            context.Result = new ObjectResult(new { error = "Project context required" }) { StatusCode = 400 };
            return;
        }

        if (!projectContext.HasFeature(_feature))
        {
            var requiredPlans = PlanLimits.GetRequiredPlan(_feature);
            context.Result = new ObjectResult(new
            {
                error = $"This feature requires a {string.Join(" or ", requiredPlans)} plan",
                feature = _feature,
                currentPlan = projectContext.Plan.ToString(),
                requiredPlans
            })
            { StatusCode = 403 };
            return;
        }

        await next();
    }
}
