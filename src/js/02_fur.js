/* ---------- 카메라 질감 맞춤(그레이딩): 모든 가상 물체의 최종 색에 적용 ----------
   폰 카메라 영상처럼 어두운 곳 노이즈, 살짝 들뜬 검정, 채도를 맞춤 */
const GRADE = { u: {
  uGrain: { value: 0 }, uSeed: { value: 0 }, uSat: { value: 1 }, uLift: { value: 0 }, uLiftCol: { value: new THREE.Color(0, 0, 0) }
} };
function injectGrade(sh) {
  Object.assign(sh.uniforms, GRADE.u);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
uniform float uGrain; uniform float uSeed; uniform float uSat; uniform float uLift; uniform vec3 uLiftCol;`)
    .replace('#include <dithering_fragment>', `#include <dithering_fragment>
{
  vec3 gc = gl_FragColor.rgb;
  float lumG = dot(gc, vec3(0.2126, 0.7152, 0.0722));
  gc = mix(vec3(lumG), gc, uSat);
  gc = gc * (1.0 - uLift) + uLiftCol * uLift;
  float gn = fract(sin(dot(gl_FragCoord.xy + vec2(uSeed, uSeed * 1.7), vec2(12.9898, 78.233))) * 43758.5453);
  gc += (gn - 0.5) * uGrain * (0.6 + 0.8 * (1.0 - lumG));
  gl_FragColor.rgb = gc;
}`);
}
function gradeMat(m) { m.onBeforeCompile = sh => injectGrade(sh); m.customProgramCacheKey = () => 'grade-' + m.type; return m; }

/* ---------- 털: 셸 텍스처링 ----------
   같은 메시를 털 길이만큼 여러 겹(instance) 부풀려 그리고,
   겹마다 3D 노이즈로 '가닥'이 아닌 부분을 버려서 털처럼 보이게 함.
   MeshStandardMaterial에 주입하므로 조명·환경광·AR 조명추정을 그대로 받음 */
function makeFurMaterial(o) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  const u = {
    uLen: { value: o.len }, uDens: { value: o.dens }, uDroop: { value: o.droop }, uCurl: { value: o.curl },
    uRoot: { value: new THREE.Color(o.root) }, uTip: { value: new THREE.Color(o.tip) },
    uShells: { value: o.shells }, uComb: o.combU || { value: new THREE.Vector3() }, uCombK: { value: o.combK ?? 0.6 }
  };
  m.userData.u = u;
  m.customProgramCacheKey = () => 'fur-v1';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uLen; uniform float uDroop; uniform float uShells; uniform vec3 uComb; uniform float uCombK;
varying float vShell; varying vec3 vFurP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vShell = float(gl_InstanceID) / max(uShells - 1.0, 1.0);
vFurP = position;
mat3 w2o = transpose(mat3(modelMatrix));
vec3 gObj = w2o * vec3(0.0, -1.0, 0.0);
vec3 cObj = w2o * uComb;   // 털이 꼬리 쪽으로 눕는 결
transformed += normalize(objectNormal) * uLen * vShell + (gObj * uDroop + cObj * uCombK) * (uLen * vShell * vShell);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uDens; uniform float uCurl; uniform vec3 uRoot; uniform vec3 uTip;
varying float vShell; varying vec3 vFurP;
float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 q = vFurP * uDens;
  float h0 = h13(floor(q));
  float ang = vShell * 7.0 + h0 * 6.2831;
  q += uCurl * vec3(cos(ang), sin(ang * 1.3), sin(ang)) * 0.38 * vShell;
  vec3 cell = floor(q);
  vec3 f = fract(q) - 0.5;
  float h = h13(cell);
  float clump = h13(floor(vFurP * uDens * 0.17) + 7.0);
  float len = mix(0.45, 1.0, h) * mix(0.78, 1.0, clump);
  if (vShell > 0.001) {
    if (vShell > len) discard;
    float thick = 0.66 * (1.0 - vShell / len) + 0.06;
    if (length(f) > thick) discard;
  }
  vec3 fc = mix(uRoot, uTip, smoothstep(0.0, 0.85, vShell));
  fc *= mix(0.62, 1.0, smoothstep(0.0, 0.7, vShell)) * mix(0.92, 1.06, h);
  diffuseColor.rgb *= fc;
}`);
    injectGrade(sh);
  };
  return m;
}

const ell = (rx, ry, rz, ws = 26, hs = 18) => new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz);
const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 12).translate(0, -len / 2, 0);
const PROXY_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
