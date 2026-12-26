using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using Random = UnityEngine.Random;

namespace Ratha
{
    /// <summary>
    /// Everything that moves on the command base, and the events that can be started or that start by themselves: convoy,
    /// crew, crane, tanks firing on the range, driving, fire drill, drone, flypast, dust storm, scramble. The helicopter is in
    /// BaseHeli.cs. All positions are plan coordinates (see BaseWorld).
    /// </summary>
    public sealed partial class BaseLife
    {
        /// <summary>Something on the base that can be used by walking up to it.</summary>
        public sealed class Spot { public string Name, Use; public Func<Vector3> At; public float Reach = 3; public Action Run; public Func<bool> On = () => true; }

        private sealed class Target { public Transform T; public Vector3 At; public float Down; }
        private sealed class Shell { public Transform T; public Vector3 P, V; public float Age; public bool Mine; }
        private sealed class Walker { public Transform T; public Vector2[] Way; public float Speed, S, Length, Side; public bool Loop; }

        // place and heading of the twelve fleet vehicles; the letter says the type
        private const float In = -Mathf.PI / 2, Out = Mathf.PI / 2;
        private static readonly (string Id, float X, float Z, float A)[] Layout =
        {
            ("A01", -40, -17, In), ("B02", -24, -17, In), ("B01", -8, -17, In), ("B03", 8, -17, In), ("M01", 24, -17, In), ("A02", 40, -17, In),
            ("M02", -40, 13, Out), ("B04", -24, 13, Out), ("A03", 24, 13, Out), ("A04", 40, 13, Out), ("A05", -30, 44, In), ("M03", 30, 44, In),
        };

        public readonly List<Machine> Machines = new List<Machine>();
        public readonly Dictionary<string, Machine> Fleet = new Dictionary<string, Machine>();
        public readonly List<Spot> Spots = new List<Spot>();
        public readonly HashSet<string> Done = new HashSet<string>();     // tasks the visitor has completed
        public Vector3 Eye, Look = Vector3.forward;                       // the visitor's view, set by the page every frame
        public Action<string, string> Tell = (a, b) => { };
        public Action<Machine> Scanned = m => { };
        public Action Climb = () => { };
        public Action TaskDone = () => { };

        private readonly BaseWorld _world; private readonly BaseFx _fx; private readonly Transform _root;
        private float _time;

        private static float R(float a) => Random.Range(-a, a);
        private static Vector3 V(float x, float y, float z) => new Vector3(x, y, z);
        private float Far(Vector3 p) => Vector3.Distance(p, Eye);
        private static float Flat(float x, float z) => Mathf.Sqrt(x * x + z * z);
        private static float Smooth(float rate, float dt) => 1 - Mathf.Exp(-dt * rate);
        private void Task(string id) { if (Done.Add(id)) TaskDone(); }

        public BaseLife(BaseWorld world, BaseFx fx)
        {
            (_world, _fx) = (world, fx);
            _root = BaseWorld.Folder(world.Root, "Crew, aircraft and equipment");
            var pool = BaseWorld.Folder(world.Vehicles, "Fleet (live from the C# backend)");
            foreach (var (id, x, z, a) in Layout)
            {
                var m = Fleet[id] = Add(id[0] == 'A' ? "APC" : id[0] == 'B' ? "MBT" : "TRK", pool, id, x, z, a);
                m.FleetId = id;
            }
            var parade = BaseWorld.Folder(world.Vehicles, "Tank parade");
            for (int i = 0; i < 25; i++) Add("MBT", parade, "BASTION reserve " + (i + 1), -97 + i / 5 * 14.5f, 57 + i % 5 * 10, 0);
            var park = BaseWorld.Folder(world.Vehicles, "Carriers and trucks");
            for (int i = 0; i < 6; i++) { Add("APC", park, "ATLAS reserve " + (i + 1), 84, 55 + i * 10, Mathf.PI); Add("TRK", park, "MULE reserve " + (i + 1), 98, 55 + i * 10, Mathf.PI); }
            var range = BaseWorld.Folder(world.Vehicles, "Firing range");
            Add("MBT", range, "Range tank", 0, BaseWorld.RangeZ, In);
            for (int i = 0; i < 4; i++) _gunners.Add((Add("MBT", range, "Gunner " + (i + 1), new[] { -40, -20, 20, 40 }[i], BaseWorld.RangeZ, In), 5 + i * 3));
            var column = BaseWorld.Folder(world.Vehicles, "Convoy");
            foreach (var t in new[] { "APC", "MBT", "TRK", "TRK", "MBT", "APC" }) { var m = Add(t, column, "Convoy " + (_convoy.Count + 1), 0, -60, 0); m.AimLights = 1; _convoy.Add(m); }

            BuildRange(); BuildCrew(); BuildCrane(); BuildDrone(); BuildFire(); BuildJets(); BuildHeli();

            void Post(float x, float z, string name, string use, Action run) => Spots.Add(new Spot { Name = name, Use = use, At = () => V(x, 1.2f, z), Run = run });
            Post(-18.6f, 28.4f, "Scramble alarm", "sound it", Scramble);
            Post(18.6f, 28.4f, "Flypast radio", "call the aircraft", Flypast);
            Post(BaseWorld.Tower.x - 1.4f, BaseWorld.Tower.z - 4.4f, "Control tower", "take the lift to the top", () => { Climb(); Task("tower"); });
            Post(-10, 172, "Range control", "order a salvo", Salvo);
            Post(-3.4f, -26.2f, "Drone control", "scan the nearest vehicle", () => Scan(Nearest()));
            Post(3.4f, -26.2f, "Fire drill", "start an engine fire", () => StartFire(Nearest()));
            ConvoyTick(0); CraneTick(0); CrewTick(0);
        }

