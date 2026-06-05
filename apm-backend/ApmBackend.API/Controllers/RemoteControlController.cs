using System.Security.Claims;
using System.Text.Json;
using ApmBackend.API.DTOs;
using ApmBackend.API.WebSocket;
using ApmBackend.API.Hubs;
using ApmBackend.Core.Entities;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/agents/{agentId}/remote")]
[Authorize]
public class RemoteControlController : ControllerBase
{
    private readonly ApmDbContext _context;
    private readonly AgentConnectionManager _connectionManager;
    private readonly IHubContext<MonitoringHub, IMonitoringHubClient> _hubContext;
    private readonly ILogger<RemoteControlController> _logger;
    private readonly CommandAwaiter _commandAwaiter;

    private static readonly Dictionary<string, int> CommandTiers = new()
    {
        ["process_list"] = 1,
        ["service_list"] = 1,
        ["file_list"] = 1,
        ["system_info"] = 1,
        ["kill_process"] = 2,
        ["start_process"] = 2,
        ["service_start"] = 2,
        ["service_stop"] = 2,
        ["service_restart"] = 2,
        ["shell"] = 3,
        ["file_read"] = 1,
        ["file_write"] = 3,
        ["file_delete"] = 3,
    };

    public RemoteControlController(
        ApmDbContext context,
        AgentConnectionManager connectionManager,
        IHubContext<MonitoringHub, IMonitoringHubClient> hubContext,
        ILogger<RemoteControlController> logger,
        CommandAwaiter commandAwaiter)
    {
        _context = context;
        _connectionManager = connectionManager;
        _hubContext = hubContext;
        _logger = logger;
        _commandAwaiter = commandAwaiter;
    }

    private int GetUserId() => int.Parse(User.FindFirstValue("userId")!);

    private async Task<Agent?> FindAgentForUser(string agentId, int userId, bool includePolicy = false)
    {
        var query = _context.Agents.AsQueryable();
        if (includePolicy) query = query.Include(a => a.SecurityPolicy);

        var agent = await query.FirstOrDefaultAsync(a => a.AgentId == agentId);
        if (agent == null) return null;

        if (agent.OwnerId == userId) return agent;

        if (agent.ProjectId.HasValue)
        {
            var isMember = await _context.ProjectMembers
                .AnyAsync(m => m.ProjectId == agent.ProjectId.Value && m.UserId == userId);
            if (isMember) return agent;
        }

        return null;
    }


