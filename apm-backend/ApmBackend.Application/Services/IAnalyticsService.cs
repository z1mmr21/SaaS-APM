using ApmBackend.Application.DTOs;

namespace ApmBackend.Application.Services;

public interface IAnalyticsService
{
    Task<DashboardDto> GetDashboardDataAsync(string agentId, DateTime? from = null, DateTime? to = null);
    Task<MetricStatsDto> GetMetricStatsAsync(string agentId, string metricName, DateTime? from = null, DateTime? to = null);
    Task<List<MetricTimeSeriesDto>> GetCpuTimeSeriesAsync(string agentId, DateTime from, DateTime to, string interval = "1m");
    Task<List<MetricTimeSeriesDto>> GetMemoryTimeSeriesAsync(string agentId, DateTime from, DateTime to, string interval = "1m");
    Task<List<TopProcessDto>> GetTopProcessesAsync(string agentId, int limit = 10);
}