        private Machine Add(string type, Transform folder, string name, float x, float z, float a) { var m = Machine.Create(type, folder, name, x, z, a); Machines.Add(m); return m; }

        /// <summary>The fleet vehicle closest to the visitor.</summary>
        public Machine Nearest() => Fleet.Values.Where(m => m != Driven).OrderBy(m => Flat(m.X - Eye.x, m.Z - Eye.z)).First();

        /// <summary>Pushes a circle out of walls and vehicles; true if it touched something.</summary>
        public bool Push(ref float x, ref float z, float r, Machine skip = null, float height = 0)
        {
            bool hit = false;
            foreach (var b in _world.Blocks)
            {
                if (height > b.Top || x < b.X0 - r || x > b.X1 + r || z < b.Z0 - r || z > b.Z1 + r) continue;
                float w = x - b.X0 + r, e = b.X1 + r - x, n = z - b.Z0 + r, s = b.Z1 + r - z, least = Mathf.Min(Mathf.Min(w, e), Mathf.Min(n, s));
                if (least == w) x = b.X0 - r; else if (least == e) x = b.X1 + r; else if (least == n) z = b.Z0 - r; else z = b.Z1 + r;
                hit = true;
            }
            foreach (var m in Machines)
            {
                float dx = x - m.X, dz = z - m.Z;
                if (m == skip || m == Driven || Mathf.Abs(dx) + Mathf.Abs(dz) > 14 || height > 3) continue;
                float c = Mathf.Cos(m.A), s = -Mathf.Sin(m.A), f = dx * c + dz * s, q = -dx * s + dz * c, l = m.HalfLength + r, w = m.HalfWidth + r;
                if (Mathf.Abs(f) >= l || Mathf.Abs(q) >= w) continue;
                if (l - Mathf.Abs(f) < w - Mathf.Abs(q)) f = Mathf.Sign(f) * l; else q = Mathf.Sign(q) * w;
                x = m.X + f * c - q * s; z = m.Z + f * s + q * c; hit = true;
            }
            return hit;
        }

        // ---------- convoy on the ring road ----------
        private readonly List<Machine> _convoy = new List<Machine>();
        private float _road = 330, _pace = 7;
        /// <summary>The convoy drives itself; nobody can get in.</summary>
        public bool InConvoy(Machine m) => _convoy.Contains(m);
        private void ConvoyTick(float dt)
        {
            float want = _scramble > 0 ? 12 : 7;
            var p = BaseWorld.RoadAt(_road + 12);
            if (Driven && Flat(Driven.X - p.X, Driven.Z - p.Z) < 9 || Eye.y < 4 && Flat(Eye.x - p.X, Eye.z - p.Z) < 7) want = 0;   // gives way
            _pace += Mathf.Clamp(want - _pace, -6 * dt, 2 * dt); _road += _pace * dt;
            for (int i = 0; i < _convoy.Count; i++)
            {
                var m = _convoy[i]; var at = BaseWorld.RoadAt(_road - i * 19 + 2000);
                m.A = at.A; m.X = at.X - Mathf.Sin(-at.A) * 2.1f; m.Z = at.Z + Mathf.Cos(-at.A) * 2.1f;
                m.transform.localPosition = BaseWorld.Place(m.X, 0.012f * Mathf.Sin(_time * 9 + i), m.Z);
                m.transform.localRotation = BaseWorld.Heading(m.A) * Quaternion.Euler(0, 0, 0.25f * Mathf.Sin(_time * 5 + i * 2));
                if (_pace > 1 && Random.value < dt * 5 && Far(V(m.X, 0, m.Z)) < 170) _fx.Dust(V(m.X, 0, m.Z) - BaseWorld.Ahead(m.A) * 4, 0.8f);
            }
        }

        // ---------- firing range ----------
        private readonly List<(Machine Tank, float Wait)> _gunners = new List<(Machine, float)>();
        private readonly List<Target> _targets = new List<Target>();
        private readonly List<Shell> _shells = new List<Shell>();
        private Mesh _shell; private Material _tracer; private float _salvo;
        public int Hits { get; private set; }
        public int ShotsFired { get; private set; }
        public Vector3 TargetAt(int i) => _targets[i].At + Vector3.up * 2.5f;

        private void BuildRange()
        {
            var folder = BaseWorld.Folder(_root, "Targets"); var mat = BaseWorld.Surface(0.5f);
            foreach (var (x, z) in new[] { (-52, 262), (-30, 300), (-14, 246), (6, 286), (22, 330), (36, 256), (54, 296), (-6, 352), (-40, 372), (44, 380) })
            {
                var t = BaseWorld.Add(folder, "Target " + (_targets.Count + 1), BaseModels.Mesh("target"), mat).transform;
                var at = V(x, BaseWorld.GroundY(x, z), z);
                t.localPosition = BaseWorld.Place(at); t.localRotation = BaseWorld.Heading(In); t.localScale = Vector3.one * 1.35f;
                _targets.Add(new Target { T = t, At = at });
            }
            _shell = BaseModels.Shape(PrimitiveType.Sphere, Color.white, 1, 0, 0); _tracer = BaseWorld.Glow(); _tracer.SetVector("_Color", V(9, 4.5f, 1.2f));
        }

