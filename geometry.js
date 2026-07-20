// geometry.js
// §8 3Dモデル仕様（ボディ・クラブ）
// シーングラフの構築 (buildGolfer) と、パラメータを受け取って各パーツの
// 姿勢を確定する updateGolferPose を提供する。写実性は不要、単色マットの
// プリミティブのみで構成する（§8冒頭）。

import * as THREE from "three";
import { CONST } from "./data.js";
import { gripOnPlane, PLANE_NORMAL, radiusDirAt } from "./planeMath.js";

const MAT = (color) =>
  new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.9 });

// 側屈ハイライト用の色 (§10.7)
const SPINE_LEFT = new THREE.Color("#378ADD");
const SPINE_NEUTRAL = new THREE.Color("#B4B2A9");
const SPINE_RIGHT = new THREE.Color("#D85A30");

const SPINE_SEG_H = 0.13;
const SPINE_SEG_R = 0.05;

// ------------------------------------------------------------
// シリンダーを2点間に向けて張るヘルパー（§8.2 のゴム紐方式で使用）
// ------------------------------------------------------------
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function orientCylinderBetween(mesh, startWorld, endWorld, baseHeight) {
  const diff = new THREE.Vector3().subVectors(endWorld, startWorld);
  const len = Math.max(diff.length(), 1e-4);
  const mid = new THREE.Vector3().addVectors(startWorld, endWorld).multiplyScalar(0.5);
  mesh.position.copy(mid);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, diff.clone().normalize());
  mesh.scale.set(1, len / baseHeight, 1);
}

// ------------------------------------------------------------
// ボディ構築
// ------------------------------------------------------------
export function buildGolfer(scene) {
  const golferRoot = new THREE.Group();
  golferRoot.name = "GolferRoot";
  scene.add(golferRoot);

  // ---- Pelvis ----
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.95, 0);
  pelvis.rotation.order = "YZX";
  golferRoot.add(pelvis);

  const pelvisMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.22), MAT("#5C6370"));
  pelvis.add(pelvisMesh);

  // ---- 脚（骨盤の子。簡略化・IKなし §8.1注記） ----
  const legGroup = { L: null, R: null };
  for (const side of ["L", "R"]) {
    const sign = side === "L" ? 1 : -1;
    const leg = new THREE.Group();
    leg.position.set(sign * 0.12, -0.09, 0);
    pelvis.add(leg);

    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.05, 0.44, 10),
      MAT("#33373F")
    );
    thigh.position.set(0, -0.22, 0);
    leg.add(thigh);

    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.04, 0.38, 10),
      MAT("#2B2E35")
    );
    shin.position.set(0, -0.44 - 0.19, 0);
    leg.add(shin);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.06, 0.24), MAT("#1F2126"));
    foot.position.set(0, -0.44 - 0.38 - 0.03, 0.05);
    leg.add(foot);

    legGroup[side] = leg;
  }

  // ---- 脊柱3節 → 胸郭（チェーン構造） ----
  function makeSpineNode(parent, localY) {
    const node = new THREE.Group();
    node.position.set(0, localY, 0);
    node.rotation.order = "YZX";
    parent.add(node);

    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(SPINE_SEG_R, SPINE_SEG_R, SPINE_SEG_H, 10),
      MAT(SPINE_NEUTRAL.getHex())
    );
    mesh.position.set(0, SPINE_SEG_H / 2, 0);
    node.add(mesh);
    return { node, mesh };
  }

  const spine1 = makeSpineNode(pelvis, 0.09);
  const spine2 = makeSpineNode(spine1.node, SPINE_SEG_H);
  const spine3 = makeSpineNode(spine2.node, SPINE_SEG_H);

  // ---- Thorax ----
  const thorax = new THREE.Group();
  thorax.position.set(0, SPINE_SEG_H, 0);
  thorax.rotation.order = "YZX";
  spine3.node.add(thorax);

  const thoraxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.45, 0.24), MAT("#6C7480"));
  thoraxMesh.position.set(0, 0.225, 0);
  thorax.add(thoraxMesh);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), MAT("#C9B896"));
  head.position.set(0, 0.45 + 0.13, 0);
  thorax.add(head);

  // 肩の基準点（ローカル座標のみ保持。メッシュは持たない）
  const shoulderLocal = {
    L: new THREE.Vector3(0.22, 0.18, 0.05),
    R: new THREE.Vector3(-0.22, 0.18, 0.05),
  };

  // ---- 腕（毎フレーム肩→グリップに張り直す。scene直下に置く） ----
  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 8), MAT("#C9B896"));
  const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 8), MAT("#C9B896"));
  scene.add(armL, armR);

  // ---- グリップ・クラブ ----
  const gripPoint = new THREE.Object3D();
  gripPoint.name = "GripPoint";
  scene.add(gripPoint);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 8), MAT("#B9BEC7"));
  const clubHead = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.03), MAT("#20222A"));
  scene.add(shaft, clubHead);

  return {
    golferRoot,
    pelvis,
    pelvisMesh,
    legs: legGroup,
    spineNodes: [spine1, spine2, spine3],
    thorax,
    thoraxMesh,
    head,
    shoulderLocal,
    armL,
    armR,
    gripPoint,
    shaft,
    clubHead,
  };
}

