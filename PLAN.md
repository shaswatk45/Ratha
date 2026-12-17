# RATHA — Project Plan

**Title:** AI-Assisted Augmented Reality Framework for Predictive Maintenance Training and Fault Diagnosis of Defence Vehicle Systems

**Codename:** **RATHA** (*Reality-Augmented Technical Health Assistant*). *Ratha* is Sanskrit for chariot, the original military vehicle.

---

## 1. What we're building

RATHA is one connected platform that runs on a **laptop** (command console, digital twin, VR bay) and an **Android phone** (AR field device, camera inspection, vibration sensor). They talk in real time over Wi-Fi.

It covers four jobs a defence-vehicle maintenance unit actually has:

| Job | Who | RATHA module |
|---|---|---|
| Know which vehicles are about to fail | Fleet commander | **Fleet Readiness** (predictive maintenance, RUL, scheduling) |
| Find out *what* is wrong with one vehicle | Field mechanic | **AI Diagnostic Assistant** + **Digital Twin** + **AR Field Mode** |
| Learn to repair it safely | Trainee | **Training Academy** (3D/AR/VR procedures, assessment, adaptive tutor) |
| Run and assess the training | Instructor | **Instructor Console** (fault injection, live devices, results) |

## 2. Design language: "Field Manual"

There's no blue-black AI dashboard look anywhere. The whole product looks like a **living military technical manual**: warm paper, olive drab, stencil type and international-orange callouts.

**Palette**
| Token | Hex | Use |
|---|---|---|
| Paper | `#EDE6D3` | page background (with faint engineering grid + grain) |
| Card | `#F6F1E3` | panels |
| Ink | `#1E2117` | text, 3D edge lines |
| Rule | `#B8AE92` | hairlines, grids |
| Olive | `#4D5A2B` | primary |
| Signal orange | `#E8571B` | the single accent: highlights, CTAs, AR callouts |
| Amber | `#D99A1E` | caution / PMC |
| Red | `#B8352A` | warning / NMC / fault |
| Green | `#3F7D3A` | healthy / FMC |

There's also a **"Night Ops"** variant (dark olive `#15180F`, khaki ink) used for AR/VR HUDs and as a toggle.

**Type**
- **Big Shoulders Stencil Display**: logo and hero only (stencilled, like vehicle markings)
- **Barlow Condensed**: headings, labels, nav (uppercase, tracked, like highway and military signage)
- **Barlow**: body text
- **IBM Plex Mono**: data, part numbers, sensor readouts

**Motifs:** section numbers (`§ 03`), `FIG. 4-2` captions, numbered callout balloons with leader lines on 3D models, real TM-style **WARNING / CAUTION / NOTE** blocks, chamfered-corner "stencil-plate" buttons, and FMC / PMC / NMC readiness tags (the real military readiness terms).

**3D style:** technical-illustration rendering. Flat-shaded olive and khaki parts with ink edge lines sit on a paper-grid floor. Signal orange marks whatever you're looking at.

## 3. Architecture

```
                ┌──────────────── Laptop (Chrome) ─────────────────┐
                │ Command · Fleet · Twin · Diagnose · Academy · VR │
                │ Instructor · Model Lab · Vibration Lab · Copilot │
                └───────────────▲───────────────────▲──────────────┘
                     HTTPS/REST │                   │ WebSocket (live)
   ┌────────────────────────────┴───────────────────┴──────────────┐
   │  RATHA Server (Node: Express + ws, self-signed HTTPS on LAN)  │
   │  • Fleet simulator (physics-of-failure degradation, 12 units) │
   │  • ML inference each tick (anomaly · fault class · RUL±σ)     │
   │  • Alerts, work orders, defect log, trainee results (JSON db)  │
   │  • Device rooms: instructor ⇄ trainee, cast-to-AR, sensor relay│
   └────────────────────────────▲───────────────────▲──────────────┘
                     HTTPS/REST │                   │ WebSocket
                ┌───────────────┴──── Android phone ┴──────────────┐
                │ WebXR AR placement · ArUco marker AR · camera     │
                │ inspection CV · accelerometer vibration node      │
                └───────────────────────────────────────────────────┘

 shared/ (isomorphic JS, used by server, browser AND training script)
   catalog · simulator · features · ML runtime · Bayesian diagnosis · BKT
 ml/train.mjs → public/models/pdm.json + ml/reports/metrics.json
```

