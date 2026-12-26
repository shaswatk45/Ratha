# RATHA — Reality-Augmented Technical Health Assistant

**AI-Assisted Augmented Reality Framework for Predictive Maintenance Training and Fault Diagnosis of Defence Vehicle Systems**

RATHA is one connected platform: a **C# (ASP.NET Core) backend**, a **Unity desktop app** and a **WebXR app** for the browser and an Android phone. The **laptop** runs the command console, the digital twin and the VR maintenance bay. An **Android phone** is the AR field device: it does WebXR, marker tracking, the camera inspector and the vibration sensor. All of them talk in real time over Wi-Fi through the same backend. A simulated fleet of 12 armoured vehicles (APC 8×8, MBT, 4×4 truck) streams sensor telemetry into a set of AI models. Those models predict failures, diagnose faults and drive training.

*Ratha* is Sanskrit for chariot, the first military vehicle. The design language is a "Field Manual": warm paper, olive drab, stencil type and international-orange callouts. It uses Big Shoulders Stencil, Barlow Condensed, Barlow and IBM Plex Mono, and has a night-ops theme (moon button, top right). See [PLAN.md](PLAN.md) for the full design and architecture rationale.

---

> **New laptop?** Give [this prompt](#run-it-on-a-new-laptop-prompt-for-your-ai-agent) to an AI agent and it sets everything up, or follow [SETUP.md](SETUP.md) yourself.

## Run it on a new laptop: prompt for your AI agent

Never set up a project like this before? Open an AI agent that can run commands on your laptop (Claude Code, Cursor, Copilot agent mode or similar), copy **everything** in the box below and paste it as your first message. It lists every tool, what it is for, how to install it and how to check it. You only click *Yes* on install prompts and do the steps on the phone.

`````text
You are setting up and running a student project called RATHA on my brand-new Windows laptop and my Android phone.
I am a beginner. I do not know any of the tools. Do the work yourself in the terminal, explain each step in one or two
plain sentences, and check that each step worked before starting the next one.

RULES
- Work in Windows PowerShell. Ask me before each install or download, and tell me its name and size.
- Tell me when a Windows "Do you want to allow this app" (admin) window will appear. I click it, not you.
- Never ask me to paste a password, API key or token into this chat. I sign in to things myself.
- Do not change the project's source code, package versions or Unity version. If something fails, read the error and
  use the TROUBLESHOOTING list below first.
- Never say a step worked unless you ran its CHECK and saw the expected result.

WHAT THE PROJECT IS
Repository: https://github.com/shaswatk45/Ratha (public, no account needed)
RATHA trains people to maintain and diagnose (fictional) defence vehicles with AI, AR and VR. Three parts:
1. Backend: C#, ASP.NET Core 8, folder backend/. Simulates 12 vehicles, runs the AI, serves the web app.
   Ports: 5173 (http, this laptop) and 5443 (https, the phone). Everything else connects to it, so it must be running.
2. Web app: JavaScript, Three.js, WebXR, folder src/, built into dist/. Runs in Chrome on the laptop and on the phone.
   THE VR AND AR ARE HERE: page /vr is the VR base for a phone in a headset. Page /ar is AR in the same headset with its
   front cover off: the real room through the phone's camera, with a tank standing on the floor.
3. Unity app: C#, Unity 6, folder unity/. A Windows desktop program. It is NOT an Android or Quest app and needs no
   VR plugins. A ready-made RATHA.exe can be downloaded, so Unity itself is only needed to open or change the project.
No database, Docker, Python, Android Studio or Visual Studio is needed.

TOOLS, REQUIRED
| Tool | What it does here | Install command | CHECK |
| Git | downloads the code | winget install --id Git.Git -e | git --version |
| Node.js LTS (20.19+, or 22.12 and newer), comes with npm | installs the web packages and builds the web app | winget install --id OpenJS.NodeJS.LTS -e | node --version ; npm.cmd --version |
| .NET 8 SDK (the SDK, not only the Runtime) | compiles and runs the C# backend | winget install --id Microsoft.DotNet.SDK.8 -e | dotnet --list-sdks shows a line starting with 8. (9 or 10 alone is not enough) |
| Google Chrome | shows the web app | winget install --id Google.Chrome -e | it opens |
If winget is missing: update "App Installer" in the Microsoft Store, or download from https://git-scm.com/download/win ,
https://nodejs.org (LTS) and https://dotnet.microsoft.com/download/dotnet/8.0 (SDK, Windows x64).
After installing, open a NEW terminal, or refresh the path in this one:
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

INSTALLED BY THE PROJECT ITSELF (do not install these by hand)
- npm packages from package.json: vite (build tool), three (3D), @mediapipe/tasks-vision (hand gestures), js-aruco2
  (AR markers), express and ws (optional Node server), qrcode, qrcode-terminal, selfsigned, lucide (icons),
  @fontsource fonts, @anthropic-ai/sdk (optional copilot).
- The NuGet package Anthropic for C# (optional copilot), fetched at the first backend build.
Both need internet the first time.

TOOLS, OPTIONAL
- Unity Hub + Unity 6000.6.10f1: only to open the project in the Unity editor or rebuild RATHA.exe.
  winget install --id Unity.UnityHub -e
  I sign in to Unity Hub myself (free account) and accept the free Personal licence. Install exactly 6000.6.10f1: if the
  Hub does not list it, find it at https://unity.com/releases/editor/archive . Windows building is included; no Android, iOS
  or WebGL module is needed. Plan for at least 15 GB of free space. Keep the Hub open and signed in: without the licence it
  provides, the editor closes right after starting ("No valid Unity Editor license found"). Tell me before starting this large download.
- Claude API access: better answers from the "copilot". Everything works without it.

STEP 1, THE CODE. Use a folder that is NOT inside OneDrive.
  New-Item -ItemType Directory -Force C:\dev ; Set-Location C:\dev
  git clone https://github.com/shaswatk45/Ratha.git ; Set-Location C:\dev\Ratha
  CHECK: start.bat and package.json exist in C:\dev\Ratha .

STEP 2, THE UNITY APP, READY-MADE (about 37 MB). Run in C:\dev\Ratha:
  Invoke-WebRequest https://github.com/shaswatk45/Ratha/releases/latest/download/RATHA-Unity-Windows.zip -OutFile RATHA-Unity-Windows.zip
  Expand-Archive RATHA-Unity-Windows.zip -DestinationPath RATHA-Unity-Windows -Force
  CHECK: C:\dev\Ratha\RATHA-Unity-Windows\RATHA.exe exists.

STEP 3, CHECK THE TOOLS
  .\start.bat -Check
  It must print a Node.js version, a .NET SDK version and the path of the Unity app, with nothing in red.

STEP 4, START EVERYTHING
  .\start.bat
  The first time it installs packages, builds the web app and compiles the backend, so it takes several minutes. It opens a
  second window titled "RATHA C# backend", the status page and the Unity app. The backend window must stay open.
  If Windows Firewall asks about dotnet, I tick "Private networks" and click Allow.
  CHECKS:
  - Invoke-RestMethod http://localhost:5173/api/info   returns data and a phoneUrl
  - http://localhost:5173/backend   the C# backend's live status page opens
  - http://localhost:5173           the web app opens
  - the Unity app shows "C# BACKEND ONLINE" at the top right and opens on the command base: a hall with tanks. Its buttons
    "Drive a tank", "Fire on the range" and "Fly the helicopter" work, and E or Esc gets out of each of them at once
  Later starts are the same command and take seconds.

STEP 5, SELF-TESTS
  npm.cmd test                  expect: 11 passed, 0 failed
  npm.cmd run backend:test      expect: 8377 values compared, 0 different
  Optional, takes about 5 minutes and moves through the Unity app by itself, with the backend running:
  Start-Process .\RATHA-Unity-Windows\RATHA.exe -ArgumentList '-tour','C:\dev\ratha-check' -Wait
  Get-Content C:\dev\ratha-check\report.txt -Tail 1      expect: ALL PASS

STEP 6, THE PHONE (Android)
  The phone needs: Google Chrome, up to date. For the AR pages also "Google Play Services for AR" from the Play Store and
  a phone from https://developers.google.com/ar/devices . VR does not need it. No app is installed on the phone.
  Guide me through this:
  a. Phone and laptop on the same Wi-Fi. College and guest Wi-Fi often blocks devices from seeing each other. Then turn on
     the phone's hotspot, connect the laptop to it, and restart the backend so it uses the new address.
  b. On the laptop open http://localhost:5173/vr . It shows a QR code. I scan it with the phone and open it in Chrome.
     The address is https://<laptop-ip>:5443/vr . It must be https, or the motion sensor does not work.
  c. Chrome says "Your connection is not private". That is expected: the laptop made its own certificate.
     I tap Advanced, then Proceed.
  d. Tap Enter VR, turn the phone sideways and put it in the headset (Cardboard, VR Box, IRUSU or similar).
  CHECK: moving my head turns the view, and the backend's status page lists a phone.
  e. AR in the headset, if the headset's front cover comes off: open http://localhost:5173/ar on the laptop, scan the code
     (address https://<laptop-ip>:5443/ar), take the cover off so the phone's camera can see out, tap Enter AR, allow the
     camera, put the phone in. This one needs ARCore ("Google Play Services for AR", up to date) and a current Chrome.
  CHECK: I see my own room in both eyes. An orange ring lies on the floor where I look; the trigger puts the tank there.

STEP 7, THE BLUETOOTH REMOTE (optional)
  I pair it in the phone's Bluetooth settings before opening the page. Stick: walk. Trigger: use what the dot points at.
  Another button: back or menu. Looking down for half a second opens the menu, looking up closes it.
  If the stick does nothing, switch the remote to its cursor (mouse) mode: hold @ and press A, B, C or D until a cursor
  shows, then enter VR again. In every mode, holding the trigger also walks. Without a remote: tap to click, hold to walk.
  What the remote sends is listed at http://localhost:5173/api/client-log .

STEP 8, OPTIONAL: OPEN IT IN THE UNITY EDITOR
  In Unity Hub: Add, Add project from disk, choose C:\dev\Ratha\unity , open it with 6000.6.10f1. The first opening takes several
  minutes. Do not accept an upgrade to another Unity version. Main.unity is empty on purpose: App.cs builds everything
  when Play is pressed. The whole command base is shown in the Scene and Game views before that, as an unsaved preview.
  Start the backend, then press Play. Menu RATHA > Live data shows live backend data, RATHA > Preview changes what is shown.
  To rebuild the exe, close the editor and run:
  powershell -ExecutionPolicy Bypass -File unity\build.ps1
  The result is %USERPROFILE%\RathaUnity\Build\RATHA.exe and start.bat uses it from then on.

DEMO ORDER
  1. .\start.bat   2. Unity app: on the command base drive a tank, fire on the range, fly the helicopter; then press F5, then Space for each scene (Esc stops)   3. http://localhost:5173/backend to show the
  C# backend working   4. http://localhost:5173/vr , scan with the phone, Enter VR.
  5. http://localhost:5173/ar , the same with the front cover off: the tank stands in the room.
  Do one full run the day before. After the first run, laptop and phone need the same network but no internet (only hand
  gestures, voice input and the optional Claude answers use it).

TROUBLESHOOTING
- "running scripts is disabled on this system": write npm.cmd instead of npm, and use start.bat, not start.ps1.
- "node", "git" or "dotnet" is not recognized: open a new terminal or refresh the path as shown above.
- "No .NET SDK found", or "You must install or update .NET to run this application": the .NET 8 SDK is missing (only the
  Runtime, or only .NET 9 or 10, is installed). Install Microsoft.DotNet.SDK.8 next to what is there.
- Port 5173 is already in use: a backend is already running. Use it, or close the window titled "RATHA C# backend".
- npm install fails: check the internet connection, run it again, and make sure the folder is not in OneDrive.
- The phone cannot open the page, in this order: same network? Address starts with https and ends with :5443/vr ? Laptop's
  network set to Private (Settings, Network and internet, the connection's properties)? Then, with my permission, in an
  administrator PowerShell:
  New-NetFirewallRule -DisplayName "RATHA" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5173,5443 -Profile Private
  If it is still blocked, look in "Allow an app through Windows Firewall" for a dotnet entry that is not allowed on Private.
  Otherwise use the phone's hotspot.
- The laptop's address changed (another Wi-Fi): close the backend window, run start.bat again, scan the new QR code.
- Unity app says WAITING FOR BACKEND: start the backend first.
- "Windows protected your PC" for RATHA.exe: the program is not signed. Ask me; I can choose More info, Run anyway.
- Unity app is slow: start it with -quality standard . A gaming graphics card gets high quality by itself.
- I see double in the headset: back button, View, then "Images closer" or "Images apart".
- /ar says "Enter AR (simple)" or that Chrome did not start AR: update Chrome and "Google Play Services
  for AR" in the Play Store, check that the phone is on Google's ARCore list, and allow the camera for this address (icon left
  of the address). The simple view still shows the tank, but I cannot walk round it.
- /ar does not find the floor: more light, and look at a part of the floor with a pattern or edges, not a plain shiny one.

START NOW with step 0: check the Windows version, free disk space (3 GB is enough without the Unity editor), and which of the
tools above are already installed. Show me a short list of what is missing and ask before you install anything.
When all steps are done, give me a one-page summary: how to start it, how to stop it, the phone address, the demo order.
`````

More detail for people: [SETUP.md](SETUP.md).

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

`backend/run.ps1` uses an installed .NET 8 SDK, or the one that ships inside Unity 6, so nothing extra has to be downloaded. The first run may bring up a Windows Firewall prompt for `dotnet.exe`; allow it on *Private* networks so the phone can connect.

The C# backend and the Node server are interchangeable: same REST and WebSocket API, same data file, same trained model (`public/models/pdm.json`). Run one at a time. Only the C# backend has `/api/ask`, `/api/diagnose` and `/api/vehicles/{id}/whatif`, which the Unity app uses.

| Project | Contents |
|---|---|
| `backend/Ratha.Core` | Sensor physics, fleet simulator, predictive-maintenance engine (baseline, anomaly, classifier, RUL), Bayesian diagnosis |
| `backend/Ratha.Server` | REST API, WebSocket hub, storage, HTTPS certificate, static files |
| `backend/Ratha.Tests` | Parity test: 8,377 values compared with the JavaScript reference (`npm run golden` regenerates it) |

### Unity app

It opens on the **command base**: the same place as in the WebXR version, walkable, with the fleet's live status on the vehicles.

| | |
|---|---|
| ![Hall of the command base](unity/Screenshots/base-hall.jpg) | ![Firing range](unity/Screenshots/base-range.jpg) |
| ![Flying the helicopter](unity/Screenshots/base-helicopter.jpg) | ![Drone scanning a tank](unity/Screenshots/base-drone.jpg) |
| ![Fleet page](unity/Screenshots/fleet.jpg) | ![Digital twin page](unity/Screenshots/twin.jpg) |
| ![Diagnosis page](unity/Screenshots/diagnose.jpg) | ![Maintenance bay](unity/Screenshots/bay.jpg) |
| ![Presenter mode](unity/Screenshots/presenter.jpg) | ![What-if on a sensor](unity/Screenshots/whatif.jpg) |

Needs Unity 6 (6000.6.10f1) with Windows build support. No Asset Store content or audio files are used: models are generated from code (`npm run export-unity` writes the shapes of the web version for Unity), and sounds are computed at start-up.

```powershell
powershell -ExecutionPolicy Bypass -File unity/build.ps1
```

A ready-to-run build is on the [Releases page](https://github.com/shaswatk45/Ratha/releases). This script builds from the command line, without opening the editor, to save memory. The working copy and the result go to `C:\Users\<you>\RathaUnity`, outside OneDrive. Start the backend, then run `RathaUnity\Build\RATHA.exe` (add `-server http://<ip>:5173` if the backend is on another computer). To open the project in the editor, add the `RathaUnity` folder in Unity Hub and open `Assets/Main.unity`.

| Page | What it does |
|---|---|
| **Command base** | Hall, yard, tank parade, control tower, helipad, firing range and ring road. Drive any vehicle (one that the AI rates as faulty runs in limp mode until it is repaired), fire at targets, fly the helicopter or take its guided tour, put out an engine fire, have a drone scan a vehicle and read the AI's finding. Events: convoy, scramble, flypast, dust storm, salvo, night |
| **Fleet** | All 12 vehicles in 3D with live status, readiness, alert log and simulation speed |
| **Digital twin** | Health heat-map, x-ray, exploded view, clickable components, fault probabilities, evidence, RUL chart, fault injection. *Sensors* tab: live chart per sensor and a **what-if** slider that re-runs the AI. *Ask + phone* tab: questions in plain words, send the vehicle to phone AR or the phone VR headset, live vibration from the phone |
| **Diagnose** | Crew complaint in plain words, most useful question, best next tests, work order |
| **Maintenance bay** | First-person workshop. Do any of the 10 procedures by clicking the parts, guided or assessed; finishing the right one repairs the vehicle. *Headset view* draws both eyes side by side and selects by gaze |

**Command base keys**: W A S D or arrows move, Shift runs, mouse drag looks round, **E** uses or gets in, **E or Esc gets out at any moment**. In a tank: drag the mouse to aim (after F the mouse aims directly), Space or click fires, C changes the view. In the helicopter: Space climbs, Shift descends, T hands over to the guided tour and back. F full view, H headset view, N night. Next to a fleet vehicle: I digital twin, R repair, G drone scan.

**Presenter mode** (F5, or start with `-present`): a seven-scene story on the live backend. A fault develops, the AI finds and explains it, the crew's words confirm it, the vehicle is repaired and readiness recovers. Space or a clicker's Page Down goes on, Esc stops.

**In the Unity editor**: the whole command base is shown in the Scene view, Game view and Hierarchy without pressing Play. Select a vehicle and move the *Machine* sliders in the Inspector: turret, gun, hatch, engine deck, lights. *RATHA > Preview* switches to one vehicle, grouped by assembly. *RATHA > Live data* opens a window with live health, sensors and AI diagnosis from the backend.

Graphics are set from the graphics card: a dedicated GPU gets the high setting (8× anti-aliasing, 4 shadow cascades, frame rate matched to the screen); `-quality high|standard` overrides it. `-page fleet` (or `twin`, `diagnose`, `bay`) opens another page first. `RATHA.exe -tour <folder>` runs the self-test: it drives, fires and flies on the base, saves a screenshot of every page, works through a procedure with pointer clicks and checks that every part of every procedure can be clicked on each vehicle type.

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
| — | **AR in the headset** (`/ar`) | The phone in a viewer with an **open front**: your real room in both eyes and the vehicle standing on your floor. Walk round it, open it, X-ray it, scan it, take parts in your hand, follow a repair guide |
| — | **Marker sheet** | Printable ArUco markers 0–3 for Marker AR |
| 08 | **VR Maintenance Base** | A whole base at 1:1 scale: a hall with the 12 fleet vehicles and their live AI status, and outside a tank parade, a firing range, a helipad and a control tower. Lift out engines, replace parts, drive, fire, fly along, put out an engine fire. Runs as **WebXR headset**, **phone headset** (Cardboard, VR Box, IRUSU: see below) or **desktop** (WASD + mouse). Includes a fault drill |
| 09 | **Vibration Lab** | Live **FFT** from the phone accelerometer, the laptop mic or a simulated engine: waterfall, condition indicators, a learned-baseline **novelty detector** and band-energy z-scores |
| — | **Sensor** (phone) | Turns the phone into a vibration sensor. Place it on a running engine or machine |
| 10 | **Instructor Console** | Connected devices, cast to AR, broadcast, sim speed, **inject faults**, ground truth vs AI table, live trainee progress, results CSV, defect gallery |
| 11 | **Model Lab** | Model cards, confusion matrix, per-class F1, loss curves, permutation importance, anomaly histograms, RUL traces, a **what-if simulator**, and **retrain in the browser** (Web Worker) |

### VR with a phone in a headset

Works with any viewer you slide a phone into (Cardboard, VR Box).

**Shortest way:** open `http://localhost:5173/vr` on the laptop, scan the code with the phone, tap *Enter VR*, put the phone in the headset. The address on the phone is `https://<laptop-ip>:5443/vr`. If you see double, press the back button, open *View* and use *Images closer* or *Images apart*.

With the fit check: on the phone, open the HTTPS address and choose **VR Maintenance Bay > Phone headset**, or press *Send to phone VR headset* in the Unity app.

1. Turn the phone sideways and look through the headset. If you see two crosses, move **Lens spacing** until they become one. The phone remembers it.
2. Press **Start** and put the phone in within 5 seconds.
3. Turn your head to look. With a Bluetooth remote, the **stick walks**, the **trigger** uses what the dot is on, and any **other button** goes back or opens the menu. **Look down** for half a second to open the menu, look up to close it. Without a remote, tap the screen to click and hold it to walk.

**The stick does nothing?** Before *Enter VR*, move it: the line on the screen must say *Stick works*. In some modes a remote sends its buttons but nothing for the stick that a web page can read. Switch it to its cursor (mouse) mode: hold **@** and press **A**, **B**, **C** or **D** until a cursor shows. In VR the stick then walks at once and the cursor is hidden. In the other modes, **hold the trigger to walk**. *View > Learn trigger* changes the trigger. Everything the remote sends is listed at `http://localhost:5173/api/client-log`.

| In the base | How |
|---|---|
| Repair | Click an engine deck, take a part from the stand, put a new one in. The repair is saved on the server |
| Drone scan | Menu > Vehicle. The drone flies round the vehicle and shows what the AI found |
| Drive | Click a hatch. The stick drives; in a Bastion tank the gun follows your eyes and the trigger fires on the range |
| Events | Menu > Events: scramble, engine fire, flypast, range salvo, dust storm, night |
| Fly | Click the helicopter (or Menu > Events). Stick forward flies where you look: up to climb, down to land. Trigger: guided tour. **Back gets you out at any moment** |
| Go to | Menu > Go to: hall, yard, parade, helipad, tower, range |

### AR in the same headset: a tank in your own room

For a viewer whose **front cover comes off**, so the phone's camera can see out. Open `http://localhost:5173/ar` on the laptop, scan the code, take the cover off, tap *Enter AR*, allow the camera, put the phone in. The phone needs ARCore (*Google Play Services for AR*) and a current Chrome.

1. Look at the floor until the **orange ring** shows. Press the trigger: the vehicle stands there. Walk round it.
2. Look at something and press the trigger to use it. The buttons above the vehicle: **Open up**, **X-ray**, **Health**, **AI scan**, **Menu**.
3. Click a part to read about it, click it again to take it in your hand, once more to put it back. Putting back the faulty part fits a new one and saves the repair on the server.
4. **Hold the trigger** to carry the vehicle to another place. *Menu > Place* changes its size, up to full size. *Menu > Vehicle* has the repair guide, the other vehicles, engine, turret and lights. *Menu > View* moves the two images and changes how large the room looks.

The remote's other button goes back or opens the menu; before the vehicle stands, it closes AR. Without a remote, tap the screen. The start page is one picture; after **Enter AR** the screen shows two, side by side, one for each eye (the mode called *WebXR, place on the floor* stays one picture, for a phone in the hand). The bright part of the picture is what the camera sees now; the darker part round it is what it saw before. The picture is flat and slightly late, so move slowly and have someone beside you. Without ARCore the page offers a simple view: you can turn your head, but not walk round the vehicle. On a computer it shows one picture that you turn with the mouse.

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
- The phone headset mode has been used on one Android phone with a Bluetooth remote. The newest stick handling has only been tested with simulated input. Placing a vehicle on the floor in phone AR has worked on that phone. AR in the headset (`/ar`) has so far only been tested with a simulated phone and room. Marker AR and WebXR headsets have not been tested on a real device: expect to tune marker size and inspector sensitivity on yours.
- The defect inspector is colour-based, not a trained detector. Lighting affects it.
- Claude copilot answers are untested without credentials; the offline BM25 copilot always works.
