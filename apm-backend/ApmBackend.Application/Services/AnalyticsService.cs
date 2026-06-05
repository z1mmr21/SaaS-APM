using ApmBackend.Application.DTOs;
using ApmBackend.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Npgsql;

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

    private static int? GetDownsampleIntervalMinutes(DateTime from, DateTime to)
    {
        var span = to - from;
        if (span.TotalHours <= 2) return null; // raw data
        if (span.TotalHours <= 24) return 1;
        if (span.TotalDays <= 7) return 5;
        return 15;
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

            dashboard.SystemStats = await GetSystemStatsAsync(agentId, fromDate, toDate);

            dashboard.CpuTimeSeries = await GetCpuTimeSeriesAsync(agentId, fromDate, toDate, "1m");

            dashboard.MemoryTimeSeries = await GetMemoryTimeSeriesAsync(agentId, fromDate, toDate, "1m");

            dashboard.DiskTimeSeries = await GetDiskIoTimeSeriesAsync(agentId, fromDate, toDate);

            dashboard.NetworkTimeSeries = await GetNetworkTimeSeriesAsync(agentId, fromDate, toDate);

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
        return await GetDownsampledTimeSeries(agentId, "cpu.usage.percent", from, to);
    }

    public async Task<List<MetricTimeSeriesDto>> GetMemoryTimeSeriesAsync(string agentId, DateTime from, DateTime to, string interval = "1m")
    {
        return await GetDownsampledTimeSeries(agentId, "memory.usage.percent", from, to);
    }

    private async Task<List<MetricTimeSeriesDto>> GetDiskIoTimeSeriesAsync(string agentId, DateTime from, DateTime to)
    {
        return await GetDownsampledMultiMetricTimeSeries(
            agentId,
            new[] { "disk.read.bytespersec", "disk.write.bytespersec" },
            from, to,
            1.0 / (1024.0 * 1024.0)); // Convert to MB/s
    }

    private async Task<List<MetricTimeSeriesDto>> GetNetworkTimeSeriesAsync(string agentId, DateTime from, DateTime to)
    {
        return await GetDownsampledMultiMetricTimeSeries(
            agentId,
            new[] { "network.bytes.sent.persec", "network.bytes.received.persec" },
            from, to,
            1.0 / 1024.0); // Convert to KB/s
    }

    private async Task<List<MetricTimeSeriesDto>> GetDownsampledTimeSeries(
        string agentId, string metricName, DateTime from, DateTime to)
    {
        try
        {
            var dsMinutes = GetDownsampleIntervalMinutes(from, to);

            if (dsMinutes == null)
            {
                // Raw data — no downsampling
                var metrics = await _context.SystemMetrics
                    .AsNoTracking()
                    .Where(m => m.AgentStringId == agentId &&
                               m.MetricName == metricName &&
                               m.Timestamp >= from && m.Timestamp <= to)
                    .OrderBy(m => m.Timestamp)
                    .ToListAsync();

                return metrics.Select(m => new MetricTimeSeriesDto
                {
                    Timestamp = m.Timestamp.ToString("o"),
                    Value = m.Value
                }).ToList();
            }

            var bucketSeconds = dsMinutes.Value * 60;

            var connectionString = _context.Database.GetConnectionString();
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync();

            var sql = @"SELECT to_timestamp(floor(extract(epoch FROM timestamp) / @bucketSec) * @bucketSec) AS bucket,
                               AVG(value) AS avg_value
                        FROM system_metrics
                        WHERE agent_string_id = @agentId
                          AND metric_name = @metricName
                          AND timestamp >= @from AND timestamp <= @to
                        GROUP BY bucket
                        ORDER BY bucket";

            await using var cmd = new NpgsqlCommand(sql, connection);
            cmd.Parameters.AddWithValue("bucketSec", (double)bucketSeconds);
            cmd.Parameters.AddWithValue("agentId", agentId);
            cmd.Parameters.AddWithValue("metricName", metricName);
            cmd.Parameters.AddWithValue("from", from);
            cmd.Parameters.AddWithValue("to", to);

            var result = new List<MetricTimeSeriesDto>();
            await using var reader = await cmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                result.Add(new MetricTimeSeriesDto
                {
                    Timestamp = reader.GetDateTime(0).ToString("o"),
                    Value = reader.GetDouble(1)
                });
            }
            return result;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting downsampled time series for {MetricName}", metricName);
            return new List<MetricTimeSeriesDto>();
        }
    }

    private async Task<List<MetricTimeSeriesDto>> GetDownsampledMultiMetricTimeSeries(
        string agentId, string[] metricNames, DateTime from, DateTime to, double scaleFactor)
    {
        try
        {
            var dsMinutes = GetDownsampleIntervalMinutes(from, to);

            if (dsMinutes == null)
            {
                // Raw data
                var metrics = await _context.SystemMetrics
                    .AsNoTracking()
                    .Where(m => m.AgentStringId == agentId &&
                               metricNames.Contains(m.MetricName) &&
                               m.Timestamp >= from && m.Timestamp <= to)
                    .OrderBy(m => m.Timestamp)
                    .ToListAsync();

                return metrics
                    .GroupBy(m => m.Timestamp)
                    .Select(g => new MetricTimeSeriesDto
                    {
                        Timestamp = g.Key.ToString("o"),
                        Value = g.Sum(m => m.Value) * scaleFactor
                    })
                    .ToList();
            }

            var bucketSeconds = dsMinutes.Value * 60;

            // Downsampled
            var connectionString = _context.Database.GetConnectionString();
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync();

            var sql = @"SELECT bucket, SUM(avg_val) * @scale AS total_value FROM (
                            SELECT to_timestamp(floor(extract(epoch FROM timestamp) / @bucketSec) * @bucketSec) AS bucket,
                                   metric_name,
                                   AVG(value) AS avg_val
                            FROM system_metrics
                            WHERE agent_string_id = @agentId
                              AND metric_name = ANY(@metricNames)
                              AND timestamp >= @from AND timestamp <= @to
                            GROUP BY bucket, metric_name
                        ) sub
                        GROUP BY bucket
                        ORDER BY bucket";

            await using var cmd = new NpgsqlCommand(sql, connection);
            cmd.Parameters.AddWithValue("bucketSec", (double)bucketSeconds);
            cmd.Parameters.AddWithValue("agentId", agentId);
            cmd.Parameters.AddWithValue("metricNames", metricNames);
            cmd.Parameters.AddWithValue("from", from);
            cmd.Parameters.AddWithValue("to", to);
            cmd.Parameters.AddWithValue("scale", scaleFactor);

            var result = new List<MetricTimeSeriesDto>();
            await using var reader = await cmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                result.Add(new MetricTimeSeriesDto
                {
                    Timestamp = reader.GetDateTime(0).ToString("o"),
                    Value = reader.GetDouble(1)
                });
            }
            return result;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting downsampled multi-metric time series");
            return new List<MetricTimeSeriesDto>();
        }
    }

    public async Task<List<TopProcessDto>> GetTopProcessesAsync(string agentId, int limit = 10)
    {
        try
        {
            var latestTimestamp = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId)
                .MaxAsync(m => (DateTime?)m.Timestamp);

            if (!latestTimestamp.HasValue)
                return new List<TopProcessDto>();

            var processMetrics = await _context.ProcessMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId && m.Timestamp == latestTimestamp.Value)
                .ToListAsync();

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

            var statsQuery = _context.SystemMetrics
                .AsNoTracking()
                .Where(m => m.AgentStringId == agentId &&
                           m.MetricName == metricName &&
                           m.Timestamp >= fromDate && m.Timestamp <= toDate);

            var count = await statsQuery.CountAsync();
            if (count == 0)
            {
                return new MetricStatsDto { MetricName = metricName };
            }

            var average = await statsQuery.AverageAsync(m => m.Value);
            var min = await statsQuery.MinAsync(m => m.Value);
            var max = await statsQuery.MaxAsync(m => m.Value);
            var current = await statsQuery.OrderByDescending(m => m.Timestamp)
                .Select(m => m.Value).FirstAsync();

            var timeSeries = await GetDownsampledTimeSeries(agentId, metricName, fromDate, toDate);

            return new MetricStatsDto
            {
                MetricName = metricName,
                Average = average,
                Min = min,
                Max = max,
                Current = current,
                TimeSeries = timeSeries
            };
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting metric stats for {MetricName}", metricName);
            return new MetricStatsDto { MetricName = metricName };
        }
    }
}
