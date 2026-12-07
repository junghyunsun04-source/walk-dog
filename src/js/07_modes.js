/* ---------- 무대(렌더러·씬·조명) ---------- */
const MOBILE = matchMedia('(pointer:coarse)').matches;
const App = {
  O: { pos: new V3(), body: new V3(), comp: new V3(), fwd: new V3(0, 0, -1), face: new V3(0, 0, -1), walkDir: new V3(0, 0, -1), hist: [], speed: 0, walking: false, stillT: 0, walkT: 0, cam: new V3(), hand: new V3(), grip: new V3(), init: false },
  breed: 'maltese', sex: 'm', name: '코코', phase: 'menu', mode: null, reticle: null,
  dist: 0, walkTime: 0, sound: true, heightCm: 165
};
const _o1 = new V3(), _o2 = new V3(), _oq = new Q4();

const renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 0);
renderer.xr.enabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.03, 200);
camera.rotation.order = 'YXZ';
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = roomEnv; scene.environmentIntensity = 0.55;

const hemi = new THREE.HemisphereLight(0xffffff, 0x8f8272, 0.75); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff6ea, 2.2);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -0.75, right: 0.75, top: 0.75, bottom: -0.75, near: 0.1, far: 6 });
sun.shadow.camera.layers.set(1); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.004;
scene.add(sun, sun.target);
const sunDir = new V3(0.45, 1, 0.38).normalize();

const xrLight = new XREstimatedLight(renderer, true);
xrLight.remove(xrLight.directionalLight);
App.estimating = false;
xrLight.addEventListener('estimationstart', () => {
  App.estimating = true; scene.add(xrLight); hemi.intensity = 0.15;
  if (xrLight.environment) { scene.environment = xrLight.environment; scene.environmentIntensity = 1; }
});
xrLight.addEventListener('estimationend', () => {
  App.estimating = false; scene.remove(xrLight); hemi.intensity = 0.75;
  scene.environment = roomEnv; scene.environmentIntensity = 0.55;
});

const terrain = new TerrainMap();
const scanDots = new ScanDots(); scene.add(scanDots.mesh);
const reticle = makeReticle(); scene.add(reticle);
const leash = new Leash(1.8); scene.add(leash.mesh); leash.mesh.visible = false;
const gshadow = new GroundShadow(); scene.add(gshadow.catcher, gshadow.blobG);
const treat = makeTreat(); scene.add(treat);
const ping = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.075, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
ping.renderOrder = 3; scene.add(ping); App.pingT = 0;
const sfx = new Sfx();
const depthOcc = new DepthOccluder(); scene.add(depthOcc.mesh);
const mapOcc = new MapOccluders(); scene.add(mapOcc.mesh);

/* ---------- 주인(=휴대폰) 상태 갱신: 모든 모드 공통 ----------
   휴대폰을 흔들거나 둘러보는 것과 '실제로 걷는 것'을 구분:
   - 몸 위치 = 카메라 위치를 느리게 따라가는 저역 필터 (손 흔들림 제거)
   - 걷기 판정 = 최근 1.2초 동안 몸이 실제로 이동한 순 거리
   - 강아지가 따라갈 방향 = 걷는 방향(속도). 카메라가 어디를 보든 상관없음 */