        /// <summary>The point the visitor is looking at: a target close to the middle of the view, or 170 m ahead.</summary>
        private Vector3 Aim()
        {
            float d = 170, best = 0.9965f; Vector3 at = Eye + Look * d;
            foreach (var t in _targets)
            {
                var to = t.At + Vector3.up * 2.5f - Eye; float c = Vector3.Dot(to.normalized, Look);
                if (t.Down > 0 || c <= best) continue;
                best = c; at = Eye + Look * to.magnitude;
            }
            return at;
        }

        private void Fire(Machine m, bool mine, float spread)
        {
            var (from, dir) = m.Muzzle();
            dir = (dir + V(R(spread), R(spread * 0.4f), 0)).normalized;
            if (mine)
            {
                var to = Aim() - from; to.y += 3.5f * Mathf.Pow(to.magnitude / 230, 2);   // allows for the drop of the shell
                if (Vector3.Dot(to.normalized, dir) > 0.98f) dir = to.normalized;
                ShotsFired++;
            }
            _fx.Shot(from, dir); m.Recoil = 1; Sound.Boom(mine ? 2 : Far(from), mine ? 1 : 0.8f);
            var t = BaseWorld.Add(_root, "Shell", _shell, _tracer, false).transform;
            t.localScale = V(3, 0.32f, 0.32f);
            _shells.Add(new Shell { T = t, P = from, V = dir * 230, Mine = mine });
        }

        private void RangeTick(float dt)
        {
            for (int i = 0; i < _gunners.Count; i++)
            {
                var (m, wait) = _gunners[i]; float before = wait; wait -= dt * (_salvo > 0 ? 6 : 1);
                if (before >= 1.6f && wait < 1.6f) { m.AimTurret = R(14); m.AimGun = Random.Range(0.2f, 2); }
                if (wait <= 0) { wait = Random.Range(7f, 16); if (m != Driven && m.Z > 150 && m.Muzzle().Dir.z > 0.35f) Fire(m, false, 0.012f); }   // only from the firing line
                _gunners[i] = (m, wait);
            }
            _salvo = Mathf.Max(0, _salvo - dt);

            for (int i = _shells.Count - 1; i >= 0; i--)
            {
                var s = _shells[i]; var p0 = s.P; s.Age += dt; s.V.y -= 7 * dt; s.P += s.V * dt; Vector3? boom = null;
                foreach (var t in _targets)
                {
                    if (t.Down > 0 || p0.z >= t.At.z || s.P.z < t.At.z) continue;
                    var at = Vector3.Lerp(p0, s.P, (t.At.z - p0.z) / (s.P.z - p0.z));
                    if (Mathf.Abs(at.x - t.At.x) > 3.4f || at.y < t.At.y - 0.5f || at.y > t.At.y + 5.4f) continue;
                    t.Down = 9; boom = t.At + V(0, 2, -0.5f);
                    if (!s.Mine) continue;
                    Hits++; Sound.Good(); if (Hits >= 3) Task("hits");
                    Tell($"TARGET HIT · {Flat(t.At.x - Eye.x, t.At.z - Eye.z):0} m", $"{Hits} hit{(Hits > 1 ? "s" : "")} so far");
                }
                float ground = BaseWorld.GroundY(s.P.x, s.P.z);
                if (boom == null && s.P.y < ground) boom = V(s.P.x, ground, s.P.z);
                if (boom is Vector3 b) { _fx.Explosion(b, 1.15f); Sound.Boom(Far(b), 0.9f); }
                if (boom != null || s.Age > 5) { UnityEngine.Object.Destroy(s.T.gameObject); _shells.RemoveAt(i); continue; }
                s.T.localPosition = BaseWorld.Place(s.P); s.T.localRotation = Quaternion.FromToRotation(Vector3.right, BaseWorld.Place(s.V));
            }
            foreach (var t in _targets)
            {
                if (t.Down <= 0) continue;
                t.Down = Mathf.Max(0, t.Down - dt);
                t.T.localRotation = BaseWorld.Heading(In) * Quaternion.Euler(0, 0, -83 * (t.Down > 8.6f ? (9 - t.Down) / 0.4f : Mathf.Min(1, t.Down / 0.8f)));
            }
        }

        public void Salvo() { _salvo = 9; Tell("SALVO ON THE RANGE", "Four tanks are firing, straight ahead of the hall."); }

