/* ---------- 지형 지도: 카메라 hit-test 점들을 20cm 격자로 모음 ---------- */
class TerrainMap {
  constructor() { this.cell = 0.2; this.reset(false, null); }
  reset(flat, y) {
    this.cells = new Map(); this.flat = flat; this.floorY = y; this.walkCount = 0; this.dirty = [];
  }
  key(ix, iz) { return ix + ',' + iz; }
  cellAt(x, z, create) {
    const ix = Math.floor(x / this.cell), iz = Math.floor(z / this.cell), k = this.key(ix, iz);
    let c = this.cells.get(k);
    if (!c && create) { c = { ix, iz, x: (ix + 0.5) * this.cell, z: (iz + 0.5) * this.cell, h: 0, n: 0, wall: 0, walk: false, block: false, idx: -1 }; this.cells.set(k, c); }
    return c;
  }
  addHit(p, ny, camY) {
    if (this.floorY === null) {
      if (ny > 0.85 && p.y < camY - 0.75) this.floorY = p.y; else return;
    }
    const c = this.cellAt(p.x, p.z, true);
    if (p.y - this.floorY > 0.08 && p.y - this.floorY < 2.5) { c.top = c.top === undefined ? p.y : Math.max(c.top, p.y); c.ohits = (c.ohits || 0) + 1; }
    if (ny > 0.85) {
      c.h = c.n ? lerp(c.h, p.y, 0.2) : p.y; c.n++;
      if (Math.abs(p.y - this.floorY) < 0.15) this.floorY = lerp(this.floorY, p.y, 0.01);
    } else if (ny < 0.5) c.wall = Math.min(c.wall + 1, 30);
    else return;
    const was = c.walk;
    c.walk = c.n > 0 && c.wall < 3 && Math.abs(c.h - this.floorY) < 0.1;
    c.block = c.wall >= 3 || (c.n > 1 && Math.abs(c.h - this.floorY) >= 0.1);
    if (c.walk !== was) this.walkCount += c.walk ? 1 : -1;
    this.dirty.push(c);
  }
  markBlock(x, z, r) {
    for (let ix = Math.floor((x - r) / this.cell); ix <= Math.floor((x + r) / this.cell); ix++)
      for (let iz = Math.floor((z - r) / this.cell); iz <= Math.floor((z + r) / this.cell); iz++) {
        const c = this.cellAt((ix + 0.5) * this.cell, (iz + 0.5) * this.cell, true);
        c.block = true; c.wall = 30; c.h = this.floorY ?? 0;
      }
  }
  get area() { return this.walkCount * this.cell * this.cell; }
  _h(ix, iz) {
    const c = this.cells.get(this.key(ix, iz));
    return c && c.walk ? c.h : this.floorY;
  }
  heightAt(x, z) {
    if (this.floorY === null) return 0;
    if (this.flat) return this.floorY;
    const fx = x / this.cell - 0.5, fz = z / this.cell - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    return lerp(lerp(this._h(ix, iz), this._h(ix + 1, iz), tx), lerp(this._h(ix, iz + 1), this._h(ix + 1, iz + 1), tx), tz);
  }
  blocked(x, z) { const c = this.cellAt(x, z, false); return !!(c && c.block); }
  nearestBlock(p, r) {
    let best = null, bd = r;
    for (const c of this.cells.values()) {
      if (!c.block) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd) { bd = d; best = c; }
    }
    return best ? new V3(best.x, this.floorY ?? 0, best.z) : null;
  }
  randomWalkable(center, r, avoid, avoidR = 0.35) {
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r;
      const x = center.x + Math.sin(a) * d, z = center.z + Math.cos(a) * d;
      if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < avoidR) continue;
      const c = this.cellAt(x, z, false);
      if (c && c.block) continue;
      if (!this.flat && i < 14 && !(c && c.walk)) continue;
      return new V3(x, this.heightAt(x, z), z);
    }
    return null;
  }
}

