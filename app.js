// app.js
// シーン構築、ポーズ適用 applyPose(t)、UIイベント、描画ループ。
// 設計方針（§6）: 状態は state = { t, playing, speed, layers, camera } に集約し、
// applyPose(t) が t を受け取って全パーツの姿勢を決める中心関数となる。

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { KEYFRAMES, PHASES, PHASE_TEXT, CONST, phaseAt, IMPACT_T } from "./data.js";
import { buildGolfer, updateGolferPose } from "./geometry.js";
import { buildOverlays, updateOverlays, setHoopRadius } from "./overlays.js";

// ============================================================
// 状態
// ============================================================
const state = {
  t: 0,
  playing: false,
  speed: 1,
  layers: {
    plane: true,
    orbit: true,
    vectors: true,
    pressure: true,
    handle: true,
    spine: true,
    hoop: false,
  },
  hoopDemo: {
    active: false,
    phase: null, // 'shrink' | 'hold' | 'reset'
    elapsed: 0,
  },
};

const SWING_DURATION_SEC = 3.5; // AC-03: 1x再生でスイング全体が約3.5秒
const LOOP_PAUSE_SEC = 0.8; // フィニッシュ到達後の静止時間

// ============================================================
// §9.4 補間: smoothstepをイージングに使った区分線形補間
// ============================================================
function smoothstep(x) {
  const c = THREE.MathUtils.clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
}

function sample(arr, t) {
  const times = KEYFRAMES.times;
  if (t <= times[0]) return arr[0];
  if (t >= times[times.length - 1]) return arr[arr.length - 1];
  for (let i = 0; i < times.length - 1; i++) {
    if (t >= times[i] && t <= times[i + 1]) {
      const span = times[i + 1] - times[i];
      const localT = span > 0 ? (t - times[i]) / span : 0;
      const e = smoothstep(localT);
      return arr[i] + (arr[i + 1] - arr[i]) * e;
    }
  }
  return arr[arr.length - 1];
}

function sampleAll(t) {
  return {
    pelvisShiftX: sample(KEYFRAMES.pelvisShiftX, t),
    pelvisRotY: sample(KEYFRAMES.pelvisRotY, t),
    thoraxRotY: sample(KEYFRAMES.thoraxRotY, t),
    sideBend: sample(KEYFRAMES.sideBend, t),
    forwardTilt: sample(KEYFRAMES.forwardTilt, t),
    gripAngle: sample(KEYFRAMES.gripAngle, t),
    wristCock: sample(KEYFRAMES.wristCock, t),
    shallowAngle: sample(KEYFRAMES.shallowAngle, t),
    pressureR: sample(KEYFRAMES.pressureR, t),
    handle: sample(KEYFRAMES.handle, t),
  };
}
function sampleGripAngleAt(t) {
  return sample(KEYFRAMES.gripAngle, t);
}

// ============================================================
// シーン構築 (M1)
// ============================================================
const viewportEl = document.getElementById("viewport");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a1f);

const camera = new THREE.PerspectiveCamera(
  45,
  viewportEl.clientWidth / viewportEl.clientHeight,
  0.05,
  100
);
camera.position.set(...CONST.CAMERA_PRESETS.oblique);
camera.lookAt(...CONST.CAMERA_LOOKAT);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(viewportEl.clientWidth, viewportEl.clientHeight);
viewportEl.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(...CONST.CAMERA_LOOKAT);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.update();

// ---- ライティング ----
const ambient = new THREE.AmbientLight(0xffffff, 0.55);
scene.add(ambient);
const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
dirLight.position.set(2.5, 4, 2);
scene.add(dirLight);

// ---- 地面・ボール ----
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(2.5, 48),
  new THREE.MeshStandardMaterial({ color: 0x26262c, metalness: 0, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const ball = new THREE.Mesh(
  new THREE.SphereGeometry(0.021, 16, 12),
  new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.4 })
);
ball.position.set(...CONST.BALL_POS);
scene.add(ball);

// ---- ゴルファー・オーバーレイ構築 ----
const golferRefs = buildGolfer(scene);
const overlayRefs = buildOverlays(scene, golferRefs);