// ------------------------------------------------------------
// ポーズ適用（§7 座標系・§9.2 パラメータ定義に基づく）
// ------------------------------------------------------------
// thoraxRotY はワールド絶対値。骨盤からの相対ヨー (thoraxRotY - pelvisRotY) を
// 「脊柱3節 + 胸郭」の4ノードに均等分配することで、チェーンの末端（胸郭）で
// 正確に thoraxRotY に到達させる。側屈 sideBend は脊柱3節にのみ 1/3 ずつ分配する
// （§8.1原文の記述どおり。胸郭自体は側屈を持たない）。
export function updateGolferPose(refs, p) {
  const deg = THREE.MathUtils.degToRad;

  // 骨盤: 横移動 + ヨー（§7: ヨーはY軸回転）
  refs.golferRoot.position.x = p.pelvisShiftX;
  refs.pelvis.rotation.set(0, deg(p.pelvisRotY), 0); // 骨盤は側屈/前傾を持たない

  const relativeYaw = p.thoraxRotY - p.pelvisRotY;
  const yawShare = relativeYaw / 4; // 脊柱3節 + 胸郭 の4ノードで均等分配
  const bendShare = p.sideBend / 3; // 脊柱3節のみに分配

  for (const { node } of refs.spineNodes) {
    node.rotation.set(0, deg(yawShare), deg(bendShare));
  }

  refs.thorax.rotation.set(deg(p.forwardTilt), deg(yawShare), 0);

  // 脊柱ハイライト (§10.7): sideBendに応じて色を線形補間
  const bendT = THREE.MathUtils.clamp((p.sideBend + 25) / 50, 0, 1); // -25..+25 を 0..1 に正規化(目安)
  for (const { mesh } of refs.spineNodes) {
    const c = new THREE.Color();
    if (p.sideBend <= 0) {
      c.copy(SPINE_NEUTRAL).lerp(SPINE_LEFT, THREE.MathUtils.clamp(-p.sideBend / 25, 0, 1));
    } else {
      c.copy(SPINE_NEUTRAL).lerp(SPINE_RIGHT, THREE.MathUtils.clamp(p.sideBend / 25, 0, 1));
    }
    mesh.material.color.copy(c);
  }

  // グリップ位置（§8.3の円軌道から直接計算）
  const gripWorld = gripOnPlane(p.gripAngle);
  refs.gripPoint.position.copy(gripWorld);

  // 腕（ゴム紐方式）
  // golferRoot配下（骨盤・脊柱3節・胸郭・脚）を一括でワールド行列更新する。
  // これにより肩位置だけでなく、オーバーレイ側で参照する脚(足圧位置)のワールド座標も
  // このフレーム内で最新化される。
  refs.golferRoot.updateWorldMatrix(false, true);
  const shoulderLWorld = refs.thorax.localToWorld(refs.shoulderLocal.L.clone());
  const shoulderRWorld = refs.thorax.localToWorld(refs.shoulderLocal.R.clone());
  orientCylinderBetween(refs.armL, shoulderLWorld, gripWorld, 1);
  orientCylinderBetween(refs.armR, shoulderRWorld, gripWorld, 1);

  // クラブ（リード腕=左腕の方向 + wristCock + shallowAngle。§8.2-3）
  //
  // wristCockは「リード腕とシャフトのなす角。180=一直線」(§9.2)。
  // 以前は leadArmDir を PLANE_NORMAL 軸まわりに (180-wristCock) 度だけ
  // applyAxisAngle で回転していたが、回転方向（符号）に根拠がなく、
  // wristCockが大きく変化する切り返し付近（160台→85前後、約90°の回転）で
  // シャフトが破綻した向きを向く原因になっていた。
  //
  // 代わりに、意味のはっきりした2方向を用意してクォータニオンでslerp補間する:
  //   ・wristCock=180（一直線）のとき   → leadArmDir（腕の延長方向）
  //   ・wristCockが最小（フルコック）のとき → outwardDir（中心Cから見て半径方向外向き。
  //     理論の核心である「半径方向」に対応し、どの局面でも破綻しない自然な向き）
  // この2方向の最短回転をslerpで補間するため、符号の恣意性がなく常に滑らかに繋がる。
  const leadArmDir = new THREE.Vector3().subVectors(gripWorld, shoulderLWorld).normalize();
  const outwardDir = radiusDirAt(p.gripAngle);
  const cockT = THREE.MathUtils.clamp((180 - p.wristCock) / 100, 0, 1); // 180→0、80→1 目安
  const qStart = new THREE.Quaternion(); // 恒等（leadArmDirそのまま）
  const qEnd = new THREE.Quaternion().setFromUnitVectors(leadArmDir, outwardDir);
  const qCock = new THREE.Quaternion().slerpQuaternions(qStart, qEnd, cockT);
  const shaftInPlane = leadArmDir.clone().applyQuaternion(qCock).normalize();

  const shallowRad = deg(p.shallowAngle);
  const shaftDir = shaftInPlane
    .clone()
    .multiplyScalar(Math.cos(shallowRad))
    .addScaledVector(PLANE_NORMAL, -Math.sin(shallowRad))
    .normalize();

  const shaftLen = 0.95;
  const tipWorld = gripWorld.clone().addScaledVector(shaftDir, shaftLen);
  orientCylinderBetween(refs.shaft, gripWorld, tipWorld, shaftLen);
  refs.clubHead.position.copy(tipWorld);
  refs.clubHead.quaternion.copy(refs.shaft.quaternion);

  return { gripWorld, shoulderLWorld, shoulderRWorld };
}
