// overlays.js
// §10 オーバーレイ仕様。すべて Overlays 名義のオブジェクト群として構築し、
// updateOverlays() で毎フレーム可視状態・形状を更新する。

import * as THREE from "three";
import { CONST } from "./data.js";
import { gripOnPlane, radiusDirAt, tangentDirAt } from "./planeMath.js";

const degToRad = THREE.MathUtils.degToRad;
const thetaRad = degToRad(CONST.PLANE_TILT_DEG);

// ------------------------------------------------------------
// ラベル用スプライト（キャンバステキスト）
// ------------------------------------------------------------
function createLabelSprite(text, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.font = "28px sans-serif";
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 4, 32);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.5, 0.125, 1);
  return sprite;
}

// ------------------------------------------------------------
// 構築
// ------------------------------------------------------------
export function buildOverlays(scene, golferRefs) {
  const overlays = new THREE.Group();
  overlays.name = "Overlays";
  scene.add(overlays);

  // ---- 10.1 スイングプレーン ----
  const planeGeo = new THREE.PlaneGeometry(3.2, 3.2);
  const planeMat = new THREE.MeshBasicMaterial({
    color: 0x378add,
    opacity: 0.12,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const planeMesh = new THREE.Mesh(planeGeo, planeMat);
  planeMesh.rotation.x = thetaRad;
  planeMesh.position.set(...CONST.PLANE_CENTER);
  overlays.add(planeMesh);

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(planeGeo),
    new THREE.LineBasicMaterial({ color: 0x85b7eb, transparent: true, opacity: 0.5 })
  );
  planeMesh.add(edges);

  // ---- 10.2 グリップ軌道円＋軌跡 ----
  const orbitPts = [];
  for (let i = 0; i <= 96; i++) {
    orbitPts.push(gripOnPlane((i / 96) * 360));
  }
  const orbitGeo = new THREE.BufferGeometry().setFromPoints(orbitPts);
  const orbitCircle = new THREE.LineLoop(
    orbitGeo,
    new THREE.LineBasicMaterial({ color: 0xafa9ec, transparent: true, opacity: 0.5 })
  );
  overlays.add(orbitCircle);

  const MAX_TRAIL = 120;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_TRAIL * 3), 3));
  trailGeo.setDrawRange(0, 0);
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0x7f77dd }));
  overlays.add(trail);

  // ---- 10.3 半径方向・接線ベクトル ----
  const radialArrow = new THREE.ArrowHelper(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(),
    0.45,
    0xe24b4a,
    0.09,
    0.05
  );
  const tangentArrow = new THREE.ArrowHelper(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(),
    0.35,
    0x1d9e75,
    0.07,
    0.04
  );
  const radialLabel = createLabelSprite("半径方向に押す（甲側斜め前）", "#E24B4A");
  const tangentLabel = createLabelSprite("シャフト＝接線（自動）", "#1D9E75");
  overlays.add(radialArrow, tangentArrow, radialLabel, tangentLabel);

  // ---- 10.4 足圧インジケータ ----
  function makePressureDisc() {
    const geo = new THREE.CircleGeometry(0.06, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfac775,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.005;
    overlays.add(mesh);
    return mesh;
  }
  const pressureL = makePressureDisc();
  const pressureR = makePressureDisc();

  // ---- 10.5 ハンドルインジケータ（Thoraxの子にする） ----
  const handleGroup = new THREE.Group();
  handleGroup.position.set(0, 0.75, 0); // Thoraxローカル。頭上あたりに来るよう調整
  golferRefs.thorax.add(handleGroup);

  const arcGeo = new THREE.TorusGeometry(0.28, 0.012, 8, 32, Math.PI * 1.5); // 270°
  // handleGroup.scale.x の符号反転で左右の回転方向を表現するため、
  // 反転時の法線反転によるカリング消失を避けて DoubleSide にしておく。
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0x7f77dd,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
  });
  const arcMesh = new THREE.Mesh(arcGeo, arcMat);
  arcMesh.rotation.x = Math.PI / 2; // 水平円弧にする
  handleGroup.add(arcMesh);

  // 矢頭: 円弧の端(x=0.28, z=0)における接線方向(±Z)を向くように配置
  const arrowHeadGeo = new THREE.ConeGeometry(0.035, 0.08, 12);
  const arrowHead = new THREE.Mesh(arrowHeadGeo, arcMat);
  arrowHead.position.set(0.28, 0, 0);
  arrowHead.rotation.x = Math.PI / 2;
  handleGroup.add(arrowHead);

  // ---- 10.6 フラフープ ----
  const hoopGeo = new THREE.TorusGeometry(1, CONST.HOOP_TUBE, 12, 48);
  const hoopMat = new THREE.MeshStandardMaterial({
    color: 0xed93b1,
    transparent: true,
    opacity: 0.8,
    metalness: 0,
    roughness: 0.6,
  });
  const hoopMesh = new THREE.Mesh(hoopGeo, hoopMat);
  hoopMesh.rotation.x = thetaRad;
  hoopMesh.position.set(...CONST.SWING_CENTER);
  hoopMesh.scale.setScalar(CONST.HOOP_RADIUS_DEFAULT);
  overlays.add(hoopMesh);

  const hoopMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.5 })
  );
  hoopMesh.add(hoopMarker);

  return {
    overlays,
    planeMesh,
    orbitCircle,
    trail,
    trailGeo,
    MAX_TRAIL,
    radialArrow,
    tangentArrow,
    radialLabel,
    tangentLabel,
    pressureL,
    pressureR,
    handleGroup,
    arcMesh,
    arrowHead,
    hoopMesh,
    hoopMarker,
  };
}