function updateOwner(dt, camPos, camQuat, floorY) {
  const O = App.O;
  O.t = (O.t || 0) + dt;
  O.cam.copy(camPos);
  const f = _o1.set(0, 0, -1).applyQuaternion(camQuat), u = _o2.set(0, 1, 0).applyQuaternion(camQuat);
  let fx = f.x, fz = f.z;
  const fl = Math.hypot(fx, fz);
  if (fl < 0.4) { const k = (0.4 - fl) / 0.4; fx = lerp(fx, u.x, k); fz = lerp(fz, u.z, k); }
  const n = Math.hypot(fx, fz) || 1;
  O.face.x = damp(O.face.x, fx / n, 6, dt); O.face.z = damp(O.face.z, fz / n, 6, dt); O.face.y = 0; O.face.normalize();
  if (!O.init) {
    O.body.set(camPos.x, floorY, camPos.z); O.hist.length = 0; O.walkDir.copy(O.face); O.fwd.copy(O.face);
    O.speed = 0; O.comp.set(0, 0, 0); O.init = true;
  }
  O.body.x = damp(O.body.x, camPos.x, 2.4, dt); O.body.z = damp(O.body.z, camPos.z, 2.4, dt); O.body.y = floorY;
  O.hist.push(O.t, O.body.x, O.body.z);
  while (O.hist.length > 3 && O.t - O.hist[0] > 1.2) O.hist.splice(0, 3);
  const span = Math.max(O.t - O.hist[0], 1e-3), dx = O.body.x - O.hist[1], dz = O.body.z - O.hist[2];
  const disp = Math.hypot(dx, dz), vNet = span > 0.5 ? disp / span : 0;
  // 멈춤은 짧은 창(0.45초)으로 빨리 감지
  let k = O.hist.length - 3; while (k > 0 && O.t - O.hist[k] < 0.45) k -= 3;
  const sspan = Math.max(O.t - O.hist[k], 1e-3), vShort = Math.hypot(O.body.x - O.hist[k + 1], O.body.z - O.hist[k + 2]) / sspan;
  O.speed = damp(O.speed, O.walking ? Math.max(vNet, vShort) : vNet, 5, dt);
  if (vNet > 0.34 && vShort > 0.25) { O.walkT += dt; if (O.walkT > 0.3) { O.walking = true; O.stillT = 0; } }
  else if (vShort < 0.22) { O.walkT = 0; O.stillT += dt; if (O.stillT > 0.3) O.walking = false; }
  if (disp > 0.18 && vNet > 0.25) {
    O.walkDir.x = damp(O.walkDir.x, dx / disp, 4, dt); O.walkDir.z = damp(O.walkDir.z, dz / disp, 4, dt); O.walkDir.y = 0; O.walkDir.normalize();
  }
  // 걷는 중엔 걷는 방향, 멈추면 바라보는 방향 (천천히 바뀜)
  const tgt = O.walking ? O.walkDir : O.face;
  O.fwd.x = damp(O.fwd.x, tgt.x, O.walking ? 5 : 1.5, dt); O.fwd.z = damp(O.fwd.z, tgt.z, O.walking ? 5 : 1.5, dt); O.fwd.y = 0; O.fwd.normalize();
  // 저역 필터 지연(속도/2.4) 보정 → 실제 내 위치
  const cg = O.walking ? Math.min(O.speed, 2.5) / 2.4 : 0;
  O.comp.x = damp(O.comp.x, O.walkDir.x * cg, 4, dt); O.comp.z = damp(O.comp.z, O.walkDir.z * cg, 4, dt);
  O.pos.copy(O.body).add(O.comp);
  if (App.phase === 'walk' && O.walking) App.dist += O.speed * dt;
  // 리드줄 화면 표시용 손 = 휴대폰 바로 아래(화면 밖) / 강아지를 붙잡는 손 = 몸 기준(흔들림 없음)
  O.hand.copy(camPos).addScaledVector(O.face, 0.07); O.hand.y -= 0.42;
  O.grip.copy(O.body).addScaledVector(O.fwd, 0.15); O.grip.y = camPos.y - 0.42;
}
function resetOwner() { const O = App.O; O.init = false; O.walking = false; O.stillT = 0; O.walkT = 0; O.speed = 0; O.t = 0; }

/* ---------- 모드: 시작 화면 ---------- */
class MenuMode {
  enter() {
    document.body.className = '';
    scene.background = null; scene.fog = null;
    terrain.reset(true, 0); scanDots.clear();
    camera.fov = 28; this.ang = 0.6;
    gshadow.catcher.visible = true; reticle.visible = false; leash.mesh.visible = false; treat.visible = false;
    this.resize();
  }
  resize() {
    const W = innerWidth, H = innerHeight;
    camera.aspect = W / H; camera.updateProjectionMatrix();
    if (W >= 900) camera.setViewOffset(W, H, 220, 0, W, H);
    else camera.setViewOffset(W, H, 0, H * (H < 640 ? 0.25 : 0.19), W, H);
  }
  update(dt) {
    this.ang += dt * 0.12;
    const r = innerWidth >= 900 ? 1.45 : (innerHeight < 640 ? 2.3 : 2.0);
    camera.position.set(Math.sin(this.ang) * r, 0.55, Math.cos(this.ang) * r);
    camera.lookAt(0, 0.15, 0);
    camera.updateMatrixWorld();
    camera.getWorldQuaternion(_oq);
    updateOwner(dt, camera.position, _oq, 0);
  }
  exit() { camera.clearViewOffset(); }
}

/* ---------- 모드: PC/카메라 없는 미리보기 (가상 공원) ---------- */
function canvasTex(w, base, specks, fn) {
  const c = document.createElement('canvas'); c.width = c.height = w;
  const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, w, w);
  for (let i = 0; i < specks; i++) fn(x, w);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