// ============================================================
// applyPose(t): tを受け取って全パーツの姿勢を決める中心関数
// ============================================================
function applyPose(t) {
  const params = sampleAll(t);
  const { gripWorld } = updateGolferPose(golferRefs, params);
  updateOverlays(overlayRefs, params, t, state.layers, gripWorld, golferRefs, sampleGripAngleAt);

  // 脊柱ハイライトレイヤのON/OFF（メッシュ色は常に計算されるため、OFF時はニュートラル色に固定表示）
  for (const { mesh } of golferRefs.spineNodes) {
    if (!state.layers.spine) mesh.material.color.set(0xb4b2a9);
  }

  updatePhaseUI(t);
}

// ============================================================
// UI: フェーズ表示・タイムライン
// ============================================================
const phaseNameEl = document.getElementById("phaseName");
const phaseTextEl = document.getElementById("phaseText");
const currentPhaseLabelEl = document.getElementById("currentPhaseLabel");
const scrubberEl = document.getElementById("scrubber");
const phaseBandsEl = document.getElementById("phaseBands");

// タイムラインのフェーズ帯を構築（§9.1 の色でCSS配置）
for (const p of PHASES) {
  const band = document.createElement("div");
  band.className = "phase-band";
  band.style.left = `${p.from * 100}%`;
  band.style.width = `${(p.to - p.from) * 100}%`;
  band.style.background = p.color;
  band.dataset.name = p.name;
  phaseBandsEl.appendChild(band);
}

let lastPhaseName = null;
function updatePhaseUI(t) {
  const phase = phaseAt(t);
  if (phase.name !== lastPhaseName) {
    lastPhaseName = phase.name;
    phaseNameEl.textContent = phase.name;
    phaseTextEl.textContent = PHASE_TEXT[phase.name] || "";
    currentPhaseLabelEl.textContent = `現在: ${phase.name}`;
    for (const band of phaseBandsEl.children) {
      band.classList.toggle("current", band.dataset.name === phase.name);
    }
  }
  scrubberEl.value = String(t);
}

// ============================================================
// UI: レイヤトグル
// ============================================================
const layerCheckboxes = {
  plane: document.getElementById("layerPlane"),
  orbit: document.getElementById("layerOrbit"),
  vectors: document.getElementById("layerVectors"),
  pressure: document.getElementById("layerPressure"),
  handle: document.getElementById("layerHandle"),
  spine: document.getElementById("layerSpine"),
  hoop: document.getElementById("layerHoop"),
};
for (const [key, el] of Object.entries(layerCheckboxes)) {
  el.addEventListener("change", () => {
    state.layers[key] = el.checked;
    applyPose(state.t);
  });
}

// ============================================================
// UI: 再生・停止・速度
// ============================================================
const playBtn = document.getElementById("playBtn");
playBtn.addEventListener("click", () => {
  state.playing = !state.playing;
  playBtn.textContent = state.playing ? "⏸" : "▶";
});

document.querySelectorAll(".speed-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.speed = parseFloat(btn.dataset.speed);
    document.querySelectorAll(".speed-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  });
});

// ============================================================
// UI: スクラバー
// ============================================================
scrubberEl.addEventListener("input", () => {
  state.playing = false;
  playBtn.textContent = "▶";
  state.t = parseFloat(scrubberEl.value);
  trailResetGuard();
  applyPose(state.t);
});

let prevT = 0;
function trailResetGuard() {
  // tが戻った場合は軌跡が自然にクリアされる(updateOverlaysが毎回t=0からn点を再計算するため追加処理不要)
  prevT = state.t;
}

// ============================================================
// UI: カメラプリセット（0.6秒イージング補間）
// ============================================================
let camAnim = null;
function goToCamera(name) {
  const target = new THREE.Vector3(...CONST.CAMERA_PRESETS[name]);
  camAnim = {
    from: camera.position.clone(),
    to: target,
    t0: performance.now(),
    duration: 600,
  };
  document.querySelectorAll(".cam-btn").forEach((b) => b.classList.toggle("active", b.dataset.cam === name));
}
document.querySelectorAll(".cam-btn").forEach((btn) => {
  btn.addEventListener("click", () => goToCamera(btn.dataset.cam));
});

function updateCameraAnim() {
  if (!camAnim) return;
  const now = performance.now();
  const raw = THREE.MathUtils.clamp((now - camAnim.t0) / camAnim.duration, 0, 1);
  const e = smoothstep(raw);
  camera.position.lerpVectors(camAnim.from, camAnim.to, e);
  camera.lookAt(...CONST.CAMERA_LOOKAT);
  if (raw >= 1) camAnim = null;
}

// ============================================================
// UI: フラフープ収束デモ (§10.6 / FR-10 / AC-07)
// ============================================================
const hoopDemoBtn = document.getElementById("hoopDemoBtn");
const hoopCaptionEl = document.getElementById("hoopCaption");
const hoopCheckbox = layerCheckboxes.hoop;

