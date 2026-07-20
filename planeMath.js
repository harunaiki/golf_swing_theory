// planeMath.js
// §8.3 / §10.1 / §14-4: スイングプレーンの傾き・グリップ軌道円まわりの座標変換を
// 一箇所に集約する。プレーン本体・軌道円・フラフープ・ベクトル類はすべてここを参照し、
// 傾きの値を重複してハードコードしない。

import * as THREE from "three";
import { CONST } from "./data.js";

const thetaRad = THREE.MathUtils.degToRad(CONST.PLANE_TILT_DEG); // -35°

// プレーンの面内基底ベクトル（ワールド座標）
// u: PlaneGeometryのローカルX軸（X回転では不変なのでそのままワールドX）
// v: PlaneGeometryのローカルY軸をrotation.x = thetaRad で回した結果
//    Rx(θ)・(0,1,0) = (0, cosθ, sinθ)
export const PLANE_U = new THREE.Vector3(1, 0, 0);
export const PLANE_V = new THREE.Vector3(0, Math.cos(thetaRad), Math.sin(thetaRad));
// プレーン法線 = u × v = (0, -sinθ, cosθ)
export const PLANE_NORMAL = new THREE.Vector3().crossVectors(PLANE_U, PLANE_V).normalize();

const C = new THREE.Vector3(...CONST.SWING_CENTER);
const R = CONST.SWING_RADIUS;

/**
 * gripAngle（度）→ グリップのワールド座標。
 * angle=0 が円の最下点（ボール側）、正がバックスイング方向（-X側へ上がる）。
 */
export function gripOnPlane(angleDeg, radius = R) {
  const a = THREE.MathUtils.degToRad(angleDeg);
  const p = C.clone();
  p.addScaledVector(PLANE_U, -radius * Math.sin(a));
  p.addScaledVector(PLANE_V, -radius * Math.cos(a));
  return p;
}

/**
 * 半径方向ベクトル（中心Cからグリップへ向かう正規化方向）
 */
export function radiusDirAt(angleDeg) {
  const grip = gripOnPlane(angleDeg);
  return grip.sub(C).normalize();
}

/**
 * 接線方向ベクトル（ダウンスイング中の進行方向 = gripAngleが減少する方向）
 */
export function tangentDirAt(angleDeg) {
  const a = THREE.MathUtils.degToRad(angleDeg);
  const dir = new THREE.Vector3();
  dir.addScaledVector(PLANE_U, Math.cos(a));
  dir.addScaledVector(PLANE_V, -Math.sin(a));
  return dir.normalize();
}

export function planeCenter() {
  return C.clone();
}

export function planeRadius() {
  return R;
}