    [HttpGet("policy")]
    public async Task<IActionResult> GetPolicy(string agentId)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId, includePolicy: true);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        var policy = agent.SecurityPolicy ?? new SecurityPolicy();
        return Ok(new SecurityPolicyDto
        {
            MaxTier = policy.MaxTier,
            ShellEnabled = policy.ShellEnabled,
            FileWriteEnabled = policy.FileWriteEnabled,
            FileDeleteEnabled = policy.FileDeleteEnabled,
            MaxSessionMinutes = policy.MaxSessionMinutes,
            RateLimitPerMinute = policy.RateLimitPerMinute,
            CollectionIntervalSeconds = policy.CollectionIntervalSeconds
        });
    }

    [HttpPut("policy")]
    public async Task<IActionResult> UpdatePolicy(string agentId, [FromBody] SecurityPolicyDto dto)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId, includePolicy: true);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        if (agent.SecurityPolicy == null)
        {
            agent.SecurityPolicy = new SecurityPolicy { AgentIdRef = agent.Id };
            _context.SecurityPolicies.Add(agent.SecurityPolicy);
        }

        agent.SecurityPolicy.MaxTier = Math.Clamp(dto.MaxTier, 1, 3);
        agent.SecurityPolicy.ShellEnabled = dto.ShellEnabled;
        agent.SecurityPolicy.FileWriteEnabled = dto.FileWriteEnabled;
        agent.SecurityPolicy.FileDeleteEnabled = dto.FileDeleteEnabled;
        agent.SecurityPolicy.MaxSessionMinutes = Math.Clamp(dto.MaxSessionMinutes, 5, 480);
        agent.SecurityPolicy.RateLimitPerMinute = Math.Clamp(dto.RateLimitPerMinute, 1, 100);
        agent.SecurityPolicy.CollectionIntervalSeconds = Math.Clamp(dto.CollectionIntervalSeconds, 1, 60);
        agent.SecurityPolicy.UpdatedAt = DateTime.UtcNow;
        agent.SecurityPolicy.UpdatedBy = User.FindFirstValue(ClaimTypes.Name);

        await _context.SaveChangesAsync();

        if (_connectionManager.IsOnline(agentId))
        {
            var policyMessage = JsonSerializer.Serialize(new
            {
                type = "policy.sync",
                maxTier = agent.SecurityPolicy.MaxTier,
                shellEnabled = agent.SecurityPolicy.ShellEnabled,
                fileWriteEnabled = agent.SecurityPolicy.FileWriteEnabled,
                fileDeleteEnabled = agent.SecurityPolicy.FileDeleteEnabled,
                maxSessionMinutes = agent.SecurityPolicy.MaxSessionMinutes,
                rateLimitPerMinute = agent.SecurityPolicy.RateLimitPerMinute,
                collectionIntervalSeconds = agent.SecurityPolicy.CollectionIntervalSeconds
            });
            await _connectionManager.SendToAgent(agentId, policyMessage);
        }

        _logger.LogInformation("Updated security policy for agent {AgentId} by user {UserId}", agentId, userId);
        return Ok(new { success = true });
    }


    [HttpPost("session")]
    public async Task<IActionResult> StartSession(string agentId, [FromBody] StartSessionDto dto)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId, includePolicy: true);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        if (!_connectionManager.IsOnline(agentId))
            return BadRequest(new { error = "Agent is offline" });

        var existingSession = await _context.RemoteSessions
            .FirstOrDefaultAsync(s => s.AgentIdRef == agent.Id && s.Status == "active" && s.ExpiresAt > DateTime.UtcNow);

        if (existingSession != null)
            return Conflict(new { error = "Active session already exists", sessionId = existingSession.Id });

        var policy = agent.SecurityPolicy ?? new SecurityPolicy();
        var duration = Math.Min(dto.DurationMinutes, policy.MaxSessionMinutes);

        var session = new RemoteSession
        {
            AgentIdRef = agent.Id,
            AgentStringId = agentId,
            UserId = userId,
            MaxTier = 3,
            DurationMinutes = duration,
            StartedAt = DateTime.UtcNow,
            ExpiresAt = DateTime.UtcNow.AddMinutes(duration)
        };

        _context.RemoteSessions.Add(session);
        await _context.SaveChangesAsync();

        var sessionMsg = JsonSerializer.Serialize(new
        {
            type = "session.start",
            sessionId = session.Id,
            maxTier = session.MaxTier,
            durationMinutes = duration,
            expiresAt = session.ExpiresAt
        });
        await _connectionManager.SendToAgent(agentId, sessionMsg);

        await _hubContext.Clients.Group($"agent_{agentId}")
            .RemoteSessionChanged(agentId, new { sessionId = session.Id, status = "active", maxTier = session.MaxTier, expiresAt = session.ExpiresAt });

        _logger.LogInformation("Started remote session {SessionId} for agent {AgentId} by user {UserId}, duration {Duration}m",
            session.Id, agentId, userId, duration);

        return Ok(new
        {
            sessionId = session.Id,
            maxTier = session.MaxTier,
            durationMinutes = duration,
            expiresAt = session.ExpiresAt
        });
    }

    [HttpDelete("session")]
    public async Task<IActionResult> EndSession(string agentId)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        var session = await _context.RemoteSessions
            .FirstOrDefaultAsync(s => s.AgentIdRef == agent.Id && s.Status == "active");

        if (session == null)
            return NotFound(new { error = "No active session" });

        session.Status = "ended";
        session.EndedAt = DateTime.UtcNow;
        await _context.SaveChangesAsync();

        if (_connectionManager.IsOnline(agentId))
        {
            var msg = JsonSerializer.Serialize(new { type = "session.end", sessionId = session.Id });
            await _connectionManager.SendToAgent(agentId, msg);
        }

        await _hubContext.Clients.Group($"agent_{agentId}")
            .RemoteSessionChanged(agentId, new { sessionId = session.Id, status = "ended" });

        _logger.LogInformation("Ended remote session {SessionId} for agent {AgentId}", session.Id, agentId);
        return Ok(new { success = true });
    }

    [HttpGet("session")]
    public async Task<IActionResult> GetActiveSession(string agentId)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        var expired = await _context.RemoteSessions
            .Where(s => s.AgentIdRef == agent.Id && s.Status == "active" && s.ExpiresAt <= DateTime.UtcNow)
            .ToListAsync();

        foreach (var s in expired)
        {
            s.Status = "expired";
            s.EndedAt = DateTime.UtcNow;
        }
        if (expired.Any()) await _context.SaveChangesAsync();

        var session = await _context.RemoteSessions
            .FirstOrDefaultAsync(s => s.AgentIdRef == agent.Id && s.Status == "active" && s.ExpiresAt > DateTime.UtcNow);

        if (session == null)
            return Ok(new { active = false });

        return Ok(new
        {
            active = true,
            sessionId = session.Id,
            maxTier = session.MaxTier,
            durationMinutes = session.DurationMinutes,
            startedAt = session.StartedAt,
            expiresAt = session.ExpiresAt,
            commandsExecuted = session.CommandsExecuted
        });
    }


    [HttpPost("command")]
    public async Task<IActionResult> SendCommand(string agentId, [FromBody] SendCommandDto dto)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId, includePolicy: true);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        if (!_connectionManager.IsOnline(agentId))
            return BadRequest(new { error = "Agent is offline" });

        var session = await _context.RemoteSessions
            .FirstOrDefaultAsync(s => s.AgentIdRef == agent.Id && s.Status == "active" && s.ExpiresAt > DateTime.UtcNow);

        if (session == null)
            return BadRequest(new { error = "No active remote session. Start a session first." });

        CommandTiers.TryGetValue(dto.CommandType, out var requiredTier);

        var policy = agent.SecurityPolicy ?? new SecurityPolicy();
        if (dto.CommandType == "file_write" && !policy.FileWriteEnabled)
            return Forbidden(new { error = "File write is disabled in security policy" });
        if (dto.CommandType == "file_delete" && !policy.FileDeleteEnabled)
            return Forbidden(new { error = "File delete is disabled in security policy" });

        var command = new Command
        {
            AgentIdRef = agent.Id,
            AgentStringId = agentId,
            SessionId = session.Id,
            UserId = userId,
            CommandType = dto.CommandType,
            Tier = requiredTier,
            Payload = dto.Payload != null ? JsonSerializer.Serialize(dto.Payload) : null,
            TimeoutSeconds = Math.Clamp(dto.TimeoutSeconds, 5, 300),
            Status = "sent",
            SentAt = DateTime.UtcNow
        };

        _context.Commands.Add(command);
        session.CommandsExecuted++;
        await _context.SaveChangesAsync();

        var cmdMessage = JsonSerializer.Serialize(new
        {
            type = "command.execute",
            commandId = command.Id,
            commandType = command.CommandType,
            payload = dto.Payload,
            timeoutSeconds = command.TimeoutSeconds
        });

        var sent = await _connectionManager.SendToAgent(agentId, cmdMessage);
        if (!sent)
        {
            command.Status = "failed";
            command.Error = "Failed to send to agent";
            await _context.SaveChangesAsync();
            return StatusCode(502, new { error = "Failed to deliver command to agent" });
        }

        _logger.LogInformation("Sent command {CommandId} ({Type}) to agent {AgentId}", command.Id, dto.CommandType, agentId);

        return Ok(new { commandId = command.Id, status = "sent" });
    }

    [HttpGet("commands/{commandId:int}")]
    public async Task<IActionResult> GetCommand(string agentId, int commandId)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        var command = await _context.Commands
            .FirstOrDefaultAsync(c => c.Id == commandId && c.AgentIdRef == agent.Id);

        if (command == null)
            return NotFound(new { error = "Command not found" });

        return Ok(new
        {
            command.Id,
            command.CommandType,
            command.Status,
            command.Output,
            command.ExitCode,
            command.Error,
            command.CreatedAt,
            command.CompletedAt
        });
    }

    [HttpGet("commands")]
    public async Task<IActionResult> GetCommands(string agentId, [FromQuery] int limit = 50)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId);

        if (agent == null)
            return NotFound(new { error = "Agent not found" });

        var commands = await _context.Commands
            .Where(c => c.AgentIdRef == agent.Id)
            .OrderByDescending(c => c.CreatedAt)
            .Take(Math.Min(limit, 200))
            .Select(c => new
            {
                c.Id,
                c.CommandType,
                c.Tier,
                c.Status,
                c.Output,
                c.ExitCode,
                c.Error,
                c.CreatedAt,
                c.SentAt,
                c.CompletedAt
            })
            .ToListAsync();

        return Ok(commands);
    }


    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".mp4"] = "video/mp4", [".webm"] = "video/webm", [".ogg"] = "video/ogg",
        [".ogv"] = "video/ogg", [".mov"] = "video/mp4", [".avi"] = "video/x-msvideo",
        [".mkv"] = "video/x-matroska",
        [".mp3"] = "audio/mpeg", [".wav"] = "audio/wav", [".flac"] = "audio/flac",
        [".aac"] = "audio/aac", [".m4a"] = "audio/mp4", [".wma"] = "audio/x-ms-wma",
        [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png",
        [".gif"] = "image/gif", [".bmp"] = "image/bmp", [".webp"] = "image/webp",
        [".svg"] = "image/svg+xml", [".ico"] = "image/x-icon",
        [".pdf"] = "application/pdf", [".txt"] = "text/plain",
    };

    [HttpGet("file/stream")]
    public async Task<IActionResult> StreamFile(string agentId, [FromQuery] string path)
    {
        var userId = GetUserId();
        var agent = await FindAgentForUser(agentId, userId);
        var ct = HttpContext.RequestAborted;

        if (agent == null) return NotFound();
        if (!_connectionManager.IsOnline(agentId))
            return StatusCode(503, "Agent offline");

        if (string.IsNullOrEmpty(path))
            return BadRequest("Path required");

        var sizeResult = await SendChunkCommand(agentId, agent.Id, userId, path, 0, 1, ct);
        if (ct.IsCancellationRequested) return new EmptyResult();
        if (sizeResult == null || sizeResult.Status != "completed")
            return StatusCode(502, sizeResult?.Error ?? "Agent did not respond");

        var sizeJson = JsonSerializer.Deserialize<JsonElement>(sizeResult.Output!);
        var totalSize = sizeJson.GetProperty("totalSize").GetInt64();

        var ext = Path.GetExtension(path);
        var contentType = MimeTypes.GetValueOrDefault(ext, "application/octet-stream");

        long rangeStart = 0;
        long rangeEnd = totalSize - 1;
        bool isRangeRequest = false;
        const long chunkSize = 2 * 1024 * 1024; 

        if (Request.Headers.TryGetValue("Range", out var rangeHeader))
        {
            var rangeStr = rangeHeader.ToString();
            if (rangeStr.StartsWith("bytes="))
            {
                var parts = rangeStr["bytes=".Length..].Split('-');
                if (long.TryParse(parts[0], out var start))
                    rangeStart = start;
                if (parts.Length > 1 && long.TryParse(parts[1], out var end))
                    rangeEnd = Math.Min(end, totalSize - 1);
                isRangeRequest = true;
            }
        }

        var contentLength = rangeEnd - rangeStart + 1;

        Response.Headers["Accept-Ranges"] = "bytes";
        Response.Headers["Content-Length"] = contentLength.ToString();
        Response.ContentType = contentType;

        if (isRangeRequest)
        {
            Response.StatusCode = 206;
            Response.Headers["Content-Range"] = $"bytes {rangeStart}-{rangeEnd}/{totalSize}";
        }
        else
        {
            Response.StatusCode = 200;
        }

        long offset = rangeStart;
        long remaining = contentLength;

        try
        {
            while (remaining > 0)
            {
                if (ct.IsCancellationRequested)
                {
                    _logger.LogInformation("StreamFile cancelled by client at offset {Offset}/{Total} for {Path}",
                        offset, contentLength, path);
                    break;
                }

                var requestSize = (int)Math.Min(chunkSize, remaining);
                var chunkResult = await SendChunkCommand(agentId, agent.Id, userId, path, offset, requestSize, ct);

                if (ct.IsCancellationRequested) break;

                if (chunkResult == null || chunkResult.Status != "completed")
                {
                    _logger.LogError("Chunk read failed at offset {Offset} for {Path}", offset, path);
                    break;
                }

                var chunkJson = JsonSerializer.Deserialize<JsonElement>(chunkResult.Output!);
                var b64 = chunkJson.GetProperty("content").GetString()!;
                var bytes = Convert.FromBase64String(b64);

                await Response.Body.WriteAsync(bytes, ct);
                await Response.Body.FlushAsync(ct);

                offset += bytes.Length;
                remaining -= bytes.Length;

                if (bytes.Length == 0) break; // EOF
            }
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("StreamFile aborted by client for {Path}", path);
        }

        return new EmptyResult();
    }

    private async Task<CommandAwaitResult?> SendChunkCommand(
        string agentId, int agentDbId, int userId, string path, long offset, int size,
        CancellationToken ct = default)
    {
        if (ct.IsCancellationRequested) return null;

        var command = new Command
        {
            AgentIdRef = agentDbId,
            AgentStringId = agentId,
            UserId = userId,
            CommandType = "file_chunk",
            Tier = 1,
            Payload = JsonSerializer.Serialize(new { path, offset, size }),
            TimeoutSeconds = 30,
            Status = "sent",
            SentAt = DateTime.UtcNow
        };

        _context.Commands.Add(command);
        await _context.SaveChangesAsync(ct);

        var resultTask = _commandAwaiter.WaitForResult(command.Id, TimeSpan.FromSeconds(30));

        var msg = JsonSerializer.Serialize(new
        {
            type = "command.execute",
            commandId = command.Id,
            commandType = "file_chunk",
            payload = new { path, offset, size },
            timeoutSeconds = 30
        });

        var sent = await _connectionManager.SendToAgent(agentId, msg);
        if (!sent) return null;

        var cancelTcs = new TaskCompletionSource<CommandAwaitResult?>();
        using var reg = ct.Register(() => cancelTcs.TrySetResult(null));
        var completed = await Task.WhenAny<CommandAwaitResult?>(resultTask!, cancelTcs.Task);
        if (completed == cancelTcs.Task) return null;
        return await resultTask;
    }

    private ObjectResult Forbidden(object value) => StatusCode(403, value);
}
