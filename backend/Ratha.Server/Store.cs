using System.Text.Json;
using System.Text.Json.Nodes;

namespace Ratha.Server;

/// <summary>
/// Small JSON-file database (data/db.json) holding work orders, defects and training results.
/// Records are free-form objects, newest first. Same file and layout as the Node backend.
/// </summary>
public sealed class Store
{
    private const int MaxResults = 500;
    private readonly object _gate = new();
    private readonly string _file;
    private readonly JsonObject _db;

    public Store(string file)
    {
        _file = file;
        _db = File.Exists(file) ? JsonNode.Parse(File.ReadAllText(file))!.AsObject() : [];
        foreach (var name in new[] { "workorders", "defects", "results" }) _db[name] ??= new JsonArray();
    }

    private JsonArray List(string name) => _db[name]!.AsArray();

    public string ReadAll(string name) { lock (_gate) return List(name).ToJsonString(); }

    private void Save()
    {
        // write to a side file first so a crash cannot leave a half-written database
        var tmp = _file + ".tmp";
        File.WriteAllText(tmp, _db.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        File.Move(tmp, _file, overwrite: true);
    }

    /// <summary>Adds a record. `complete` fills in the id and defaults, given the number of existing records.</summary>
    public JsonObject Add(string name, JsonObject record, Action<JsonObject, int> complete)
    {
        lock (_gate)
        {
            var list = List(name);
            complete(record, list.Count);
            list.Insert(0, record);
            while (name == "results" && list.Count > MaxResults) list.RemoveAt(list.Count - 1);
            Save();
            return record.DeepClone().AsObject();
        }
    }

    public JsonObject? UpdateWorkOrder(string id, JsonObject changes)
    {
        lock (_gate)
        {
            var wo = List("workorders").Select(n => n!.AsObject()).FirstOrDefault(w => Text(w, "id") == id);
            if (wo == null) return null;
            foreach (var (k, v) in changes) if (k != "id") wo[k] = v?.DeepClone();
            Save();
            return wo.DeepClone().AsObject();
        }
    }

    /// <summary>Marks a vehicle's open work orders as done, for one fault or for all of them.</summary>
    public void CloseWorkOrders(string vehicle, string? fault)
    {
        lock (_gate)
        {
            bool changed = false;
            foreach (var w in List("workorders").Select(n => n!.AsObject()))
            {
                if (Text(w, "vehicle") != vehicle || (fault != null && Text(w, "fault") != fault) || Text(w, "status") == "done") continue;
                w["status"] = "done";
                w["closed"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                changed = true;
            }
            if (changed) Save();
        }
    }

    /// <summary>A string property, or null when it is missing or not a string.</summary>
    public static string? Text(JsonObject o, string key) => o[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}
