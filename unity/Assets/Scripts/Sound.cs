using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>All sounds of the app, computed at start-up so no audio files are needed.</summary>
    public static class Sound
    {
        private const int Rate = 22050;
        private static AudioSource _effects, _engine;
        private static AudioClip _click, _good, _bad, _alarm;

        public static bool On { get; private set; }

        public static void Init(GameObject host)
        {
            _effects = host.AddComponent<AudioSource>();
            _engine = host.AddComponent<AudioSource>();
            float Tone(float t, float hz) => Mathf.Sin(2 * Mathf.PI * hz * t);
            _click = Clip("click", 0.04f, t => Tone(t, 1500) * Mathf.Exp(-t * 130) * 0.35f);
            _good = Clip("good", 0.5f, t => (Tone(t, 660) * Mathf.Exp(-t * 9) + (t > 0.12f ? Tone(t, 990) * Mathf.Exp(-(t - 0.12f) * 8) : 0)) * 0.22f);
            _bad = Clip("bad", 0.28f, t => (Tone(t, 150) + 0.5f * Tone(t, 225)) * Mathf.Exp(-t * 7) * 0.35f);
            _alarm = Clip("alarm", 1.2f, t => Tone(t, (int)(t / 0.15f) % 2 == 0 ? 880 : 660) * Mathf.Clamp01((1.2f - t) * 8) * 0.2f);
            // diesel idle: whole numbers of cycles in two seconds, so the loop has no seam
            _engine.clip = Clip("engine", 2, t => (Tone(t, 32) + 0.7f * Tone(t, 48) + 0.5f * Tone(t, 64) + 0.25f * Tone(t, 128)) * (0.75f + 0.25f * Tone(t, 8)) * 0.3f);
            _engine.loop = true;
            _engine.volume = 0;
            _engine.Play();
            InitBase(host);
            Set(PlayerPrefs.GetInt("sound", 1) == 1);
        }

        private static AudioClip Clip(string name, float seconds, Func<float, float> wave)
        {
            var data = new float[(int)(seconds * Rate)];
            for (int i = 0; i < data.Length; i++) data[i] = wave(i / (float)Rate);
            var c = AudioClip.Create(name, data.Length, 1, Rate, false);
            c.SetData(data, 0);
            return c;
        }

        public static void Set(bool on)
        {
            On = on;
            AudioListener.volume = on ? 1 : 0;
            PlayerPrefs.SetInt("sound", on ? 1 : 0);
        }

        public static void Click() => _effects.PlayOneShot(_click);
        public static void Good() => _effects.PlayOneShot(_good);
        public static void Bad() => _effects.PlayOneShot(_bad);
        public static void Alarm() => _effects.PlayOneShot(_alarm);

        /// <summary>Engine note for the twin: higher at higher speed; null fades it out.</summary>
        public static void Engine(float? rpm)
        {
            _engine.volume = Mathf.MoveTowards(_engine.volume, rpm == null ? 0 : 0.25f, Time.deltaTime * 0.4f);
            if (rpm is float r) _engine.pitch = Mathf.Lerp(_engine.pitch, 0.6f + r / 2200, Time.deltaTime * 2);
        }

        // ---------- the command base ----------
        private static GameObject _host;
        private static AudioClip _boomNear, _boomFar, _clunk, _zap, _foam;
        private static readonly System.Collections.Generic.Dictionary<string, AudioClip> Kinds = new System.Collections.Generic.Dictionary<string, AudioClip>();
        private static readonly System.Collections.Generic.Dictionary<string, AudioSource> Loops = new System.Collections.Generic.Dictionary<string, AudioSource>();
        private static readonly AudioSource[] Guns = new AudioSource[6];
        private static int _gun;

        private static void InitBase(GameObject host)
        {
            _host = host; Loops.Clear(); Kinds.Clear();
            var rnd = new System.Random(7);
            // noise with everything above `hz` taken away
            Func<float> Noise(float hz) { float a = 1 - Mathf.Exp(-2 * Mathf.PI * hz / Rate), y = 0, z = 0; return () => { y += a * ((float)rnd.NextDouble() * 2 - 1 - y); z += a * (y - z); return z * Mathf.Sqrt(Rate / (hz * 4)); }; }
            float Tone(float t, float hz) => Mathf.Sin(2 * Mathf.PI * hz * t);
            void Loop(string kind, Func<float, float> wave)
            {
                const int n = Rate * 2, fade = Rate / 5;   // the end is blended into the start, so the loop has no seam
                var x = new float[n + fade]; for (int i = 0; i < x.Length; i++) x[i] = wave(i / (float)Rate);
                for (int i = 0; i < fade; i++) { float k = i / (float)fade; x[i] = x[i] * Mathf.Sqrt(k) + x[n + i] * Mathf.Sqrt(1 - k); }
                var c = AudioClip.Create(kind, n, 1, Rate, false); c.SetData(x.AsSpan(0, n).ToArray(), 0); Kinds[kind] = c;
            }
            Kinds["engine"] = _engine.clip;
            var blades = Noise(420); Loop("rotor", t => blades() * (0.18f + 0.62f * Mathf.Pow(1 - t * 12 % 1, 2)) * 0.8f);
            var gale = Noise(650); Loop("wind", t => gale() * (0.32f + 0.14f * Tone(t, 0.5f)));
            var roar = Noise(700); Loop("fire", t => roar() * 0.45f);
            Loop("siren", t => Mathf.Sin(2 * Mathf.PI * (620 * t - 230 / (2 * Mathf.PI * 0.5f) * Mathf.Cos(2 * Mathf.PI * 0.5f * t))) * 0.6f);
            AudioClip Boom(string name, float hz) { var blast = Noise(hz); var tail = Noise(110); return Clip(name, 3, t => Mathf.Clamp((blast() * Mathf.Exp(-t * 4) + Mathf.Sin(2 * Mathf.PI * (26 * t + 52 / 2.2f * (1 - Mathf.Exp(-t * 2.2f)))) * Mathf.Exp(-t * 3) + tail() * 0.4f * Mathf.Exp(-t * 1.3f)) * Mathf.Clamp01(t * 200), -1, 1)); }
            _boomNear = Boom("gun near", 1500); _boomFar = Boom("gun far", 320);
            var dull = Noise(500); _clunk = Clip("clunk", 0.25f, t => (dull() * Mathf.Exp(-t * 26) * 0.8f + Tone(t, 80) * Mathf.Exp(-t * 18)) * 0.6f);
            _zap = Clip("zap", 0.12f, t => ((float)rnd.NextDouble() * 2 - 1) * Mathf.Exp(-t * 30) * 0.4f);
            _foam = Clip("foam", 0.35f, t => ((float)rnd.NextDouble() * 2 - 1) * Mathf.Sin(Mathf.PI * t / 0.35f) * 0.2f);
            for (int i = 0; i < Guns.Length; i++) Guns[i] = host.AddComponent<AudioSource>();
        }

        public static void Clunk() => _effects.PlayOneShot(_clunk);
        public static void Foam() => _effects.PlayOneShot(_foam);
        public static void Zap(float metres) => _effects.PlayOneShot(_zap, 0.8f / (1 + metres * 0.25f));

        /// <summary>A gun or explosion: from far away it is quieter, duller and late (3 seconds per kilometre).</summary>
        public static void Boom(float metres, float size)
        {
            var s = Guns[_gun++ % Guns.Length];
            s.clip = metres > 110 ? _boomFar : _boomNear; s.volume = size * Mathf.Min(1, 30 / (14 + metres)); s.PlayDelayed(metres / 343);
        }

        /// <summary>Sets how loud a running sound is; 0 stops it.</summary>
        public static void Loop(string id, string kind, float volume, float pitch = 1)
        {
            if (!Loops.TryGetValue(id, out var s))
            {
                if (volume < 0.003f) return;
                s = Loops[id] = _host.AddComponent<AudioSource>(); s.loop = true; s.clip = Kinds[kind]; s.volume = 0;
            }
            s.volume = kind == "" ? 0 : Mathf.Lerp(s.volume, volume, 1 - Mathf.Exp(-Time.deltaTime * 8)); s.pitch = pitch;
            if (volume < 0.003f && s.volume < 0.01f) { if (s.isPlaying) s.Stop(); } else if (!s.isPlaying) s.Play();
        }

        /// <summary>For the self-test: a running sound can still be heard.</summary>
        public static bool Playing(string id) => Loops.TryGetValue(id, out var s) && s.isPlaying;

        /// <summary>Gives every button in a document a click.</summary>
        public static void Attach(VisualElement root) =>
            root.RegisterCallback<ClickEvent>(e => { if (e.target is Button) Click(); }, TrickleDown.TrickleDown);
    }
}
