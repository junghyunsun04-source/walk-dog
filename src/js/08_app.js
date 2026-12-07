/* ---------- 강아지 생성 ---------- */
const SHELLS = MOBILE ? 16 : 20;
const _a1 = new V3(), _a2 = new V3();
let dog = null, brain = null;
const ctx = {
  O: App.O, terrain, leash,
  sfx: (kind, d) => playAt(kind, d),
  haptic: p => { try { navigator.vibrate?.(p); } catch (e) {} },
  toast: s => toast(s),
  eatTreat: () => { treat.visible = false; }
};
function buildDog(initial) {
  if (dog) dog.dispose();
  dog = new Dog(App.breed, App.sex, SHELLS, { collar: App.collar });
  leash.setColor(App.collar);
  dog.root.traverse(o => { o.frustumCulled = false; });
  scene.add(dog.root);
  ctx.name = App.name;
  brain = new Brain(dog, { ...ctx, initial });
  sfx.pitch = BREEDS[App.breed].temper.bark;
}
function playAt(kind, d) {
  if (!App.sound) return;
  d.headWorld(_a1);
  const v = _a1.sub(App.O.cam), dist = v.length();
  const right = _a2.set(1, 0, 0).applyQuaternion(camera.quaternion);
  sfx.play(kind, v.normalize().dot(right) * 0.8, clamp(0.9 / (dist + 0.25), 0.15, 1.3));
}

/* ---------- 모드 전환 ---------- */
function setMode(m) {
  if (App.mode?.exit) App.mode.exit();
  App.mode = m; resetOwner();
  m.enter();
}
function showHome() {
  $('#home').hidden = false; $('#overlay').hidden = true;
  App.phase = 'menu';
  setMode(new MenuMode());
  buildDog('menu');
  dog.teleport(new V3(0, 0, 0), 0.5);
}
function enterWalkUI() {
  $('#home').hidden = true; $('#overlay').hidden = false;
  $('#summary').hidden = true; $('#stName').textContent = App.name;
  $('#dock').hidden = true; $('#heightCtl').hidden = true; $('#btnPlace').hidden = true;
}
async function startAR() {
  sfx.init();
  const m = new ARMode();
  enterWalkUI();
  try { await m.start(); }
  catch (e) { toast('AR을 시작하지 못했어요: ' + (e.message || e)); showHome(); return; }
  setMode(m); buildDog('ghost'); dog.root.visible = false;
  App.phase = 'scan'; $('#guide').hidden = false; $('#guideBarWrap').hidden = false;
}
function startCamera() {
  sfx.init();
  const m = new CamMode();
  const p = m.start(); // 권한 요청은 탭 직후 동기적으로
  enterWalkUI();
  setText('#stText', '카메라를 켜는 중…');
  p.then(() => {
    setMode(m); buildDog('ghost'); dog.root.visible = false;
    App.phase = 'place'; $('#guide').hidden = false; $('#guideBarWrap').hidden = true; $('#heightCtl').hidden = false;
  }).catch(e => { toast('카메라를 켤 수 없어요. 미리보기로 열게요 (' + (e.message || e.name || e) + ')'); startPreview(); });
}
function startXR8() {
  sfx.init();
  const m = new XR8Mode();
  const p = m.start(); // 동작 센서 권한은 탭 직후 바로
  enterWalkUI();
  setText('#stText', '공간 추적 엔진을 불러오는 중…');
  p.then(() => {
    setMode(m); buildDog('ghost'); dog.root.visible = false;
    App.phase = 'scan'; $('#guide').hidden = false; $('#guideBarWrap').hidden = false;
  }).catch(e => { toast('공간 추적을 못 써서 간이 카메라 모드로 열게요 (' + (e.message || e) + ')'); startCamera(); });
}
function startPreview() {
  sfx.init();
  enterWalkUI();
  const m = new PreviewMode();
  setMode(m); buildDog('follow');
  $('#guide').hidden = true;
  placeDog(m.placeStart());
}
function onSessionEnd() {
  if (App.mode instanceof ARMode && App.mode.session) { App.mode.session = null; showHome(); }
}