class PreviewMode {
  constructor() {
    const g = this.world = new THREE.Group();
    const grass = canvasTex(256, '#6d9748', 2600, (x, w) => { x.fillStyle = pick(['#7fa955', '#5e8a3e', '#86b25c', '#557f37']); x.fillRect(Math.random() * w, Math.random() * w, 1.5, rand(2, 5)); });
    grass.repeat.set(40, 40);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }));
    ground.receiveShadow = true; g.add(ground);
    const pathT = canvasTex(256, '#cdbd9f', 1800, (x, w) => { x.fillStyle = pick(['#bfae8f', '#dacbb0', '#b3a283']); x.fillRect(Math.random() * w, Math.random() * w, 2, 2); });
    pathT.repeat.set(1, 30);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: pathT, roughness: 0.95 }));
    path.position.y = 0.002; path.receiveShadow = true; g.add(path);
    this.obst = [];
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x6b4b33, roughness: 0.95 }), leafM = new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 0.9, flatShading: true });
    for (let z = -36; z <= 36; z += 4.5) for (const sx of [-1, 1]) {
      const x = sx * rand(2.2, 3.2), zz = z + rand(-1, 1);
      const t = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 1.8, 10), trunkM); tr.position.y = 0.9;
      const lf = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.9, 1.3), 1), leafM); lf.position.y = 2.3;
      t.add(tr, lf); t.position.set(x, 0, zz); g.add(t); this.obst.push([x, zz, 0.2]);
    }
    const benchM = new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.8 });
    for (const z of [-7, 9]) {
      const b = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 1.5), benchM); seat.position.y = 0.45;
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 1.5), benchM); back.position.set(0.2, 0.7, 0);
      for (const lz of [-0.65, 0.65]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.05), new THREE.MeshStandardMaterial({ color: 0x333333 })); leg.position.set(0, 0.225, lz); b.add(leg); }
      b.add(seat, back); b.position.set(1.75, 0, z); g.add(b); this.obst.push([1.75, z, 0.75]);
    }
    const poleM = new THREE.MeshStandardMaterial({ color: 0x2e3a40, metalness: 0.4, roughness: 0.5 });
    for (const z of [-3, 15, -20]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3, 10), poleM); p.position.set(-1.55, 1.5, z); g.add(p); this.obst.push([-1.55, z, 0.1]);
    }
    this.keys = {}; this.pad = {};
  }
  enter() {
    document.body.className = 'park';
    scene.add(this.world);
    scene.background = new THREE.Color(0xbfe0f2); scene.fog = new THREE.Fog(0xbfe0f2, 12, 55);
    terrain.reset(true, 0); scanDots.clear();
    for (const [x, z, r] of this.obst) terrain.markBlock(x, z, r);
    terrain.dirty.length = 0;
    gshadow.catcher.visible = false;
    camera.fov = 62; this.resize();
    this.p = new V3(0, 0, 4); this.yaw = 0; this.pitch = -0.68;
    this._kd = e => { this.keys[e.code] = true; }; this._ku = e => { this.keys[e.code] = false; };
    addEventListener('keydown', this._kd); addEventListener('keyup', this._ku);
    const cv = $('#c'); let down = null;
    this._pd = e => { down = { x: e.clientX, y: e.clientY, moved: 0 }; cv.setPointerCapture?.(e.pointerId); };
    this._pm = e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; down.moved += Math.abs(dx) + Math.abs(dy); down.x = e.clientX; down.y = e.clientY; this.yaw -= dx * 0.0045; this.pitch = clamp(this.pitch - dy * 0.0045, -1.25, 0.35); };
    this._pu = e => { if (down && down.moved < 8) tapAt(e.clientX, e.clientY); down = null; };
    cv.addEventListener('pointerdown', this._pd); cv.addEventListener('pointermove', this._pm); cv.addEventListener('pointerup', this._pu);
    $('#pad').hidden = false; $('#hint').hidden = MOBILE;
    for (const b of document.querySelectorAll('#pad button')) {
      const k = b.dataset.k;
      b.onpointerdown = e => { e.preventDefault(); this.pad[k] = true; };
      b.onpointerup = b.onpointerleave = b.onpointercancel = () => { this.pad[k] = false; };
    }
  }
  resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  update(dt) {
    const K = this.keys, P = this.pad;
    const turn = (K.KeyA || K.ArrowLeft || P.l ? 1 : 0) - (K.KeyD || K.ArrowRight || P.r ? 1 : 0);
    const mv = (K.KeyW || K.ArrowUp || P.f ? 1 : 0) - (K.KeyS || K.ArrowDown || P.b ? 1 : 0);
    this.yaw += turn * 1.6 * dt;
    const spd = (K.ShiftLeft || K.ShiftRight) ? 2.3 : 1.2;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const nx = this.p.x + fx * mv * spd * dt, nz = this.p.z + fz * mv * spd * dt;
    if (!terrain.blocked(nx, nz) && Math.abs(nx) < 38 && Math.abs(nz) < 38) { this.p.x = nx; this.p.z = nz; }
    camera.position.set(this.p.x, 1.3 + (mv ? Math.sin(performance.now() / 160) * 0.012 : 0), this.p.z);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    camera.getWorldQuaternion(_oq);
    updateOwner(dt, camera.position, _oq, 0);
  }
  placeStart() { return new V3(this.p.x - Math.sin(this.yaw) * 1.3, 0, this.p.z - Math.cos(this.yaw) * 1.3); }
  exit() {
    scene.remove(this.world); scene.background = null; scene.fog = null;
    removeEventListener('keydown', this._kd); removeEventListener('keyup', this._ku);
    const cv = $('#c'); cv.removeEventListener('pointerdown', this._pd); cv.removeEventListener('pointermove', this._pm); cv.removeEventListener('pointerup', this._pu);
    $('#pad').hidden = true; $('#hint').hidden = true; this.keys = {}; this.pad = {};
  }
}

