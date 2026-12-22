using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text.Json;
using System.Threading.Channels;
using Ratha.Core;

namespace Ratha.Server;

/// <summary>
/// WebSocket hub: live fleet feed, alerts, presence, laptop-to-phone casting and trainee progress.
/// Every message is a JSON object with a `type`.
/// </summary>
public sealed class Hub
{
    private const int MaxMessageBytes = 1 << 20;

    private sealed class Client(string id)
    {
        public readonly string Id = id;
        public readonly long Since = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        public readonly ConcurrentDictionary<string, bool> Topics = new() { ["fleet"] = true };
        public string Role = "console", Name = "Unknown", Device = "desktop", Page = "";
        // Outgoing queue. A client that cannot keep up loses its oldest messages instead of slowing everyone down.
        public readonly Channel<byte[]> Outbox = Channel.CreateBounded<byte[]>(
            new BoundedChannelOptions(256) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });
    }

    private readonly ConcurrentDictionary<string, Client> _clients = new();
    private int _seq;

    private static byte[] Encode(object msg) => JsonSerializer.SerializeToUtf8Bytes(msg, Json.Options);

    /// <summary>Sends to every client, or only to those subscribed to `topic`.</summary>
    public void Broadcast(object msg, string? topic = null) =>
        SendWhere(msg, c => topic == null || c.Topics.ContainsKey(topic));

    private void SendWhere(object msg, Func<Client, bool> filter)
    {
        var targets = _clients.Values.Where(filter).ToArray();
        if (targets.Length == 0) return;
        var data = Encode(msg);
        foreach (var c in targets) c.Outbox.Writer.TryWrite(data);
    }

    public object[] Presence() =>
        [.. _clients.Values.OrderBy(c => c.Since).Select(c => new { c.Id, c.Role, c.Name, c.Device, c.Page, c.Since })];

    private void BroadcastPresence() => Broadcast(new { type = "presence", list = Presence() });

    /// <summary>Runs one connection until it closes. `welcome` builds the first message, given the client id.</summary>
    public async Task Serve(WebSocket ws, Func<string, object> welcome, CancellationToken stop)
    {
        var c = new Client("D" + Interlocked.Increment(ref _seq));
        c.Outbox.Writer.TryWrite(Encode(welcome(c.Id)));
        _clients[c.Id] = c;
        BroadcastPresence();
        var sender = SendLoop(ws, c, stop);
        try { await ReceiveLoop(ws, c, stop); }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException) { /* connection dropped */ }
        finally
        {
            _clients.TryRemove(c.Id, out _);
            c.Outbox.Writer.Complete();
            await sender;
            BroadcastPresence();
        }
    }

    private static async Task SendLoop(WebSocket ws, Client c, CancellationToken stop)
    {
        try
        {
            await foreach (var data in c.Outbox.Reader.ReadAllAsync(stop))
                await ws.SendAsync(data, WebSocketMessageType.Text, true, stop);
            if (ws.State == WebSocketState.CloseReceived) await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, stop);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException) { /* connection dropped */ }
    }

    private async Task ReceiveLoop(WebSocket ws, Client c, CancellationToken stop)
    {
        var chunk = new byte[16 * 1024];
        using var message = new MemoryStream();
        while (true)
        {
            message.SetLength(0);
            WebSocketReceiveResult r;
            do
            {
                r = await ws.ReceiveAsync(chunk, stop);
                if (r.MessageType == WebSocketMessageType.Close || message.Length + r.Count > MaxMessageBytes) return;
                message.Write(chunk, 0, r.Count);
            } while (!r.EndOfMessage);

            try
            {
                using var doc = JsonDocument.Parse(message.ToArray());
                if (doc.RootElement.ValueKind == JsonValueKind.Object) Handle(c, doc.RootElement);
            }
            catch (JsonException) { /* ignore malformed messages */ }
        }
    }

    private static string? Str(JsonElement m, string key) =>
        m.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static JsonElement? Any(JsonElement m, string key) => m.TryGetProperty(key, out var v) ? v : null;
    private static string Cut(string s, int max) => s.Length <= max ? s : s[..max];

    private void Handle(Client c, JsonElement m)
    {
        switch (Str(m, "type"))
        {
            case "hello":
                c.Role = Str(m, "role") ?? c.Role;
                c.Name = Cut(Str(m, "name") ?? c.Name, 40);
                c.Device = Str(m, "device") ?? c.Device;
                BroadcastPresence();
                break;
            case "page":
                c.Page = Str(m, "page") ?? "";
                BroadcastPresence();
                break;
            case "sub" when Str(m, "topic") is { } topic:
                if (Any(m, "on") is { ValueKind: JsonValueKind.True }) c.Topics[topic] = true; else c.Topics.TryRemove(topic, out _);
                break;
            case "cast":      // laptop → phones: open a vehicle, procedure or step in AR
                var to = Str(m, "to");
                SendWhere(new { type = "cast", from = c.Id, fromName = c.Name, payload = Any(m, "payload") },
                    t => to != null ? t.Id == to : t.Device == "phone" || t.Role == "ar");
                break;
            case "message":   // instructor broadcast
                Broadcast(new { type = "message", from = c.Name, text = Cut(Str(m, "text") ?? "", 280), level = Str(m, "level") ?? "info" });
                break;
            case "motion":    // phone accelerometer batch → vibration lab
                Broadcast(new { type = "motion", from = c.Id, name = c.Name, rate = Any(m, "rate"), samples = Any(m, "samples"), t = Any(m, "t") }, "motion");
                break;
            case "progress" when Any(m, "data") is { ValueKind: JsonValueKind.Object } data:   // live trainee progress → instructor
                var msg = data.EnumerateObject().ToDictionary(p => p.Name, p => (object)p.Value);
                msg["type"] = "progress"; msg["from"] = c.Id; msg.TryAdd("name", c.Name);
                Broadcast(msg, "progress");
                break;
        }
    }
}
