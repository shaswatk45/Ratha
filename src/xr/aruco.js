// RATHA — ArUco marker detection + POSIT pose (js-aruco2, loaded as classic scripts).
let loading = null;
const load = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('failed to load ' + src)); document.head.appendChild(s); });

export function loadAruco() {
  loading ||= (async () => {
    for (const f of ['cv.js', 'svd.js', 'posit1.js', 'aruco.js']) await load('/vendor/aruco/' + f);
    return { AR: window.AR, POS: window.POS };
  })();
  return loading;
}

/** Marker → content mapping (printable sheet on #/markers). */
export const MARKERS = {
  0: { type: 'APC', label: 'ATLAS 8×8 · full vehicle' },
  1: { type: 'MBT', label: 'BASTION · full vehicle' },
  2: { type: 'TRK', label: 'MULE 4×4 · full vehicle' },
  3: { type: 'APC', label: 'Powerpack close-up', powerpack: true },
};

/**
 * Tracker over a <video>. Each call to step() returns [{ id, corners, pose:{R,t} }].
 * markerSize in metres → translation in metres. hfov in degrees (typical phone ≈ 63°).
 */
export async function createTracker(video, { markerSize = 0.1, width = 640, hfov = 63 } = {}) {
  const { AR, POS } = await loadAruco();
  const detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' });
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
  let posit = null, focal = 0, W = 0, H = 0;
  function setup() {
    W = width; H = Math.round(width * (video.videoHeight / video.videoWidth));
    cv.width = W; cv.height = H;
    focal = W / (2 * Math.tan((hfov * Math.PI) / 360));
    posit = new POS.Posit(markerSize, focal);
  }
  return {
    get size() { return { W, H, focal, vfov: (2 * Math.atan(H / 2 / focal) * 180) / Math.PI }; },
    step() {
      if (!video.videoWidth) return [];
      if (!posit || Math.abs(H - Math.round(W * (video.videoHeight / video.videoWidth))) > 1) setup();
      ctx.drawImage(video, 0, 0, W, H);
      const img = ctx.getImageData(0, 0, W, H);
      const markers = detector.detect(img);
      return markers.map(m => {
        const c = m.corners.map(p => ({ x: p.x - W / 2, y: -(p.y - H / 2) }));
        const pose = posit.pose(c);
        return { id: m.id, corners: m.corners, pose: { R: pose.bestRotation, t: pose.bestTranslation, err: pose.bestError } };
      });
    },
  };
}

/** Apply a POSIT pose to a three.js object (camera at origin looking down −Z). */
export function applyPose(obj, R, t, THREE, smooth = 0.5) {
  const e = new THREE.Euler(-Math.asin(-R[1][2]), -Math.atan2(R[0][2], R[2][2]), Math.atan2(R[1][0], R[1][1]), 'YXZ');
  const q = new THREE.Quaternion().setFromEuler(e);
  const p = new THREE.Vector3(t[0], t[1], -t[2]);
  if (!obj.userData.tracked) { obj.position.copy(p); obj.quaternion.copy(q); obj.userData.tracked = true; }
  else { obj.position.lerp(p, smooth); obj.quaternion.slerp(q, smooth); }
}