/* ---------- 배치 / 탭 ---------- */
function placeDog(p) {
  const O = App.O;
  dog.root.visible = true;
  dog.teleport(p, Math.atan2(O.pos.x - p.x, O.pos.z - p.z));
  brain.go('shake');
  dog.root.updateMatrixWorld(true);
  dog.collarWorld(_a1); leash.reset(O.hand, _a1); leash.mesh.visible = true;
  App.phase = 'walk'; App.walkTime = 0; App.dist = 0;
  reticle.visible = false; $('#guide').hidden = true; $('#dock').hidden = false;
  scanDots.mat.opacity = 0.16;
  toast(`${App.name}와 산책 시작! 천천히 걸어 보세요`);
}
const raycaster = new THREE.Raycaster(); raycaster.layers.set(1);
function tapAt(x, y) {
  raycaster.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  onTapRay(raycaster.ray.clone());
}
function onTapRay(ray) {
  if (App.phase === 'place') { if (App.reticle) placeDog(App.reticle.clone()); return; }
  if (App.phase !== 'walk') return;
  raycaster.ray.copy(ray);
  if (raycaster.intersectObjects(dog.proxies, false).length) { brain.command('pet'); return; }
  const fy = terrain.floorY ?? 0;
  if (Math.abs(ray.direction.y) < 1e-3) return;
  const t = (fy - ray.origin.y) / ray.direction.y; if (t <= 0 || t > 8) return;
  const p = ray.origin.clone().addScaledVector(ray.direction, t); p.y = terrain.heightAt(p.x, p.z);
  if (terrain.blocked(p.x, p.z)) return;
  const reach = brain.reach() + 0.25;
  if (flatDist(p, App.O.pos) > reach) { toast('리드줄이 거기까지 닿지 않아요'); return; }
  ping.position.copy(p).y += 0.004; App.pingT = 0.7;
  brain.command('goto', { p });
}

/* ---------- UI ---------- */
function setText(s, t) { const el = $(s); if (el && el.textContent !== t) el.textContent = t; }
let toastT = 0;
function toast(s) { const el = $('#toast'); el.textContent = s; el.classList.add('on'); toastT = 3.2; }
function fmtTime(s) { s = Math.floor(s); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
function fmtDist(m) { return m < 1000 ? Math.round(m) + 'm' : (m / 1000).toFixed(2) + 'km'; }

function renderSwatches() {
  $('#swatches').innerHTML = LEASH_COLORS.map(c => `<button class="sw" data-c="${c.c}" aria-label="${c.name}" aria-pressed="${c.c === App.collar}" style="background:${c.c}"></button>`).join('');
  setText('#cname', (LEASH_COLORS.find(c => c.c === App.collar) || LEASH_COLORS[0]).name);
}
$('#swatches').addEventListener('click', e => {
  const b = e.target.closest('.sw'); if (!b) return;
  App.collar = b.dataset.c; renderSwatches(); buildDog('menu'); dog.teleport(new V3(0, 0, 0), 0.5);
});
function renderBreeds() {
  $('#breeds').innerHTML = BREED_KEYS.map(k => {
    const B = BREEDS[k];
    return `<button class="breed" data-k="${k}" aria-pressed="${k === App.breed}"><b>${B.name}</b><small>${B.size.replace('어깨높이 ', '키 ')}<br>${B.weight}</small></button>`;
  }).join('');
  const B = BREEDS[App.breed];
  $('#blurb').textContent = `${B.blurb} · 실제 ${B.size}`;
}
$('#breeds').addEventListener('click', e => {
  const b = e.target.closest('.breed'); if (!b) return;
  App.breed = b.dataset.k; renderBreeds(); buildDog('menu'); dog.teleport(new V3(0, 0, 0), 0.5);
});
$('#sex').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  App.sex = b.dataset.v;
  for (const x of document.querySelectorAll('#sex button')) x.setAttribute('aria-pressed', x === b);
  if (dog) dog.sex = App.sex;
});
$('#dogName').addEventListener('input', e => { App.name = e.target.value.trim() || '코코'; });
$('#height').addEventListener('input', e => { App.heightCm = +e.target.value; setText('#heightVal', App.heightCm + 'cm'); });
$('#btnPreview').onclick = () => startPreview();
$('#btnPlace').onclick = () => { if (App.reticle) placeDog(App.reticle.clone()); };
for (const b of document.querySelectorAll('[data-cmd]')) b.onclick = () => {
  const c = b.dataset.cmd;
  if (App.phase !== 'walk') return;
  if (c === 'treat') {
    const O = App.O, p = O.pos.clone().addScaledVector(O.fwd, 0.8);
    if (terrain.blocked(p.x, p.z)) { toast('간식을 놓을 자리가 없어요'); return; }
    p.y = terrain.heightAt(p.x, p.z); treat.position.copy(p); treat.rotation.y = rand(0, 3); treat.visible = true;
    brain.command('treat', { p });
  } else brain.command(c);
};
$('#btnSound').onclick = () => { App.sound = !App.sound; sfx.on = App.sound; $('#snd').style.opacity = App.sound ? 1 : 0.15; if (App.sound) sfx.init(); };
$('#btnEnd').onclick = () => {
  const s = brain.stats;
  setText('#sTime', fmtTime(App.walkTime)); setText('#sDist', fmtDist(App.dist));
  setText('#sSniff', String(s.sniff)); setText('#sMark', String(s.mark)); setText('#sTreat', String(s.treat)); setText('#sPet', String(s.pet));
  const B = BREEDS[App.breed];
  setText('#sumLine', `${B.name} ${App.name}와 ${Math.max(1, Math.round(App.walkTime / 60))}분 동안 함께 걸었어요.`);
  $('#summary').hidden = false; App.phase = 'summary';
};
$('#btnResume').onclick = () => { $('#summary').hidden = true; App.phase = 'walk'; };
$('#btnHome').onclick = () => { if (App.mode instanceof ARMode) App.mode.exit(); showHome(); };

