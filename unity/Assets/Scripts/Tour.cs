using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// The -tour self-test. Saves a screenshot of every page, carries out a procedure with real pointer events,
    /// and checks that the part for every step of every procedure can be clicked on every vehicle type.
    /// The result is written to report.txt in the same folder; exit code 0 means everything passed.
    /// </summary>
    public sealed partial class App
    {
        private IEnumerator Tour(string folder)
        {
            Directory.CreateDirectory(folder);
            AudioListener.volume = 0;   // runs unattended
            var report = new System.Text.StringBuilder();
            int failures = 0;
            void Check(bool ok, string what) { if (!ok) failures++; report.AppendLine((ok ? "PASS  " : "FAIL  ") + what); }
            IEnumerator Shot(string name, float wait)
            {
                yield return new WaitForSeconds(wait);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, name + ".png"));
                yield return new WaitForSeconds(0.4f);
            }

            for (float t = 0; !Backend.Online && t < 20; t += Time.deltaTime) yield return null;
            Check(Backend.Online, "connected to " + Backend.Url);
            report.AppendLine($"INFO  {SystemInfo.graphicsDeviceName}, {SystemInfo.graphicsMemorySize} MB, {Quality} quality, {Screen.width}x{Screen.height}");
            var twin = (TwinPage)_pages["twin"];
            var dx = (DiagnosePage)_pages["diagnose"];
            var bay = (BayPage)_pages["bay"];
            yield return Shot("01-fleet", 2.5f);
            Go("twin");
            yield return Shot("02-twin", 2.5f);
            twin.Toggle("xray"); twin.Toggle("explode");
            yield return Shot("03-twin-exploded", 3);
            twin.Toggle("xray"); twin.Toggle("explode");

            // copilot, what-if and phone link
            twin.ShowTab(2);
            yield return Wait(twin.Tools.Ask("Why is it failing?"));
            Check(twin.Tools.Answer.Contains(Vehicle["name"].Str) || twin.Tools.Answer.Length > 40, "copilot answers about the vehicle: " + twin.Tools.Answer);
            yield return Shot("10-twin-ask", 0.5f);
            VehicleId = "A01";
            Go("twin");
            twin.ShowTab(1);
            yield return new WaitForSeconds(1.5f);
            yield return Wait(twin.Tools.Imagine(8));
            Check(twin.Tools.Imagined != "NOM", "what-if: a worn sensor makes the AI name a fault (" + twin.Tools.Imagined + ")");
            yield return Shot("10-twin-whatif", 1);
            twin.ShowTab(0);
            VehicleId = "B01";

            // presenter mode, pressing Space through every scene
            StartStory();
            for (int i = 0; i < StoryLength; i++)
            {
                while (_changing || !Presenting) yield return null;
                if (_page == dx)
                {
                    for (float t = 0; !dx.Answered && t < 8; t += Time.deltaTime) yield return null;
                    Check(dx.Answered, "story: the diagnosis is on screen");
                }
                yield return Shot("11-story-" + (i + 1), _page == bay ? 7 : 2.5f);
                var v = Backend.Fleet["vehicles"].Items.First(x => x["id"].Str == StoryVehicle);
                if (i == 0) Check(v["status"].Str == "FMC", "story starts with a healthy vehicle");
                if (i == 1) Check(v["status"].Str != "FMC" && v["top"].Str == StoryFault, "story: the AI finds the planted fault");
                if (i == StoryLength - 1) Check(v["status"].Str == "FMC", "story ends with the vehicle back in service");
                NextScene();
            }
            Check(!Presenting, "story ends after the last scene");
            VehicleId = "B01";
            Go("diagnose");
            dx.Ask("Engine is overheating and there is a sweet smell, no black smoke");
            yield return Shot("04-diagnose", 2.5f);
            Go("bay");
            yield return Shot("05-bay", 1.5f);

            // one procedure, assessed, using the pointer: a wrong part first, then the right one at each step
            bay.Begin("P-COOL-02", assess: true);
            yield return Settle(bay);
            bay.StandBack();
            yield return Settle(bay);
            if (bay.Aim(other: true) is Vector2 wrong) Click(wrong);
            Check(bay.Errors == 1 && bay.StepIndex == 0, "wrong part is counted and does not advance the step");
            while (bay.Active)
            {
                int step = bay.StepIndex;
                bay.GoToPart();
                yield return Settle(bay);
                if (step == 2) yield return Shot("07-bay-part-removed", 1);
                if (bay.Aim() is Vector2 at) Click(at);
                Check(bay.StepIndex == step + 1, $"P-COOL-02 step {step + 1} done by clicking the part");
                if (bay.StepIndex == step) break;
            }
            yield return Shot("09-bay-done", 3);
            Check(!bay.Active && System.Math.Abs(bay.Score - 8 / 9.0) < 0.001, $"score is 8 of 9 after one wrong pick ({bay.Score:0.000})");

            bay.Begin("P-COOL-02", assess: false);
            yield return Shot("06-bay-guided", 1.5f);
            bay.ToggleHeadset();
            yield return Shot("08-bay-headset", 1);
            yield return new WaitForSeconds(3);
            Check(bay.StepIndex > 0, "headset view selects a part by looking at it");
            bay.ToggleHeadset();

            foreach (var type in Backend.Fleet["vehicles"].Items.GroupBy(v => v["type"].Str))
            {
                VehicleId = type.First()["id"].Str;
                Go("bay");
                foreach (var proc in Kb.Root["procedures"].Items)
                {
                    bay.Begin(proc["id"].Str, assess: false);
                    var steps = proc["steps"].Items;
                    var missed = "";
                    for (int i = 0; i < steps.Count; i++)
                    {
                        bay.GoToPart();
                        yield return Settle(bay);
                        if (bay.Aim() == null) missed += $" step {i + 1} ({steps[i]["part"].Str})";
                        if (i < steps.Count - 1) bay.PerformStep();   // stop before the end, so no result is recorded
                    }
                    Check(missed == "", $"{type.Key} {proc["id"].Str}: every part can be clicked{(missed == "" ? "" : ", except" + missed)}");
                }
            }

            report.AppendLine(failures == 0 ? "ALL PASS" : failures + " FAILED");
            File.WriteAllText(Path.Combine(folder, "report.txt"), report.ToString());
            Application.Quit(failures == 0 ? 0 : 1);
        }

        private static IEnumerator Wait(System.Threading.Tasks.Task task)
        {
            while (!task.IsCompleted) yield return null;
            if (task.Exception != null) Debug.LogException(task.Exception);
        }

        /// <summary>Lets moved parts and the camera reach their places.</summary>
        private static IEnumerator Settle(BayPage bay)
        {
            yield return null;
            while (!bay.Settled) yield return null;
            yield return null;   // the camera moves at the end of the frame
            Physics.SyncTransforms();
        }

        /// <summary>Presses and releases the mouse at a panel position, as the operating system would.</summary>
        private void Click(Vector2 at)
        {
            foreach (var type in new[] { EventType.MouseDown, EventType.MouseUp })
            {
                var e = new Event { type = type, mousePosition = at, button = 0, clickCount = 1 };
                using EventBase pointer = type == EventType.MouseDown ? (EventBase)PointerDownEvent.GetPooled(e) : PointerUpEvent.GetPooled(e);
                _root.panel.visualTree.SendEvent(pointer);
            }
        }
    }
}
