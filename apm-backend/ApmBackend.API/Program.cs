using Microsoft.EntityFrameworkCore;
using ApmBackend.Application.Services;
using ApmBackend.Infrastructure.Data;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container
builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
    });

// Services
builder.Services.AddScoped<IAnalyticsService, AnalyticsService>();

// OpenAPI/Swagger
builder.Services.AddOpenApi();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

// Database Context
builder.Services.AddDbContext<ApmDbContext>(options =>
    options.UseNpgsql(
        builder.Configuration.GetConnectionString("DefaultConnection"),
        npgsqlOptions => npgsqlOptions.EnableRetryOnFailure()
    )
);

// CORS для Frontend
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

// Configure the HTTP request pipeline
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwagger();
    app.UseSwaggerUI();
}

// ВАЖНО: CORS должен быть ПЕРЕД другими middleware
app.UseCors("AllowAll");

// ОТКЛЮЧАЕМ HTTPS редирект для разработки
// app.UseHttpsRedirection();

app.UseAuthorization();
app.MapControllers();

// Проверка подключения к БД при старте
using (var scope = app.Services.CreateScope())
{
    var dbContext = scope.ServiceProvider.GetRequiredService<ApmDbContext>();
    try
    {
        dbContext.Database.CanConnect();
        Console.WriteLine("✓ Database connection successful");
    }
    catch (Exception ex)
    {
        Console.WriteLine($"✗ Database connection failed: {ex.Message}");
    }
}

app.Run();
