# RATHA — Reality-Augmented Technical Health Assistant

**AI-Assisted Augmented Reality Framework for Predictive Maintenance Training and Fault Diagnosis of Defence Vehicle Systems**

RATHA is one connected WebXR platform. The **laptop** runs the command console, the digital twin and the VR maintenance bay. An **Android phone** is the AR field device: it does WebXR, marker tracking, the camera inspector and the vibration sensor. Both talk in real time over Wi-Fi through a Node server. A simulated fleet of 12 armoured vehicles (APC 8×8, MBT, 4×4 truck) streams sensor telemetry into a set of AI models. Those models predict failures, diagnose faults and drive training.

*Ratha* is Sanskrit for chariot, the first military vehicle. The design language is a "Field Manual": warm paper, olive drab, stencil type and international-orange callouts. It uses Big Shoulders Stencil, Barlow Condensed, Barlow and IBM Plex Mono, and has a night-ops theme (moon button, top right). See [PLAN.md](PLAN.md) for the full design and architecture rationale.

---

## Quick start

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

### Optional: LLM copilot

The Maintenance Copilot (`/` key) works offline. It uses BM25 retrieval over the technical manual plus live fleet data. If the server has Anthropic credentials, it also writes grounded answers with Claude:

```powershell
ant auth login   # or set ANTHROPIC_API_KEY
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
| 08 | **VR Maintenance Bay** | Hangar with 3 bays bound to the worst live vehicles. Runs as **WebXR headset** (controllers, teleport), **Cardboard** (phone stereo, gaze-dwell) or **desktop** (WASD + mouse). Includes a fault drill |
| 09 | **Vibration Lab** | Live **FFT** from the phone accelerometer, the laptop mic or a simulated engine: waterfall, condition indicators, a learned-baseline **novelty detector** and band-energy z-scores |
| — | **Sensor** (phone) | Turns the phone into a vibration sensor. Place it on a running engine or machine |
| 10 | **Instructor Console** | Connected devices, cast to AR, broadcast, sim speed, **inject faults**, ground truth vs AI table, live trainee progress, results CSV, defect gallery |
| 11 | **Model Lab** | Model cards, confusion matrix, per-class F1, loss curves, permutation importance, anomaly histograms, RUL traces, a **what-if simulator**, and **retrain in the browser** (Web Worker) |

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
8. **VR Bay** (desktop or Cardboard): walk to a bay and run the fault drill.
9. **Model Lab**: what-if simulator, then retrain live in the browser.

## Project layout

```
server/   Express + WebSocket hub, fleet simulator, store, copilot
shared/   catalog, physics sim, features, NN, PdM engine, diagnosis, knowledge base (used by server + browser)
ml/       train.mjs (offline training), selftest.mjs, reports/
src/      core (router, net, ui), three (stage, vehicle models, viewer), xr (aruco, inspect),
          features (copilot, manual, gestures, training), pages/*, ml/worker.js, styles
public/   models (trained bundle + metrics), vendor/aruco
data/     runtime store (work orders, results, defect photos)
```

## Known limits

- Phone and WebXR flows were built against the specs but have not been tested on a real device. Expect to tune marker size and inspector sensitivity on yours.
- The defect inspector is colour-based, not a trained detector. Lighting affects it.
- Claude copilot answers are untested without credentials; the offline BM25 copilot always works.
