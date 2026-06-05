using System.Collections.Concurrent;

namespace ApmBackend.API.WebSocket;

public class CommandAwaiter
{
    private readonly ConcurrentDictionary<int, TaskCompletionSource<CommandAwaitResult>> _waiters = new();

    public Task<CommandAwaitResult> WaitForResult(int commandId, TimeSpan timeout)
    {
        var tcs = new TaskCompletionSource<CommandAwaitResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        _waiters[commandId] = tcs;

        var cts = new CancellationTokenSource(timeout);
        cts.Token.Register(() =>
        {
            if (_waiters.TryRemove(commandId, out var removed))
            {
                removed.TrySetResult(new CommandAwaitResult
                {
                    Status = "timeout",
                    Error = "Command timed out"
                });
            }
            cts.Dispose();
        });

        return tcs.Task;
    }

    public bool TryComplete(int commandId, CommandAwaitResult result)
    {
        if (_waiters.TryRemove(commandId, out var tcs))
        {
            tcs.TrySetResult(result);
            return true;
        }
        return false;
    }
}

public class CommandAwaitResult
{
    public string Status { get; set; } = "";
    public string? Output { get; set; }
    public int? ExitCode { get; set; }
    public string? Error { get; set; }
}