        // ---------- driving ----------
        private static readonly Dictionary<string, (Vector3 Seat, float Top)> Cabs = new Dictionary<string, (Vector3, float)>
            { ["MBT"] = (new Vector3(-0.4f, 3.42f, 0.55f), 11), ["APC"] = (new Vector3(1.1f, 3, 0), 16), ["TRK"] = (new Vector3(2.7f, 3.75f, 0), 17) };
        public Machine Driven { get; private set; }
        public float Reload { get; private set; }
        /// <summary>How far the driven vehicle turned in the last frame, so the view can turn with it.</summary>
        public float Turned { get; private set; }
        private float _driven;
        public Vector3 Seat => Driven.Point(Cabs[Driven.Type].Seat.x, Cabs[Driven.Type].Seat.y, Cabs[Driven.Type].Seat.z);

        public void Drive(Machine m)
        {
            if (m == _blaze) { Sound.Bad(); Tell("ENGINE IS ON FIRE", "Put the fire out first."); return; }
            Driven = m; m.Engine = true; m.V = m.Turn = 0; m.AimTurret = m.AimGun = 0;
            Sound.Clunk();
            if (m.Limp < 0.5f) Tell("LIMP MODE", "The AI rates this vehicle not mission capable: it runs at a third of its power. Repair it first (R).");
        }

        /// <summary>One step at the wheel. stick: x right, y ahead, each -1 to 1.</summary>
        private void DriveTick(float dt, Vector2 stick)
        {
            Turned = 0;
            if (!Driven) { Sound.Loop("mine", "engine", 0); return; }   // fades out over several frames
            var m = Driven; m.AimLights = _world.NightNow > 0.5f || _world.Indoors > 0.5f ? 1 : 0;
            float top = Cabs[m.Type].Top * m.Limp * (BaseWorld.GroundY(m.X, m.Z) > 0.5f ? 0.8f : 1), want = stick.y >= 0 ? stick.y * top : stick.y * 4.5f;
            m.V += Mathf.Clamp(want - m.V, -(Mathf.Abs(want) < Mathf.Abs(m.V) ? 9 : 4.5f) * dt, 4.5f * dt);
            float rate = m.Type == "MBT" ? 0.75f : Mathf.Clamp(Mathf.Abs(m.V) / 5, 0, 0.62f);
            m.Turn += (-stick.x * rate * (m.V < -0.3f ? -1 : 1) - m.Turn) * Smooth(5, dt);
            Turned = m.Turn * dt; m.A += Turned;
            var ahead = BaseWorld.Ahead(m.A); float x0 = m.X, z0 = m.Z; bool bump = false;
            m.X += ahead.x * m.V * dt; m.Z += ahead.z * m.V * dt;
            foreach (var f in new[] { 2.3f, -2.3f })
            {
                float x = m.X + ahead.x * f, z = m.Z + ahead.z * f, x1 = x, z1 = z;
                if (!Push(ref x, ref z, m.HalfWidth, m)) continue;
                m.X += x - x1; m.Z += z - z1; bump = true;
            }
            m.X = Mathf.Clamp(m.X, -230, 230); m.Z = Mathf.Clamp(m.Z, -150, 415);
            if (bump && Mathf.Abs(m.V) > 1.5f) { Sound.Clunk(); m.V *= 0.35f; }
            _driven += Flat(m.X - x0, m.Z - z0); if (_driven > 150) Task("drive");
            m.Settle();
            if (Mathf.Abs(m.V) > 1.2f)
            {
                bool wet = m.X > -8 && m.X < 8 && m.Z > 11 && m.Z < 28; var side = V(-ahead.z, 0, ahead.x) * (Random.value < 0.5f ? 1.5f : -1.5f);
                var p = V(m.X, BaseWorld.GroundY(m.X, m.Z) + 0.2f, m.Z) - ahead * (3 * Mathf.Sign(m.V)) + side;
                if (wet && Random.value < dt * 40) _fx.Foam(p, V(R(0.4f), 0.6f, R(0.4f)));
                else if (!wet && Random.value < dt * 14 && (Mathf.Abs(m.X) > 48 || Mathf.Abs(m.Z) > 30)) _fx.Dust(p, 0.9f);
            }
            if (m.Type != "TRK")
            {
                var to = Aim() - m.Point(0, 2.3f, 0);
                m.AimTurret = Mathf.DeltaAngle(0, (Mathf.Atan2(-to.z, to.x) - m.A) * Mathf.Rad2Deg);
                m.AimGun = Mathf.Clamp(Mathf.Asin(to.normalized.y) * Mathf.Rad2Deg, -6, 17);
            }
            Reload = Mathf.Max(0, Reload - dt);
            Sound.Loop("mine", "engine", 0.5f, 0.8f + Mathf.Abs(m.V) / top * 0.9f + Mathf.Abs(m.Turn) * 0.3f);
        }

        public bool RangeClear => Driven && Driven.Type == "MBT" && Driven.Z >= 150 && Driven.Muzzle().Dir.z > 0.35f;

        public void Shoot()
        {
            if (!Driven) return;
            if (Driven.Type != "MBT") { Sound.Bad(); Tell("NO MAIN GUN", "Only the BASTION tanks can fire."); return; }
            if (!RangeClear) { Sound.Bad(); Tell("WEAPON SAFE", "Fire only from the range line, with the gun pointing past the ring road (north on the map)."); return; }
            if (Reload > 0) return;
            Reload = 2.2f; Fire(Driven, true, 0);
        }

