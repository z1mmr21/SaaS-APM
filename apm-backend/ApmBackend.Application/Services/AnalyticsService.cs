using ApmBackend.Application.DTOs;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ApmBackend.Application.Services;

public class AnalyticsService : IAnalyticsService
{
    private readonly ApmDbContext _context;
    private readonly ILogger<AnalyticsService> _logger;

    public AnalyticsService(ApmDbContext context, ILogger<AnalyticsService> logger)
    {
        _context = context;
        _logger = logger;
    }

    public async Task<DashboardDto> GetDashboardDataAsync(string agentId, DateTime? from = null, DateTime? to = null)
    {
        try
        {
            var toDate = to ?? DateTime.UtcNow;
            var fromDate = from ?? toDate.AddHours(-1);

            var dashboard = new DashboardDto
            {
                AgentId = agentId,
                Timestamp = DateTime.UtcNow
            };

            // Системные статистики
            dashboard.SystemStats = await GetSystemStatsAsync(agentId, fromDate, toDate);

            // CPU time series
            dashboard.CpuTimeSeries = await GetCpuTimeSeriesAsync(agentId, fromDate, toDate, "1m");

            // Memory time series
            dashboard.MemoryTimeSeries = await GetMemoryTimeSeriesAsync(agentId, fromDate, toDate, "1m");

            // Disk time series
            dashboard.DiskTimeSeries = await GetDiskIoTimeSeriesAsync(agentId, fromDate, toDate);

            // Network time series
            dashboard.NetworkTimeSeries = await GetNetworkTimeSeriesAsync(agentId, fromDate, toDate);

            // Top процессы
            dashboard.TopProcesses = await GetTopProcessesAsync(agentId, 10);

            return dashboard;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting dashboard data for agent {AgentId}", agentId);
            throw;
        }
    }

    private async Task<SystemStatsDto> GetSystemStatsAsync(string agentId, DateTime from, DateTime to)
    {
        var stats = new SystemStatsDto { LastUpdate = DateTime.UtcNow };

        try
        {
            // CPU статистики
            var cpuMetrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == "cpu.usage.percent" &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderByDescending(m => m.Timestamp)
                .Take(100)
                .ToListAsync();

            if (cpuMetrics.Any())
            {
                stats.CurrentCpu = cpuMetrics.First().Value;
                stats.AverageCpu = cpuMetrics.Average(m => m.Value);
            }

            // Memory статистики
            var memoryMetrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == "memory.usage.percent" &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderByDescending(m => m.Timestamp)
                .Take(100)
                .ToListAsync();

            if (memoryMetrics.Any())
            {
                stats.CurrentMemory = memoryMetrics.First().Value;
                stats.AverageMemory = memoryMetrics.Average(m => m.Value);
            }

            // Disk usage
            var diskMetrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == "disk.usage.percent" &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderByDescending(m => m.Timestamp)
                .FirstOrDefaultAsync();

            if (diskMetrics != null)
            {
                stats.CurrentDiskUsage = diskMetrics.Value;
            }

            // Network bytes per sec
            var networkMetrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == "network.bytes.sent.persec" &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderByDescending(m => m.Timestamp)
                .FirstOrDefaultAsync();

            if (networkMetrics != null)
            {
                stats.NetworkBytesPerSec = networkMetrics.Value;
            }

            // Количество процессов
            var latestProcessTimestamp = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId)
                .MaxAsync(m => (DateTime?)m.Timestamp);

            if (latestProcessTimestamp.HasValue)
            {
                stats.ProcessCount = await _context.ProcessMetrics
                    .AsNoTracking()
                    .Where(m => m.AgentStringId == agentId && m.Timestamp == latestProcessTimestamp.Value)
                    .Select(m => m.Pid)
                    .Distinct()
                    .CountAsync();
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting system stats for agent {AgentId}", agentId);
        }

        return stats;
    }

    public async Task<List<MetricTimeSeriesDto>> GetCpuTimeSeriesAsync(string agentId, DateTime from, DateTime to, string interval = "1m")
    {
        try
        {
            var metrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == "cpu.usage.percent" &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderBy(m => m.Timestamp)
                .ToListAsync();

            return metrics.Select(m => new MetricTimeSeriesDto
            {
                Timestamp = m.Timestamp.ToString("o"),
                Value = m.Value
            }).ToList();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting CPU time series for agent {AgentId}", agentId);
            return new List<MetricTimeSeriesDto>();
        }
    }

