using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using ApmBackend.Core.Entities;
using ApmBackend.Core.Interfaces;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;

namespace ApmBackend.Application.Services;

public class TokenService : ITokenService
{
    private readonly ApmDbContext _context;
    private readonly IConfiguration _configuration;

    public TokenService(ApmDbContext context, IConfiguration configuration)
    {
        _context = context;
        _configuration = configuration;
    }

    public async Task<string> GenerateAgentTokenAsync(int agentId)
    {
        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();

        var tokenHash = HashToken(rawToken);

        var agentToken = new AgentToken
        {
            AgentId = agentId,
            TokenHash = tokenHash,
            CreatedAt = DateTime.UtcNow
        };

        _context.AgentTokens.Add(agentToken);
        await _context.SaveChangesAsync();

        return rawToken;
    }

    public async Task<Agent?> ValidateAgentTokenAsync(string token)
    {
        var tokenHash = HashToken(token);

        var agentToken = await _context.AgentTokens
            .Include(t => t.Agent)
            .FirstOrDefaultAsync(t => t.TokenHash == tokenHash && !t.IsRevoked);

        if (agentToken == null)
            return null;

        agentToken.LastUsedAt = DateTime.UtcNow;
        await _context.SaveChangesAsync();

        return agentToken.Agent;
    }

    public string GenerateJwtToken(User user)
    {
        var jwtSettings = _configuration.GetSection("JwtSettings");
        var secretKey = jwtSettings["SecretKey"] ?? throw new InvalidOperationException("JWT SecretKey not configured");
        var issuer = jwtSettings["Issuer"] ?? "ApmBackend";
        var audience = jwtSettings["Audience"] ?? "ApmFrontend";
        var expiryHours = int.Parse(jwtSettings["ExpiryHours"] ?? "24");

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secretKey));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.Username),
            new Claim(ClaimTypes.Email, user.Email),
            new Claim("userId", user.Id.ToString())
        };

        var token = new JwtSecurityToken(
            issuer: issuer,
            audience: audience,
            claims: claims,
            expires: DateTime.UtcNow.AddHours(expiryHours),
            signingCredentials: credentials
        );

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public async Task RevokeAgentTokensAsync(int agentId)
    {
        var tokens = await _context.AgentTokens
            .Where(t => t.AgentId == agentId && !t.IsRevoked)
            .ToListAsync();

        foreach (var token in tokens)
        {
            token.IsRevoked = true;
            token.RevokedAt = DateTime.UtcNow;
        }

        await _context.SaveChangesAsync();
    }

    private static string HashToken(string token)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}
