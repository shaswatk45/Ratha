# RATHA — Reality-Augmented Technical Health Assistant

**AI-Assisted Augmented Reality Framework for Predictive Maintenance Training and Fault Diagnosis of Defence Vehicle Systems**

RATHA is one connected platform: a **C# (ASP.NET Core) backend**, a **Unity desktop app** and a **WebXR app** for the browser and an Android phone. The **laptop** runs the command console, the digital twin and the VR maintenance bay. An **Android phone** is the AR field device: it does WebXR, marker tracking, the camera inspector and the vibration sensor. All of them talk in real time over Wi-Fi through the same backend. A simulated fleet of 12 armoured vehicles (APC 8×8, MBT, 4×4 truck) streams sensor telemetry into a set of AI models. Those models predict failures, diagnose faults and drive training.

*Ratha* is Sanskrit for chariot, the first military vehicle. The design language is a "Field Manual": warm paper, olive drab, stencil type and international-orange callouts. It uses Big Shoulders Stencil, Barlow Condensed, Barlow and IBM Plex Mono, and has a night-ops theme (moon button, top right). See [PLAN.md](PLAN.md) for the full design and architecture rationale.

---

> **New laptop?** See [SETUP.md](SETUP.md): install, run, Unity app download and troubleshooting.

## Quick start

**Double-click `start.bat`.** It checks the tools, installs and builds what is missing, then opens the C# backend, its status page and the Unity app. Press **F5** in the Unity app for the guided demo (Space for each scene).

By hand, with the Node server:

```powershell
npm install
npm run train      # optional: the trained model ships in public/models, this retrains it (~1–2 min)
npm test           # 11 checks: model accuracy, anomaly detector, RUL, Bayesian diagnosis, NLP
npm run dev
```

- Laptop: **http://localhost:5173**
- Phone (same Wi-Fi): the server prints a **QR code** and a `https://<laptop-ip>:5443` address. The phone needs **HTTPS** for camera, motion sensors and WebXR, so it uses port 5443 with a self-signed certificate.
  1. Scan the QR code, or tap the phone icon in the top bar to show it again.
  2. Chrome warns *"Your connection is not private"*. Tap **Advanced → Proceed**. This is expected for a local self-signed certificate.
  3. If the phone can't connect, allow Node through **Windows Firewall** on *Private* networks. The prompt appears the first time the server starts. Or run, as admin:
     ```powershell
     netsh advfirewall firewall add rule name="RATHA" dir=in action=allow protocol=TCP localport=5173,5443
     ```
- WebXR AR needs **Chrome on Android** with **Google Play Services for AR (ARCore)** installed. Phones without ARCore still get Marker AR, the inspector and the 3D preview.

### C# backend

```powershell
npm run build      # once, so the backend can also serve the web app
npm run backend    # http://localhost:5173 and https://<laptop-ip>:5443
```

Open **http://localhost:5173/backend** for a live status page of the C# server: runtime, memory, time per simulator tick, connected devices and API calls by route. `npm run backend:test` runs the parity test.

`backend/run.ps1` uses an installed .NET 8+ SDK, or the one that ships inside Unity 6, so nothing extra has to be downloaded. The first run may bring up a Windows Firewall prompt for `dotnet.exe`; allow it on *Private* networks so the phone can connect.

The C# backend and the Node server are interchangeable: same REST and WebSocket API, same data file, same trained model (`public/models/pdm.json`). Run one at a time. Only the C# backend has `/api/ask`, `/api/diagnose` and `/api/vehicles/{id}/whatif`, which the Unity app uses.

| Project | Contents |
|---|---|
| `backend/Ratha.Core` | Sensor physics, fleet simulator, predictive-maintenance engine (baseline, anomaly, classifier, RUL), Bayesian diagnosis |
| `backend/Ratha.Server` | REST API, WebSocket hub, storage, HTTPS certificate, static files |
| `backend/Ratha.Tests` | Parity test: 8,377 values compared with the JavaScript reference (`npm run golden` regenerates it) |

### Unity app

| Fleet | Digital twin |
|---|---|
| ![Fleet page](unity/Screenshots/fleet.jpg) | ![Digital twin page](unity/Screenshots/twin.jpg) |
| ![Diagnosis page](unity/Screenshots/diagnose.jpg) | ![Maintenance bay](unity/Screenshots/bay.jpg) |
| ![Presenter mode](unity/Screenshots/presenter.jpg) | ![What-if on a sensor](unity/Screenshots/whatif.jpg) |

Needs Unity 6 (6000.6.10f1) with Windows build support. No Asset Store content or audio files are used: models are generated from code, and sounds are computed at start-up.

```powershell
powershell -ExecutionPolicy Bypass -File unity/build.ps1
```