        /// <summary>Out of the vehicle at once; returns where the driver now stands.</summary>
        public Vector3 GetOut()
        {
            var m = Driven; Driven = null; m.V = 0; m.Engine = false; m.AimTurret = m.AimGun = 0; m.AimLights = 0; m.Settle(); Sound.Clunk();
            BaseWorld.Headlamps(Vector3.zero, Vector3.right, 0);
            var ahead = BaseWorld.Ahead(m.A); float x = m.X + ahead.z * (m.HalfWidth + 1.5f), z = m.Z - ahead.x * (m.HalfWidth + 1.5f);
            Push(ref x, ref z, 0.4f);
            return V(x, BaseWorld.GroundY(x, z), z);
        }

        // ---------- crew ----------
        private readonly List<Walker> _walkers = new List<Walker>();
        private void BuildCrew()
        {
            var folder = BaseWorld.Folder(_root, "Crew"); var mat = BaseWorld.Surface(0.3f, crew: true); var mesh = BaseModels.Mesh("crew"); var block = new MaterialPropertyBlock();
            Transform Person(string name, float phase, float stride)
            {
                var r = BaseWorld.Add(folder, name, mesh, mat); block.SetVector("_Walk", new Vector4(phase, stride)); r.SetPropertyBlock(block); return r.transform;
            }
            void Walk(string name, float speed, float start, float side, bool loop, params float[] p)
            {
                var way = Enumerable.Range(0, p.Length / 2).Select(i => new Vector2(p[i * 2], p[i * 2 + 1])).ToArray();
                _walkers.Add(new Walker { T = Person(name, loop ? 0 : Random.value * 6, 1), Way = way, Speed = speed, S = start, Side = side, Loop = loop, Length = way.Skip(1).Select((q, i) => Vector2.Distance(q, way[i])).Sum() });
            }
            var ways = new[]
            {
                new float[] { -44, -7, 44, -7 }, new float[] { 40, 3, -40, 3 }, new float[] { -32, -24, -32, 24 }, new float[] { 32, -8, 32, 22 }, new float[] { -16, -24, -16, 6 }, new float[] { 16, 5, 16, -24 },
                new float[] { 10, 34, 10, 120 }, new float[] { -25, 40, -100, 44 }, new float[] { 48, 62, 48, 96 }, new float[] { 28, 122, -30, 122 }, new float[] { 74, 112, 20, 60 }, new float[] { -10, 170, -60, 172 }, new float[] { 60, 172, 10, 170 }, new float[] { -104, 104, -34, 104 },
            };
            for (int i = 0; i < ways.Length; i++) Walk("Crew member " + (i + 1), 1.2f + i % 4 * 0.12f, i * 17, 0, false, ways[i]);
            for (int i = 0; i < 18; i++) Walk("Platoon " + (i + 1), 1.5f, 40 - i / 3 * 1.5f, (i % 3 - 1) * 1.1f, true, -22, 46, -22, 112, 22, 112, 22, 46, -22, 46);
            var t = BaseWorld.Tower; int n = 1;
            foreach (var (x, y, z, a) in new[] { (-19.4f, 0f, -13f, 2.6f), (-36, 0, -13.2f, 0.4f), (4.4f, 0, -13.6f, 2.4f), (12, 0, -20, 0.3f), (27.4f, 0, -12.8f, 2.8f), (44, 0, -14, 3), (-28.6f, 0, 9.6f, 0.4f), (20.2f, 0, 11, 0.2f), (29, 0, 15, 3.2f), (-44, 0, 11, 0.3f), (t.x + 4.8f, t.y, t.z - 2.6f, 1.1f), (58, 0, 92, 1.5f), (-4.6f, 0, 169, -1.6f), (4.6f, 0, 169, -1.5f) })
            { var p = Person("Mechanic " + n++, 0, 0); p.localPosition = BaseWorld.Place(x, y, z); p.localRotation = BaseWorld.Heading(a); }
        }

        private void CrewTick(float dt)
        {
            foreach (var w in _walkers)
            {
                w.S += w.Speed * (_scramble > 0 && !w.Loop ? 2.4f : 1) * dt;
                float s = Mathf.Repeat(w.S, w.Loop ? w.Length : 2 * w.Length); bool back = !w.Loop && s > w.Length; if (back) s = 2 * w.Length - s;
                int k = 1; while (k < w.Way.Length - 1 && s > Vector2.Distance(w.Way[k], w.Way[k - 1])) { s -= Vector2.Distance(w.Way[k], w.Way[k - 1]); k++; }
                var u = (w.Way[k] - w.Way[k - 1]).normalized; var p = w.Way[k - 1] + u * s + new Vector2(-u.y, u.x) * w.Side;
                var d = p - new Vector2(Eye.x, Eye.z); if (d.magnitude < 1.1f && Eye.y < 3) p = new Vector2(Eye.x, Eye.z) + d.normalized * 1.1f;   // steps round the visitor
                w.T.localPosition = BaseWorld.Place(p.x, 0, p.y); w.T.localRotation = BaseWorld.Heading(Mathf.Atan2(-u.y, u.x) + (back ? Mathf.PI : 0));
            }
        }

