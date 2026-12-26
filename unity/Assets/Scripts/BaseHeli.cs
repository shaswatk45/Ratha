using System.Linq;
using UnityEngine;
using Random = UnityEngine.Random;

namespace Ratha
{
    /// <summary>
    /// The helicopter. Parked, on a tour round the base by itself, or flown by the visitor. Getting out always works, at once.
    /// </summary>
    public sealed partial class BaseLife
    {
        private const float ParkedHeading = -2.2f, TourTime = 58;
        private Transform _heli, _rotor, _tail; private Renderer _disc;
        private Vector3 _heliAt = BaseWorld.Pad, _heliV, _join; private float _heliA = ParkedHeading, _roll, _pitch, _spin, _tour, _air; private bool _up;
        private Vector3[] _route; private float[] _along;

        /// <summary>The visitor is on board.</summary>
        public bool Flying { get; private set; }
        /// <summary>The helicopter follows the tour by itself; otherwise the visitor has the controls.</summary>
        public bool OnTour { get; private set; }
        public Vector3 HeliAt => _heliAt;
        public float HeliHeading => _heliA;
        public float HeliHeight => _heliAt.y - BaseWorld.GroundY(_heliAt.x, _heliAt.z);
        public float HeliSpeed => _heliV.magnitude;
        /// <summary>How far the helicopter turned on the tour in the last frame, so the view can turn with it.</summary>
        public float HeliTurned { get; private set; }
        public Vector3 HeliSeat => BaseWorld.Place(_heli.TransformPoint(OnTour ? new Vector3(0.5f, 2.15f, -1.75f) : new Vector3(3.3f, 2.05f, 0)));

        private void BuildHeli()
        {
            var mat = BaseWorld.Surface(0.3f);
            _heli = BaseWorld.Add(_root, "Helicopter", BaseModels.Mesh("heli"), mat).transform;
            _rotor = BaseWorld.Add(_heli, "Main rotor", BaseModels.Mesh("rotor"), mat).transform; _rotor.localPosition = new Vector3(0, 4.05f, 0);
            _tail = BaseWorld.Add(_heli, "Tail rotor", BaseModels.Mesh("tail"), mat).transform; _tail.localPosition = new Vector3(-7.3f, 3.3f, -0.2f);
            _disc = BaseWorld.NoMirror(Scenery.Disc(_heli, 5.7f, BaseWorld.Soft(3, Vector4.zero, false)).GetComponent<Renderer>()); _disc.transform.localPosition = new Vector3(0, 4.06f, 0); _disc.name = "Rotor disc";
            Spots.Add(new Spot { Name = "Helicopter", Use = "climb in and fly", Reach = 7, At = () => _heliAt + Vector3.up * 1.5f, On = () => !_up || HeliHeight < 1, Run = () => Board() });

            // a smooth curve through the points (centripetal Catmull-Rom), measured so the speed can be steady
            var p = new[] { V(62, 0, 78), V(62.5f, 13, 80), V(56, 25, 106), V(2, 31, 158), V(-64, 36, 176), V(-126, 40, 100), V(-128, 42, 0), V(-60, 40, -82), V(46, 40, -78), V(122, 38, -12), V(108, 28, 56), V(80, 15, 76), V(63, 7, 78), V(62, 0, 78) };
            _route = Enumerable.Range(0, 401).Select(i => { float t = i / 400f * (p.Length - 1); int k = Mathf.Min((int)t, p.Length - 2); return Curve(k > 0 ? p[k - 1] : 2 * p[0] - p[1], p[k], p[k + 1], k + 2 < p.Length ? p[k + 2] : 2 * p[k + 1] - p[k], t - k); }).ToArray();
            _along = new float[_route.Length]; for (int i = 1; i < _route.Length; i++) _along[i] = _along[i - 1] + Vector3.Distance(_route[i], _route[i - 1]);
            PoseHeli();
        }

        private static Vector3 Curve(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float t)
        {
            float t1 = Mathf.Sqrt(Mathf.Max(1e-3f, Vector3.Distance(a, b))), t2 = t1 + Mathf.Sqrt(Mathf.Max(1e-3f, Vector3.Distance(b, c))), t3 = t2 + Mathf.Sqrt(Mathf.Max(1e-3f, Vector3.Distance(c, d)));
            t = Mathf.Lerp(t1, t2, t);
            Vector3 Mix(Vector3 p, Vector3 q, float s, float e) => Vector3.LerpUnclamped(p, q, (t - s) / (e - s));
            Vector3 ab = Mix(a, b, 0, t1), bc = Mix(b, c, t1, t2), cd = Mix(c, d, t2, t3);
            return Mix(Mix(ab, bc, 0, t2), Mix(bc, cd, t1, t3), t1, t2);
        }

