using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using ApmBackend.Application.Services;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using ApmBackend.API.Hubs;
using ApmBackend.API.Middleware;
using ApmBackend.API.WebSocket;
using ApmBackend.API.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
    });

builder.Services.AddScoped<IAnalyticsService, AnalyticsService>();
builder.Services.AddScoped<ITokenService, TokenService>();
builder.Services.AddScoped<IConnectionCodeService, ConnectionCodeService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<ProjectService>();

builder.Services.AddScoped<IProjectContext, ProjectContext>();

builder.Services.AddSingleton<AgentConnectionManager>();
builder.Services.AddSingleton<CommandAwaiter>();
builder.Services.AddScoped<WebSocketMessageRouter>();

builder.Services.AddHostedService<CleanupService>();

builder.Services.AddSignalR(options =>
{
    options.MaximumReceiveMessageSize = 16 * 1024 * 1024; // 16MB for desktop frames + file transfer
});

builder.Services.AddOpenApi();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddDbContext<ApmDbContext>(options =>
    options.UseNpgsql(
        builder.Configuration.GetConnectionString("DefaultConnection"),
        npgsqlOptions => npgsqlOptions.EnableRetryOnFailure()
    )
);

var jwtSettings = builder.Configuration.GetSection("JwtSettings");
var secretKey = jwtSettings["SecretKey"] ?? "ApmMonitoringDefaultSecretKey_ChangeInProduction_32chars!";

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSettings["Issuer"] ?? "ApmBackend",
        ValidAudience = jwtSettings["Audience"] ?? "ApmFrontend",
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secretKey))
    };

    options.Events = new JwtBearerEvents
    {
        OnMessageReceived = context =>
        {
            var accessToken = context.Request.Query["access_token"];
            var path = context.HttpContext.Request.Path;
            if (!string.IsNullOrEmpty(accessToken) &&
                (path.StartsWithSegments("/hubs") || path.Value?.Contains("/file/stream") == true))
            {
                context.Token = accessToken;
            }
            return Task.CompletedTask;
        }
    };
});

builder.Services.AddAuthorization();

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowAll", policy =>
    {
        policy.WithOrigins("http://localhost:3000", "https://localhost:5001")
              .AllowAnyMethod()
              .AllowAnyHeader()
              .AllowCredentials();
    });
});

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors("AllowAll");

app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(30)
});

app.UseAgentAuth();

app.UseAuthentication();
app.UseAuthorization();

app.UseMiddleware<ProjectContextMiddleware>();
app.MapControllers();

app.MapHub<MonitoringHub>("/hubs/monitoring");

app.MapAgentWebSocket();

using (var scope = app.Services.CreateScope())
{
    var dbContext = scope.ServiceProvider.GetRequiredService<ApmDbContext>();
    try
    {
        dbContext.Database.CanConnect();
        Console.WriteLine("Database connection successful");
    }
    catch (Exception ex)
    {
        Console.WriteLine($"Database connection failed: {ex.Message}");
    }
}

_ = Task.Run(async () =>
{
    try
    {
        await Task.Delay(3000);
        using var scope = app.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApmDbContext>();
        dbContext.Database.SetCommandTimeout(300); 
        dbContext.Database.ExecuteSqlRaw(@"
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'system_metrics_id_seq') THEN
                    CREATE SEQUENCE system_metrics_id_seq;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'process_metrics_id_seq') THEN
                    CREATE SEQUENCE process_metrics_id_seq;
                END IF;

                ALTER TABLE system_metrics ALTER COLUMN id SET DEFAULT nextval('system_metrics_id_seq');
                ALTER TABLE process_metrics ALTER COLUMN id SET DEFAULT nextval('process_metrics_id_seq');

                PERFORM setval('system_metrics_id_seq', COALESCE((SELECT MAX(id) FROM system_metrics), 0) + 1, false);
                PERFORM setval('process_metrics_id_seq', COALESCE((SELECT MAX(id) FROM process_metrics), 0) + 1, false);
            END $$;
        ");
        Console.WriteLine("Database sequences synced (background)");
    }
    catch (Exception ex)
    {
        Console.WriteLine($"Background sequence sync failed (non-critical): {ex.Message}");
    }
});

app.Run();