/* 스캔된 바닥 점 표시 */
class ScanDots {
  constructor(max = 5000) {
    const g = new THREE.CircleGeometry(0.018, 10).rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(g, this.mat, max);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    this.max = max; this._m = new THREE.Matrix4(); this._c = new THREE.Color();
  }
  clear() { this.mesh.count = 0; }
  sync(map) {
    if (!map.dirty.length) return;
    for (const c of map.dirty) {
      if (c.idx < 0) { if (this.mesh.count >= this.max) continue; c.idx = this.mesh.count++; }
      this._m.makeTranslation(c.x, (c.walk ? c.h : map.floorY) + 0.003, c.z);
      this.mesh.setMatrixAt(c.idx, this._m);
      this.mesh.setColorAt(c.idx, this._c.set(c.block ? 0xff7a5c : 0xffffff));
    }
    map.dirty.length = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/* 배치 표시 링 */
function makeReticle() {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.125, 48).rotateX(-Math.PI / 2), m);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16).rotateX(-Math.PI / 2), m);
  g.add(ring, dot); g.visible = false; g.renderOrder = 3;
  g.userData.ring = ring;
  return g;
}

/* ---------- 리드줄: 베를레 로프 + 튜브 메시 ---------- */
function leashTexture(color) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 64, 32);
  x.fillStyle = 'rgba(255,255,255,.92)';
  for (const [cx, cy] of [[16, 8], [48, 24], [48, -8], [16, 40]]) { x.beginPath(); x.arc(cx, cy, 5.5, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = 'rgba(0,0,0,.08)'; x.fillRect(0, 30, 64, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
class Leash {
  constructor(len = 1.8, n = 26, radius = 0.0048, color = '#f39ab6') {
    this.len = len; this.n = n; this.seg = len / n; this.r = radius; this.radial = 6;
    this.p = []; this.o = [];
    for (let i = 0; i <= n; i++) { this.p.push(new V3()); this.o.push(new V3()); }
    const R = this.radial, verts = (n + 1) * R;
    this.pos = new Float32Array(verts * 3); this.nor = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2);
    for (let i = 0; i <= n; i++) for (let j = 0; j < R; j++) { const k = (i * R + j) * 2; uv[k] = i / n * (len / 0.045); uv[k + 1] = j / (R - 1); }
    const idx = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + (j + 1) % R, c = (i + 1) * R + j, d = (i + 1) * R + (j + 1) % R;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.mat = gradeMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, map: leashTexture(color) }));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.layers.enable(1);
    // 목줄 쪽 끝: 은색 스냅 고리
    const metal = gradeMat(new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.22 }));
    this.clip = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0042, 0.026, 12).translate(0, 0.013, 0), metal);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.0055, 0.0014, 8, 18, Math.PI * 1.6), metal); hook.position.y = -0.003; hook.rotation.z = Math.PI * 0.7;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.012, 14).translate(0, 0.032, 0), this.mat);
    this.clip.add(body, hook, sleeve); this.clip.traverse(o => { o.castShadow = true; o.layers.enable(1); });
    this.mesh.add(this.clip);
    this.tension = 0;
  }
  reset(a, b) { for (let i = 0; i <= this.n; i++) { this.p[i].lerpVectors(a, b, i / this.n); this.o[i].copy(this.p[i]); } }
  update(dt, a, b, groundAt) {
    const n = this.n, g = -9.8 * dt * dt;
    for (let i = 1; i < n; i++) {
      const p = this.p[i], o = this.o[i];
      const vx = (p.x - o.x) * 0.975, vy = (p.y - o.y) * 0.975, vz = (p.z - o.z) * 0.975;
      o.copy(p); p.x += vx; p.y += vy + g; p.z += vz;
    }
    this.p[0].copy(a); this.p[n].copy(b);
    const seg = this.seg;
    for (let it = 0; it < 22; it++) {
      for (let i = 0; i < n; i++) {
        const p1 = this.p[i], p2 = this.p[i + 1];
        const dx = p2.x - p1.x, dy = p2.y - p1.y, dz = p2.z - p1.z, d = Math.hypot(dx, dy, dz);
        if (d <= seg || d < 1e-6) continue;
        const k = (d - seg) / d;
        const w1 = i === 0 ? 0 : (i + 1 === n ? 1 : 0.5), w2 = i + 1 === n ? 0 : (i === 0 ? 1 : 0.5);
        p1.x += dx * k * w1; p1.y += dy * k * w1; p1.z += dz * k * w1;
        p2.x -= dx * k * w2; p2.y -= dy * k * w2; p2.z -= dz * k * w2;
      }
      for (let i = 1; i < n; i++) { const p = this.p[i], gy = groundAt(p.x, p.z) + this.r; if (p.y < gy) p.y = gy; }
    }
    this.tension = a.distanceTo(b) / this.len;
    this._geo();
    const e = this.p[n], e2 = this.p[n - 2];
    this.clip.position.copy(e);
    this.clip.quaternion.setFromUnitVectors(UP, new V3().subVectors(e2, e).normalize());
  }
  setColor(c) { this.mat.map?.dispose(); this.mat.map = leashTexture(c); this.mat.needsUpdate = true; }
  _geo() {
    const n = this.n, R = this.radial, t = new V3(), nn = new V3(), bb = new V3(), tmp = new V3();
    for (let i = 0; i <= n; i++) {
      const a = this.p[Math.max(0, i - 1)], b = this.p[Math.min(n, i + 1)];
      t.subVectors(b, a); if (t.lengthSq() < 1e-10) t.set(0, 0, 1); t.normalize();
      nn.crossVectors(t, Math.abs(t.y) > 0.9 ? XAXIS : UP).normalize();
      bb.crossVectors(t, nn);
      for (let j = 0; j < R; j++) {
        const ang = j / R * Math.PI * 2;
        tmp.copy(nn).multiplyScalar(Math.cos(ang)).addScaledVector(bb, Math.sin(ang));
        const k = (i * R + j) * 3, p = this.p[i];
        this.pos[k] = p.x + tmp.x * this.r; this.pos[k + 1] = p.y + tmp.y * this.r; this.pos[k + 2] = p.z + tmp.z * this.r;
        this.nor[k] = tmp.x; this.nor[k + 1] = tmp.y; this.nor[k + 2] = tmp.z;
      }
    }
    const geo = this.mesh.geometry;
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
  }
}

