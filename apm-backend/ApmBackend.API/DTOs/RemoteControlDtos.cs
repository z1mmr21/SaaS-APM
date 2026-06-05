namespace ApmBackend.API.DTOs;

public class SecurityPolicyDto
{
    public int MaxTier { get; set; } = 1;
    public bool ShellEnabled { get; set; } = false;
    public bool FileWriteEnabled { get; set; } = false;
    public bool FileDeleteEnabled { get; set; } = false;
    public int MaxSessionMinutes { get; set; } = 60;
    public int RateLimitPerMinute { get; set; } = 10;
    public int CollectionIntervalSeconds { get; set; } = 5;
}

public class StartSessionDto
{
    public int DurationMinutes { get; set; } = 60;
}

public class SendCommandDto
{
    public string CommandType { get; set; } = string.Empty;
    public Dictionary<string, object>? Payload { get; set; }
    public int TimeoutSeconds { get; set; } = 30;
}

public class CommandResultDto
{
    public int CommandId { get; set; }
    public string Status { get; set; } = string.Empty;
    public string? Output { get; set; }
    public int? ExitCode { get; set; }
    public string? Error { get; set; }
}