// ------------------------------------------------------------
// 更新（毎フレーム）
// ------------------------------------------------------------
const C_VEC = new THREE.Vector3(...CONST.SWING_CENTER);

export function updateOverlays(ov, params, t, layers, gripWorld, golferRefs, sampleGripAngleAt) {
  // レイヤ可視状態
  ov.planeMesh.visible = layers.plane;
  ov.orbitCircle.visible = layers.orbit;
  ov.trail.visible = layers.orbit;
  ov.pressureL.visible = layers.pressure;
  ov.pressureR.visible = layers.pressure;
  ov.handleGroup.visible = layers.handle;
  ov.hoopMesh.visible = layers.hoop;

  const vectorsVisible = layers.vectors && t >= CONST.VECTOR_T_MIN && t <= CONST.VECTOR_T_MAX;
  ov.radialArrow.visible = vectorsVisible;
  ov.tangentArrow.visible = vectorsVisible;
  ov.radialLabel.visible = vectorsVisible;
  ov.tangentLabel.visible = vectorsVisible;

  // ---- ベクトル ----
  if (vectorsVisible) {
    const rDir = radiusDirAt(params.gripAngle);
    const tDir = tangentDirAt(params.gripAngle);
    ov.radialArrow.position.copy(gripWorld);
    ov.radialArrow.setDirection(rDir);
    ov.tangentArrow.position.copy(gripWorld);
    ov.tangentArrow.setDirection(tDir);
    ov.radialLabel.position.copy(gripWorld).addScaledVector(rDir, 0.5);
    ov.tangentLabel.position.copy(gripWorld).addScaledVector(tDir, 0.4);
  }

  // ---- 軌道の軌跡 (§10.2) ----
  if (layers.orbit) {
    const n = Math.min(ov.MAX_TRAIL, Math.max(2, Math.floor(t * ov.MAX_TRAIL) + 1));
    const posAttr = ov.trailGeo.attributes.position;
    for (let i = 0; i < n; i++) {
      const tt = (i / (n - 1)) * t;
      const angle = sampleGripAngleAt(tt);
      const pt = gripOnPlane(angle);
      posAttr.setXYZ(i, pt.x, pt.y, pt.z);
    }
    posAttr.needsUpdate = true;
    ov.trailGeo.setDrawRange(0, n);
  }

  // ---- 足圧 (§10.4) ----
  if (layers.pressure) {
    const rPct = params.pressureR;
    const lPct = 100 - rPct;
    const footL = new THREE.Vector3();
    const footR = new THREE.Vector3();
    golferRefs.legs.L.getWorldPosition(footL);
    golferRefs.legs.R.getWorldPosition(footR);

    const rLow = new THREE.Color(0xfac775);
    const rHigh = new THREE.Color(0xef9f27);

    ov.pressureL.position.set(footL.x, 0.005, footL.z + 0.15);
    ov.pressureL.scale.setScalar((0.06 + 0.14 * (lPct / 100)) / 0.06);
    ov.pressureL.material.color.copy(rLow).lerp(rHigh, lPct / 100);

    ov.pressureR.position.set(footR.x, 0.005, footR.z + 0.15);
    ov.pressureR.scale.setScalar((0.06 + 0.14 * (rPct / 100)) / 0.06);
    ov.pressureR.material.color.copy(rLow).lerp(rHigh, rPct / 100);
  }

  // ---- ハンドルインジケータ (§10.5) ----
  if (layers.handle) {
    const h = params.handle;
    const mag = Math.min(1, Math.abs(h));
    const isRight = h > 0;
    ov.arcMesh.material.color.set(isRight ? 0xef9f27 : 0x7f77dd);
    ov.arrowHead.material.color.set(isRight ? 0xef9f27 : 0x7f77dd);
    ov.arcMesh.material.opacity = 0.2 + 0.8 * mag;
    const s = 0.8 + 0.4 * mag;
    ov.handleGroup.scale.setScalar(mag < 0.02 ? 0.0001 : s);
    // 右ハンドル=反時計回り、左ハンドル=時計回り の向きをミラーで表現
    ov.handleGroup.scale.x = (isRight ? 1 : -1) * Math.abs(ov.handleGroup.scale.x);
  }

  // ---- フラフープ通常表示（マーカー回転） ----
  if (layers.hoop) {
    const phi = degToRad(params.thoraxRotY);
    ov.hoopMarker.position.set(Math.cos(phi), Math.sin(phi), 0);
  }
}

// ------------------------------------------------------------
// フラフープ収束デモ用: 半径と中心位置を外部から設定する
// ------------------------------------------------------------
// 半径だけを0へ縮めると中心C（体幹寄りの浮いた点）に収束してしまい、
// 「フラフープの最小形＝グリップ」という理論の核心（§4 / 用語集）が伝わらない。
// converge(0→1) で中心位置もアドレス時のグリップ位置へ同時に補間し、
// 縮小しきったときに実際のグリップ位置と一致するようにする。
const ADDRESS_GRIP = gripOnPlane(0);

export function setHoopRadius(ov, radius, converge = 0) {
  ov.hoopMesh.scale.setScalar(radius);
  ov.hoopMesh.position.lerpVectors(C_VEC, ADDRESS_GRIP, THREE.MathUtils.clamp(converge, 0, 1));
}