        private Vector3 RouteAt(float k)
        {
            float s = Mathf.Clamp01(k) * _along[_along.Length - 1]; int i = System.Array.BinarySearch(_along, s); if (i < 0) i = ~i;
            if (i <= 0) return _route[0];
            i = Mathf.Min(i, _route.Length - 1);
            return Vector3.Lerp(_route[i - 1], _route[i], Mathf.InverseLerp(_along[i - 1], _along[i], s));
        }
        private static float Ease(float k) => k * k * (3 - 2 * k);

        private void Park() { _heliAt = BaseWorld.Pad; _heliA = ParkedHeading; _heliV = _join = Vector3.zero; _roll = _pitch = 0; }

        /// <summary>Lowest height at a place: the ground, or the top of the building that stands there.</summary>
        private float HeliFloor(float x, float z)
        {
            float y = BaseWorld.GroundY(x, z);
            if (Mathf.Abs(x) < BaseWorld.HallX + 6 && Mathf.Abs(z) < BaseWorld.HallZ + 6) y = BaseWorld.HallTop + 2.5f;
            foreach (var b in _world.Blocks) if (x > b.X0 - 6 && x < b.X1 + 6 && z > b.Z0 - 6 && z < b.Z1 + 6) y = Mathf.Max(y, b.Top + 1);
            return y;
        }

        /// <summary>The helicopter flies its round without the visitor.</summary>
        public void HeliTour()
        {
            if (_up || Flying || Flat(_heliAt.x - BaseWorld.Pad.x, _heliAt.z - BaseWorld.Pad.z) > 3) return;
            Park(); _up = OnTour = true; _tour = -4.5f;
            Tell("HELICOPTER TAKING OFF", "From the helipad in the yard.");
        }

        /// <summary>Climb in. Nothing moves until a key is pressed.</summary>
        public void Board()
        {
            if (Flying) return;
            if (_up && _heliAt.y > 1 || Far(_heliAt) > 15) Park();
            _up = Flying = true; OnTour = false; _air = 0; _heliV = Vector3.zero; Sound.Clunk();
            Tell("YOU ARE THE PILOT", "Hold Space to climb, then W to fly ahead. E or Esc: get out, any time.");
        }

        /// <summary>Guided tour or your own hands on the controls.</summary>
        public void SwapPilot()
        {
            if (!Flying) return;
            Sound.Click(); OnTour = !OnTour; _heliV = Vector3.zero;
            if (!OnTour) { Tell("YOU HAVE CONTROL", "W ahead, A and D turn, Space climbs, Shift descends."); return; }
            float best = 0, near = 1e9f;
            if (_heliAt.y > 2) for (int i = 0; i <= 90; i++) { float d = Vector3.Distance(RouteAt(Ease(i / 100f)), _heliAt); if (d < near) { near = d; best = i / 100f; } }
            _tour = best > 0 ? best * TourTime : -1.5f; _join = _heliAt - RouteAt(Ease(best));
            Tell("GUIDED TOUR", "T: fly it yourself. E or Esc: get out.");
        }

        /// <summary>Out at once: beside the helicopter if it stands on the ground, otherwise back at the pad.</summary>
        public Vector3 LeaveHeli()
        {
            if (HeliHeight > 1.2f || HeliFloor(_heliAt.x, _heliAt.z) > 3) Park();
            if (_air > 12) Task("heli");
            _up = Flying = OnTour = false; _roll = _pitch = 0; _heliV = Vector3.zero; _heliAt.y = BaseWorld.GroundY(_heliAt.x, _heliAt.z); PoseHeli(); Sound.Clunk();
            var ahead = BaseWorld.Ahead(_heliA); float x = _heliAt.x + ahead.x * 1.5f - ahead.z * 4.2f, z = _heliAt.z + ahead.z * 1.5f + ahead.x * 4.2f;
            Push(ref x, ref z, 0.42f);
            return V(x, BaseWorld.GroundY(x, z), z);
        }

        private void PoseHeli()
        {
            _heli.localPosition = BaseWorld.Place(_heliAt);
            _heli.localRotation = BaseWorld.Heading(_heliA) * Quaternion.Euler(0, 0, _pitch * Mathf.Rad2Deg) * Quaternion.Euler(-_roll * Mathf.Rad2Deg, 0, 0);
        }

