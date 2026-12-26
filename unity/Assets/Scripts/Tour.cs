using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// The -tour self-test. Drives, fires and flies on the command base, saves a screenshot of every page, carries out a procedure with real pointer events,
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
            void Finish()
            {
                report.AppendLine(failures == 0 ? "ALL PASS" : failures + " FAILED");
                File.WriteAllText(Path.Combine(folder, "report.txt"), report.ToString());
                Application.Quit(failures == 0 ? 0 : 1);
            }
            IEnumerator Shot(string name, float wait)
            {
                yield return new WaitForSeconds(wait);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, name + ".png"));
                yield return new WaitForSeconds(0.4f);
            }

            for (float t = 0; !Backend.Online && t < 20; t += Time.deltaTime) yield return null;
            Check(Backend.Online, "connected to " + Backend.Url);
            report.AppendLine($"INFO  {SystemInfo.graphicsDeviceName}, {SystemInfo.graphicsMemorySize} MB, {Quality} quality, {Screen.width}x{Screen.height}");

            // ---------- command base ----------
            var home = (BasePage)_pages["base"];
            Go("base");
            while (!home.Ready) yield return null;
            var life = home.Life;
            float off = 0; foreach (var g in BaseModels.Plan["ground"].Items) off = Mathf.Max(off, Mathf.Abs(BaseWorld.GroundY(g[0].F, g[1].F) - g[2].F));
            Check(off < 0.02f, $"ground has the same shape as in the web version (largest difference {off * 1000:0.0} mm)");
            yield return Shot("20-base-hall", 3);
            home.GoTo(-3, 5, -24, -17); yield return Shot("20-base-hall-tanks", 1.5f);
            Check(life.Fleet.Values.All(m => m.Info != null), "all twelve vehicles show their live status");

            home.QuickDrive(); var tank = life.Driven; float z0 = tank.Z;
            home.Stick = new Vector2(0, 1); yield return Shot("21-base-drive", 2.5f); home.Stick = Vector2.zero;
            Check(Mathf.Abs(tank.Z - z0) > 4, $"the tank drives ({Mathf.Abs(tank.Z - z0):0} m)");
            home.StepOut(); Check(!life.Driven && tank.V == 0, "getting out of the tank works at once");

            home.QuickRange(); yield return new WaitForSeconds(0.5f);
            for (int i = 0; i < 6 && life.Hits == 0; i++)
            {
                for (float t = 0; t < 2.4f; t += Time.deltaTime) { home.LookAt(life.TargetAt(3)); yield return null; }
                life.Shoot();
                if (i == 0) { yield return new WaitForSeconds(0.12f); yield return Shot("22-base-range", 0); }
                yield return new WaitForSeconds(1.5f);
            }
            Check(life.Hits > 0, $"a target on the range is hit ({life.ShotsFired} shots fired)");
            yield return Shot("22-base-range-hit", 0.2f);
            tank = life.Driven; (tank.X, tank.Z) = (24, 60); tank.Settle(); yield return null; home.StepOut();
            home.QuickRange(); Check(life.Driven == tank && tank.Z > 150, "the range tank is back on the firing line for the next visitor");
            home.StepOut(); yield return new WaitForSeconds(1.5f);
            Check(!Sound.Playing("mine"), "the engine is silent after getting out");

            home.QuickFly(); yield return Shot("23-base-helicopter", 1);
            home.Lift = 1; yield return new WaitForSeconds(4.5f); home.Lift = 0; home.Stick = new Vector2(-0.4f, 1); yield return new WaitForSeconds(3);
            float height = life.HeliHeight, speed = life.HeliSpeed; yield return Shot("23-base-flying", 1); home.Stick = Vector2.zero;
            Check(height > 8 && speed > 8, $"the helicopter is flown by hand ({height:0} m high, {speed * 3.6f:0} km/h)");
            home.StepOut(); Check(!life.Flying && life.HeliHeight < 0.5f, "getting out in mid-air works at once, back at the pad");
            home.QuickFly(); life.SwapPilot(); yield return new WaitForSeconds(16);
            yield return Shot("24-base-tour", 0); Check(life.OnTour && life.HeliHeight > 10, "the guided tour flies by itself"); home.StepOut();
            home.QuickDrive(); home.QuickTour(); yield return new WaitForSeconds(1);
            bool one = !life.Driven && life.OnTour; home.Escape(); Check(one && !life.Flying && !life.Driven, "from the tank to the helicopter tour, and out of it with one key");
            home.QuickDrive(); home.ToggleHeadset(); yield return null; home.Escape(); Check(!life.Driven && !Rig.Stereo, "Esc leaves the vehicle and the headset view together");
            home.ClimbTower(); yield return null; home.Escape(); Check(!home.OnTower, "Esc comes down from the tower");

            home.GoTo(-10, -6, -8, -17); yield return null; yield return null; life.StartFire(life.Fleet["B02"]);
            yield return new WaitForSeconds(0.5f);
            var bottle = life.Spots.First(s => s.Name == "Fire extinguisher"); var b0 = bottle.At(); home.GoTo(b0.x + 1, b0.z + 1.5f, b0.x, b0.z); yield return null; home.Use();
            Check(life.Holding, "the extinguisher is picked up"); yield return Shot("25-base-fire", 1.5f);
            home.Trigger = true; for (float t = 0; life.Burning && t < 12; t += Time.deltaTime) { home.LookAt(life.FireAt); yield return null; if (t > 1 && t - Time.deltaTime <= 1) ScreenCapture.CaptureScreenshot(Path.Combine(folder, "25-base-foam.png")); } home.Trigger = false;
            Check(!life.Burning && life.Done.Contains("fire"), "the engine fire is put out");

            home.GoTo(life.Fleet["B02"]); yield return null; life.Scan(life.Fleet["B02"]); yield return Shot("26-base-drone", 6);
            for (float t = 0; life.Scanning && t < 14; t += Time.deltaTime) yield return null;
            Check(home.ResultShown, "the drone reports what the AI found"); yield return Shot("26-base-drone-result", 0.3f);

            home.GoTo(-4, 40, 40, 100); life.Flypast(); yield return Shot("27-base-yard", 4.2f);
            home.GoTo(-30, 84, -80, 70); yield return Shot("27-base-parade", 1.5f);
            home.ClimbTower(); yield return Shot("28-base-tower", 2);
            home.GoTo(-4, 44, -60, 90); life.Storm(); yield return Shot("29-base-storm", 7);
            home.Base.Night = 1; life.Scramble(); home.GoTo(0, 60, 0, 0); yield return Shot("29-base-night", 26);
            home.GoTo(2, 27, -8, 0); yield return Shot("29-base-night-hall", 2); home.Base.Night = 0;
            home.ToggleHeadset(); yield return Shot("30-base-headset", 8); home.ToggleHeadset();
            Go("fleet");
            Check(Mathf.Abs(Sun.intensity - 1.05f) < 0.01f && Mathf.Abs(Sun.color.b - 0.88f) < 0.01f, "the other pages get their own daylight back");
            if (Argument("-only") == "base") { Finish(); yield break; }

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
            StartStory(); yield return null; Go("base"); bool stopped = !Presenting; yield return new WaitForSeconds(3);
            Check(stopped && _page == home, "opening the base stops the story and stays on the base");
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

            bay.Begin("P-COOL-02", assess: false); bay.PerformStep(); bay.PerformStep(); bool open = !bay.Whole;
            Go("fleet"); Go("bay"); Check(open && bay.Whole, "a procedure left half done leaves no part off the vehicle");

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

            Finish();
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
