/* ---------- 사물 가림(오클루전) ----------
   1) 안드로이드 WebXR 깊이 센서(ARCore Depth): 실제 세계의 깊이를 화면 전체 깊이 버퍼에 먼저 써 두면,
      그보다 뒤에 있는 강아지 픽셀은 자동으로 가려짐 (기둥·의자·사람 다리 뒤로 들어가면 안 보임)
   2) 깊이 센서가 없을 때(아이폰 등): 스캔으로 찾은 장애물 칸에 보이지 않는 기둥을 세워 가림 */
class DepthOccluder {
  constructor() {
    this.u = { uDepth: { value: null }, uUv: { value: new THREE.Matrix4() }, uRaw: { value: 0.001 }, uFmt: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: `varying vec2 vUv; varying float vA; varying float vB;
void main(){ vUv = position.xy * 0.5 + 0.5; vA = projectionMatrix[2][2]; vB = projectionMatrix[3][2]; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D uDepth; uniform mat4 uUv; uniform float uRaw; uniform int uFmt; varying vec2 vUv; varying float vA; varying float vB;
void main(){
  vec2 nv = vec2(vUv.x, 1.0 - vUv.y);              // 정규화 뷰 좌표(왼쪽 위 원점)
  vec2 d = (uUv * vec4(nv, 0.0, 1.0)).xy;
  float m = 0.0;
  if (d.x >= 0.0 && d.x <= 1.0 && d.y >= 0.0 && d.y <= 1.0) {
    vec4 t = texture2D(uDepth, d);
    m = uFmt == 0 ? (t.r * 255.0 + t.g * 65280.0) * uRaw : t.r * uRaw;
  }
  if (m < 0.05) gl_FragDepth = 1.0;
  else {
    float z = m + 0.04 + 0.025 * m;                 // 바닥에 닿은 발이 바닥에 먹히지 않게 살짝 뒤로
    float ndc = (vA * -z + vB) / z;                 // 투영 후 깊이 (w = z)
    gl_FragDepth = clamp(ndc * 0.5 + 0.5, 0.0, 1.0);
  }
  gl_FragColor = vec4(0.0);
}`,
      depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, colorWrite: false
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1000; this.mesh.visible = false;
    this.tex = null; this.buf = null; this.active = false; this.miss = 0;
  }
  update(frame, view, session) {
    let di = null;
    try { di = frame.getDepthInformation(view); } catch (e) { di = null; }
    if (!di || !di.data) { if (++this.miss > 30) { this.active = false; this.mesh.visible = false; } return false; }
    this.miss = 0;
    const w = di.width, h = di.height, isF = session.depthDataFormat === 'float32';
    if (!this.tex || this.tex.image.width !== w || this.tex.image.height !== h || this.isF !== isF) {
      this.tex?.dispose();
      this.isF = isF;
      this.buf = isF ? new Float32Array(w * h) : new Uint8Array(w * h * 2);
      this.tex = new THREE.DataTexture(this.buf, w, h, isF ? THREE.RedFormat : THREE.RGFormat, isF ? THREE.FloatType : THREE.UnsignedByteType);
      this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.unpackAlignment = 1; this.tex.generateMipmaps = false;
    }
    this.buf.set(isF ? new Float32Array(di.data) : new Uint8Array(di.data));
    this.tex.needsUpdate = true;
    this.u.uDepth.value = this.tex; this.u.uUv.value.fromArray(di.normDepthBufferFromNormView.matrix);
    this.u.uRaw.value = di.rawValueToMeters; this.u.uFmt.value = isF ? 1 : 0;
    this.active = true; this.mesh.visible = true;
    return true;
  }
  stop() { this.active = false; this.mesh.visible = false; this.miss = 0; }
}

class MapOccluders {
  constructor(max = 800) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ colorWrite: false }), max);
    this.mesh.count = 0; this.mesh.renderOrder = -900; this.mesh.frustumCulled = false; this.max = max;
    this._m = new THREE.Matrix4(); this._p = new V3(); this._s = new V3(); this._q = new Q4(); this.t = 0;
  }
  sync(map, dt) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.4;
    if (map.flat || map.floorY === null) { this.mesh.count = 0; return; }
    let i = 0;
    for (const c of map.cells.values()) {
      if (i >= this.max) break;
      if (!c.block || (c.ohits || 0) < 4 || c.top === undefined) continue;
      const h = c.top - map.floorY; if (h < 0.08 || h > 2.4) continue;
      this._m.compose(this._p.set(c.x, map.floorY, c.z), this._q, this._s.set(0.13, h, 0.13));
      this.mesh.setMatrixAt(i++, this._m);
    }
    this.mesh.count = i; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