        // ---------- crane, welder ----------
        private Transform _load; private float _crane = 20, _weld;
        private void BuildCrane() => _load = BaseWorld.Add(_root, "Turret on the crane", BaseModels.Mesh("MBT.farTurret"), BaseWorld.Surface(1, "MBT")).transform;
        private void CraneTick(float dt)
        {
            _crane += dt; float x = 34 * Mathf.Sin(_crane * 0.055f), z = -2 + 5 * Mathf.Sin(_crane * 0.09f), y = 7.6f + 1.4f * Mathf.Sin(_crane * 0.13f), sway = 0.02f * Mathf.Sin(_crane * 1.1f);
            _world.Crane.localPosition = V(x, 0, 0); _world.Trolley.localPosition = BaseWorld.Place(x, 0, z);
            _world.Ropes.localPosition = BaseWorld.Place(x, 14.5f, z); _world.Ropes.localScale = V(1, 14.5f - y - 1.35f, 1); _world.Hook.localPosition = BaseWorld.Place(x + sway, y + 1.15f, z);
            _load.localPosition = BaseWorld.Place(x + sway * 1.5f, y, z); _load.localRotation = Quaternion.Euler(0, -_crane * 2.9f, sway * 57);

            _weld += dt; var at = V(-26.35f, 1.35f, 9.4f); float d = Far(at);
            if (d < 60 && _weld % 5 < 3.2f && Random.value < dt * 14) { _fx.Sparks(at, d < 25 ? 6 : 2); if (d < 26) Sound.Zap(d); }
        }

        // ---------- inspection drone ----------
        private static readonly Vector3 DroneHome = new Vector3(-8.9f, 1.12f, -28.6f);
        private Transform _drone; private Vector3 _droneAt = DroneHome; private Machine _scan; private float _scanTime;
        private void BuildDrone()
        {
            _drone = BaseWorld.Add(_root, "Inspection drone", BaseModels.Mesh("drone"), BaseWorld.Surface(0.3f)).transform; _drone.localPosition = BaseWorld.Place(DroneHome);
            var lamp = BaseWorld.Add(_drone, "Lamp", _shell, BaseWorld.Glow(), false); lamp.transform.localPosition = V(0.2f, 0.08f, 0); lamp.transform.localScale = Vector3.one * 0.1f; BaseWorld.Tint(lamp, V(6, 1.6f, 0.4f));
        }
        public Machine Scanning => _scan;
        public void Scan(Machine m)
        {
            if (_scan) { Tell("DRONE IS BUSY", "It finishes the current scan first."); return; }
            _scan = m; _scanTime = 0; Tell("DRONE INSPECTION", "The drone flies round the vehicle and reads its sensors.");
        }
        private void DroneTick(float dt)
        {
            if (!_scan) _droneAt = Vector3.Lerp(_droneAt, DroneHome, Smooth(0.8f, dt));
            else
            {
                _scanTime += dt; float a = _scanTime * 0.62f, y = 0.4f + 3.1f * (0.5f - 0.5f * Mathf.Cos(_scanTime * 0.785f)), ground = BaseWorld.GroundY(_scan.X, _scan.Z);
                _droneAt = Vector3.Lerp(_droneAt, V(_scan.X + Mathf.Cos(a) * 6.4f, ground + 1.1f + y, _scan.Z + Mathf.Sin(a) * 6.4f), Smooth(_scanTime < 2 ? 1.6f : 6, dt));
                _drone.localRotation = BaseWorld.Heading(Mathf.Atan2(-(_scan.Z - _droneAt.z), _scan.X - _droneAt.x));
                BaseWorld.Scan(_scanTime > 1.6f ? V(_scan.X, ground + y, _scan.Z) : (Vector3?)null);
                if (_scanTime > 11) { BaseWorld.Scan(null); var m = _scan; _scan = null; Sound.Good(); Task("drone"); Scanned(m); }
            }
            _drone.localPosition = BaseWorld.Place(_droneAt);
            Sound.Loop("drone", "rotor", _scan || Vector3.Distance(_droneAt, DroneHome) > 0.4f ? 0.16f * Mathf.Min(1, 6 / Far(_droneAt)) : 0, 1.8f);
        }

        // ---------- engine fire ----------
        private Transform _bottle, _beam; private Machine _blaze; private Vector3 _fireAt, _bottleAt; private float _heat, _burning; private bool _alarmByFire;
        /// <summary>The visitor carries the extinguisher.</summary>
        public bool Holding { get; private set; }
        public bool Burning => _blaze;
        public float Heat => _heat;
        public Vector3 FireAt => _fireAt;

        private void BuildFire()
        {
            _bottle = BaseWorld.Add(_root, "Fire extinguisher", BaseModels.Mesh("extinguisher"), BaseWorld.Surface(0.3f)).transform; _bottle.gameObject.SetActive(false);
            var tube = BaseModels.Shape(PrimitiveType.Cylinder, Color.white, 1, 0, 0); var v = tube.vertices; tube.uv = v.Select(p => new Vector2(0, (p.y + 1) / 2)).ToArray();
            _beam = BaseWorld.NoMirror(BaseWorld.Add(_root, "Marker beam", tube, BaseWorld.Soft(2, V(0.55f, 0.2f, 0.055f), true), false)).transform; _beam.localScale = V(1, 8, 1); _beam.gameObject.SetActive(false);
            Spots.Add(new Spot { Name = "Fire extinguisher", Use = "take it", At = () => _bottleAt, On = () => _blaze && !Holding, Run = () => { Holding = true; Sound.Clunk(); Tell("AIM AT THE FLAMES", "Hold the left mouse button or Space to spray. Stay within 12 metres."); } });
        }