    public async Task<List<MetricTimeSeriesDto>> GetMemoryTimeSeriesAsync(string agentId, DateTime from, DateTime to, string interval = "1m")
    {
        try
        {
            var metrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == "memory.usage.percent" &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderBy(m => m.Timestamp)
                .ToListAsync();

            return metrics.Select(m => new MetricTimeSeriesDto
            {
                Timestamp = m.Timestamp.ToString("o"),
                Value = m.Value
            }).ToList();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting memory time series for agent {AgentId}", agentId);
            return new List<MetricTimeSeriesDto>();
        }
    }

    private async Task<List<MetricTimeSeriesDto>> GetDiskIoTimeSeriesAsync(string agentId, DateTime from, DateTime to)
    {
        try
        {
            var metrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           (m.MetricName == "disk.read.bytespersec" || m.MetricName == "disk.write.bytespersec") &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderBy(m => m.Timestamp)
                .ToListAsync();

            return metrics
                .GroupBy(m => m.Timestamp)
                .Select(g => new MetricTimeSeriesDto
                {
                    Timestamp = g.Key.ToString("o"),
                    Value = g.Sum(m => m.Value) / (1024.0 * 1024.0) // Convert to MB/s
                })
                .ToList();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting disk I/O time series for agent {AgentId}", agentId);
            return new List<MetricTimeSeriesDto>();
        }
    }

    private async Task<List<MetricTimeSeriesDto>> GetNetworkTimeSeriesAsync(string agentId, DateTime from, DateTime to)
    {
        try
        {
            var metrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           (m.MetricName == "network.bytes.sent.persec" || m.MetricName == "network.bytes.received.persec") &&
                           m.Timestamp >= from && m.Timestamp <= to)
                .OrderBy(m => m.Timestamp)
                .ToListAsync();

            return metrics
                .GroupBy(m => m.Timestamp)
                .Select(g => new MetricTimeSeriesDto
                {
                    Timestamp = g.Key.ToString("o"),
                    Value = g.Sum(m => m.Value) / 1024.0 // Convert to KB/s
                })
                .ToList();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting network time series for agent {AgentId}", agentId);
            return new List<MetricTimeSeriesDto>();
        }
    }

    public async Task<List<TopProcessDto>> GetTopProcessesAsync(string agentId, int limit = 10)
    {
        try
        {
            // Получаем последнюю метку времени
            var latestTimestamp = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId)
                .MaxAsync(m => (DateTime?)m.Timestamp);

            if (!latestTimestamp.HasValue)
                return new List<TopProcessDto>();

            // Получаем все метрики процессов с этой меткой
            var processMetrics = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId && m.Timestamp == latestTimestamp.Value)
                .ToListAsync();

            // Группируем по процессам
            var topProcesses = processMetrics
                .GroupBy(m => new { m.Pid, m.ProcessName, m.Username })
                .Select(g => new TopProcessDto
                {
                    Pid = g.Key.Pid,
                    Name = g.Key.ProcessName,
                    Username = g.Key.Username ?? "",
                    CpuPercent = g.FirstOrDefault(m => m.MetricName == "process.cpu.percent")?.Value ?? 0,
                    MemoryMb = (g.FirstOrDefault(m => m.MetricName == "process.memory.workingset.bytes")?.Value ?? 0) / (1024.0 * 1024.0)
                })
                .OrderByDescending(p => p.CpuPercent)
                .Take(limit)
                .ToList();

            return topProcesses;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting top processes for agent {AgentId}", agentId);
            return new List<TopProcessDto>();
        }
    }

    public async Task<MetricStatsDto> GetMetricStatsAsync(string agentId, string metricName, DateTime? from = null, DateTime? to = null)
    {
        try
        {
            var toDate = to ?? DateTime.UtcNow;
            var fromDate = from ?? toDate.AddHours(-24);

            var metrics = await _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == metricName &&
                           m.Timestamp >= fromDate && m.Timestamp <= toDate)
                .OrderBy(m => m.Timestamp)
                .ToListAsync();

            if (!metrics.Any())
            {
                return new MetricStatsDto { MetricName = metricName };
            }

            return new MetricStatsDto
            {
                MetricName = metricName,
                Average = metrics.Average(m => m.Value),
                Min = metrics.Min(m => m.Value),
                Max = metrics.Max(m => m.Value),
                Current = metrics.Last().Value,
                TimeSeries = metrics.Select(m => new MetricTimeSeriesDto
                {
                    Timestamp = m.Timestamp.ToString("o"),
                    Value = m.Value
                }).ToList()
            };
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting metric stats for {MetricName}", metricName);
            return new MetricStatsDto { MetricName = metricName };
        }
    }
}
