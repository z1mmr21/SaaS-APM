namespace ApmBackend.Application.DTOs;

public class DashboardDto
{
    public string AgentId { get; set; } = string.Empty;
    public DateTime Timestamp { get; set; }
    public SystemStatsDto SystemStats { get; set; } = new();
    public List<MetricTimeSeriesDto> CpuTimeSeries { get; set; } = new();
    public List<MetricTimeSeriesDto> MemoryTimeSeries { get; set; } = new();
    public List<MetricTimeSeriesDto> DiskTimeSeries { get; set; } = new();
    public List<MetricTimeSeriesDto> NetworkTimeSeries { get; set; } = new();
    public List<TopProcessDto> TopProcesses { get; set; } = new();
}

public class SystemStatsDto
{
    public double CurrentCpu { get; set; }
    public double AverageCpu { get; set; }
    public double CurrentMemory { get; set; }
    public double AverageMemory { get; set; }
    public double CurrentDiskUsage { get; set; }
    public double NetworkBytesPerSec { get; set; }
    public int ProcessCount { get; set; }
    public DateTime LastUpdate { get; set; }
}

public class MetricTimeSeriesDto
{
    public string Timestamp { get; set; } = string.Empty;
    public double Value { get; set; }
    public double? AvgValue { get; set; }
    public double? MaxValue { get; set; }
    public double? MinValue { get; set; }
}

public class TopProcessDto
{
    public int Pid { get; set; }
    public string Name { get; set; } = string.Empty;
    public double CpuPercent { get; set; }
    public double MemoryMb { get; set; }
    public string Username { get; set; } = string.Empty;
}

public class MetricStatsDto
{
    public string MetricName { get; set; } = string.Empty;
    public double Average { get; set; }
    public double Min { get; set; }
    public double Max { get; set; }
    public double Current { get; set; }
    public List<MetricTimeSeriesDto> TimeSeries { get; set; } = new();
}