/* ---------- 모드: 아이폰용 카메라 모드 (자이로 + 걸음 감지) ---------- */
const D2R = Math.PI / 180, ZEE = new V3(0, 0, 1), QX = new Q4(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
class CamMode {
  start() { // 반드시 탭 핸들러 안에서 바로 호출 (iOS 권한)
    const P = [];
    try { if (window.DeviceOrientationEvent?.requestPermission) P.push(DeviceOrientationEvent.requestPermission()); } catch (e) {}
    try { if (window.DeviceMotionEvent?.requestPermission) P.push(DeviceMotionEvent.requestPermission()); } catch (e) {}
    const cam = navigator.mediaDevices?.getUserMedia
      ? navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      : Promise.reject(new Error('카메라를 지원하지 않는 브라우저예요'));
    return Promise.allSettled(P).then(() => cam).then(stream => { this.stream = stream; });
  }
  enter() {
    document.body.className = 'cam';
    const v = $('#cam'); v.srcObject = this.stream; v.play?.().catch(() => {});
    v.onloadedmetadata = () => this.resize();
    scene.background = null; scene.fog = null;
    terrain.reset(true, 0); scanDots.clear();
    gshadow.catcher.visible = true;
    this.p = new V3(0, 0, 0); this.q = new Q4(); this.qT = new Q4(); this.ori = null; this.gotOri = false;
    this.lp = 9.8; this.peak = false; this.lastStep = 0; this.stepSpd = 0; this.walkUntil = 0; this.spd = 0;
    this.yawDrag = 0; this.pitchDrag = -0.6;
    this._ori = e => { if (e.beta === null) return; this.ori = e; this.gotOri = true; };
    this._mot = e => this.onMotion(e);
    addEventListener('deviceorientation', this._ori); addEventListener('devicemotion', this._mot);
    const cv = $('#c'); let down = null;
    this._pd = e => { down = { x: e.clientX, y: e.clientY, moved: 0 }; };
    this._pm = e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; down.moved += Math.abs(dx) + Math.abs(dy); down.x = e.clientX; down.y = e.clientY; if (!this.gotOri) { this.yawDrag -= dx * 0.005; this.pitchDrag = clamp(this.pitchDrag - dy * 0.005, -1.4, 0.4); } };
    this._pu = e => { if (down && down.moved < 10) tapAt(e.clientX, e.clientY); down = null; };
    cv.addEventListener('pointerdown', this._pd); cv.addEventListener('pointermove', this._pm); cv.addEventListener('pointerup', this._pu);
    setTimeout(() => { if (!this.gotOri && App.mode === this) toast('기울기 센서를 못 쓰고 있어요. 화면을 드래그해서 방향을 바꿀 수 있어요'); }, 1800);
    this.resize();
    look.start();
  }
  resize() {
    const v = $('#cam'), W = innerWidth, H = innerHeight;
    let vw = v.videoWidth || 720, vh = v.videoHeight || 1280;
    if ((W < H) !== (vw < vh)) [vw, vh] = [vh, vw];
    const LONG = 66 * D2R, va = vw / vh, sa = W / H;
    const vVert = vh >= vw ? LONG : 2 * Math.atan(Math.tan(LONG / 2) / va);
    const vHorz = 2 * Math.atan(Math.tan(vVert / 2) * va);
    const vert = va > sa ? vVert : 2 * Math.atan(Math.tan(vHorz / 2) / sa);
    camera.fov = vert / D2R; camera.aspect = sa; camera.updateProjectionMatrix();
    // 카메라 영상 해상도에 맞춰 렌더 해상도를 낮춰서 선명도 차이를 줄임
    renderer.setPixelRatio(clamp(Math.max(vw, vh) / Math.max(W, H), 1, Math.min(devicePixelRatio, 2)));
    renderer.setSize(W, H);
  }
  onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x === null) return;
    const m = Math.hypot(a.x, a.y, a.z);
    this.lp = this.lp * 0.92 + m * 0.08;
    const hp = m - this.lp, t = now();
    if (!this.peak && hp > 1.15 && t - this.lastStep > 0.3) {
      this.peak = true;
      const iv = t - this.lastStep; this.lastStep = t;
      const stepLen = 0.65 * App.heightCm / 170;
      if (iv < 1.2) this.stepSpd = clamp(stepLen / iv, 0.5, 2.2);
      else this.stepSpd = 0.9;
      this.walkUntil = t + 0.85;
    }
    if (this.peak && hp < 0) this.peak = false;
  }
  update(dt) {
    if (this.ori) {
      const o = this.ori, sa = (screen.orientation?.angle ?? window.orientation ?? 0) * D2R;
      const eu = new THREE.Euler(o.beta * D2R, (o.alpha || 0) * D2R, -(o.gamma || 0) * D2R, 'YXZ');
      this.qT.setFromEuler(eu).multiply(QX).multiply(_oq.setFromAxisAngle(ZEE, -sa));
      this.q.slerp(this.qT, 1 - Math.exp(-22 * dt));
    } else {
      this.q.setFromEuler(new THREE.Euler(this.pitchDrag, this.yawDrag, 0, 'YXZ'));
    }
    this.spd = damp(this.spd, now() < this.walkUntil ? this.stepSpd : 0, 4, dt);
    const f = _o1.set(0, 0, -1).applyQuaternion(this.q); f.y = 0;
    if (f.lengthSq() < 0.05) f.set(0, 1, 0).applyQuaternion(this.q).setY(0);
    f.normalize();
    this.p.addScaledVector(f, this.spd * dt);
    camera.position.set(this.p.x, App.heightCm * 0.0075, this.p.z);
    camera.quaternion.copy(this.q);
    camera.updateMatrixWorld();
    updateOwner(dt, camera.position, this.q, 0);
    if (App.phase === 'place') {
      const dir = _o2.set(0, 0, -1).applyQuaternion(this.q);
      if (dir.y < -0.08) {
        const t = camera.position.y / -dir.y;
        App.reticle = t < 5 ? new V3(camera.position.x + dir.x * t, 0, camera.position.z + dir.z * t) : null;
      } else App.reticle = null;
    }
  }
  exit() {
    removeEventListener('deviceorientation', this._ori); removeEventListener('devicemotion', this._mot);
    const cv = $('#c'); cv.removeEventListener('pointerdown', this._pd); cv.removeEventListener('pointermove', this._pm); cv.removeEventListener('pointerup', this._pu);
    this.stream?.getTracks().forEach(t => t.stop()); $('#cam').srcObject = null;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
    look.stop();
  }
}

