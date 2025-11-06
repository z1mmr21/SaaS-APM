namespace ApmBackend.API.DTOs;

public class MetricDto
{
    public string AgentId { get; set; } = string.Empty;
    public string MetricName { get; set; } = string.Empty;
    public int Type { get; set; }
    public double Value { get; set; }
    public long Timestamp { get; set; }
    public Dictionary<string, object>? Metadata { get; set; }
}

public class MetricsPayloadDto
{
    public string AgentId { get; set; } = string.Empty;
    public long Timestamp { get; set; }
    public List<MetricDto> Metrics { get; set; } = new();
}

public class ProcessSnapshotDto
{
    public string AgentId { get; set; } = string.Empty;
    public long Timestamp { get; set; }
    public string Mode { get; set; } = "passive";
    public List<MetricDto> Processes { get; set; } = new();
}

public class AgentModeDto
{
    public string Mode { get; set; } = "passive";
    public int Interval { get; set; } = 60;
    public int TopProcessCount { get; set; } = 20;
}