**Stack:** Vite + vanilla ES modules, Three.js (WebXR), Express + ws, a pure-JS ML runtime (no Python needed), lucide icons, `@fontsource` fonts bundled offline, js-aruco2 markers, and MediaPipe hands (optional). Everything runs from `npm run dev`. The phone opens the HTTPS LAN URL by scanning a QR code shown in the app.

## 4. The AI inside, and what each part really is

| # | Component | Method | Trained / evaluated on |
|---|---|---|---|
| A1 | **Operating-condition normalisation** | Per-sensor polynomial regression baseline (rpm, load, ambient) → residuals | healthy windows |
| A2 | **Anomaly detection** | Mahalanobis distance on residual vector, 99th-pct threshold, per-sensor contribution | healthy vs degrading |
| A3 | **Fault classification** (10 classes) | MLP 2×hidden, softmax, Adam, trained in JS | run-to-failure simulations, unit-level split |
| A4 | **Remaining Useful Life + uncertainty** | Bootstrap ensemble of 5 MLP regressors → mean ± σ band | same, RMSE / NASA score / band coverage |
| A5 | **Diagnostic reasoning** | Single-fault Bayesian network over symptoms + tests, **fused** with A3 as soft evidence, **next-best-test by expected information gain per minute** | knowledge base (likelihood tables) |
| A6 | **Adaptive tutoring** | Bayesian Knowledge Tracing per skill → mastery radar + next-module recommendation | trainee step outcomes |
| A7 | **Camera inspection** | Classical CV: HSV segmentation + morphology + connected components for corrosion / fluid-leak regions | live phone camera |
| A8 | **Vibration analytics (real data)** | Phone accelerometer → FFT, band energies, spectrogram, learned-baseline anomaly score | live phone sensor |
| A9 | **Maintenance Copilot** | BM25 retrieval over the technical manual + grounded answer composer (optional Claude backend if an API key is set) | manual corpus |

The **Model Lab** page shows every model's card, metrics, confusion matrix, feature importance and a what-if simulator, and can **retrain in-browser** with a live loss curve. That gives you material for your report and viva.

## 5. Modules (pages)

1. **§01 Command**: hero 3D vehicle, live fleet KPIs, module map, connected devices, "open on phone" QR.
2. **§02 Fleet Readiness**: 12 vehicles (ATLAS 8×8 APC, BASTION MBT, MULE 4×4 truck; all fictional), health index, predicted fault, RUL ± σ, FMC/PMC/NMC, live alert feed, a **maintenance-bay scheduler** (risk-per-hour optimiser shown as a Gantt chart), and printable work orders.
3. **§03 Digital Twin**: 3D vehicle with a health heatmap, **X-ray / exploded / cutaway** modes, numbered callouts, component inspector (sensor trends, anomaly contributions, RUL forecast cone), **hand-gesture control** (webcam), voice commands, and "cast to AR phone".
4. **§04 AI Diagnostics**: symptom intake (chips, free text with NLP matching, voice), fused posterior ranking, next-best-test advisor, test result entry, diagnostic trace, conclusion that links to the repair procedure, and a printable report.
5. **§05 Training Academy**: trainee profile, BKT mastery radar, recommended next module, procedure catalogue, certificates.
6. **Procedure Player**: 3D animated step-by-step SOPs with tools, torque specs and WARNING/CAUTION blocks, in **Learn / Practice / Assess** modes (scored, timed), with TTS narration and voice "next / back / repeat".
7. **§06 Fault-Finding Challenge**: a hidden fault is injected; the trainee runs tests that cost time, then declares a diagnosis. The score is compared with the AI-optimal path.
8. **§07 AR Field Mode (phone)**:
   (a) **WebXR markerless**: place the vehicle on the floor at 1:1 or tabletop scale, walk around it, tap parts, explode, and follow the procedure steps in AR.
   (b) **Marker AR**: printed ArUco markers anchor 3D parts and labels on a real object.
   (c) **Inspection AI**: corrosion / leak detection overlay, with snapshots sent to the defect log.
   (d) **Follow-instructor** cast mode.