/* ---------- 모드: 아이폰(및 WebXR 없는 폰) — 8th Wall 엔진 SLAM ----------
   아이폰 사파리는 WebXR이 없지만, 8th Wall 엔진이 브라우저 안에서 카메라 영상으로
   6DoF 위치 추적(SLAM)을 해 줌 → 폰을 움직여도 강아지가 실제 그 자리에 고정
   This product includes the XR Engine software developed by Niantic Spatial, Inc. */
let xr8Promise = null;
function loadXR8() {
  if (window.XR8) return Promise.resolve(window.XR8);
  if (xr8Promise) return xr8Promise;
  xr8Promise = new Promise((resolve, reject) => {
    const done = () => window.XR8 ? resolve(window.XR8) : reject(new Error('XR8 없음'));
    window.addEventListener('xrloaded', done, { once: true });
    const sc = document.createElement('script');
    sc.src = 'external/xr/xr.js'; sc.async = true; sc.crossOrigin = 'anonymous';
    sc.setAttribute('data-preload-chunks', 'slam');
    sc.onerror = () => { xr8Promise = null; reject(new Error('8th Wall 엔진을 불러오지 못했어요')); };
    document.head.appendChild(sc);
  }).then(async XR8 => { try { if (XR8.loadChunk) await XR8.loadChunk('slam'); } catch (e) {} return XR8; });
  return xr8Promise;
}
function fitXR8Canvas(cv, vw, vh) {
  const ww = innerWidth * devicePixelRatio, wh = innerHeight * devicePixelRatio;
  const ph = Math.max(ww, wh), pw = Math.min(ww, wh), pa = ph / pw;
  const pvh = Math.max(vw, vh) || ph, pvw = Math.min(vw, vh) || pw;
  let ch = pvh, cw = Math.round(pvh / pa);
  if (cw > pvw) { cw = pvw; ch = Math.round(pvw * pa); }
  if (cw > pw || ch > ph) { cw = pw; ch = ph; }
  if (ww > wh) [cw, ch] = [ch, cw];
  cv.width = Math.max(1, Math.round(cw)); cv.height = Math.max(1, Math.round(ch));
}
const XR8_SAMPLES = [[0.5, 0.55], [0.3, 0.7], [0.7, 0.7], [0.5, 0.85], [0.2, 0.45], [0.8, 0.45], [0.5, 0.35], [0.35, 0.9], [0.65, 0.9], [0.15, 0.65], [0.85, 0.65], [0.5, 0.7]];
class XR8Mode {
  start() { // 탭 핸들러 안에서 바로 호출: iOS 동작 센서 권한 → 엔진 로드
    const P = [];
    try { if (window.DeviceOrientationEvent?.requestPermission) P.push(DeviceOrientationEvent.requestPermission()); } catch (e) {}
    try { if (window.DeviceMotionEvent?.requestPermission) P.push(DeviceMotionEvent.requestPermission()); } catch (e) {}
    return Promise.allSettled(P).then(() => loadXR8()).then(XR8 => {
      let ok = false;
      try { ok = XR8.XrDevice.isDeviceBrowserCompatible({ allowedDevices: XR8.XrConfig.device().MOBILE_AND_HEADSETS }); } catch (e) {}
      if (!ok) throw new Error('이 브라우저에서는 8th Wall 추적을 쓸 수 없어요');
      this.XR8 = XR8;
    });
  }
  enter() {
    const XR8 = this.XR8, cv = $('#xrcanvas'), self = this;
    document.body.className = 'xr8';
    scene.background = null; scene.fog = null;
    terrain.reset(false, null); scanDots.clear(); scanDots.mat.opacity = 0.75;
    gshadow.catcher.visible = true;
    this.latest = null; this.ok = false; this.si = 0; this.video = { w: 0, h: 0 }; this.camQ = new Q4(); this._p = new V3(); this._q = new Q4(); this._n = new V3();
    renderer.setAnimationLoop(null); // 엔진이 카메라 영상을 그린 직후 우리 장면을 그림(어긋남 없음)
    this._resize = () => fitXR8Canvas(cv, this.video.w, this.video.h);
    const bridge = {
      name: 'walkdog-bridge',
      onAttach: ({ videoWidth, videoHeight }) => { self.video = { w: videoWidth, h: videoHeight }; self._resize(); addEventListener('resize', self._resize); },
      onVideoSizeChange: ({ videoWidth, videoHeight }) => { self.video = { w: videoWidth, h: videoHeight }; self._resize(); },
      onDeviceOrientationChange: () => self._resize(),
      onStart: ({ canvasWidth, canvasHeight }) => XR8.XrController.updateCameraProjectionMatrix({
        cam: { pixelRectWidth: canvasWidth, pixelRectHeight: canvasHeight, nearClipPlane: 0.03, farClipPlane: 100 },
        origin: { x: 0, y: 1.35, z: 0 }, facing: { w: 1, x: 0, y: 0, z: 0 }
      }),
      onUpdate: ({ processCpuResult }) => { const r = processCpuResult?.reality; if (r && r.intrinsics) self.latest = r; },
      onRender: () => { if (App.mode === self) loop(performance.now(), null); },
      onException: e => toast('공간 추적 오류: ' + (e?.message || e)),
      listeners: [{ event: 'reality.trackingstatus', process: ({ detail }) => { self.status = detail?.status; self.reason = detail?.reason; } }]
    };
    XR8.XrController.configure({ scale: 'absolute', disableWorldTracking: false, enableLighting: false });
    XR8.addCameraPipelineModules([XR8.GlTextureRenderer.pipelineModule(), XR8.XrController.pipelineModule(), bridge]);
    XR8.run({ canvas: cv, allowedDevices: XR8.XrConfig.device().MOBILE_AND_HEADSETS, cameraConfig: { direction: XR8.XrConfig.camera().BACK }, sessionConfiguration: { disableXrTablet: true } });
    const c = $('#c'); this._pu = e => tapAt(e.clientX, e.clientY); c.addEventListener('pointerup', this._pu);
    look.start();
  }
  resize() { camera.aspect = innerWidth / innerHeight; }
  _hit(x, y, types) { try { return this.XR8.XrController.hitTest(x, y, types) || []; } catch (e) { return []; } }
  update(dt) {
    const r = this.latest; if (!r) return;
    camera.position.set(r.position.x, r.position.y, r.position.z);
    camera.quaternion.set(r.rotation.x, r.rotation.y, r.rotation.z, r.rotation.w);
    camera.updateMatrixWorld(true);
    camera.projectionMatrix.fromArray(r.intrinsics); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.ok = r.trackingStatus !== 'LIMITED' && r.trackingReason !== 'INITIALIZING';
    const camY = camera.position.y;
    if (this.ok) {
      // 화면 곳곳을 돌아가며 hitTest → 바닥(인식된 면·바닥 높이의 특징점)과 장애물(바닥보다 높은 특징점) 지도
      for (let k = 0; k < 4; k++) {
        const [sx, sy] = XR8_SAMPLES[this.si++ % XR8_SAMPLES.length];
        const h = this._hit(sx, sy, ['DETECTED_SURFACE', 'FEATURE_POINT'])[0]; if (!h) continue;
        this._p.set(h.position.x, h.position.y, h.position.z);
        let ny = 1;
        if (h.type === 'DETECTED_SURFACE') ny = this._n.set(0, 1, 0).applyQuaternion(this._q.set(h.rotation.x, h.rotation.y, h.rotation.z, h.rotation.w)).y;
        else if (terrain.floorY !== null && h.position.y > terrain.floorY + 0.1) ny = 0;
        terrain.addHit(this._p, ny, camY);
      }
      if (App.phase === 'scan' || App.phase === 'place') {
        const hits = this._hit(0.5, 0.55, ['DETECTED_SURFACE', 'FEATURE_POINT', 'ESTIMATED_SURFACE']);
        const h = hits.find(x => x.type === 'DETECTED_SURFACE') || hits.find(x => x.type === 'FEATURE_POINT') || hits[0];
        if (h && h.position.y < camY - 0.6) {
          if (h.type === 'ESTIMATED_SURFACE') terrain.addHit(this._p.set(h.position.x, h.position.y, h.position.z), 1, camY);
          const p = new V3(h.position.x, h.position.y, h.position.z);
          App.reticle = App.reticle ? App.reticle.lerp(p, 0.35) : p;
        } else App.reticle = null;
      }
    }
    updateOwner(dt, camera.position, camera.quaternion, terrain.floorY ?? camY - 1.3);
  }
  get trackingText() { return !this.latest || this.reason === 'INITIALIZING' ? '공간 추적 준비 중… 폰을 천천히 좌우로 움직여 주세요' : this.status === 'LIMITED' ? '추적이 불안정해요. 밝고 무늬 있는 바닥을 비춰 주세요' : ''; }
  exit() {
    try { this.XR8.stop(); } catch (e) {}
    try { this.XR8.clearCameraPipelineModules(); } catch (e) {}
    removeEventListener('resize', this._resize);
    $('#c').removeEventListener('pointerup', this._pu);
    renderer.setAnimationLoop(loop);
    mapOcc.mesh.count = 0;
    look.stop();
  }
}