        public void StartFire(Machine m)
        {
            if (_blaze) return;
            _blaze = m; _fireAt = m.EngineBay; _heat = 1; _burning = 0; Holding = false;
            var ahead = BaseWorld.Ahead(m.A); _bottleAt = V(m.X, 0, m.Z) + ahead * 6.6f; _bottleAt.y = BaseWorld.GroundY(_bottleAt.x, _bottleAt.z);
            _bottle.localPosition = _beam.localPosition = BaseWorld.Place(_bottleAt); _beam.localPosition += Vector3.up * 8; _bottle.localRotation = Quaternion.identity; _bottle.localScale = Vector3.one * 1.35f;
            _bottle.gameObject.SetActive(true); _beam.gameObject.SetActive(true); _world.Alarm = true; _alarmByFire = true;
            Tell("ENGINE FIRE · " + m.Label, "Take the red extinguisher at the light beam, then aim at the flames.");
        }

        private void EndFire(bool byVisitor)
        {
            _blaze = null; Holding = false; _bottle.gameObject.SetActive(false); _beam.gameObject.SetActive(false); _alarmByFire = false; if (_scramble <= 0) _world.Alarm = false;
            if (byVisitor) { Sound.Good(); Task("fire"); }
            Tell("FIRE IS OUT", byVisitor ? $"{_burning:0} seconds. Well done." : "The crew put it out. Next time try to be faster.");
        }

        /// <summary>Puts the extinguisher down again.</summary>
        public void Drop() { if (!Holding) return; Holding = false; _bottle.localPosition = BaseWorld.Place(_bottleAt); _bottle.localRotation = Quaternion.identity; _bottle.localScale = Vector3.one * 1.35f; _beam.localPosition = BaseWorld.Place(_bottleAt) + Vector3.up * 8; }

        private void FireTick(float dt, bool trigger)
        {
            Sound.Loop("siren", "siren", _world.Alarm ? 0.1f : 0);
            Sound.Loop("fire", "fire", _blaze ? 0.7f * _heat * Mathf.Min(1, 7 / Far(_fireAt)) : 0);
            if (!_blaze) return;
            _burning += dt;
            if (Random.value < dt * 34 * _heat) _fx.Fire(_fireAt, 0.55f + 0.75f * _heat);
            if (Random.value < dt * 11) _fx.Smoke(_fireAt + Vector3.up * 0.8f, 0.5f + 0.5f * _heat);
            if (Holding)
            {
                var right = Vector3.Cross(Look, Vector3.up).normalized; var hand = Eye + Look * 0.66f + right * 0.27f + Vector3.down * 0.5f;   // plan axes are right-handed
                _bottle.localPosition = BaseWorld.Place(hand); _bottle.localRotation = BaseWorld.Heading(Mathf.Atan2(-Look.z, Look.x)); _bottle.localScale = Vector3.one * 0.6f;
                _beam.localPosition = BaseWorld.Place(_fireAt.x, 8, _fireAt.z);
                if (trigger)
                {
                    var nozzle = BaseWorld.Place(_bottle.TransformPoint(V(0.14f, 0.4f, 0)));
                    for (int i = 0; i < 2; i++) if (Random.value < dt * 40) _fx.Foam(nozzle, Look);
                    if (Random.value < dt * 4) Sound.Foam();
                    var to = _fireAt - Eye; float along = Vector3.Dot(to, Look), miss = Mathf.Sqrt(Mathf.Max(0, to.sqrMagnitude - along * along));
                    _heat += along > 0 && to.magnitude < 14 && miss < 1.9f ? -dt * 0.28f : dt * 0.02f;
                }
                else _heat += dt * 0.03f;
                _heat = Mathf.Min(1, _heat);
                if (_heat <= 0.02f) { EndFire(true); return; }
            }
            if (_burning > 150) EndFire(false);
        }

        // ---------- flypast, storm, scramble ----------
        private Transform _jets; private float _jetTime, _storm, _scramble;
        private readonly List<(float Wait, Action Run)> _later = new List<(float, Action)>();

        private void BuildJets()
        {
            _jets = BaseWorld.Folder(_root, "Flypast"); var mat = BaseWorld.Surface(0); var flame = BaseWorld.Glow(); flame.SetVector("_Color", V(7, 3.2f, 0.9f)); int n = 1;
            foreach (var (x, z) in new[] { (0, 0), (-15, 13), (-15, -13), (-30, 26), (-30, -26) })
            {
                BaseWorld.Add(_jets, "Aircraft " + n++, BaseModels.Mesh("jet"), mat).transform.localPosition = V(x, 0, z);
                var f = BaseWorld.Add(_jets, "Afterburner", _shell, flame, false).transform; f.localPosition = V(x - 7, 0, z); f.localScale = V(4.5f, 0.8f, 0.8f);
            }
            _jets.gameObject.SetActive(false);
        }

