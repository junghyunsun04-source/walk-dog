// 실제 산책 동선 시뮬레이션: 폰 흔들림·걸음 반동·방향전환·멈춰서 둘러보기 포함
(() => {
  const A = window.__app, App = A.App, M = App.mode, cam = A.camera;
  const realRender = A.renderer.render; A.renderer.render = () => {};
  const V = cam.position.constructor;
  const dt = 1 / 60;
  // 동선 계획: [끝시각, 속도, 회전속도(rad/s), 둘러보기]
  const plan = [[3, 0, 0, 0], [14, 1.25, 0, 0], [17, 1.25, 0.52, 0], [25, 1.25, 0, 0], [33, 0, 0, 1], [40, 0, 0, 0],
                [44, 1.25, 0, 0], [46.5, 1.1, 1.26, 0], [55, 1.25, 0, 0], [60, 1.7, 0, 0], [72, 0, 0, 0]];
  let t = 0, body = new V(0, 0, 4), heading = Math.PI, speed = 0, jy = 0, jp = 0;  // heading: -z 방향
  M.p.set(0, 0, 4);
  const st = { inViewWalk: 0, walkFrames: 0, inViewStill: 0, stillFrames: 0, falseWalk: 0, missedWalk: 0, pops: 0, behind: 0, tautOn: 0,
               backDrag: 0, distSum: 0, distMax: 0, distMin: 9, slide: 0, states: {}, labels: {}, maxDisp: 0, followWhileStill: 0 };
  let prevDog = A.dog.pos.clone(), lastTaut = false, segT = 0, now = performance.now();
  const ndc = new V();
  const timeline = [];
  for (let i = 0; i < 72 * 60; i++) {
    t += dt;
    const seg = plan.find(p => t <= p[0]) || plan[plan.length - 1];
    const tgtSpeed = seg[1]; speed += (tgtSpeed - speed) * (1 - Math.exp(-3 * dt));
    heading += seg[2] * dt;
    const fx = -Math.sin(heading + Math.PI), fz = -Math.cos(heading + Math.PI);  // heading=π → (0,-1)
    body.x += fx * speed * dt; body.z += fz * speed * dt;
    const walking = speed > 0.3;
    // 손에 든 폰: 걸음 반동(상하 1.9Hz), 좌우 흔들림, 손떨림, 둘러보기(크게 회전+팔 이동)
    jy += (Math.random() - 0.5) * 0.02; jy *= 0.98; jp += (Math.random() - 0.5) * 0.015; jp *= 0.98;
    let yaw = heading + Math.PI + jy * 1.2, pitch = -0.66 + jp, side = 0, fwdOff = 0.25;
    const bob = walking ? 0.03 * Math.sin(t * 2 * Math.PI * 1.9) : 0;
    side += walking ? 0.025 * Math.sin(t * 2 * Math.PI * 0.95) : 0;
    if (seg[3]) { yaw += 1.0 * Math.sin(t * 0.9); side += 0.25 * Math.sin(t * 0.7); pitch += 0.25 * Math.sin(t * 1.3); }
    const rx = Math.cos(heading + Math.PI), rz = -Math.sin(heading + Math.PI);
    cam.position.set(body.x + fx * fwdOff + rx * side, 1.35 + bob, body.z + fz * fwdOff + rz * side);
    cam.rotation.set(pitch, yaw, 0, 'YXZ'); cam.updateMatrixWorld();
    M.update = function (d) { const q = cam.quaternion.clone(); A.updateOwner(d, cam.position, q, 0); };
    now += dt * 1000; A.loop(now, null);
    // ---- 측정
    const d = A.dog, b = A.brain, O = App.O;
    ndc.copy(d.pos).setY(d.pos.y + 0.15).project(cam);
    const inView = Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && ndc.z < 1;
    if (walking && t - 0 > 1) { st.walkFrames++; if (inView) st.inViewWalk++; if (!O.walking && segT > 1) st.missedWalk++; }
    else { st.stillFrames++; if (inView) st.inViewStill++; if (O.walking && segT > 1) st.falseWalk++; if (b.state === 'follow' && segT > 1.5) st.followWhileStill++; }
    const disp = Math.hypot(d.pos.x - prevDog.x, d.pos.z - prevDog.z); st.maxDisp = Math.max(st.maxDisp, disp);
    if (disp > 0.08) st.pops++;
    const fwdComp = ((d.pos.x - prevDog.x) * Math.sin(d.yaw) + (d.pos.z - prevDog.z) * Math.cos(d.yaw));
    if (fwdComp < -0.004) st.backDrag++;
    prevDog.copy(d.pos);
    const od = Math.hypot(d.pos.x - O.pos.x, d.pos.z - O.pos.z); st.distSum += od; st.distMax = Math.max(st.distMax, od); st.distMin = Math.min(st.distMin, od);
    if (walking) { const rel = (d.pos.x - body.x) * fx + (d.pos.z - body.z) * fz; if (rel < 0) st.behind++; }
    const taut = b.taut > 0.995; if (taut && !lastTaut) st.tautOn++; lastTaut = taut;
    st.slide += Math.abs(d.A.speed - Math.hypot(d.vel.x, d.vel.z));
    st.states[b.state] = (st.states[b.state] || 0) + 1;
    if ((i % 30) === 0) timeline.push(`${t.toFixed(1)} ${walking ? 'W' : '-'}${O.walking ? 'w' : '.'} ${b.state}:${b.label} od=${od.toFixed(2)} v=${inView ? 'Y' : 'n'}`);
    const prevSeg = plan.find(p => t - dt <= p[0]); if (prevSeg !== seg) segT = 0; segT += dt;
  }
  A.renderer.render = realRender;
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '-';
  return { inView_walking: pct(st.inViewWalk, st.walkFrames), inView_still: pct(st.inViewStill, st.stillFrames),
    falseWalk_frames: st.falseWalk, missedWalk_frames: st.missedWalk, followWhileStill: st.followWhileStill, pops: st.pops, maxStep: +st.maxDisp.toFixed(3),
    backDrag_frames: st.backDrag, behind_frames_walking: st.behind, walkFrames: st.walkFrames, leash_tug_events: st.tautOn,
    dist_avg: +(st.distSum / (72 * 60)).toFixed(2), dist_min: +st.distMin.toFixed(2), dist_max: +st.distMax.toFixed(2), slide_avg: +(st.slide / (72 * 60)).toFixed(3),
    states: st.states, timeline: timeline.filter((_, k) => k % 2 === 0) };
})()