/* ---------- 모드: 안드로이드 WebXR AR (진짜 지형 인식) ---------- */
class ARMode {
  async start() {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'light-estimation', 'camera-access', 'depth-sensing'],
      domOverlay: { root: $('#overlay') },
      depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'unsigned-short', 'float32'] }
    });
    this.session = session;
    // three.js 0.170은 휴대폰 AR에서 depth-sensing을 켜면 내부에서 오류가 나므로, 깊이는 직접 처리하고 three에는 숨김
    try {
      const feats = session.enabledFeatures;
      this.depth = !!(feats && feats.includes('depth-sensing'));
      if (this.depth) Object.defineProperty(session, 'enabledFeatures', { value: feats.filter(f => f !== 'depth-sensing'), configurable: true });
    } catch (e) { this.depth = false; }
    renderer.xr.setReferenceSpaceType('local');
    renderer.xr.setFramebufferScaleFactor(0.8); // 카메라 영상만큼 살짝 부드럽게 + 성능
    await renderer.xr.setSession(session);
    this.ref = renderer.xr.getReferenceSpace();
    const viewer = await session.requestReferenceSpace('viewer');
    // 화면 여러 방향으로 광선을 쏴서 넓게 스캔
    const rays = [[0, 0, -1], [0, -0.35, -1], [-0.3, -0.2, -1], [0.3, -0.2, -1], [-0.22, 0.14, -1], [0.22, 0.14, -1], [0, -0.7, -1], [-0.45, -0.45, -1], [0.45, -0.45, -1]];
    this.sources = [];
    for (const [x, y, z] of rays) {
      try {
        const offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x, y, z, w: 0 });
        this.sources.push(await session.requestHitTestSource({ space: viewer, offsetRay }));
      } catch (e) { if (!this.sources.length && x === 0 && y === 0) this.sources.push(await session.requestHitTestSource({ space: viewer })); }
    }
    session.addEventListener('select', e => this.onSelect(e));
    session.addEventListener('end', () => onSessionEnd());
  }
  enter() {
    document.body.className = 'ar';
    scene.background = null; scene.fog = null;
    terrain.reset(false, null); scanDots.clear(); scanDots.mat.opacity = 0.75;
    gshadow.catcher.visible = true;
    this.camPos = new V3(); this.camQ = new Q4(); this._p = new V3(); this._q = new Q4(); this._n = new V3();
    for (const el of document.querySelectorAll('#overlay button, #overlay input, #overlay label'))
      el.addEventListener('beforexrselect', e => e.preventDefault());
    look.start();
  }
  resize() {}
  update(dt, frame) {
    if (!frame || !this.ref) return;
    const pose = frame.getViewerPose(this.ref); if (!pose) return;
    const t = pose.transform;
    this.camPos.set(t.position.x, t.position.y, t.position.z);
    this.camQ.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w);
    let center = null;
    for (let i = 0; i < this.sources.length; i++) {
      const res = frame.getHitTestResults(this.sources[i]); if (!res.length) continue;
      const hp = res[0].getPose(this.ref); if (!hp) continue;
      const P = hp.transform.position, Oq = hp.transform.orientation;
      this._p.set(P.x, P.y, P.z);
      const ny = this._n.set(0, 1, 0).applyQuaternion(this._q.set(Oq.x, Oq.y, Oq.z, Oq.w)).y;
      terrain.addHit(this._p, ny, this.camPos.y);
      if (i === 0 && ny > 0.85 && terrain.floorY !== null && Math.abs(P.y - terrain.floorY) < 0.1) center = this._p.clone();
    }
    App.reticle = center;
    if (this.depth && App.phase === 'walk') { if (!depthOcc.update(frame, pose.views[0], this.session) && depthOcc.miss > 30) this.depth = false; }
    updateOwner(dt, this.camPos, this.camQ, terrain.floorY ?? this.camPos.y - 1.3);
    if (App.estimating) {
      const dl = xrLight.directionalLight;
      if (dl.position.lengthSq() > 0.01 && dl.position.y > 0.15) sunDir.copy(dl.position).normalize();
      sun.color.copy(dl.color); sun.intensity = clamp(dl.intensity, 0.4, 4);
    }
  }
  onSelect(e) {
    const pose = e.frame.getPose(e.inputSource.targetRaySpace, this.ref); if (!pose) return;
    const t = pose.transform;
    const o = new V3(t.position.x, t.position.y, t.position.z);
    const d = new V3(0, 0, -1).applyQuaternion(new Q4(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w));
    onTapRay(new THREE.Ray(o, d));
  }
  exit() {
    const s = this.session; this.session = null;
    if (s) s.end().catch(() => {});
    this.sources = [];
    sunDir.set(0.45, 1, 0.38).normalize();
    depthOcc.stop(); mapOcc.mesh.count = 0;
    look.stop();
  }
}
