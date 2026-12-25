using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>All sounds of the app, computed at start-up so no audio files are needed.</summary>
    public static class Sound
    {
        private const int Rate = 44100;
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

        /// <summary>Gives every button in a document a click.</summary>
        public static void Attach(VisualElement root) =>
            root.RegisterCallback<ClickEvent>(e => { if (e.target is Button) Click(); }, TrickleDown.TrickleDown);
    }
}
