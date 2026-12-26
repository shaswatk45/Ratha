# Setting up RATHA on a new Windows laptop

Three parts work together:

| Part | Language | What it is |
|---|---|---|
| Backend | C# (ASP.NET Core 8) | Fleet simulator, AI models, REST + WebSocket API. Everything else connects to it |
| Unity app | C# (Unity 6) | Desktop app: fleet in 3D, digital twin, diagnosis, maintenance bay |
| Web app | JavaScript (Three.js, WebXR) | Same features in the browser, plus phone AR |

## 1. Install (once)

| Tool | Version | Needed for |
|---|---|---|
| [Git](https://git-scm.com/download/win) | any | getting the code |
| [Node.js](https://nodejs.org) | 20 or newer (LTS) | building the web app |
| [.NET SDK](https://dotnet.microsoft.com/download/dotnet/8.0) | 8 (a newer one alone is not enough) | the backend (not needed if Unity 6 is installed: the backend uses the .NET inside Unity) |
| [Unity Hub](https://unity.com/download) + Unity **6000.6.10f1** (exactly this version) with **Windows Build Support (Mono)** | | only to open, change or rebuild the Unity app. Sign in to Unity Hub with a free Unity account and accept the free Personal licence, or the editor closes at once |

## Quickest way

After installing Git, Node.js and the .NET SDK (step 1):

```powershell
git clone https://github.com/shaswatk45/Ratha.git
cd Ratha
```

Download `RATHA-Unity-Windows.zip` from the [Releases page](https://github.com/shaswatk45/Ratha/releases/latest) and unzip it into a folder named `RATHA-Unity-Windows` inside `Ratha`. Then double-click **`start.bat`**. The first start needs internet and takes a few minutes; later starts take seconds and work offline. **Do one full start the day before the demo.**

Press **F5** in the Unity app for the guided demo, then Space for each scene.

The rest of this page does the same by hand.

## 2. Get the code and start the backend

Use a folder **outside OneDrive** (for example `C:\dev`).

```powershell
git clone https://github.com/shaswatk45/Ratha.git
cd Ratha
npm install
npm run build
npm run backend
```

When it prints the addresses, check it at **http://localhost:5173/backend**, a live status page of the C# server. The web app is at http://localhost:5173.
If Windows Firewall asks about `dotnet.exe`, allow **Private networks**, so a phone on the same Wi-Fi can connect.

## 3. Run the Unity app

**Quickest:** download `RATHA-Unity-Windows.zip` from the [Releases page](https://github.com/shaswatk45/Ratha/releases), unzip it anywhere and run `RATHA.exe` while the backend is running.

**Or build it yourself** (after changing something):

```powershell
powershell -ExecutionPolicy Bypass -File unity\build.ps1
& "$env:USERPROFILE\RathaUnity\Build\RATHA.exe"
```

**Or work in the Unity editor:** in Unity Hub choose *Add → Add project from disk*, pick the `unity` folder and open it. The command base appears in the Scene and Game views before you press Play; select a vehicle and move its turret, gun and hatch with the sliders in the Inspector (*RATHA → Preview* shows one vehicle with every part in the Hierarchy instead). *RATHA → Live data* shows live AI results from the backend in an editor window. Press Play to run the app, with the backend running. The menu *RATHA → Build Windows app* makes the exe.

### Options

| Command line | Effect |
|---|---|
| `-server http://192.168.1.20:5173` | backend on another computer (default `http://localhost:5173`) |
| `-quality high` / `-quality standard` | graphics level. By default a dedicated graphics card gets **high**: 8× anti-aliasing, 4-cascade shadows, and the frame rate matched to the screen (144 Hz panels included) |
| `-present` | start in presenter mode (also F5) |
| `-page fleet` | open another page first: `fleet`, `twin`, `diagnose` or `bay` |
| `-screen-fullscreen 1` | full screen |
| `-tour C:\temp\check` | self-test: drives, fires and flies on the base, screenshots of every page, clicks through a procedure, checks every part can be clicked; writes `report.txt` and exits with code 0 when all pass |

Command base (first page): W A S D or arrows to move, Shift to run, drag to look round, **E** to use something or get in, **E or Esc to get out at any moment**. Tank: drag the mouse to aim (after F the mouse aims directly), Space or click fires, C changes the view. Helicopter: Space climbs, Shift descends, W flies ahead, T switches between flying yourself and the guided tour. F full view, H headset view, N night.

Other pages: drag to turn the view, mouse wheel to zoom, click a part to select it. In the maintenance bay: W A S D to walk, *Go to part* walks to the current step, *Headset view* splits the picture for a phone viewer (gaze at a part to select it, Esc to leave).

## 4. Check that everything works

```powershell
npm test               # JavaScript AI: 11 checks
npm run backend:test   # C# AI and simulator against the JavaScript version: 8,377 values
```

## Phone (Android, AR)

The phone uses the web app over **https://\<laptop-ip\>:5443** (shown by the backend and on its status page). Accept the certificate warning once. WebXR needs Chrome and Google Play Services for AR.

**VR headset for a phone** (Cardboard, VR Box, IRUSU): open `http://localhost:5173/vr` on the laptop, scan the code, press *Enter VR*, put the phone in. The remote's stick walks, its trigger uses what the dot is on, another button or looking down opens the menu. If the stick does nothing, switch the remote to its cursor mode (hold **@** and press **A**, **B**, **C** or **D** until a cursor shows), or hold the trigger to walk.

**AR in the same headset** (its front cover must come off): open `http://localhost:5173/ar`, scan the code, take the cover off, press *Enter AR*, allow the camera, put the phone in. Look at the floor until an orange ring shows and press the trigger: the vehicle stands in your room. Hold the trigger to move it. The phone needs an up-to-date Chrome and Google Play Services for AR.

## Common problems

| Problem | Fix |
|---|---|
| `Port 5173 is already in use` | A backend is already running. Use it, or close the other window |
| Unity app says *Waiting for backend* | Start the backend first, or pass `-server` with the right address |
| Phone cannot connect | Same Wi-Fi as the laptop; allow `dotnet.exe` (or Node) through Windows Firewall on private networks |
| The Unity editor closes right after starting, *No valid Unity Editor license found* | Open Unity Hub, sign in, and check that its *Licenses* page lists a *Personal* licence (*Add* gets a free one). Keep the Hub open while using the editor |
| `unity\build.ps1` cannot find Unity | Install Unity 6000.6.10f1 with Windows Build Support from Unity Hub, or pass `-Unity "D:\path\to\Unity.exe"` |