9. **§08 VR Maintenance Bay**: a hangar environment with the vehicle on a lift, tool wall and floating procedure panel. It runs as **WebXR immersive VR** (headset), **desktop walk mode** (WASD), or **phone Cardboard stereo** (gyro).
10. **§09 Vibration Lab + Phone Sensor Node**: the phone becomes a wireless vibration sensor. Put it on any running machine and the laptop shows live FFT, spectrogram, band energies and an anomaly score against a learned baseline.
11. **§10 Instructor Console**: connected devices, fault injection and repair, sim speed, broadcasting procedures and messages to phones, trainee results, and the defect log with photos.
12. **§11 Model Lab**: model cards, metrics, what-if simulator, in-browser retraining.
13. **Global:** Copilot drawer (Ask-the-Manual), Ctrl+K command palette, voice commands, Field/Night-Ops theme, toast alerts, and a responsive mobile layout.

## 6. Domain model (fictional, generic. No real vehicle specs.)

- **Vehicles:** ATLAS 8×8 Wheeled APC, BASTION Main Battle Tank, MULE 4×4 Tactical Truck
- **Subsystems:** Engine · Turbocharger · Air Intake · Fuel Injection · Cooling · Transmission · Electrical · Hydraulics · Running Gear
- **Sensors (19):** rpm, load, ambient, oil temp, oil pressure, coolant temp, coolant level, EGT, EGT spread, boost, intake ΔP, vib-HF, vib-LF, battery V, hydraulic P, transmission temp, clutch slip, fuel rate, suspension imbalance
- **Fault modes (ML classes):** Nominal, Main-bearing wear, Coolant loss, Injector fouling, Air-filter clog, Turbo degradation, Battery degradation, Hydraulic leak, Clutch-pack wear, Suspension/track loss
- **Symptoms (19), diagnostic tests (13), procedures (10)**, each with steps tied to named 3D sub-parts

## 7. Build order

1. Scaffold, design system, app shell, server (HTTPS, WS, QR)
2. Shared catalog, physics-of-failure simulator, features, knowledge base, procedures
3. ML: dataset generation → training → evaluation → `pdm.json`
4. 3D kit: technical renderer, 3 procedural vehicles, powerpack components, explode/x-ray/heat/callouts
5. Fleet, Twin, Diagnostics, Academy, Procedure Player, Challenge
6. AR (WebXR, markers, inspection CV), VR bay (XR, desktop, Cardboard), sensor node, Vibration Lab
7. Instructor, Model Lab, Copilot, palette, voice, gestures
8. Browser verification, README with run guide, phone guide and demo script

## 8. Demo script (5 minutes)

1. The laptop shows Command; scan the QR with the phone.
2. Fleet: a vehicle turns PMC because ML predicts turbo degradation with RUL 61 h ± 9.
3. Twin: open it, the heatmap shows the turbo glowing, X-ray and explode it, and the anomaly contributions point to boost and EGT.
4. Diagnose: the AI recommends the boost test first (highest bits/min) and concludes turbo in three tests.
5. Cast the turbo procedure to the phone, then use AR to place the vehicle on the floor and walk through the steps.
6. Instructor injects a coolant leak live; the alert pops on every device.
7. Put the phone on a running fan to see the real vibration spectrum on the laptop, and the anomaly score jump when you tap it.
8. VR bay and Model Lab metrics.