        public void Flypast() { if (_jetTime > 0) return; _jetTime = 9; _jets.gameObject.SetActive(true); Tell("FLYPAST", "Look up: five aircraft from behind the hall."); }
        public void Storm() { _storm = 26; Tell("DUST STORM", "Visibility is dropping. It passes in half a minute."); }
        public void Scramble()
        {
            if (_scramble > 0) return;
            _scramble = 34; _world.Alarm = true; Task("scramble"); Tell("SCRAMBLE", "All crews to their vehicles.");
            float t = 1.5f; foreach (var m in Fleet.Values) { _later.Add((t += 0.35f, () => { m.Engine = true; m.AimLights = 1; })); _later.Add((33, () => { if (m != Driven) { m.Engine = false; m.AimLights = 0; } })); }
            _later.Add((5, () => HeliTour())); _later.Add((9, () => _salvo = 9)); _later.Add((15, Flypast));
        }

        private void EventsTick(float dt)
        {
            for (int i = _later.Count - 1; i >= 0; i--)
            {
                var (wait, run) = _later[i];
                if (wait > dt) _later[i] = (wait - dt, run); else { _later.RemoveAt(i); run(); }
            }
            if (_scramble > 0 && (_scramble -= dt) <= 0 && !_alarmByFire) _world.Alarm = false;
            _storm = Mathf.Max(0, _storm - dt); _world.Storm = _storm > 4 ? 0.9f : 0;
            float dust = _world.StormNow;
            if (dust > 0.05f && _world.Indoors < 0.7f && Random.value < dt * 34 * dust) _fx.Streak(Eye + V(-14 + R(6), R(2.5f), R(14)), 16);
            Sound.Loop("wind", "wind", 0.05f * (1 - _world.Indoors) + 0.7f * dust * (1 - 0.6f * _world.Indoors));

            if (_jetTime > 0)
            {
                _jetTime -= dt; float k = 1 - _jetTime / 9; var p = V(Eye.x * 0.5f - 20 + 60 * k, 74 + 14 * Mathf.Sin(k * 3), -620 + 1300 * k);
                _jets.localPosition = BaseWorld.Place(p); _jets.localRotation = BaseWorld.Heading(In + 0.04f) * Quaternion.Euler(-5.7f * Mathf.Sin(k * 9), 0, 0);
                Sound.Loop("jets", "fire", _jetTime > 0 ? Mathf.Pow(Mathf.Min(1, 60 / Far(p)), 1.3f) : 0, 1.3f);
                if (_jetTime <= 0) _jets.gameObject.SetActive(false);
            }
            else Sound.Loop("jets", "fire", 0, 1.3f);
        }

        // ---------- the base by itself ----------
        private float _quiet = 30; private int _turn;
        private static readonly string[] Plan = { "jets", "heli", "salvo", "storm", "fire", "jets", "heli", "scramble" };
        /// <summary>Off for the self-test and the presenter, so nothing unexpected happens.</summary>
        public bool OwnEvents = true;

        public void Tick(float dt, Vector2 stick, float lift, bool trigger)
        {
            _time += dt;
            ConvoyTick(dt); RangeTick(dt); DriveTick(dt, stick); HeliTick(dt, stick, lift); CrewTick(dt); CraneTick(dt); DroneTick(dt); FireTick(dt, trigger); EventsTick(dt);
            Machine loud = null; float near = 70;
            foreach (var m in Machines)
            {
                m.Tick(dt);
                bool sick = m.Limp < 0.5f;
                if (!m.Engine && !sick) continue;
                float d = Flat(m.X - Eye.x, m.Z - Eye.z);
                if (sick && d < 70 && Random.value < dt * 4) _fx.Exhaust(m.EngineBay, 1);   // the AI says it is broken: it smokes
                if (!m.Engine) continue;
                if (d < 70 && Random.value < dt * 9) _fx.Exhaust(m.Exhaust, m.Limp < 0.5f ? 1 : 0);
                if (m != Driven && d < near) { near = d; loud = m; }
            }
            Sound.Loop("idle", "engine", loud ? 0.35f * Mathf.Min(1, 6 / Mathf.Max(1, near)) : 0, 0.9f);
            if (Driven)
            {
                var m = Driven; BaseWorld.Headlamps(m.Point(m.HalfLength, 1.5f, 0), (m.Point(20, 0.9f, 0) - m.Point(m.HalfLength, 1.5f, 0)).normalized, 3.2f * m.Lights);
            }
            if (!OwnEvents || _blaze || _scramble > 0 || (_quiet -= dt) > 0) return;
            _quiet = Random.Range(38f, 62);
            switch (Plan[_turn++ % Plan.Length])
            {
                case "jets": Flypast(); break;
                case "heli": HeliTour(); break;
                case "salvo": Salvo(); break;
                case "storm": if (_world.Indoors < 0.6f && !Flying) Storm(); break;
                case "fire": if (_world.Indoors > 0.4f && !Driven) StartFire(Nearest()); break;
                case "scramble": Scramble(); break;
            }
        }

        /// <summary>Silence and no loose ends when the page is left.</summary>
        public void Stop()
        {
            foreach (var id in new[] { "mine", "idle", "siren", "fire", "wind", "jets", "drone", "heli" }) Sound.Loop(id, "", 0);
            BaseWorld.Scan(null); BaseWorld.Headlamps(Vector3.zero, Vector3.right, 0);
        }
    }
}
