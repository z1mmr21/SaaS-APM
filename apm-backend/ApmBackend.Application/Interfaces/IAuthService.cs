using ApmBackend.Application.DTOs.Auth;

namespace ApmBackend.Application.Interfaces;

public interface IAuthService
{
    Task<TokenResponseDto> RegisterAsync(RegisterRequestDto request, string? ipAddress = null);
    Task<TokenResponseDto> LoginAsync(LoginRequestDto request, string? ipAddress = null);
    Task<TokenResponseDto> RefreshTokenAsync(string refreshToken, string? ipAddress = null);
    Task<bool> RevokeTokenAsync(string refreshToken, string? ipAddress = null);
    Task<bool> ChangePasswordAsync(int userId, ChangePasswordDto request);
    Task<UserDto?> GetUserByIdAsync(int userId);
}