hoopDemoBtn.addEventListener("click", () => {
  if (state.hoopDemo.active) return;
  state.playing = false;
  playBtn.textContent = "▶";
  state.t = 0;
  state.layers.hoop = true;
  hoopCheckbox.checked = true;
  applyPose(0);

  state.hoopDemo.active = true;
  state.hoopDemo.phase = "shrink";
  state.hoopDemo.elapsed = 0;
  hoopCaptionEl.classList.add("hidden");
  scrubberEl.disabled = true;
  hoopDemoBtn.disabled = true;
});

const HOOP_SHRINK_SEC = 4;
const HOOP_HOLD_SEC = 2;

function updateHoopDemo(dt) {
  const demo = state.hoopDemo;
  if (!demo.active) return;
  demo.elapsed += dt;

  if (demo.phase === "shrink") {
    const e = smoothstep(Math.min(demo.elapsed / HOOP_SHRINK_SEC, 1));
    const r = THREE.MathUtils.lerp(CONST.HOOP_RADIUS_DEFAULT, CONST.HOOP_RADIUS_MIN, e);
    setHoopRadius(overlayRefs, r, e); // 半径と同時に中心位置もグリップへ収束
    if (demo.elapsed >= HOOP_SHRINK_SEC) {
      demo.phase = "hold";
      demo.elapsed = 0;
      hoopCaptionEl.classList.remove("hidden");
    }
  } else if (demo.phase === "hold") {
    if (demo.elapsed >= HOOP_HOLD_SEC) {
      demo.phase = "reset";
      demo.elapsed = 0;
      hoopCaptionEl.classList.add("hidden");
    }
  } else if (demo.phase === "reset") {
    setHoopRadius(overlayRefs, CONST.HOOP_RADIUS_DEFAULT, 0);
    demo.active = false;
    demo.phase = null;
    scrubberEl.disabled = false;
    hoopDemoBtn.disabled = false;
  }
}

// ============================================================
// キーボード操作 (§11.2)
// ============================================================
window.addEventListener("keydown", (e) => {
  if (e.code === "Space") {
    e.preventDefault();
    state.playing = !state.playing;
    playBtn.textContent = state.playing ? "⏸" : "▶";
  } else if (e.code === "ArrowRight") {
    state.t = THREE.MathUtils.clamp(state.t + 0.01, 0, 1);
    applyPose(state.t);
  } else if (e.code === "ArrowLeft") {
    state.t = THREE.MathUtils.clamp(state.t - 0.01, 0, 1);
    applyPose(state.t);
  } else if (["Digit1", "Digit2", "Digit3", "Digit4"].includes(e.code)) {
    const names = ["back", "front", "top", "oblique"];
    goToCamera(names[parseInt(e.code.slice(-1), 10) - 1]);
  }
});

// ============================================================
// モバイル: パネル開閉
// ============================================================
const panelEl = document.getElementById("panel");
document.getElementById("panelToggle").addEventListener("click", () => {
  panelEl.classList.toggle("open");
});

// ============================================================
// リサイズ
// ============================================================
window.addEventListener("resize", () => {
  const w = viewportEl.clientWidth;
  const h = viewportEl.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

// ============================================================
// 再生ループ制御（フィニッシュで0.8秒静止 → t=0へ）
// ============================================================
let loopPauseRemaining = 0;

function advancePlayback(dt) {
  if (!state.playing) return;
  if (loopPauseRemaining > 0) {
    loopPauseRemaining -= dt;
    if (loopPauseRemaining <= 0) {
      state.t = 0;
      loopPauseRemaining = 0;
    }
    return;
  }
  const dtNorm = (dt * state.speed) / SWING_DURATION_SEC;
  state.t += dtNorm;
  if (state.t >= 1) {
    state.t = 1;
    loopPauseRemaining = LOOP_PAUSE_SEC;
  }
}

// ============================================================
// 描画ループ
// ============================================================
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  if (state.hoopDemo.active) {
    updateHoopDemo(dt);
  } else {
    advancePlayback(dt);
  }

  applyPose(state.t);
  updateCameraAnim();
  controls.update();
  renderer.render(scene, camera);
}

// 初期ポーズ・初期フェーズ帯反映
applyPose(0);
document.querySelector('.cam-btn[data-cam="oblique"]').classList.add("active");
requestAnimationFrame(animate);
