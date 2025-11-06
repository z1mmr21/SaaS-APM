using ApmBackend.Core.Entities;
using System.Security.Claims;

namespace ApmBackend.Application.Interfaces;

public interface ITokenService
{
    string GenerateAccessToken(User user);
    string GenerateRefreshToken();
    ClaimsPrincipal? GetPrincipalFromExpiredToken(string token);
    int? GetUserIdFromToken(string token);
}
