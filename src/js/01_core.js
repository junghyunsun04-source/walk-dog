import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { XREstimatedLight } from 'three/addons/webxr/XREstimatedLight.js';

/* ---------- 작은 도우미 ---------- */
const V3 = THREE.Vector3, Q4 = THREE.Quaternion;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const chance = p => Math.random() < p;
const pick = arr => arr[(Math.random() * arr.length) | 0];
const smooth = t => t * t * (3 - 2 * t);
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const dampA = (a, b, k, dt) => a + wrapA(b - a) * (1 - Math.exp(-k * dt));
const $ = s => document.querySelector(s);
const UP = new V3(0, 1, 0), DOWN = new V3(0, -1, 0);
const now = () => performance.now() / 1000;
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/* ---------- 견종 데이터 (단위: m) ----------
   H = 어깨높이(기갑). 몸통·머리·다리 비율은 실제 견종 표준 체형을 기준으로 잡음 */
const BREEDS = {
  maltese: {
    name: '말티즈', size: '어깨높이 20–25cm', weight: '3~4kg', H: 0.23,
    blurb: '하얀 솜털에 까만 눈코. 사람 곁을 졸졸 따라다니는 편이에요',
    torso: [0.05, 0.058, 0.106], legR: 0.017, pawR: 0.014,
    headR: 0.053, muzzle: [0.021, 0.018, 0.026], neckLen: 0.05, neckR: 0.033,
    ear: { type: 'drop', len: 0.078, w: 0.036, t: 0.01, fur: 1.7 },
    tail: { type: 'curl', len: 0.12, r: 0.012, fur: 1.8 },
    fur: { len: 0.021, dens: 430, droop: 0.45, curl: 0, root: '#cfc6b8', tip: '#fbfaf6', head: 1.25, ruff: 1.15, leg: 0.85, muzzle: 0.75 },
    eye: 0.0078, nose: '#141010', noseR: 0.0085,
    temper: { energy: 0.6, curiosity: 0.65, clingy: 0.85, pull: 0.3, stubborn: 0.3, alert: 0.45, bark: 1.15 }
  },
  poodle: {
    name: '푸들', size: '어깨높이 24–28cm', weight: '2~3kg', H: 0.27,
    blurb: '곱슬곱슬 테디베어 컷 토이푸들. 영리하고 산책을 정말 좋아해요',
    torso: [0.046, 0.055, 0.1], legR: 0.016, pawR: 0.012,
    headR: 0.049, muzzle: [0.019, 0.017, 0.04], neckLen: 0.065, neckR: 0.03,
    ear: { type: 'drop', len: 0.085, w: 0.042, t: 0.014, fur: 1.35 },
    tail: { type: 'pom', len: 0.07, r: 0.011, fur: 1.4 },
    fur: { len: 0.026, dens: 390, droop: 0.08, curl: 1, root: '#7a4420', tip: '#c98b50', head: 1.35, ruff: 1.0, leg: 0.95, muzzle: 0.9 },
    eye: 0.0072, nose: '#2a1a12', noseR: 0.008,
    temper: { energy: 0.85, curiosity: 0.8, clingy: 0.6, pull: 0.5, stubborn: 0.2, alert: 0.5, bark: 1.0 }
  },
  pomeranian: {
    name: '포메라니안', size: '어깨높이 18–22cm', weight: '1.5~3kg', H: 0.21,
    blurb: '풍성한 갈기와 여우 얼굴. 작은 소리에도 귀를 쫑긋 세워요',
    torso: [0.05, 0.054, 0.088], legR: 0.015, pawR: 0.013,
    headR: 0.049, muzzle: [0.015, 0.013, 0.02], neckLen: 0.038, neckR: 0.034,
    ear: { type: 'erect', len: 0.046, w: 0.032, t: 0.006, fur: 0.35 },
    tail: { type: 'plume', len: 0.1, r: 0.012, fur: 2.3 },
    fur: { len: 0.04, dens: 410, droop: 0.12, curl: 0, root: '#f2d3a6', tip: '#db7f30', head: 0.7, ruff: 1.6, leg: 0.6, muzzle: 0.45 },
    eye: 0.0075, nose: '#111111', noseR: 0.0075,
    temper: { energy: 0.9, curiosity: 0.75, clingy: 0.5, pull: 0.7, stubborn: 0.55, alert: 0.85, bark: 1.45 }
  }
};
const BREED_KEYS = ['maltese', 'poodle', 'pomeranian'];
const LEASH_COLORS = [
  { k: 'pink', name: '딸기우유', c: '#f39ab6' }, { k: 'mint', name: '민트', c: '#6fd0bd' },
  { k: 'lemon', name: '레몬', c: '#ffcd4f' }, { k: 'sky', name: '하늘', c: '#7dbdf0' }, { k: 'red', name: '빨강', c: '#e0412f' }
];