A ready-to-run build is on the [Releases page](https://github.com/shaswatk45/Ratha/releases). This script builds from the command line, without opening the editor, to save memory. The working copy and the result go to `C:\Users\<you>\RathaUnity`, outside OneDrive. Start the backend, then run `RathaUnity\Build\RATHA.exe` (add `-server http://<ip>:5173` if the backend is on another computer). To open the project in the editor, add the `RathaUnity` folder in Unity Hub and open `Assets/Main.unity`.

| Page | What it does |
|---|---|
| **Fleet** | All 12 vehicles in 3D with live status, readiness, alert log and simulation speed |
| **Digital twin** | Health heat-map, x-ray, exploded view, clickable components, fault probabilities, evidence, RUL chart, fault injection. *Sensors* tab: live chart per sensor and a **what-if** slider that re-runs the AI. *Ask + phone* tab: questions in plain words, send the vehicle to phone AR or the phone VR headset, live vibration from the phone |
| **Diagnose** | Crew complaint in plain words, most useful question, best next tests, work order |
| **Maintenance bay** | First-person workshop. Do any of the 10 procedures by clicking the parts, guided or assessed; finishing the right one repairs the vehicle. *Headset view* draws both eyes side by side and selects by gaze |

**Presenter mode** (F5, or start with `-present`): a seven-scene story on the live backend. A fault develops, the AI finds and explains it, the crew's words confirm it, the vehicle is repaired and readiness recovers. Space or a clicker's Page Down goes on, Esc stops.

**In the Unity editor**: a vehicle is shown in the Scene view and Hierarchy without pressing Play, grouped by assembly (*RATHA > Preview* changes it). Select a part to see what it is in the Inspector. *RATHA > Live data* opens a window with live health, sensors and AI diagnosis from the backend.

Graphics are set from the graphics card: a dedicated GPU gets the high setting (8× anti-aliasing, 4 shadow cascades, frame rate matched to the screen); `-quality high|standard` overrides it. `RATHA.exe -tour <folder>` runs the self-test: it saves a screenshot of every page, works through a procedure with pointer clicks and checks that every part of every procedure can be clicked on each vehicle type.

### Optional: LLM copilot

The web app's Maintenance Copilot (`/` key) and the Unity app's *Ask RATHA* work offline: they answer from the technical manual and the live fleet data. If the server (C# or Node) has Anthropic credentials, Claude writes the answers from the same facts:

```powershell
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
$env:RATHA_LLM = "1"   # only needed with `ant auth login`; set it in the window that starts the backend
```

> If Claude Code warns that its own `/login` is expiring or has ended, run `/login` there before going on.

---

## What's in it

| § | Module | What it does |
|---|---|---|
| 01 | **Command** | Fleet readiness, live alerts, AI KPIs, an orbitable 3D vehicle and the XR feature index |
| 02 | **Fleet Readiness** | Sortable fleet table with health, RUL and AI diagnosis; a maintenance schedule (Gantt); work orders and print sheets |
| 03 | **Digital Twin** | 1:1-scale 3D vehicle with a health heat-map, x-ray and exploded view, per-component callouts, live sensor charts with an RUL band, AI explanation, and **cast to phone AR** |
| 04 | **AI Diagnostics** | ML soft evidence fused with a Bayesian knowledge base, typed or dictated crew-complaint NLP, a guided interview, and tests ranked by **information gain per minute**; outputs a verdict, procedure, work order and report |
| 05 | **Training Academy** | Mastery radar (Bayesian knowledge tracing), recommended next task, certificates, leaderboard |
| — | **Procedure trainer** | Learn / Practice / Assess modes on the 3D model: animated part removal, pick-the-part, spec questions, voice ("next", "repeat", "select filter element") |
| 06 | **Fault-Finding Drill** | A hidden fault and a crew complaint. Every test costs time. You are scored against the AI-optimal path |
| 07 | **AR Field Mode** (phone) | **WebXR** hit-test placement (tabletop 1:12 or full 1:1), **ArUco marker** tracking with pose, the **camera defect inspector** (corrosion / coolant / oil), and a 3D fallback. Follows instructor casts |
| — | **Marker sheet** | Printable ArUco markers 0–3 for Marker AR |
| 08 | **VR Maintenance Bay** | Hangar with 3 bays bound to the worst live vehicles. Runs as **WebXR headset** (controllers, teleport), **phone headset** (Cardboard, VR Box: see below) or **desktop** (WASD + mouse). Includes a fault drill |
| 09 | **Vibration Lab** | Live **FFT** from the phone accelerometer, the laptop mic or a simulated engine: waterfall, condition indicators, a learned-baseline **novelty detector** and band-energy z-scores |
| — | **Sensor** (phone) | Turns the phone into a vibration sensor. Place it on a running engine or machine |
| 10 | **Instructor Console** | Connected devices, cast to AR, broadcast, sim speed, **inject faults**, ground truth vs AI table, live trainee progress, results CSV, defect gallery |
| 11 | **Model Lab** | Model cards, confusion matrix, per-class F1, loss curves, permutation importance, anomaly histograms, RUL traces, a **what-if simulator**, and **retrain in the browser** (Web Worker) |

### VR with a phone in a headset

Works with any viewer you slide a phone into (Cardboard, VR Box). On the phone, open the HTTPS address and choose **VR Maintenance Bay > Phone headset**, or press *Send to phone VR headset* in the Unity app.

1. Turn the phone sideways and look through the headset. If you see two crosses, move **Lens spacing** until they become one. The phone remembers it.
2. Press **Start** and put the phone in within 5 seconds.
3. Look at a **part** for a second to inspect it, at an **orange ring** on the floor to walk there, and **down** for the menu (explode, x-ray, fault drill, exit). A headset button, Bluetooth remote or gamepad acts at once; hold the button to walk.

Global features: command palette (`Ctrl+K`), voice commands (`V`), narration, copilot (`/`), night theme, and phone pairing by QR.

## The AI, honestly labelled

| # | Component | Type |
|---|---|---|
| A1 | Healthy-baseline regression (expected sensor value for rpm/load/ambient) | trained |
| A2 | Mahalanobis anomaly detector on baseline residuals | trained (statistical) |
| A3 | MLP fault classifier, 32 → 64 → 32 → 10, pure-JS backprop | trained |
| A4 | RUL ensemble with a 90% prediction band | trained |
| A5 | Bayesian diagnosis with expected-information-gain test ranking | probabilistic |
| A6 | Bayesian knowledge tracing for trainee mastery | probabilistic |
| A7 | Camera defect inspector (HSV colour segmentation) | heuristic |
| A8 | Vibration FFT and novelty score vs learned baseline | statistical |
| A9 | Copilot: BM25 retrieval, plus Claude if credentials are present | retrieval / LLM |

Shipped model metrics (held-out *units*, not just held-out windows) are in `ml/reports/metrics.json` and the Model Lab: **98.2% classifier accuracy**. The training data comes from a physics-inspired simulator (`shared/sim.js`), not a real vehicle data set. Say so in the viva. The pipeline (baseline → residual features → classifier/RUL/anomaly) is the same one you would run on real HUMS data.

## Demo script (~8 min)

1. **Command → Fleet**: readiness, an NMC vehicle and its RUL. "On test units the AI raises the alarm a median ~245 engine-hours before functional failure."
2. **Digital Twin** of BASTION-01: heat-map, x-ray, AI explanation. Hit **Cast to phone AR**, and the phone (in AR Field Mode) shows the same vehicle on the table.
3. **Instructor Console**: inject a turbo fault into MULE-01 (it shows at once). The fleet starts at **Demo** speed so it stays usable while you present; pick 4× or more to watch wear progress. Watch the AI flag it, then show the ground-truth agreement table.
4. **AI Diagnostics** on that vehicle: type a complaint, follow the best-test suggestions, reach a verdict, then go to the repair procedure.
5. **Procedure**, Practice mode: pick parts on the model; then open the same step in phone AR.
6. **Phone**: Marker AR on a printed marker, then the defect inspector on something rusty. The capture appears in the instructor gallery.
7. **Vibration Lab**: phone as sensor on a running fan or engine; learn the baseline, then disturb it and watch the novelty alarm.
8. **VR Bay** (desktop, or the phone in a headset): walk to a bay and run the fault drill.
9. **Model Lab**: what-if simulator, then retrain live in the browser.

## Project layout

```
backend/  C# backend: Ratha.Core (AI, simulator), Ratha.Server (REST, WebSocket), Ratha.Tests
unity/    Unity app (C#): Assets/Scripts, shaders, exported vehicle models, build scripts
server/   Express + WebSocket hub, fleet simulator, store, copilot
shared/   catalog, physics sim, features, NN, PdM engine, diagnosis, knowledge base (used by server + browser)
ml/       train.mjs (offline training), selftest.mjs, reports/
src/      core (router, net, ui), three (stage, vehicle models, viewer), xr (aruco, inspect),
          features (copilot, manual, gestures, training), pages/*, ml/worker.js, styles
public/   models (trained bundle + metrics), vendor/aruco
data/     runtime store (work orders, results, defect photos)
```

## Known limits

- The Unity app is a Windows desktop build. Its headset view is a side-by-side picture for a phone-style viewer or a projector demo; it has no OpenXR support and has not been tried in a headset. Phone AR stays in the WebXR app.
- Phone and WebXR flows were built against the specs but have not been tested on a real device. Expect to tune marker size and inspector sensitivity on yours.
- The defect inspector is colour-based, not a trained detector. Lighting affects it.
- Claude copilot answers are untested without credentials; the offline BM25 copilot always works.
