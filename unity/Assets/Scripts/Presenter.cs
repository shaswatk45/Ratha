using System;
using System.Collections;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// Presenter mode (F5 or the Present button): a scripted story, one scene per press of Space.
    /// A fault develops, the AI finds it, the cause is confirmed, the vehicle is repaired and readiness recovers.
    /// Every scene uses the live backend; nothing is faked. Esc leaves, and the simulator's settings are put back.
    /// </summary>
    public sealed partial class App
    {
        private const string StoryVehicle = "B02", StoryFault = "COOL";

        private readonly struct Scene
        {
            public readonly string Title; public readonly Func<string> Text; public readonly Func<Task> Play;
            public Scene(string title, Func<string> text, Func<Task> play) { (Title, Text, Play) = (title, text, play); }
        }

        private List<Scene> _story;
        private int _scene = -1;
        private bool _changing;
        private double _speedBefore;
        private bool _randomBefore;
        private VisualElement _caption;   // made in BuildPresenter: the editor does not allow it while a component is being constructed

        public bool Presenting => _scene >= 0;
        public int StoryLength => Story.Count;

        private static string Name(Node v) => v?["name"].Str ?? "the vehicle";
        private string Readiness => Ui.Pct(Backend.Fleet["readiness"].Num);
        private static string FaultName => Kb.Fault(StoryFault)["name"].Str.ToLowerInvariant();

        private List<Scene> Story => _story ??= new List<Scene>
        {
            new Scene("The fleet this morning", () => $"Twelve vehicles are simulated and checked by the AI on the C# backend. Fleet readiness is {Readiness}. Watch {Name(Vehicle)}.", async () =>
            {
                VehicleId = StoryVehicle;
                await Backend.Post($"/api/vehicles/{StoryVehicle}/repair", "{}");
                await Backend.Post("/api/sim", Node.Obj("speed", 0.02, "randomFaults", false));
                await Backend.Refresh();
                if (Presenting) Go("fleet");   // the story may have been stopped meanwhile
            }),
            new Scene("A fault develops", () => $"{Name(Vehicle)} is losing coolant. Nobody has reported it, but the AI raises the alarm from the sensors alone. Readiness drops to {Readiness}.", async () =>
            {
                await Backend.Post($"/api/vehicles/{StoryVehicle}/inject", Node.Obj("fault", StoryFault, "d", 0.6));
                await Backend.Refresh();
                if (!Presenting) return;
                if (_page != _pages["fleet"]) Go("fleet");
                ((FleetPage)_pages["fleet"]).LookAt(StoryVehicle);
            }),
            new Scene("The digital twin explains", () => $"The AI is {Ui.Pct(Vehicle["topProb"].Num)} sure: {FaultName}. " +
                (Vehicle["rul"].IsNull ? "" : $"It predicts about {Vehicle["rul"]["mean"].Num:0} engine hours before failure, and shows which sensors gave it away."), () =>
            {
                Go("twin");
                ((TwinPage)_pages["twin"]).Show(Kb.Fault(StoryFault)["comp"].Str);
                return Task.CompletedTask;
            }),
            new Scene("Ask in plain words", () => "Anyone can ask why. The answer is written from this vehicle's live data and the repair manual, and it also works offline.", async () =>
            {
                var twin = (TwinPage)_pages["twin"];
                if (_page != twin) Go("twin");
                twin.ShowTab(2);
                await twin.Tools.Ask("Why is it failing?");
            }),
            new Scene("The crew's words confirm it", () => "The driver says: overheating, and a sweet smell. The Bayesian engine combines that with the sensor evidence and picks the next best test.", () =>
            {
                Go("diagnose");
                ((DiagnosePage)_pages["diagnose"]).Ask("Engine is overheating and there is a sweet smell");
                return Task.CompletedTask;
            }),
            new Scene("Guided repair", () => ((BayPage)_pages["bay"]).Active ? "The maintenance bay walks the trainee through every step, with the real part highlighted." : "Procedure complete. The vehicle goes back to service.", () =>
            {
                Go("bay");
                ((BayPage)_pages["bay"]).Begin(Kb.Fault(StoryFault)["proc"].Str, assess: false);
                StartCoroutine(PlayRepair(_scene));
                return Task.CompletedTask;
            }),
            new Scene("Back in service", () => $"{Name(Vehicle)} is {Vehicle["status"].Str} again and readiness is back to {Readiness}. The same bay can be walked in a phone VR headset.", async () =>
            {
                await Backend.Refresh();
                if (Presenting) Go("fleet");
            }),
        };

        /// <summary>Carries out the procedure at a pace the audience can follow.</summary>
        private IEnumerator PlayRepair(int scene)
        {
            var bay = (BayPage)_pages["bay"];
            while (_page == bay && bay.Active && _scene == scene)
            {
                bay.GoToPart();
                yield return Settle(bay);
                yield return new WaitForSeconds(1.4f);
                if (_page == bay && bay.Active && _scene == scene) bay.PerformStep();
                yield return new WaitForSeconds(0.8f);
            }
        }

        private void BuildPresenter()
        {
            _caption = Ui.Box("caption");
            _caption.visible = false;
            _stage.Add(_caption);
            var present = Ui.Btn("Present (F5)", "rail-tool", () => { if (Presenting) StopStory(); else StartStory(); });
            Button sound = null;
            sound = Ui.Btn(SoundText, "rail-tool", () => { Sound.Set(!Sound.On); sound.text = SoundText; });
            _rail.Add(Ui.Box("grow"));
            _rail.Add(present);
            _rail.Add(sound);
        }

        private static string SoundText => Sound.On ? "Sound: on" : "Sound: off";

        public void StartStory()
        {
            if (!Backend.Online) { Toast("Start the backend first: npm run backend"); return; }
            if (Presenting) return;
            _speedBefore = Backend.Fleet["speed"].Num;
            _randomBefore = Backend.Fleet["randomFaults"].Bool;
            _ = Show(0);
        }

        /// <summary>Goes to the next scene; after the last one the story ends.</summary>
        public void NextScene()
        {
            if (!Presenting || _changing) return;
            var bay = (BayPage)_pages["bay"];
            while (_page == bay && bay.Active) bay.PerformStep();   // pressed during the repair: finish it now
            if (_scene + 1 < Story.Count) _ = Show(_scene + 1); else StopStory();
        }

        private async Task Show(int scene)
        {
            _changing = true;
            _scene = scene;
            try
            {
                var pending = _repairs;   // the repair at the end of the procedure must reach the backend first
                _repairs = Task.CompletedTask;
                await pending;
                await Story[scene].Play();
                RenderCaption();
            }
            catch (Exception e) when (e is System.Net.Http.HttpRequestException || e is TaskCanceledException)
            {
                Toast("Backend not reachable: " + e.Message);
                _scene = -1; _caption.visible = false;
            }
            finally { _changing = false; }
        }

        public async void StopStory()
        {
            if (!Presenting) return;
            _scene = -1;
            _caption.visible = false;
            try { await Backend.Post("/api/sim", Node.Obj("speed", _speedBefore, "randomFaults", _randomBefore)); }
            catch (Exception e) when (e is System.Net.Http.HttpRequestException || e is TaskCanceledException) { /* backend already gone */ }
        }

        private Task _repairs = Task.CompletedTask;
        /// <summary>Lets the presenter wait for work a page has sent to the backend.</summary>
        public void Track(Task work) => _repairs = work;

        private void RenderCaption()
        {
            if (!Presenting || Vehicle == null) return;
            _caption.Clear();
            _caption.Add(Ui.Box("caption-head", Ui.Text($"{_scene + 1} / {Story.Count}", "caption-count"), Ui.Text(Story[_scene].Title.ToUpperInvariant(), "caption-title"), Ui.Box("grow"),
                Ui.Text(_scene + 1 < Story.Count ? "SPACE next  ·  ESC stop" : "SPACE finish", "caption-hint")));
            _caption.Add(Ui.Text(Story[_scene].Text(), "caption-text"));
            _caption.visible = true;
            _caption.BringToFront();
        }

        private void PresenterKeys()
        {
            if (Input.GetKeyDown(KeyCode.F5)) StartStory();
            if (!Presenting || _root.panel.focusController.focusedElement is TextField) return;
            if (Input.GetKeyDown(KeyCode.Space) || Input.GetKeyDown(KeyCode.PageDown)) NextScene();   // PageDown: presentation clickers
            else if (Input.GetKeyDown(KeyCode.Escape) && !Rig.Stereo) StopStory();   // in the headset view Esc first leaves that
        }
    }
}
