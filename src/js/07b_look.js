/* ---------- 카메라 영상 분석 → 조명·색온도·노출·그림자·질감 맞춤 ----------
   아이폰 카메라 모드: <video>를 작은 캔버스로 줄여 분석
   안드로이드 AR: WebXR 'camera-access'로 카메라 텍스처를 32×24로 줄여 분석
                (+ ARCore 조명 추정이 켜지면 빛 방향·색·반사는 ARCore 값을 우선) */
const SRGB2LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });

class XRCamSampler {
  constructor(r) { this.r = r; this.gl = r.getContext(); this.W = 32; this.H = 24; this.ready = false; this.buf = new Uint8Array(this.W * this.H * 4); this.binding = null; this.failed = false; }
  _init() {
    const gl = this.gl;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es
out vec2 uv; void main(){ vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = q; gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); }`));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision mediump float; uniform sampler2D t; in vec2 uv; out vec4 o; void main(){ o = texture(t, uv); }`));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { this.failed = true; return; }
    this.prog = p; this.loc = gl.getUniformLocation(p, 't');
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.W, this.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    this.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    this.vao = gl.createVertexArray();
    this.ready = true;
  }
  // 반드시 렌더가 끝난 뒤, 같은 XR 프레임 안에서 호출
  sample(session, frame, ref) {
    if (this.failed || typeof XRWebGLBinding === 'undefined') return null;
    try {
      const pose = frame.getViewerPose(ref); const view = pose?.views[0];
      if (!view || !view.camera) return null;
      if (!this.binding) this.binding = new XRWebGLBinding(session, this.gl);
      const camTex = this.binding.getCameraImage(view.camera); if (!camTex) return null;
      if (!this.ready) this._init(); if (this.failed) return null;
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.viewport(0, 0, this.W, this.H);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.colorMask(true, true, true, true);
      gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, camTex); gl.uniform1i(this.loc, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, this.buf);
      gl.bindVertexArray(null);
      this.r.resetState();
      return this.buf;
    } catch (e) { this.failed = true; this.r.resetState(); return null; }
  }
}