        /// <summary>stick: x turn, y ahead; lift: 1 climb, -1 descend. The nose follows the view.</summary>
        private void HeliTick(float dt, Vector2 stick, float lift)
        {
            HeliTurned = 0;
            _spin += ((_up ? 1 : 0) - _spin) * Smooth(0.8f, dt);
            if (_spin > 0.01f) { _rotor.Rotate(0, dt * 1950 * _spin, 0, Space.Self); _tail.Rotate(0, 0, dt * 3400 * _spin, Space.Self); BaseWorld.Tint(_disc, new Vector4(0.02f, 0.02f, 0.016f, 0.32f * _spin)); }
            if (_up && !OnTour)
            {
                float low = HeliFloor(_heliAt.x, _heliAt.z), h = _heliAt.y - low, free = Mathf.Clamp01(h / 6);
                var ahead = V(Look.x, 0, Look.z).normalized;
                float climb = lift * 11 * _spin; if (stick.y > 0.1f && h < 6 && lift >= 0) climb = Mathf.Max(climb, 5 * _spin);   // W alone lifts off too
                var want = ahead * (stick.y * (stick.y > 0 ? 32 : 14) * free);
                _heliV.x += (want.x - _heliV.x) * Smooth(1.3f, dt); _heliV.z += (want.z - _heliV.z) * Smooth(1.3f, dt); _heliV.y += (climb - _heliV.y) * Smooth(2.2f, dt);
                float over = HeliFloor(_heliAt.x + _heliV.x * 0.9f, _heliAt.z + _heliV.z * 0.9f); bool wall = _heliAt.y < over - 1 && over > 3;   // climbs over what is in the way
                _heliAt += V(_heliV.x * (wall ? 0.15f : 1), _heliV.y, _heliV.z * (wall ? 0.15f : 1)) * dt;
                _heliAt.x = Mathf.Clamp(_heliAt.x, -230, 230); _heliAt.z = Mathf.Clamp(_heliAt.z, -150, 415); _heliAt.y = Mathf.Min(95, _heliAt.y);
                if (wall) _heliAt.y = Mathf.Min(over + 1, _heliAt.y + 15 * dt);
                float under = HeliFloor(_heliAt.x, _heliAt.z); if (_heliAt.y < under) { _heliAt.y = Mathf.Min(under, _heliAt.y + 16 * dt); _heliV.y = Mathf.Max(0, _heliV.y); }
                float turn = 0;
                if (h > 0.4f) { _air += dt; if (_air > 12) Task("heli"); turn = Mathf.Clamp(Mathf.DeltaAngle(_heliA * Mathf.Rad2Deg, Mathf.Atan2(-ahead.z, ahead.x) * Mathf.Rad2Deg) * Mathf.Deg2Rad, -1.4f * dt, 1.4f * dt); _heliA += turn; }
                var nose = BaseWorld.Ahead(_heliA); float along = _heliV.x * nose.x + _heliV.z * nose.z;
                _pitch = Mathf.Lerp(_pitch, -Mathf.Clamp(along / 32, -1, 1) * 0.2f, dt * 2.5f); _roll = Mathf.Lerp(_roll, dt > 0 ? Mathf.Clamp(-turn / dt * 0.3f, -0.4f, 0.4f) * Mathf.Clamp01(along / 12) : 0, dt * 2.5f);
            }
            else if (_up)
            {
                _tour += dt; float k = Mathf.Clamp01(_tour / TourTime);
                if (_tour > 0)
                {
                    if (Flying) { _air += dt; if (_air > 12) Task("heli"); }
                    var p = RouteAt(Ease(k)); var d = RouteAt(Mathf.Min(1, Ease(k) + 0.012f)) - p; _join *= Mathf.Exp(-dt * 0.5f); p += _join;
                    _heliV = dt > 0 ? (p - _heliAt) / dt : Vector3.zero; _heliAt = p; float turn = 0;
                    if (Flat(d.x, d.z) > 0.5f) { turn = Mathf.Clamp(Mathf.DeltaAngle(_heliA * Mathf.Rad2Deg, Mathf.Atan2(-d.z, d.x) * Mathf.Rad2Deg) * Mathf.Deg2Rad, -0.7f * dt, 0.7f * dt); _heliA += turn; HeliTurned = turn; }
                    _roll = Mathf.Lerp(_roll, dt > 0 ? Mathf.Clamp(-turn / dt * 0.5f, -0.35f, 0.35f) : 0, dt * 2); _pitch = Mathf.Lerp(_pitch, -Mathf.Clamp01(Flat(_heliV.x, _heliV.z) / 40) * 0.16f, dt * 2);
                }
                if (k >= 1)
                {
                    Park();
                    if (Flying) { OnTour = false; Tell("BACK ON THE PAD", "Space: take off yourself. E: get out."); } else _up = OnTour = false;
                }
            }
            if (_up && HeliHeight < 9 && Random.value < dt * 22 * _spin) { float a = Random.value * 6.28f; float x = _heliAt.x + Mathf.Cos(a) * 5, z = _heliAt.z + Mathf.Sin(a) * 5; _fx.Dust(V(x, BaseWorld.GroundY(x, z), z), 1.2f, Mathf.Cos(a) * 7, Mathf.Sin(a) * 7); }
            PoseHeli();
            Sound.Loop("heli", "rotor", _spin * Mathf.Min(0.8f, 14 / (8 + Far(_heliAt))) * (Flying ? 0.6f : 1));
        }
    }
}