/* 기기 지원 확인 */
async function detectSupport() {
  let ar = false;
  try { ar = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch (e) {}
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const hasCam = !!navigator.mediaDevices?.getUserMedia;
  const btn = $('#btnStart');
  let framed = false; try { framed = window.self !== window.top; } catch (e) { framed = true; }
  const force = location.hash === '#camera'; // PC 웹캠으로 카메라 모드 시험: 주소 끝에 #camera
  if (framed) {
    $('#support').innerHTML = '<b>지금은 미리보기 창이라 카메라를 쓸 수 없어요.</b> GitHub Pages에 올린 주소를 휴대폰 브라우저로 열면 AR로 실행돼요.';
    btn.textContent = '가상 공원에서 산책'; btn.onclick = () => startPreview(); $('#btnPreview').hidden = true;
  } else if (ar) {
    $('#support').innerHTML = '<b>이 기기는 AR을 지원해요.</b> 바닥을 스캔해서 실제 크기로 강아지를 놓아요.';
    btn.textContent = 'AR 산책 시작'; btn.onclick = () => startAR();
  } else if (hasCam && (MOBILE || ios) && !force) {
    $('#support').innerHTML = ios
      ? '<b>아이폰은 8th Wall 엔진으로 공간을 추적해요.</b> 폰을 움직여도 강아지가 실제 그 자리에 있어요. 처음엔 엔진(약 11MB)을 내려받아요.'
      : '<b>이 기기는 WebXR AR이 없어서 8th Wall 엔진으로 공간을 추적해요.</b>';
    btn.textContent = 'AR 산책 시작'; btn.onclick = () => startXR8();
    loadXR8().catch(() => {}); // 미리 내려받기
  } else if (hasCam && force) {
    $('#support').innerHTML = ios
      ? '<b>아이폰은 카메라 모드로 실행돼요.</b> 아이폰 브라우저가 아직 WebXR AR을 지원하지 않아서, 자이로와 걸음 감지로 바닥을 추정해요. 크기는 내 키로 맞춰요.'
      : force ? '<b>카메라 시험 모드예요.</b> 이 컴퓨터의 웹캠으로 카메라 모드를 실행해요.'
      : '<b>이 기기는 WebXR AR을 지원하지 않아요.</b> 카메라 모드로 바닥을 추정해서 실행해요.';
    btn.textContent = '카메라로 산책 시작'; btn.onclick = () => startCamera();
  } else {
    $('#support').innerHTML = '<b>카메라 AR은 휴대폰에서 열어 주세요.</b> 안드로이드 Chrome은 진짜 AR, 아이폰은 카메라 모드로 실행돼요. 여기서는 가상 공원 미리보기만 할 수 있어요.';
    btn.textContent = '가상 공원에서 산책'; btn.onclick = () => startPreview();
    $('#btnPreview').hidden = true;
  }
}

/* ---------- 메인 루프 ---------- */
let lastT = 0, hudT = 0, breathN = 0;
const env = { terrainH: (x, z) => terrain.heightAt(x, z) };
function loop(time, frame) {
  const t = time / 1000; let dt = lastT ? t - lastT : 0.016; lastT = t; dt = clamp(dt, 0.001, 0.05);
  App.mode.update(dt, frame);
  const O = App.O, ph = App.phase;

  if (ph === 'scan' || ph === 'place') {
    if (ph === 'scan') {
      const a = terrain.area;
      $('#guideBar').style.width = Math.min(100, a / 0.6 * 100) + '%';
      setText('#guideText', App.mode.trackingText || (terrain.floorY === null ? '휴대폰을 바닥 쪽으로 향하고 천천히 좌우로 움직여 주세요' : '바닥을 찾았어요! 조금 더 넓게 비춰 주세요'));
      setText('#stText', '지형 스캔 중');
      if (a >= 0.6 && App.reticle) { App.phase = 'place'; }
    }
    if (App.phase === 'place') {
      const B = BREEDS[App.breed];
      setText('#guideText', App.reticle ? `원 위에 ${App.name}가 실제 크기(${B.size})로 보여요. 탭해서 놓아 주세요` : '바닥을 비춰 주세요');
      setText('#stText', '놓을 곳 고르는 중');
      $('#btnPlace').hidden = !App.reticle;
      reticle.visible = !!App.reticle;
      dog.root.visible = !!App.reticle;
      if (App.reticle) {
        reticle.position.copy(App.reticle); reticle.position.y += 0.002;
        reticle.userData.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
        dog.pos.copy(App.reticle); dog.yaw = Math.atan2(O.pos.x - dog.pos.x, O.pos.z - dog.pos.z);
        dog.vel.set(0, 0, 0); dog.yawRate = 0;
        dog.pose('sit'); dog.lookAt(O.cam); dog.wag(0.45, 5);
      }
    }
  } else if (ph === 'walk' || ph === 'menu') {
    brain.update(dt);
  }
  dog.update(dt, env);

  if (ph === 'walk' || ph === 'summary') {
    if (ph === 'walk') App.walkTime += dt;
    dog.collarWorld(_a1);
    leash.update(dt, O.hand, _a1, env.terrainH);
    // 헥헥 소리
    if (dog.A.pant > 0.35) { const n = Math.floor(dog.A.breath / (Math.PI * 2)); if (n !== breathN) { breathN = n; if (n % 2 === 0) playAt('pant', dog); } }
  }
  const gy = terrain.heightAt(dog.pos.x, dog.pos.z);
  gshadow.update(dog, gy, dog.A.W.lie + dog.A.W.sit * 0.4);
  gshadow.blobG.visible = dog.root.visible;
  sun.target.position.copy(dog.pos); sun.position.copy(dog.pos).addScaledVector(sunDir, 3);
  scanDots.sync(terrain);
  if (App.pingT > 0) { App.pingT -= dt; const k = 1 - App.pingT / 0.7; ping.scale.setScalar(1 + k * 1.5); ping.material.opacity = (1 - k) * 0.9; }
  if (ph === 'walk' && ((App.mode instanceof ARMode && !depthOcc.active) || App.mode instanceof XR8Mode)) mapOcc.sync(terrain, dt);
  look.apply(dt);
  renderer.render(scene, camera);
  look.sample(dt, frame);

  hudT -= dt; toastT -= dt;
  if (toastT < 0) $('#toast').classList.remove('on');
  if (hudT < 0 && ph !== 'menu') {
    hudT = 0.2;
    if (ph === 'walk') setText('#stText', brain.label);
    setText('#stTime', fmtTime(App.walkTime)); setText('#stDist', fmtDist(App.dist));
    setText('#stLight', look.active && look.cct ? `조명 ${Math.round(look.cct / 100) * 100}K` : '');
  }
}

addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); App.mode?.resize?.(); });
App.collar = LEASH_COLORS[0].c;
renderBreeds(); renderSwatches();
showHome();
detectSupport();
renderer.setAnimationLoop(loop);
window.__app = { startCamera, startXR8, loadXR8, TerrainMap, look, GRADE, App, mapOcc, depthOcc, updateOwner, scene, get dog() { return dog; }, get brain() { return brain; }, terrain, camera, renderer, loop, leash };