class SceneLook {
  constructor() {
    this.cv = document.createElement('canvas'); this.cv.width = 36; this.cv.height = 48;
    this.cx = this.cv.getContext('2d', { willReadFrequently: true });
    this.xr = new XRCamSampler(renderer);
    this.reset();
  }
  reset() {
    const mk = () => ({ lum: 0.45, contrast: 0.16, illum: new THREE.Color(1, 1, 1), avg: new THREE.Color(0.22, 0.22, 0.22), top: new THREE.Color(0.7, 0.72, 0.75), ground: new THREE.Color(0.25, 0.23, 0.21), avgS: new THREE.Color(0.5, 0.5, 0.5) });
    this.cur = mk(); this.tgt = mk(); this.has = false; this.timer = 0; this.cct = 0; this.active = false;
    GRADE.u.uGrain.value = 0; GRADE.u.uSat.value = 1; GRADE.u.uLift.value = 0;
    hemi.color.set(0xffffff); hemi.groundColor.set(0x8f8272); hemi.intensity = 0.75;
    sun.color.set(0xfff6ea); sun.intensity = 2.2; renderer.toneMappingExposure = 1;
    if (!App.estimating) { scene.environment = roomEnv; scene.environmentIntensity = 0.55; }
    gshadow.catcher.material.opacity = 0.32; gshadow.catcher.material.color.set(0x000000); gshadow.blobMat.color.set(0x000000);
  }
  /* 픽셀 통계: 노출(밝기), 대비, 조명색(밝고 무채색에 가까운 픽셀), 위/아래 영역색 */
  analyze(px, w, h, topFirst) {
    let n = 0, sr = 0, sg = 0, sb = 0, sl = 0, sl2 = 0;
    const T = [0, 0, 0, 0], G = [0, 0, 0, 0], cand = [];
    for (let y = 0; y < h; y++) {
      const row = topFirst ? y : h - 1 - y;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, R = px[i], Gg = px[i + 1], B = px[i + 2];
        const r = SRGB2LIN[R], g = SRGB2LIN[Gg], b = SRGB2LIN[B];
        const ls = (0.2126 * R + 0.7152 * Gg + 0.0722 * B) / 255; // 화면 밝기(감마)
        sr += r; sg += g; sb += b; sl += ls; sl2 += ls * ls; n++;
        if (row < h / 3) { T[0] += r; T[1] += g; T[2] += b; T[3]++; }
        else if (row >= h * 2 / 3) { G[0] += r; G[1] += g; G[2] += b; G[3]++; }
        const mx = Math.max(R, Gg, B), mn = Math.min(R, Gg, B), sat = mx ? (mx - mn) / mx : 0;
        if (mx < 250) cand.push([ls, r, g, b, sat]);
      }
    }
    if (!n) return;
    const t = this.tgt;
    t.lum = sl / n; t.contrast = Math.sqrt(Math.max(0, sl2 / n - t.lum * t.lum));
    t.avg.setRGB(sr / n, sg / n, sb / n);
    if (T[3]) t.top.setRGB(T[0] / T[3], T[1] / T[3], T[2] / T[3]);
    if (G[3]) t.ground.setRGB(G[0] / G[3], G[1] / G[3], G[2] / G[3]);
    cand.sort((a, b) => b[0] - a[0]);
    const top = cand.slice(0, Math.max(6, cand.length * 0.15 | 0));
    let neutral = top.filter(c => c[4] < 0.4); if (neutral.length < 4) neutral = top;
    let ir = 0, ig = 0, ib = 0; for (const c of neutral) { ir += c[1]; ig += c[2]; ib += c[3]; }
    const il = 0.2126 * ir + 0.7152 * ig + 0.0722 * ib || 1;
    t.illum.setRGB(ir / il, ig / il, ib / il).lerp(new THREE.Color(1, 1, 1), 0.3);
    this.has = true;
  }
  sampleVideo(v, cw, ch) {
    if (!(cw || v.videoWidth)) return;
    const portrait = innerHeight >= innerWidth;
    const w = portrait ? 36 : 48, h = portrait ? 48 : 36;
    if (this.cv.width !== w) { this.cv.width = w; this.cv.height = h; }
    try { this.cx.drawImage(v, 0, 0, w, h); this.analyze(this.cx.getImageData(0, 0, w, h).data, w, h, true); } catch (e) {}
  }
  /* 렌더 후 호출: 주기적으로 카메라 영상 채취 */
  sample(dt, frame) {
    if (!this.active) return;
    this.timer -= dt; if (this.timer > 0) return; this.timer = 0.3;
    const m = App.mode;
    if (m instanceof CamMode) this.sampleVideo($('#cam'));
    else if (m instanceof XR8Mode) { const c = $('#xrcanvas'); if (c.width > 2) this.sampleVideo(c, c.width, c.height); }
    else if (m instanceof ARMode && frame && m.session) {
      const px = this.xr.sample(m.session, frame, m.ref);
      if (px) this.analyze(px, this.xr.W, this.xr.H, false);
    }
  }
  /* 렌더 전 호출: 부드럽게 따라가며 조명/그레이딩 적용 */
  apply(dt) {
    if (!this.active) return;
    const c = this.cur, t = this.tgt, k = 1 - Math.exp(-1.6 * dt);
    c.lum = lerp(c.lum, t.lum, k); c.contrast = lerp(c.contrast, t.contrast, k);
    for (const key of ['illum', 'avg', 'top', 'ground']) c[key].lerp(t[key], k);
    const expo = clamp(Math.pow(c.lum / 0.45, 0.9), 0.3, 1.3);
    const isCam = App.mode instanceof CamMode || App.mode instanceof XR8Mode;
    if (App.estimating) {
      // ARCore가 빛 방향·색·주변광·반사를 줌 → 그림자 진하기만 직사광/주변광 비율로
      const sh = xrLight.lightProbe.sh.coefficients[0];
      const amb = 0.2126 * sh.x + 0.7152 * sh.y + 0.0722 * sh.z;
      const ratio = sun.intensity / (sun.intensity + amb * 3 + 1e-3);
      gshadow.catcher.material.opacity = clamp(0.12 + ratio * 0.45, 0.12, 0.55);
      this.cct = cctOf(sun.color);
    } else if (this.has) {
      sun.color.copy(c.illum);
      const direct = clamp(0.55 + c.contrast * 2.4, 0.6, 1.35);
      sun.intensity = 2.0 * expo * direct;
      hemi.color.copy(c.illum).lerp(isCam ? c.top : c.illum, 0.35);
      hemi.groundColor.copy(isCam ? c.ground : c.avg).multiplyScalar(1.6);
      hemi.intensity = 0.85 * expo;
      scene.environmentIntensity = 0.45 * expo;
      gshadow.catcher.material.opacity = clamp(0.16 + c.contrast * 1.2, 0.16, 0.5);
      this.cct = cctOf(c.illum);
    }
    // 그림자는 완전 검정이 아니라 바닥색을 띤 어두운 색
    const shade = (isCam ? c.ground : c.avg).clone().multiplyScalar(0.25);
    gshadow.catcher.material.color.copy(shade); gshadow.blobMat.color.copy(shade).multiplyScalar(0.6);
    // 폰 카메라 질감
    const lum = c.lum;
    GRADE.u.uGrain.value = this.has ? clamp(0.014 + (0.5 - lum) * 0.06, 0.01, 0.05) : 0.012;
    GRADE.u.uSat.value = clamp(0.8 + lum * 0.4, 0.82, 1.0);
    GRADE.u.uLift.value = clamp(0.02 + (0.45 - lum) * 0.05, 0.012, 0.05);
    const a = c.avg; GRADE.u.uLiftCol.value.setRGB(a.r, a.g, a.b, THREE.LinearSRGBColorSpace).convertLinearToSRGB();
    GRADE.u.uSeed.value = Math.random() * 1000;
  }
  start() { this.reset(); this.active = true; }
  stop() { this.active = false; this.reset(); }
}
/* 상관 색온도(K) — McCamy 근사 */
function cctOf(col) {
  const r = col.r, g = col.g, b = col.b;
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const s = X + Y + Z; if (s <= 0) return 6500;
  const x = X / s, y = Y / s, n = (x - 0.332) / (0.1858 - y);
  return clamp(449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33, 1800, 12000);
}
const look = new SceneLook();
