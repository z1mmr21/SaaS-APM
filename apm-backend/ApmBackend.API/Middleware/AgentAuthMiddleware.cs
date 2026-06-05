using ApmBackend.Core.Interfaces;

namespace ApmBackend.API.Middleware;

public class AgentAuthMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<AgentAuthMiddleware> _logger;

    private static readonly string[] AgentOnlyPostPaths =
    [
        "/api/metrics",
        "/api/processes",
        "/api/agents/sysinfo"
    ];

    public AgentAuthMiddleware(RequestDelegate next, ILogger<AgentAuthMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context, ITokenService tokenService)
    {
        var path = context.Request.Path.Value?.ToLowerInvariant() ?? "";

        bool isAgentOnlyEndpoint = context.Request.Method == "POST" &&
            AgentOnlyPostPaths.Any(p => path.StartsWith(p));

        bool isSharedEndpoint = context.Request.Method == "GET" &&
            path.StartsWith("/api/agents/") && path.EndsWith("/mode");

        if (isAgentOnlyEndpoint || isSharedEndpoint)
        {
            var authHeader = context.Request.Headers.Authorization.FirstOrDefault();

            if (authHeader != null && authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                var token = authHeader["Bearer ".Length..].Trim();

                if (!token.StartsWith("eyJ"))
                {
                    var agent = await tokenService.ValidateAgentTokenAsync(token);

                    if (agent != null)
                    {
                        context.Items["AgentId"] = agent.Id;
                        context.Items["AgentStringId"] = agent.AgentId;
                        context.Items["OwnerId"] = agent.OwnerId;
                        context.Items["ProjectId"] = agent.ProjectId;
                    }
                    else if (isAgentOnlyEndpoint)
                    {
                        context.Response.StatusCode = 401;
                        await context.Response.WriteAsJsonAsync(new { error = "Invalid agent token" });
                        return;
                    }
                }
                else if (isAgentOnlyEndpoint)
                {
                }
            }
            else if (isAgentOnlyEndpoint)
            {
                context.Response.StatusCode = 401;
                await context.Response.WriteAsJsonAsync(new { error = "Agent token required" });
                return;
            }
        }

        await _next(context);
    }
}

public static class AgentAuthMiddlewareExtensions
{
    public static IApplicationBuilder UseAgentAuth(this IApplicationBuilder app)
    {
        return app.UseMiddleware<AgentAuthMiddleware>();
    }
}
