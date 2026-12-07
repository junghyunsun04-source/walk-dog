/* ---------- 강아지 모델 + 애니메이션 ----------
   좌표: 강아지 정면 = +z, 위 = +y, 강아지 왼쪽 = +x. 단위 m (실제 크기) */
const GAITS = {
  // off: 다리별 위상 [앞왼, 앞오, 뒤왼, 뒤오]
  walk:   { beta: 0.66, off: [0.25, 0.75, 0.0, 0.5], th: 0.36, fmin: 1.3, fmax: 3.2, lift: 0.022, bob: 0.0035, pitchA: 0, rollA: 0.022 },
  trot:   { beta: 0.5,  off: [0.0, 0.5, 0.5, 0.0],   th: 0.42, fmin: 2.4, fmax: 4.8, lift: 0.032, bob: 0.005, pitchA: 0.01, rollA: 0.008 },
  gallop: { beta: 0.38, off: [0.55, 0.65, 0.0, 0.1], th: 0.5,  fmin: 3.2, fmax: 5.4, lift: 0.042, bob: 0.012, pitchA: 0.1, rollA: 0 }
};
const POSE_KEYS = ['sit', 'lie', 'bow', 'brace', 'markL', 'markR', 'squat', 'scratchL', 'scratchR', 'sniff'];

const _v1 = new V3(), _v2 = new V3(), _v3 = new V3(), _v4 = new V3(), _q1 = new Q4(), _q2 = new Q4(), _q3 = new Q4();
const _m3 = new THREE.Matrix4();
const XAXIS = new V3(1, 0, 0);

const MATS = {
  nose: c => gradeMat(new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.3 })),
  rim: gradeMat(new THREE.MeshStandardMaterial({ color: 0x1c1310, roughness: 0.7 })),
  glint: gradeMat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })),
  metal: gradeMat(new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.2 })),
  eye: gradeMat(new THREE.MeshPhysicalMaterial({ color: 0x0b0706, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04 })),
  tongue: gradeMat(new THREE.MeshStandardMaterial({ color: 0xd46a77, roughness: 0.32 })),
  mouth: gradeMat(new THREE.MeshStandardMaterial({ color: 0x3a1515, roughness: 0.6 })),
  collar: gradeMat(new THREE.MeshStandardMaterial({ color: 0xd8392b, roughness: 0.5 })),
  tag: gradeMat(new THREE.MeshStandardMaterial({ color: 0xe8c45a, metalness: 0.9, roughness: 0.25 }))
};

/* 귀여운 소품: 리본, 하트 이름표 */
const accMat = (c, r = 0.5) => { const m = gradeMat(new THREE.MeshStandardMaterial({ color: c, roughness: r })); m.userData.acc = true; return m; };
function makeBow(color, size) {
  const g = new THREE.Group(), m = accMat(color, 0.55);
  for (const sd of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.21, 10, 20), m);
    loop.scale.set(1, 0.66, 0.5); loop.position.set(sd * 0.56, 0.02, 0); loop.rotation.z = sd * 0.22; g.add(loop);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.8, 0.1), m);
    tail.position.set(sd * 0.26, -0.52, 0.03); tail.rotation.z = sd * 0.38; g.add(tail);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10), m); knot.scale.set(0.95, 1.1, 0.75); g.add(knot);
  g.scale.setScalar(size); return g;
}
function heartGeo(size) {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.42); sh.bezierCurveTo(-0.08, -0.3, -0.5, -0.06, -0.5, 0.2); sh.bezierCurveTo(-0.5, 0.46, -0.2, 0.56, 0, 0.34);
  sh.bezierCurveTo(0.2, 0.56, 0.5, 0.46, 0.5, 0.2); sh.bezierCurveTo(0.5, -0.06, 0.08, -0.3, 0, -0.42);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 14 });
  g.center(); g.scale(size, size, size); return g;
}

class Dog {
  constructor(key, sex = 'm', shells = 16, opts = {}) {
    this.color = opts.collar || '#f39ab6';
    this.combU = { value: new V3() };
    this.key = key; this.B = BREEDS[key]; this.sex = sex; this.shells = shells;
    this.root = new THREE.Group(); this.root.name = 'dog';
    this.proxies = []; this.furMats = []; this.eyes = []; this.ears = []; this.legs = []; this.tailSegs = [];
    this.pos = new V3(); this.vel = new V3(); this.yaw = 0; this.yawRate = 0;
    this._build();
    this._initAnim();
  }

