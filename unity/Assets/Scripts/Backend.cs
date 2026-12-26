using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

namespace Ratha
{
    /// <summary>
    /// Connection to the C# backend: REST calls plus a WebSocket for the live fleet feed and alerts.
    /// Everything is called from, and returns to, Unity's main thread.
    /// </summary>
    public static class Backend
    {
        public static string Url { get; private set; } = "http://localhost:5173";
        public static bool Online { get; private set; }
        public static Node Fleet { get; private set; } = Node.Parse("{}");
        public static readonly List<Node> Alerts = new List<Node>();

        public static event Action FleetChanged, AlertsChanged, OnlineChanged;
        /// <summary>One new alert, as it happens.</summary>
        public static event Action<Node> AlertRaised;
        /// <summary>A batch of accelerometer readings from a phone on the Sensor page (rate, samples).</summary>
        public static event Action<Node> Motion;

        private static readonly HttpClient Http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        private static ClientWebSocket _ws;
        private static CancellationTokenSource _stop;
        private static Task _lastSend = Task.CompletedTask;

        public static void Start(string url)
        {
            Url = url.TrimEnd('/');
            if (!Url.StartsWith("http")) Url = "http://" + Url;
            _stop = new CancellationTokenSource();
            _ = Listen(_stop.Token);
        }

        public static void Stop() { _stop?.Cancel(); _ws?.Abort(); }

        // ---------- REST ----------
        public static Task<Node> Get(string path) => Request(HttpMethod.Get, path, null);
        public static Task<Node> Post(string path, string json) => Request(HttpMethod.Post, path, json);

        private static async Task<Node> Request(HttpMethod method, string path, string json)
        {
            using var req = new HttpRequestMessage(method, Url + path);
            if (json != null) req.Content = new StringContent(json, Encoding.UTF8, "application/json");
            using var res = await Http.SendAsync(req);
            var body = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode) throw new HttpRequestException($"{method} {path}: {(int)res.StatusCode}");
            return Node.Parse(body);
        }

        // ---------- live feed ----------
        private static readonly HashSet<string> Topics = new HashSet<string>();

        /// <summary>Asks for (or stops) an extra feed. Asked again by itself after a lost connection.</summary>
        public static void Subscribe(string topic, bool on)
        {
            if (on) Topics.Add(topic); else Topics.Remove(topic);
            Send(Node.Obj("type", "sub", "topic", topic, "on", on));
        }

        /// <summary>Sends one WebSocket message; dropped when offline.</summary>
        public static void Send(string json)
        {
            if (!Online) return;
            var ws = _ws;
            var data = new ArraySegment<byte>(Encoding.UTF8.GetBytes(json));
            _lastSend = SendAfter(_lastSend, ws, data);   // a WebSocket allows one send at a time
        }

        private static async Task SendAfter(Task previous, WebSocket ws, ArraySegment<byte> data)
        {
            await previous;
            try { await ws.SendAsync(data, WebSocketMessageType.Text, true, _stop.Token); }
            catch (Exception e) when (e is WebSocketException || e is OperationCanceledException || e is ObjectDisposedException || e is InvalidOperationException) { /* the listener reconnects */ }
        }

        private static async Task Listen(CancellationToken stop)
        {
            var chunk = new byte[64 * 1024];
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    using var ws = _ws = new ClientWebSocket();
                    await ws.ConnectAsync(new Uri("ws" + Url.Substring(4) + "/ws"), stop);
                    SetOnline(true);
                    Send(Node.Obj("type", "hello", "name", "Unity bay", "role", "trainee", "device", "unity"));
                    foreach (var topic in Topics) Send(Node.Obj("type", "sub", "topic", topic, "on", true));
                    using var message = new MemoryStream();
                    while (true)
                    {
                        message.SetLength(0);
                        WebSocketReceiveResult r;
                        do
                        {
                            r = await ws.ReceiveAsync(new ArraySegment<byte>(chunk), stop);
                            message.Write(chunk, 0, r.Count);
                        } while (!r.EndOfMessage);
                        if (r.MessageType == WebSocketMessageType.Close) break;
                        // a mistake while a page draws the news is reported, but does not cost the connection
                        try { Handle(Node.Parse(Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length))); }
                        catch (Exception e) { Debug.LogException(e); }
                    }
                }
                catch (Exception e) when (!stop.IsCancellationRequested)
                {
                    if (!(e is WebSocketException || e is IOException || e is HttpRequestException)) Debug.LogException(e);
                }
                catch (OperationCanceledException) { return; }
                SetOnline(false);
                try { await Task.Delay(1500, stop); } catch (OperationCanceledException) { return; }
            }
        }

        private static void SetOnline(bool on)
        {
            if (Online == on) return;
            Online = on;
            OnlineChanged?.Invoke();
        }

        private static void Handle(Node m)
        {
            switch (m["type"].Str)
            {
                case "welcome":
                    Alerts.Clear();
                    Alerts.AddRange(m["alerts"].Items);
                    SetFleet(m["fleet"]);
                    AlertsChanged?.Invoke();
                    break;
                case "fleet": SetFleet(m["fleet"]); break;
                case "alert":
                    Alerts.Insert(0, m["alert"]);
                    if (Alerts.Count > 60) Alerts.RemoveAt(60);
                    AlertsChanged?.Invoke();
                    AlertRaised?.Invoke(m["alert"]);
                    break;
                case "motion": Motion?.Invoke(m); break;
            }
        }

        private static void SetFleet(Node fleet) { Fleet = fleet; FleetChanged?.Invoke(); }

        /// <summary>Reads the fleet again now, so a change made from here shows without waiting for the feed.</summary>
        public static async Task Refresh() => SetFleet(await Get("/api/fleet"));
    }

    /// <summary>Domain catalogue shared with the web app and the backend (Resources/kb.json).</summary>
    public static class Kb
    {
        public static readonly Node Root = Node.Parse(Resources.Load<TextAsset>("kb").text);
        private static readonly Dictionary<string, Node> Faults = ById("faults"), Components = ById("components"), Sensors = ById("sensors"), Procs = ById("procedures");

        private static Dictionary<string, Node> ById(string list)
        {
            var d = new Dictionary<string, Node>();
            foreach (var n in Root[list].Items) d[n["id"].Str] = n;
            return d;
        }

        public static Node Fault(string id) => Faults[id];
        public static Node Component(string id) => Components[id];
        public static Node Sensor(string id) => Sensors[id];
        public static Node Procedure(string id) => Procs[id];
        public static string PartName(string part) => Root["partLabels"][part].Str;
    }
}
