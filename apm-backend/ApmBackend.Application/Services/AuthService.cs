using ApmBackend.Application.DTOs;
using ApmBackend.Core.Constants;
using ApmBackend.Core.Entities;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ApmBackend.Application.Services;

public class AuthService
{
    private readonly ApmDbContext _context;
    private readonly ITokenService _tokenService;
    private readonly ILogger<AuthService> _logger;

    public AuthService(
        ApmDbContext context,
        ITokenService tokenService,
        ILogger<AuthService> logger)
    {
        _context = context;
        _tokenService = tokenService;
        _logger = logger;
    }

    public async Task<AuthResponseDto?> LoginAsync(LoginDto dto)
    {
        var user = await _context.Users
            .FirstOrDefaultAsync(u => u.Username == dto.Username && u.IsActive);

        if (user == null || !BCrypt.Net.BCrypt.Verify(dto.Password, user.PasswordHash))
        {
            _logger.LogWarning("Failed login attempt for username: {Username}", dto.Username);
            return null;
        }

        user.LastLoginAt = DateTime.UtcNow;
        await _context.SaveChangesAsync();

        var token = _tokenService.GenerateJwtToken(user);
        var expiresAt = DateTime.UtcNow.AddHours(24);
        var projects = await GetUserProjects(user.Id);
        var subscription = await GetUserSubscription(user.Id);

        _logger.LogInformation("User {Username} logged in successfully", dto.Username);

        return new AuthResponseDto(user.Id, token, user.Username, user.Email, projects, subscription, expiresAt);
    }

    public async Task<AuthResponseDto?> RegisterAsync(RegisterDto dto)
    {
        if (await _context.Users.AnyAsync(u => u.Username == dto.Username))
        {
            _logger.LogWarning("Registration failed: username {Username} already exists", dto.Username);
            return null;
        }

        if (await _context.Users.AnyAsync(u => u.Email == dto.Email))
        {
            _logger.LogWarning("Registration failed: email {Email} already exists", dto.Email);
            return null;
        }

        var user = new User
        {
            Username = dto.Username,
            Email = dto.Email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password),
            CreatedAt = DateTime.UtcNow,
            IsActive = true
        };

        _context.Users.Add(user);
        await _context.SaveChangesAsync();

        var limits = PlanLimits.GetLimits(SubscriptionPlan.Free);
        _context.UserSubscriptions.Add(new UserSubscription
        {
            UserId = user.Id,
            Plan = nameof(SubscriptionPlan.Free),
            MaxAgents = limits.MaxAgents,
            RetentionDays = limits.RetentionDays,
        });

        await _context.SaveChangesAsync();

        var token = _tokenService.GenerateJwtToken(user);
        var expiresAt = DateTime.UtcNow.AddHours(24);
        var projects = await GetUserProjects(user.Id);
        var subscription = await GetUserSubscription(user.Id);

        _logger.LogInformation("User {Username} registered successfully", dto.Username);

        return new AuthResponseDto(user.Id, token, user.Username, user.Email, projects, subscription, expiresAt);
    }

    public async Task<UserDto?> GetUserByIdAsync(int userId)
    {
        var user = await _context.Users.FindAsync(userId);
        if (user == null) return null;

        var projects = await GetUserProjects(userId);

        return new UserDto(
            user.Id,
            user.Username,
            user.Email,
            user.CreatedAt,
            user.LastLoginAt,
            user.IsActive,
            projects,
            await GetUserSubscription(userId)
        );
    }

    public async Task<bool> ChangePasswordAsync(int userId, string currentPassword, string newPassword)
    {
        var user = await _context.Users.FindAsync(userId);
        if (user == null) return false;

        if (!BCrypt.Net.BCrypt.Verify(currentPassword, user.PasswordHash))
            return false;

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);
        await _context.SaveChangesAsync();

        _logger.LogInformation("User {Username} changed password", user.Username);
        return true;
    }

    private async Task<List<ProjectSummaryDto>> GetUserProjects(int userId)
    {
        return await _context.ProjectMembers
            .Where(m => m.UserId == userId)
            .Include(m => m.Project)
            .Select(m => new ProjectSummaryDto(
                m.Project!.Id,
                m.Project.Name,
                m.Project.Slug,
                m.Role,
                m.Project.Description,
                _context.ProjectMembers.Count(pm => pm.ProjectId == m.ProjectId),
                _context.Agents.Count(a => a.ProjectId == m.ProjectId)
            ))
            .ToListAsync();
    }

    private async Task<UserSubscriptionDto> GetUserSubscription(int userId)
    {
        var sub = await _context.UserSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == userId);

        var agentCount = await _context.Agents.CountAsync(a => a.OwnerId == userId);

        if (sub == null)
            return new UserSubscriptionDto("Free", 1, 7, agentCount);

        return new UserSubscriptionDto(sub.Plan, sub.MaxAgents, sub.RetentionDays, agentCount);
    }
}