  _fur(parent, geo, mul = 1, o = {}) {
    const F = this.B.fur;
    const mat = makeFurMaterial({
      root: o.root || F.root, tip: o.tip || F.tip, len: F.len * mul, dens: F.dens * (o.dens || 1),
      droop: o.droop ?? F.droop, curl: o.curl ?? F.curl, shells: this.shells, combU: this.combU, combK: o.comb ?? 0.6
    });
    this.furMats.push(mat);
    const g = new THREE.Group();
    const m = new THREE.InstancedMesh(geo, mat, this.shells);
    const I = new THREE.Matrix4();
    for (let i = 0; i < this.shells; i++) m.setMatrixAt(i, I);
    m.frustumCulled = false;
    g.add(m);
    if (o.shadow !== false) {
      geo.computeBoundingSphere();
      const p = new THREE.Mesh(geo, PROXY_MAT);
      p.scale.setScalar(1 + (F.len * mul * 0.55) / Math.max(geo.boundingSphere.radius * 0.7, 0.008));
      p.layers.set(1); p.castShadow = true;
      g.add(p); this.proxies.push(p);
    }
    parent.add(g);
    return g;
  }

  _build() {
    const B = this.B, F = B.fur, [w, h, l] = B.torso, fl = F.len;
    this.dims = { w, h, l };
    this.sc = B.H / 0.23;
    this.bodyY = B.H - h;

    const body = this.body = new THREE.Group();
    body.position.y = this.bodyY; this.root.add(body);
    this.torso = this._fur(body, ell(w, h, l), 1, { comb: 1 });
    this.chest = this._fur(body, ell(w * 1.02, h * 1.04, h * 0.95), F.ruff, { comb: 0.8 });
    this.chest.position.set(0, -h * 0.04, l * 0.55);
    const rump = this._fur(body, ell(w * 0.98, h * 0.95, h * 0.92), 1, { comb: 1 });
    rump.position.set(0, -h * 0.02, -l * 0.6);

    /* 목 */
    const nr = B.neckR, nl = B.neckLen;
    this.neckRest = 0.95;
    const neck = this.neck = new THREE.Group(); neck.rotation.order = 'YXZ';
    neck.position.set(0, h * 0.5, l * 0.78); body.add(neck);
    const nm = this._fur(neck, ell(nr, nr * 1.05, nl * 0.75 + 0.01), F.ruff * 0.95, { comb: 0.6 });
    nm.position.z = nl * 0.45;
    /* 목줄: 두툼한 파스텔 밴드 + D링 + 리본 + 하트 이름표 */
    const collarR = nr * 1.04 + fl * F.ruff * (F.ruff > 1.3 ? 0.28 : 0.5), cz = nl * 0.22, sc = this.sc;
    this.collarMat = accMat(this.color, 0.48);
    const band = new THREE.Mesh(new THREE.TorusGeometry(collarR, 0.0052 * sc, 10, 44), this.collarMat);
    band.scale.z = 1.7; band.position.z = cz; neck.add(band);
    const dring = new THREE.Mesh(new THREE.TorusGeometry(0.0058 * sc, 0.0013 * sc, 8, 20), MATS.metal);
    dring.rotation.y = Math.PI / 2; dring.position.set(0, collarR + 0.0055 * sc, cz); neck.add(dring);
    this.collarAnchor = new THREE.Object3D(); this.collarAnchor.position.set(0, collarR + 0.01 * sc, cz); neck.add(this.collarAnchor);
    const bowOut = Math.max(collarR + 0.006, nr + fl * F.ruff * 0.78);
    const bow = makeBow(this.color, 0.017 * sc); bow.rotation.x = Math.PI / 2; bow.position.set(0, -bowOut, cz + 0.002); neck.add(bow);
    this.tagPivot = new THREE.Group(); this.tagPivot.position.set(0, -bowOut - 0.004, cz - 0.002); neck.add(this.tagPivot);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0028 * sc, 0.0008 * sc, 6, 14), MATS.metal); ring.position.y = -0.003 * sc; this.tagPivot.add(ring);
    const heart = new THREE.Mesh(heartGeo(0.017 * sc), MATS.tag); heart.position.y = -0.0115 * sc; this.tagPivot.add(heart);
    this.tagSwing = new V3(0, -1, 0);

    /* 머리 */
    const head = this.head = new THREE.Group(); head.rotation.order = 'YXZ';
    head.position.z = nl; neck.add(head);
    const hr = B.headR;
    this.cranC = new V3(0, hr * 0.3, hr * 0.25);
    const cran = this._fur(head, ell(hr, hr * 0.95, hr * 0.98), F.head, { comb: 0.45 });
    cran.position.copy(this.cranC);
    const [mx, my, mz] = B.muzzle;
    const mzc = new V3(0, this.cranC.y - hr * 0.4, this.cranC.z + hr * 0.78 + mz * 0.5);
    const muz = this._fur(head, ell(mx, my, mz), F.muzzle, { comb: 0.25 });
    muz.position.copy(mzc);
    const nose = this.nose = new THREE.Mesh(ell(B.noseR * 1.15, B.noseR * 0.85, B.noseR * 0.8, 16, 12), MATS.nose(B.nose));
    nose.position.set(0, mzc.y + my * 0.45, mzc.z + mz * 0.95 + fl * F.muzzle * 0.5); head.add(nose);
    for (const s of [-1, 1]) {
      // 눈: 촉촉한 까만 눈 + 아이라인(눈가 테두리) + 반짝이
      const e = new THREE.Group(), r = B.eye;
      const dir = new V3(s * 0.45, 0.04, 0.89).normalize();
      e.position.copy(this.cranC).addScaledVector(dir, hr + fl * F.head * 0.72);
      e.quaternion.setFromUnitVectors(new V3(0, 0, 1), dir);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), MATS.eye); e.add(ball);
      const rim = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), MATS.rim); rim.scale.set(1.32, 1.24, 0.6); rim.position.z = -r * 0.42; e.add(rim);
      const gl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.22, 10, 8), MATS.glint);
      gl.position.copy(new V3(r * 0.34, r * 0.4, r * 0.86).applyQuaternion(e.quaternion.clone().invert())); e.add(gl);
      head.add(e); this.eyes.push(e);
    }
    if (this.key === 'maltese') { // 말티즈 하면 머리 위 리본
      const tb = makeBow(this.color, 0.02 * this.sc);
      tb.position.copy(this.cranC).add(new V3(0, hr * 0.92 + fl * F.head * 0.55, -hr * 0.12)); tb.rotation.x = -0.35; head.add(tb);
    }
    const mouth = new THREE.Mesh(ell(mx * 0.72, my * 0.3, mz * 0.8, 14, 10), MATS.mouth);
    mouth.position.set(0, mzc.y - my * 0.5, mzc.z); head.add(mouth);
    const jaw = this.jaw = new THREE.Group();
    jaw.position.set(0, mzc.y - my * 0.55, mzc.z - mz * 0.75); head.add(jaw);
    const jm = this._fur(jaw, ell(mx * 0.8, my * 0.45, mz * 0.85), F.muzzle * 0.8, { shadow: false });
    jm.position.set(0, -my * 0.18, mz * 0.78);
    const tongue = this.tongue = new THREE.Mesh(ell(mx * 0.55, 0.0028, mz * 0.72, 14, 8), MATS.tongue);
    tongue.position.set(0, 0.001, mz * 0.72); jaw.add(tongue);
    this.tongueZ = mz * 0.72;

    /* 귀 */
    const E = B.ear;
    for (const s of [-1, 1]) {
      const ep = new THREE.Group(); ep.rotation.order = 'ZXY';
      if (E.type === 'drop') {
        ep.position.copy(this.cranC).add(new V3(s * hr * 0.74, hr * 0.42, -hr * 0.05));
        const em = this._fur(ep, ell(E.t, E.len * 0.5, E.w * 0.5), E.fur, { droop: F.droop + 0.3, shadow: false, comb: 0 });
        em.position.set(s * E.t * 0.7, -E.len * 0.42, 0);
      } else {
        ep.position.copy(this.cranC).add(new V3(s * hr * 0.5, hr * 0.8, -hr * 0.15));
        const cone = new THREE.ConeGeometry(E.w * 0.5, E.len, 14, 4).translate(0, E.len * 0.5, 0).scale(1, 1, 0.55);
        this._fur(ep, cone, E.fur, { shadow: false, comb: 0 });
      }
      head.add(ep);
      this.ears.push({ g: ep, s, drop: E.type === 'drop', x: 0, z: 0, vx: 0, vz: 0 });
    }

    /* 다리 (2관절 IK) */
    const defs = [{ front: true, s: 1 }, { front: true, s: -1 }, { front: false, s: 1 }, { front: false, s: -1 }];
    for (const d of defs) {
      const at = d.front ? new V3(d.s * w * 0.55, -h * 0.3, l * 0.6) : new V3(d.s * w * 0.6, -h * 0.25, -l * 0.62);
      const hip = new THREE.Group(); hip.position.copy(at); body.add(hip);
      const drop = this.bodyY + at.y - B.pawR * 0.75;
      const total = drop * (d.front ? 1.04 : 1.1);
      const a = total * (d.front ? 0.52 : 0.5), b = total - a;
      const upper = new THREE.Group(); hip.add(upper);
      this._fur(upper, capsule(B.legR * (d.front ? 1.0 : 1.35), a), F.leg * (d.front ? 1 : 1.2), { comb: 0.35 });
      const lower = new THREE.Group(); lower.position.y = -a; upper.add(lower);
      this._fur(lower, capsule(B.legR * 0.88, b), F.leg * 0.95, { comb: 0.15 });
      const paw = new THREE.Group(); paw.position.y = -b; lower.add(paw);
      const pm = this._fur(paw, ell(B.pawR * 1.05, B.pawR * 0.75, B.pawR * 1.25, 16, 10), F.leg * 0.85, { shadow: false, comb: 0 });
      pm.position.set(0, -B.pawR * 0.1, B.pawR * 0.35);
      this.legs.push({ ...d, hip, upper, lower, paw, a, b, at, neutral: new V3(at.x, 0, at.z), flex: 0 });
    }

    /* 꼬리 */
    const T = B.tail;
    const tb = new THREE.Group(); tb.position.set(0, h * 0.62, -l * 0.92); tb.rotation.y = Math.PI; body.add(tb);
    this.tailWag = new THREE.Group(); tb.add(this.tailWag);
    const n = T.type === 'pom' ? 2 : 3, segLen = T.len / n;
    let parent = this.tailWag;
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group(); if (i > 0) g.position.z = segLen; parent.add(g);
      const r = T.r * (1 - i * 0.22);
      const mul = T.type === 'plume' ? T.fur * (0.75 + i * 0.25) : T.fur;
      const m = this._fur(g, ell(r, r, segLen * 0.62), mul, { droop: T.type === 'curl' ? 0.95 : F.droop + 0.15, shadow: false, comb: 0 });
      m.position.z = segLen * 0.5;
      this.tailSegs.push(g); parent = g;
    }
    if (T.type === 'pom') { const pom = this._fur(parent, ell(0.019, 0.019, 0.019), 1.35, { shadow: false, comb: 0 }); pom.position.z = segLen * 1.05; }
    this.tailRest = T.type === 'curl' ? [1.15, 0.8, 0.65] : T.type === 'plume' ? [1.4, 0.55, 0.4] : [0.8, 0.15];

    this.root.updateMatrixWorld(true);
    this.collarAnchor.getWorldPosition(_v1);
    this.collarLocal = _v1.clone(); // 루트 기준 목줄 고리 위치(서 있을 때)
    this._poses();
  }

  _poses() {
    const { w, h, l } = this.dims, B = this.B, fl = B.fur.len, sc = this.sc, by = this.bodyY;
    const L = this.legs;
    const rot = (p, dy, dz, pt) => { // 몸 회전 후 관절의 루트 기준 위치
      const c = Math.cos(p), s = Math.sin(p);
      return { y: by + dy + pt.y * c + pt.z * s, z: dz - pt.y * s + pt.z * c };
    };
    const P = {};
    const blank = () => [new V3(), new V3(), new V3(), new V3()];
    // 앉기
    { const p = 0.85, dz = -l * 0.12;
      const dy = fl * 0.35 - by + h * 0.9 * Math.cos(p) + l * 0.6 * Math.sin(p);
      const feet = blank();
      for (let i = 0; i < 4; i++) {
        const j = rot(p, dy, dz, L[i].at);
        feet[i].set(L[i].s * (L[i].front ? 0 : 0.01 * sc), 0, (L[i].front ? j.z + 0.012 : j.z + 0.045 * sc) - L[i].neutral.z);
      }
      P.sit = { dy, dz, pitch: p, roll: 0, feet, neck: -0.25 }; }
    // 엎드리기
    { const dy = fl * 0.45 + h * 0.92 - by, feet = blank();
      for (let i = 0; i < 4; i++) {
        if (L[i].front) feet[i].set(-L[i].s * 0.004, 0, 0.085 * sc);
        else feet[i].set(L[i].s * (w + 0.012) - L[i].neutral.x, 0, -l * 0.3 - L[i].neutral.z);
      }
      P.lie = { dy, dz: 0, pitch: 0, roll: 0, feet, neck: 0.15 }; }
    // 기지개(플레이 바우)
    { const feet = blank(); feet[0].z = feet[1].z = 0.1 * sc;
      P.bow = { dy: -0.035 * sc, dz: -0.01, pitch: -0.42, roll: 0, feet, neck: 0.1 }; }
    // 버티기
    { const feet = blank(); feet[0].z = feet[1].z = 0.045 * sc; feet[2].z = feet[3].z = 0.012;
      P.brace = { dy: -0.012 * sc, dz: -0.02 * sc, pitch: 0.05, roll: 0, feet, neck: 0.15 }; }
    // 다리 들기 (수컷 영역표시)
    for (const [k, s, li, oi] of [['markL', 1, 2, 3], ['markR', -1, 3, 2]]) {
      const feet = blank();
      feet[li].set(s * 0.075 * sc, 0.075 * sc, 0.03 * sc); feet[oi].set(-s * 0.01, 0, 0.02);
      feet[0].x = feet[1].x = -s * 0.006;
      P[k] = { dy: -0.005, dz: 0.005, pitch: 0.04, roll: s * 0.12, feet, neck: 0 };
    }
    // 쪼그려 앉기 (암컷)
    { const feet = blank(); feet[2].set(0.012, 0, 0.05 * sc); feet[3].set(-0.012, 0, 0.05 * sc); feet[0].z = feet[1].z = 0.02;
      P.squat = { dy: -0.06 * sc, dz: -0.01, pitch: 0.3, roll: 0, feet, neck: -0.1 }; }
    // 앉아서 뒷발로 귀 긁기
    for (const [k, s, li] of [['scratchL', 1, 2], ['scratchR', -1, 3]]) {
      const base = P.sit, feet = base.feet.map(v => v.clone());
      const tgt = new V3(s * (w + 0.03 * sc), base.dy + by + 0.07 * sc, l * 0.45);
      feet[li].set(tgt.x - L[li].neutral.x, tgt.y, tgt.z - L[li].neutral.z);
      P[k] = { ...base, feet, roll: -s * 0.06, neck: -0.1, scratch: s };
    }
    // 냄새 맡기 (몸 앞을 낮춤)
    { const feet = blank(); feet[0].z = feet[1].z = -0.012 * sc;
      P.sniff = { dy: -0.03 * sc, dz: 0, pitch: -0.2, roll: 0, feet, neck: 0.95 }; }
    this.P = P;
  }

  _initAnim() {
    const A = this.A = {
      W: {}, WT: {}, poseRate: 4,
      phase: 0, speed: 0, gait: 'walk', off: GAITS.walk.off.slice(),
      look: new V3(), lookW: 0, lookWT: 0, hy: 0, hp: 0, tilt: 0, tiltT: 0, idleLook: new V3(), idleT: 0,
      sniffSpot: null, wagAmp: 0.3, wagAmpT: 0.3, wagFreq: 4, wagFreqT: 4, wagPh: 0, tailLift: 1, tailLiftT: 1,
      pant: 0, pantT: 0, jaw: 0, jawT: 0, chew: 0, tongue: 0, tongueT: 0,
      alert: 0, alertT: 0, earsBack: 0, earsBackT: 0, eyesClosed: 0, eyesClosedT: 0,
      blinkT: rand(1, 4), blink: 0, breath: 0, shake: 0, kick: 0, t: 0,
      headPrev: new V3(), headVel: new V3(), headInit: false
    };
    for (const k of POSE_KEYS) { A.W[k] = 0; A.WT[k] = 0; }
  }

  /* ---- 행동 쪽에서 부르는 API ---- */
  pose(name, w = 1) { for (const k of POSE_KEYS) if (k !== 'sniff') this.A.WT[k] = 0; if (name && name !== 'stand') this.A.WT[name] = w; }
  sniffing(v) { this.A.WT.sniff = v; }
  lookAt(p, w = 1) { if (p) { this.A.look.copy(p); this.A.lookWT = w; } else this.A.lookWT = 0; }
  wag(amp, freq = 4) { this.A.wagAmpT = amp; this.A.wagFreqT = freq; }
  tail(lift) { this.A.tailLiftT = lift; }
  pant(v) { this.A.pantT = v; }
  mouth(v) { this.A.jawT = v; }
  tongueOut(v) { this.A.tongueT = v; }
  chew(on) { this.A.chew = on ? 1 : 0; }
  alertEars(v) { this.A.alertT = v; }
  earsBack(v) { this.A.earsBackT = v; }
  eyesClose(v) { this.A.eyesClosedT = v; }
  tiltHead(a) { this.A.tiltT = a; }
  shake() { this.A.shake = 0.95; }
  kick(on) { this.A.kick = on ? Math.max(this.A.kick, 0.001) : 0; }

  teleport(p, yaw) { this.pos.copy(p); if (yaw !== undefined) this.yaw = yaw; this.vel.set(0, 0, 0); this.yawRate = 0; this.A.headInit = false; this.A.speed = 0; }
  get fwd() { return _v4.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  collarWorld(out) { return this.collarAnchor.getWorldPosition(out); }
  noseWorld(out) { return this.nose.getWorldPosition(out); }
  headWorld(out) { return this.head.getWorldPosition(out); }

  /* ---- 매 프레임 ---- */
  update(dt, env) {
    const A = this.A, B = this.B, sc = this.sc, { w, h, l } = this.dims;
    A.t += dt;
    for (const k of POSE_KEYS) A.W[k] = damp(A.W[k], A.WT[k], k === 'sniff' ? 6 : A.poseRate, dt);
    let wsum = 0; for (const k of POSE_KEYS) if (k !== 'sniff') wsum += A.W[k];
    const stand = clamp(1 - wsum, 0, 1);

    /* 보행 */
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const want = Math.max(sp, Math.abs(this.yawRate) * 0.07);
    A.speed = damp(A.speed, want, 12, dt);
    if (A.gait === 'walk' && A.speed > 0.68) A.gait = 'trot';
    else if (A.gait === 'trot' && A.speed < 0.5) A.gait = 'walk';
    else if (A.gait === 'trot' && A.speed > 1.95) A.gait = 'gallop';
    else if (A.gait === 'gallop' && A.speed < 1.6) A.gait = 'trot';
    const G = GAITS[A.gait];
    for (let i = 0; i < 4; i++) {
      let d = G.off[i] - A.off[i]; d -= Math.round(d);
      A.off[i] = (A.off[i] + d * (1 - Math.exp(-8 * dt)) + 1) % 1;
    }
    const Lg = (this.legs[0].a + this.legs[0].b) * 0.9;
    let f = A.speed * G.beta / (2 * Lg * Math.sin(G.th));
    f = clamp(f, G.fmin, G.fmax);
    A.phase = (A.phase + f * dt) % 1;
    const S = A.speed * G.beta / f;
    const gw = smooth(clamp((A.speed - 0.012) / 0.09, 0, 1)) * stand;
    const ph2 = 2 * Math.PI * A.phase;
    let bob, pOsc = 0, rOsc = G.rollA * Math.sin(ph2) * gw;
    if (A.gait === 'gallop') { bob = G.bob * Math.sin(ph2) * gw; pOsc = G.pitchA * Math.sin(ph2 + 1.2) * gw; }
    else bob = -G.bob * Math.abs(Math.sin(ph2 * 2)) * gw;
    bob *= sc;

    /* 자세 블렌드 */
    let dy = 0, dz = 0, pitch = 0, roll = 0, neckOff = 0;
    for (const k of POSE_KEYS) {
      const wk = A.W[k]; if (wk < 1e-3) continue;
      const P = this.P[k]; dy += P.dy * wk; dz += P.dz * wk; pitch += P.pitch * wk; roll += P.roll * wk; neckOff += (P.neck || 0) * wk;
    }
    // 경사
    const fw = this.fwd.clone();
    const hF = env.terrainH(this.pos.x + fw.x * l * 0.7, this.pos.z + fw.z * l * 0.7);
    const hB = env.terrainH(this.pos.x - fw.x * l * 0.7, this.pos.z - fw.z * l * 0.7);
    pitch += Math.atan2(hF - hB, l * 1.4) * stand;
    // 몸 털기
    let shakeRoll = 0;
    if (A.shake > 0) {
      A.shake -= dt; const e = clamp(A.shake / 0.95, 0, 1);
      shakeRoll = Math.sin(A.t * 2 * Math.PI * 6.5) * 0.42 * Math.sin(Math.PI * e);
    }
    // 호흡
    const brF = lerp(0.42, 3.3, A.pant); A.breath += 2 * Math.PI * brF * dt;
    const br = Math.sin(A.breath) * lerp(0.016, 0.028, A.pant);
    this.torso.scale.set(1 + br * 0.5, 1 + br, 1); this.chest.scale.set(1 + br * 0.6, 1 + br, 1);

    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
    this.combU.value.set(-fw.x * 0.55, -0.12, -fw.z * 0.55);
    this.body.position.set(0, this.bodyY + dy + bob, dz);
    this.body.rotation.set(-(pitch + pOsc), 0, roll + rOsc + shakeRoll);
    this.root.updateMatrixWorld(true);

    /* 머리 시선 */
    A.lookW = damp(A.lookW, A.lookWT, 5, dt);
    A.idleT -= dt;
    const movingFwd = _v1.copy(this.pos).addScaledVector(fw, 0.7).setY(this.pos.y + 0.06 * sc);
    if (A.idleT <= 0) {
      A.idleT = rand(1.5, 4);
      A.idleLook.copy(this.pos).add(_v2.set(rand(-1, 1), 0, rand(-0.2, 1)).applyAxisAngle(UP, this.yaw).multiplyScalar(1.2)).setY(this.pos.y + rand(0, 0.25));
    }
    const base = A.speed > 0.08 ? movingFwd : A.idleLook;
    const tgt = _v3.copy(base).lerp(A.look, A.lookW);
    const sn = A.W.sniff;
    if (sn > 0.01) {
      const spot = A.sniffSpot || _v2.copy(this.pos).addScaledVector(fw, l + 0.11 * sc).setY(env.terrainH(this.pos.x + fw.x * 0.2, this.pos.z + fw.z * 0.2));
      const sx = Math.sin(A.t * 2.3) * 0.035 + Math.sin(A.t * 5.1) * 0.012, sz = Math.cos(A.t * 1.7) * 0.03;
      _v2.copy(spot).add(_v1.set(sx, 0, sz).applyAxisAngle(UP, this.yaw));
      tgt.lerp(_v2, sn);
    }
    this.neck.getWorldPosition(_v1);
    this.body.getWorldQuaternion(_q1).invert();
    const dir = _v2.subVectors(tgt, _v1).applyQuaternion(_q1);
    const yawT = clamp(Math.atan2(dir.x, dir.z), -1.3, 1.3);
    const pitT = clamp(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)), -1.35, 0.8);
    const lk = sn > 0.5 ? 9 : 6;
    A.hy = damp(A.hy, yawT, lk, dt); A.hp = damp(A.hp, pitT, lk, dt);
    A.tilt = damp(A.tilt, A.tiltT, 4, dt);
    const bp = pitch;
    const nudge = sn > 0.4 ? Math.sin(A.t * 60) * 0.012 * sn : 0; // 킁킁 코 떨림
    this.neck.rotation.set(-this.neckRest + bp * 0.8 + neckOff - A.hp * 0.45, A.hy * 0.45, 0);
    this.head.rotation.set(this.neckRest - bp * 0.8 - neckOff - A.hp * 0.55 + nudge, A.hy * 0.55, A.tilt - shakeRoll * 1.2);
    this.neck.updateMatrixWorld(true);

    /* 다리 IK */
    this.root.getWorldQuaternion(_q3);
    const kickOn = A.kick > 0; if (kickOn) A.kick += dt;
    for (let i = 0; i < 4; i++) {
      const L = this.legs[i];
      const p = (A.phase + A.off[i]) % 1;
      let gz, gy;
      if (p < G.beta) { gz = S * (0.5 - p / G.beta); gy = 0; L.flex = damp(L.flex, 0, 20, dt); }
      else { const s = (p - G.beta) / (1 - G.beta); gz = S * (-0.5 + smooth(s)); gy = G.lift * sc * Math.sin(Math.PI * s); L.flex = Math.sin(Math.PI * s); }
      const foot = _v1.copy(L.neutral);
      foot.z += gz * gw; foot.y += gy * gw;
      for (const k of POSE_KEYS) { const wk = A.W[k]; if (wk > 1e-3) foot.addScaledVector(this.P[k].feet[i], wk); }
      // 귀 긁기: 발 진동
      const scr = L.s > 0 ? A.W.scratchL : A.W.scratchR;
      if (!L.front && scr > 0.3) { foot.y += Math.sin(A.t * 2 * Math.PI * 7) * 0.016 * sc * scr; foot.z += Math.cos(A.t * 2 * Math.PI * 7) * 0.01 * scr; }
      // 땅 차기
      if (!L.front && kickOn) {
        const k = Math.max(0, Math.sin(A.kick * 2 * Math.PI * 3.2 + (L.s > 0 ? 0 : Math.PI)));
        foot.z -= 0.075 * sc * k; foot.y += 0.018 * sc * k;
      }
      foot.y += B.pawR * 0.75;
      foot.applyQuaternion(_q3).add(this.root.position);
      const gh = env.terrainH(foot.x, foot.z) - this.pos.y;
      foot.y += gh;
      const pole = _v2.copy(fw).multiplyScalar(L.front ? 1 : -1).add(_v3.set(0, 0, 0));
      this._ik(L, foot, pole);
      // 발바닥은 땅과 평행, 앞발은 들 때 접힘
      L.lower.getWorldQuaternion(_q2).invert();
      L.paw.quaternion.copy(_q2).multiply(_q3);
      if (L.front && L.flex > 0.01) L.paw.quaternion.multiply(_q1.setFromAxisAngle(XAXIS, L.flex * gw * 1.1));
    }

    /* 하트 이름표: 늘 아래로 매달리고 움직임에 따라 살랑 */
    this.neck.getWorldQuaternion(_q1).invert();
    const hang = _v1.copy(DOWN).applyQuaternion(_q1);
    this.tagSwing.lerp(hang, 1 - Math.exp(-9 * dt));
    this.tagPivot.quaternion.setFromUnitVectors(DOWN, _v2.copy(this.tagSwing).normalize());

    /* 꼬리 */
    A.wagAmp = damp(A.wagAmp, A.wagAmpT, 4, dt); A.wagFreq = damp(A.wagFreq, A.wagFreqT, 3, dt);
    A.tailLift = damp(A.tailLift, A.tailLiftT, 3, dt);
    A.wagPh += 2 * Math.PI * A.wagFreq * dt;
    this.tailWag.rotation.z = Math.sin(A.wagPh) * A.wagAmp * 0.65 + shakeRoll * 0.8;
    for (let i = 0; i < this.tailSegs.length; i++) {
      const g = this.tailSegs[i];
      g.rotation.x = -this.tailRest[i] * A.tailLift;
      g.rotation.y = Math.sin(A.wagPh - (i + 1) * 0.7) * A.wagAmp * (0.3 + 0.25 * i);
    }

    /* 입, 혀, 눈 */
    A.pant = damp(A.pant, A.pantT, 1.5, dt);
    A.jaw = damp(A.jaw, A.jawT, 8, dt);
    let jaw = Math.max(A.jaw, A.pant * (0.2 + 0.045 * Math.sin(A.breath)));
    if (A.chew) jaw = Math.max(jaw, 0.13 * (0.5 + 0.5 * Math.sin(A.t * 2 * Math.PI * 3.3)));
    this.jaw.rotation.x = jaw;
    A.tongue = damp(A.tongue, Math.max(A.tongueT, A.pant), 5, dt);
    this.tongue.scale.set(1, 1, 1 + A.tongue * 0.55);
    this.tongue.position.set(0, 0.001 - A.tongue * 0.004, this.tongueZ * (1 + A.tongue * 0.5));
    A.eyesClosed = damp(A.eyesClosed, A.eyesClosedT, 8, dt);
    A.blinkT -= dt;
    if (A.blinkT < 0) { A.blink = 0.14; A.blinkT = rand(1.8, 6); }
    A.blink = Math.max(0, A.blink - dt);
    const ey = Math.min(1 - A.eyesClosed * 0.85, A.blink > 0 ? 0.15 : 1);
    for (const e of this.eyes) e.scale.set(1, ey, 1);

    /* 귀 스프링 */
    A.alert = damp(A.alert, A.alertT, 6, dt); A.earsBack = damp(A.earsBack, A.earsBackT, 5, dt);
    this.head.getWorldPosition(_v1);
    if (!A.headInit) { A.headPrev.copy(_v1); A.headVel.set(0, 0, 0); A.headInit = true; }
    const vel = _v2.subVectors(_v1, A.headPrev).divideScalar(Math.max(dt, 1e-3));
    const acc = _v3.subVectors(vel, A.headVel).divideScalar(Math.max(dt, 1e-3));
    A.headVel.copy(vel); A.headPrev.copy(_v1);
    acc.clampLength(0, 40);
    this.head.getWorldQuaternion(_q2);
    const accL = acc.applyQuaternion(_q2.clone().invert());
    const downL = _v1.copy(DOWN).applyQuaternion(_q2.invert());
    for (const e of this.ears) {
      let rx, rz, K, D, c;
      if (e.drop) {
        rx = Math.atan2(-downL.z, -downL.y) * 0.75 - A.alert * 0.35 + A.earsBack * 0.35;
        rz = e.s * (0.22 + A.alert * 0.35 + 0.15 * A.earsBack) + Math.atan2(downL.x, -downL.y) * 0.6;
        K = 170; D = 7; c = 4.2;
      } else {
        rx = 0.12 - A.earsBack * 0.9 + A.alert * 0.15; rz = -e.s * (0.32 - A.alert * 0.2 + A.earsBack * 0.25);
        K = 520; D = 14; c = 1.1;
      }
      e.vx += (-(e.x - rx) * K - e.vx * D + accL.z * c) * dt;
      e.vz += (-(e.z - rz) * K - e.vz * D + (-accL.y * e.s + accL.x * 0.8) * c) * dt;
      e.x += e.vx * dt; e.z += e.vz * dt;
      e.x = clamp(e.x, -1.6, 1.6); e.z = clamp(e.z, -1.4, 1.4);
      e.g.rotation.set(e.x, 0, e.z);
    }
  }

  _ik(L, T, pole) {
    const H = new V3().setFromMatrixPosition(L.hip.matrixWorld);
    const a = L.a, b = L.b;
    const d = new V3().subVectors(T, H);
    let dist = d.length();
    dist = clamp(dist, Math.abs(a - b) + 0.004, (a + b) * 0.998);
    d.normalize();
    const cosA = clamp((a * a + dist * dist - b * b) / (2 * a * dist), -1, 1);
    const n = new V3().crossVectors(d, pole);
    if (n.lengthSq() < 1e-8) n.set(1, 0, 0);
    n.normalize();
    const k = d.clone().applyAxisAngle(n, Math.acos(cosA));
    this._aim(L.upper, k);
    const K = H.clone().addScaledVector(k, a);
    const Tc = H.addScaledVector(d, dist);
    this._aim(L.lower, Tc.sub(K).normalize());
  }
  _aim(bone, dirW) {
    bone.parent.getWorldQuaternion(_q1).invert();
    const dl = _v3.copy(dirW).applyQuaternion(_q1).normalize();
    bone.quaternion.setFromUnitVectors(DOWN, dl);
    bone.updateMatrixWorld(true);
  }

  setColor(c) { this.color = c; this.collarMat.color.set(c); this.root.traverse(o => { if (o.material && o.material.userData.acc) o.material.color.set(c); }); }
  dispose() {
    this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    for (const m of this.furMats) m.dispose();
    this.root.removeFromParent();
  }
}