/* 그림자: 바닥 그림자 받이 + 몸 아래 접지 그림자 */
function makeBlobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#9a9a9a'); gr.addColorStop(1, '#000');
  x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
class GroundShadow {
  constructor() {
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false }));
    this.catcher.receiveShadow = true; this.catcher.renderOrder = 1;
    this.blobG = new THREE.Group();
    this.blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: makeBlobTexture(), transparent: true, opacity: 0.5, depthWrite: false });
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.blobMat);
    this.blob.renderOrder = 1; this.blobG.add(this.blob);
  }
  update(dog, groundY, lie) {
    const { w, l } = dog.dims;
    this.catcher.position.set(dog.pos.x, groundY + 0.001, dog.pos.z);
    this.blobG.position.set(dog.pos.x, groundY + 0.002, dog.pos.z);
    this.blobG.rotation.y = dog.yaw;
    this.blob.scale.set(w * 4.4 * (1 + lie * 0.25), 1, l * 3.4 * (1 + lie * 0.15));
    this.blobMat.opacity = 0.42 + lie * 0.25;
  }
}

/* 간식 (뼈다귀 과자) */
function makeTreat() {
  const g = new THREE.Group();
  const m = gradeMat(new THREE.MeshStandardMaterial({ color: 0xb8763c, roughness: 0.8 }));
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 10).rotateZ(Math.PI / 2), m);
  g.add(bar);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), m);
    k.position.set(sx * 0.021, 0, sz * 0.006); g.add(k);
  }
  g.position.y = 0.008; g.traverse(o => { o.castShadow = true; o.layers.enable(1); });
  const holder = new THREE.Group(); holder.add(g); holder.visible = false;
  return holder;
}
