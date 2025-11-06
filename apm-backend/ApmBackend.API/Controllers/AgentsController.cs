using ApmBackend.API.DTOs;
using ApmBackend.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ApmBackend.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AgentsController : ControllerBase
{
    private readonly ApmDbContext _context;
    private readonly ILogger<AgentsController> _logger;

    public AgentsController(ApmDbContext context, ILogger<AgentsController> logger)
    {
        _context = context;
        _logger = logger;
    }

    /// <summary>
    /// Получить список всех агентов
    /// </summary>
    [HttpGet]
    public async Task<IActionResult> GetAgents()
    {
        try
        {
            var agents = await _context.Agents
                .Include(a => a.AgentMode)
                .OrderByDescending(a => a.LastSeenAt)
                .ToListAsync();

            return Ok(agents);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting agents list");
            return StatusCode(500, new { error = ex.Message });
        }
    }

    /// <summary>
    /// Получить информацию об агенте
    /// </summary>
    [HttpGet("{agentId}")]
    public async Task<IActionResult> GetAgent(string agentId)
    {
        try
        {
            var agent = await _context.Agents
                .Include(a => a.AgentMode)
                .FirstOrDefaultAsync(a => a.AgentId == agentId);

            if (agent == null)
                return NotFound(new { error = "Agent not found" });

            return Ok(agent);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    /// <summary>
    /// Получить режим работы агента
    /// </summary>
    [HttpGet("{agentId}/mode")]
    public async Task<IActionResult> GetAgentMode(string agentId)
    {
        try
        {
            var agent = await _context.Agents
                .Include(a => a.AgentMode)
                .FirstOrDefaultAsync(a => a.AgentId == agentId);

            if (agent == null)
                return NotFound(new { error = "Agent not found" });

            var mode = agent.AgentMode ?? new Core.Entities.AgentMode
            {
                Mode = "passive",
                IntervalSeconds = 60,
                TopProcessCount = 20
            };

            return Ok(new AgentModeDto
            {
                Mode = mode.Mode,
                Interval = mode.IntervalSeconds,
                TopProcessCount = mode.TopProcessCount
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting mode for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    /// <summary>
    /// Изменить режим работы агента
    /// </summary>
    [HttpPut("{agentId}/mode")]
    public async Task<IActionResult> UpdateAgentMode(string agentId, [FromBody] AgentModeDto modeDto)
    {
        try
        {
            var agent = await _context.Agents
                .Include(a => a.AgentMode)
                .FirstOrDefaultAsync(a => a.AgentId == agentId);

            if (agent == null)
                return NotFound(new { error = "Agent not found" });

            if (agent.AgentMode == null)
            {
                agent.AgentMode = new Core.Entities.AgentMode
                {
                    AgentIdRef = agent.Id
                };
                _context.AgentModes.Add(agent.AgentMode);
            }

            agent.AgentMode.Mode = modeDto.Mode;
            agent.AgentMode.IntervalSeconds = modeDto.Interval;
            agent.AgentMode.TopProcessCount = modeDto.TopProcessCount;
            agent.AgentMode.UpdatedAt = DateTime.UtcNow;

            if (modeDto.Mode == "active")
            {
                agent.AgentMode.ActivatedAt = DateTime.UtcNow;
                agent.AgentMode.ActivatedBy = "Dashboard"; // TODO: добавить авторизацию
            }

            await _context.SaveChangesAsync();

            _logger.LogInformation("Updated mode for agent {AgentId} to {Mode}", agentId, modeDto.Mode);

            return Ok(new { success = true, mode = modeDto });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error updating mode for agent {AgentId}", agentId);
            return StatusCode(500, new { error = ex.Message });
        }
    }
}