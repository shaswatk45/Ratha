using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// The camera: orbits a target (fleet, twin, diagnosis) or walks at eye height (maintenance bay),
    /// with an optional side-by-side stereo view for a headset viewer. On the command base (Fly) the page says where the eye is.
    /// </summary>
    public sealed class Rig : MonoBehaviour
    {
        public const float EyeHeight = 1.65f;
        private const float EyeGap = 0.064f;

        public Camera Left { get; private set; }
        private Camera _right;
        public bool Walking { get; private set; }
        public bool Stereo { get; private set; }
        /// <summary>A click on the 3D view that was not a drag.</summary>
        public event Action<Ray> Clicked;

        /// <summary>The page places the eye, the visitor turns the view.</summary>
        public bool Free { get; private set; }
        public Vector3 Eye { get; set; }
        public float Yaw { get => _yaw; set => _yaw = value; }
        public float Pitch { get => _pitch; set => _pitch = value; }
        /// <summary>Mouse wheel movement that the page has not used yet.</summary>
        public float Zoom { get; set; }
        /// <summary>The mouse turns the view directly and its pointer is hidden.</summary>
        public bool Locked { get; private set; }
        /// <summary>The left mouse button is held on the 3D view.</summary>
        public bool Pressed => _dragging || Locked && Input.GetMouseButton(0);
        public Vector3 Look => Quaternion.Euler(_pitch, _yaw, 0) * Vector3.forward;

        private Vector3 _target, _targetNow, _feet;
        private float _yaw, _pitch, _dist, _distNow, _yawNow, _pitchNow;
        private Rect _walkArea;
        private VisualElement _stage;
        private Vector2 _down;
        private bool _dragging;

        public void Init(VisualElement stage, Color background)
        {
            _stage = stage;
            Left = NewCamera("Camera", background);
            _right = NewCamera("Right eye", background);
            _right.enabled = false;
            gameObject.AddComponent<AudioListener>();
            stage.RegisterCallback<PointerDownEvent>(e => { if (e.button != 0) return; _down = e.localPosition; _dragging = true; stage.CapturePointer(e.pointerId); });
            stage.RegisterCallback<PointerCaptureOutEvent>(_ => _dragging = false);
            stage.RegisterCallback<PointerMoveEvent>(e => { if (_dragging) Turn(e.deltaPosition); });
            stage.RegisterCallback<PointerUpEvent>(e =>
            {
                stage.ReleasePointer(e.pointerId);
                if (_dragging && ((Vector2)e.localPosition - _down).magnitude < 6) Clicked?.Invoke(Stereo ? GazeRay : PointerRay(e.position));
                _dragging = false;
            });
            stage.RegisterCallback<WheelEvent>(e => { if (Free) Zoom += e.delta.y; else if (!Walking) _dist = Mathf.Clamp(_dist * (1 + e.delta.y * 0.04f), 2, 60); });
        }

        private Camera NewCamera(string name, Color background)
        {
            var c = new GameObject(name).AddComponent<Camera>();
            c.transform.SetParent(transform, false);
            c.clearFlags = CameraClearFlags.SolidColor;
            c.backgroundColor = background;
            c.nearClipPlane = 0.05f; c.farClipPlane = 200;
            c.allowHDR = false;
            return c;
        }

        // ---------- modes ----------
        public void Fly(float yaw, float pitch, bool keep)
        {
            Walking = false; Free = true; SetStereo(false);
            if (keep) (_yaw, _pitch) = (_kept.x, _kept.y); else (_yaw, _pitch) = (yaw, pitch);
            Left.fieldOfView = 62;
        }
        private Vector2 _kept;

        public void Face(float yaw, float pitch) { _yaw = yaw; _pitch = pitch; }

        public void Lock(bool on)
        {
            Locked = on; _dragging = false;
            UnityEngine.Cursor.lockState = on ? CursorLockMode.Locked : CursorLockMode.None; UnityEngine.Cursor.visible = !on;
        }

        /// <summary>The richer look of the command base: sky, glow and film curve, and a view of a kilometre.</summary>
        public void SetLook(bool on)
        {
            if (!on) { _kept = new Vector2(_yaw, _pitch); Free = false; Lock(false); }
            foreach (var c in new[] { Left, _right })
            {
                if (!c.TryGetComponent<BaseLook>(out var look)) look = c.gameObject.AddComponent<BaseLook>();
                look.enabled = on; c.allowHDR = on;
                c.clearFlags = on ? CameraClearFlags.Skybox : CameraClearFlags.SolidColor;
                c.nearClipPlane = on ? 0.12f : 0.05f; c.farClipPlane = on ? 1400 : 200;
                c.depthTextureMode = on ? DepthTextureMode.Depth : DepthTextureMode.None;
            }
        }

        public void Orbit(Vector3 target, float dist, float yaw, float pitch, bool jump = false)
        {
            Walking = false;
            SetStereo(false);
            _target = target; _dist = dist; _yaw = yaw; _pitch = pitch;
            Left.fieldOfView = 32;
            if (!jump) return;
            Snap();
            // arrive with a short glide instead of a hard cut
            _yawNow -= 22; _distNow *= 1.3f;
        }

        /// <summary>First-person mode, kept inside `area` (metres, x and z).</summary>
        public void Walk(Vector3 feet, float yaw, float pitch, Rect area)
        {
            Walking = true;
            _feet = feet; _walkArea = area; _yaw = yaw; _pitch = pitch;
            Left.fieldOfView = 60;
            Snap();
        }

        public void SetStereo(bool on)
        {
            Stereo = on;
            _right.enabled = on;
        }

        private void Snap() { _targetNow = _target; _distNow = _dist; _yawNow = _yaw; _pitchNow = _pitch; }

        private void Turn(Vector2 delta)
        {
            bool inside = Walking || Free;
            float k = inside ? 0.12f : 0.25f;
            _yaw += (inside ? -1 : 1) * delta.x * k;
            _pitch = Mathf.Clamp(_pitch + (inside ? -1 : 1) * delta.y * k, inside ? -75 : 3, inside ? 75 : 85);
        }

        // ---------- rays and projection ----------
        private float PixelsPerPoint => Screen.width / _stage.panel.visualTree.layout.width;

        /// <summary>Ray through a position in the interface.</summary>
        public Ray PointerRay(Vector2 panel) =>
            Left.ScreenPointToRay(new Vector3(panel.x * PixelsPerPoint, Screen.height - panel.y * PixelsPerPoint));

        /// <summary>Straight ahead between the two eyes, for headset use.</summary>
        public Ray GazeRay => new Ray(transform.position, transform.forward);

        /// <summary>Position of a world point in the interface, or null when it is outside the 3D view.</summary>
        public Vector2? ToPanel(Vector3 world)
        {
            var s = Left.WorldToScreenPoint(world);
            var p = new Vector2(s.x, Screen.height - s.y) / PixelsPerPoint;
            return s.z > 0 && _stage.worldBound.Contains(p) ? p : (Vector2?)null;
        }

        /// <summary>The same position measured inside the 3D view.</summary>
        public Vector2? ToStage(Vector3 world) => ToPanel(world) is Vector2 p ? _stage.WorldToLocal(p) : (Vector2?)null;

        private void LateUpdate()
        {
            // a release outside the window never reaches the view: let go here, or the view would keep
            // the mouse and swallow the next click anywhere (the sidebar included)
            if (_dragging && !Input.GetMouseButton(0))
            {
                _dragging = false;
                if (_stage.HasPointerCapture(PointerId.mousePointerId)) _stage.ReleasePointer(PointerId.mousePointerId);
            }
            if (_stage?.panel == null || float.IsNaN(_stage.worldBound.width)) return;
            if (Locked) { _yaw += Input.GetAxisRaw("Mouse X") * 2.2f; _pitch = Mathf.Clamp(_pitch - Input.GetAxisRaw("Mouse Y") * 2.2f, -75, 75); }
            float t = Mathf.Min(1, Time.deltaTime * 9);
            _targetNow = Vector3.Lerp(_targetNow, _target, t);
            _distNow = Mathf.Lerp(_distNow, _dist, t);
            _yawNow = Mathf.Lerp(_yawNow, _yaw, Walking ? 1 : t);
            _pitchNow = Mathf.Lerp(_pitchNow, _pitch, Walking ? 1 : t);
            var look = Quaternion.Euler(_pitchNow, _yawNow, 0);

            if (Free) transform.SetPositionAndRotation(Eye, Quaternion.Euler(_pitch, _yaw, 0));
            else if (Walking)
            {
                var move = Quaternion.Euler(0, _yaw, 0) * new Vector3(Input.GetAxisRaw("Horizontal"), 0, Input.GetAxisRaw("Vertical"));
                _feet += Vector3.ClampMagnitude(move, 1) * (2.4f * Time.deltaTime);
                _feet.x = Mathf.Clamp(_feet.x, _walkArea.xMin, _walkArea.xMax);
                _feet.z = Mathf.Clamp(_feet.z, _walkArea.yMin, _walkArea.yMax);
                transform.SetPositionAndRotation(_feet + Vector3.up * EyeHeight, look);
            }
            else transform.SetPositionAndRotation(_targetNow - look * Vector3.forward * _distNow, look);

            // draw only into the part of the window the panels leave free
            var b = _stage.worldBound;
            var full = _stage.panel.visualTree.layout.size;
            var view = new Rect(b.x / full.x, 1 - b.yMax / full.y, b.width / full.x, b.height / full.y);
            Left.rect = Stereo ? new Rect(0, 0, 0.5f, 1) : view;
            _right.rect = new Rect(0.5f, 0, 0.5f, 1);
            _right.fieldOfView = Left.fieldOfView;
            Left.transform.localPosition = Stereo ? Vector3.left * (EyeGap / 2) : Vector3.zero;
            _right.transform.localPosition = Vector3.right * (EyeGap / 2);
        }
    }
}
