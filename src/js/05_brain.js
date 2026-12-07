/* ---------- 행동 AI ----------
   욕구(냄새 호기심·배뇨·주인 확인·체력·흥분)가 시간에 따라 차오르고,
   주인의 움직임(걷기/멈춤)과 리드줄 장력에 반응해 상태를 고름 */
const _b1 = new V3(), _b2 = new V3(), _bp = new V3(), _bc = new V3();

class Brain {
  constructor(dog, ctx) {
    this.dog = dog; this.ctx = ctx; this.T = dog.B.temper; this.name = ctx.name || '코코';
    this.N = { sniff: 0.45, bladder: 0.35, energy: 1, excite: 0.8, fatigue: 0 };
    this.stats = { sniff: 0, mark: 0, treat: 0, pet: 0, zoom: 0 };
    this.D = { speed: 0, yaw: dog.yaw, face: false };
    this.speed = 0; this.taut = 0; this.wasTaut = false; this.hapT = 0;
    this.side = chance(0.5) ? 1 : -1;
    this.cd = { alert: rand(18, 40), zoom: rand(25, 50), side: rand(15, 35), glance: rand(3, 7), goSniff: rand(5, 11) };
    this.scents = []; this.label = ''; this.state = null; this.st = {}; this.t = 0;
    this.go(ctx.initial || 'follow');
  }

  /* --- 상태 전환 --- */
  go(name, data = {}) {
    const S = this.S[name];
    if (this.state && this.S[this.state].exit) this.S[this.state].exit.call(this);
    this.prev = this.state; this.prevData = this.data;
    this.state = name; this.data = data; this.st = {}; this.t = 0;
    if (S.enter) S.enter.call(this, data);
  }
  say(s) { this.label = s; }

  /* --- 이동 도우미 --- */
  moveTo(p, maxSpeed, arrive = 0.06, base = 0) { // base: 목표가 움직이는 속도(주인 걷는 속도)
    const d = this.dog, dx = p.x - d.pos.x, dz = p.z - d.pos.z, dist = Math.hypot(dx, dz);
    if (dist > 0.01) this.D.yaw = Math.atan2(dx, dz) + this.aroundOwner(dx / dist, dz / dist, dist);
    this.D.speed = dist < arrive && base < 0.1 ? 0 : Math.min(maxSpeed, base + dist * 2.4 + 0.06);
    this.D.face = false;
    return dist;
  }
  // 가는 길에 주인 발이 있으면 옆으로 돌아서 감 (발에 막혀 뒤에 갇히지 않게)
  aroundOwner(dirx, dirz, dist) {
    const O = this.ctx.O, d = this.dog, ox = O.pos.x - d.pos.x, oz = O.pos.z - d.pos.z, od = Math.hypot(ox, oz);
    if (od > 1.0) return 0;
    const along = ox * dirx + oz * dirz; if (along < -0.05 || along > dist + 0.2) return 0;
    const cr = dirx * oz - dirz * ox, clear = 0.48;
    if (Math.abs(cr) >= clear) return 0;
    const sgn = Math.abs(cr) < 0.02 ? -this.side : Math.sign(cr);
    return sgn * (1 - Math.abs(cr) / clear) * 1.25;
  }
  hold(face) {
    this.D.speed = 0;
    if (face) { const d = this.dog; this.D.yaw = Math.atan2(face.x - d.pos.x, face.z - d.pos.z); this.D.face = true; }
    else this.D.face = false;
  }
  reach() { // 리드줄이 허락하는 수평 반경
    const O = this.ctx.O, L = this.ctx.leash.len, dy = O.grip.y - (this.dog.pos.y + this.dog.collarLocal.y);
    return Math.sqrt(Math.max(L * L - dy * dy, 0.09));
  }
  frontOfOwner(dist) { const O = this.ctx.O; return _b2.copy(O.pos).addScaledVector(O.fwd, dist); }

  locomote(dt) {
    const d = this.dog, D = this.D, O = this.ctx.O, map = this.ctx.terrain;
    _bp.copy(d.pos);
    const diff = wrapA(D.yaw - d.yaw);
    const maxTurn = lerp(6, 3.2, clamp(this.speed / 2.6, 0, 1));
    d.yawRate = (D.speed > 0.01 || D.face) ? clamp(diff * 8, -maxTurn, maxTurn) : 0;
    d.yaw = wrapA(d.yaw + d.yawRate * dt);
    const align = Math.max(0, Math.cos(diff));
    const tgt = D.speed * align * align;
    const acc = tgt > this.speed ? 4.2 : 6.5;
    this.speed += clamp(tgt - this.speed, -acc * dt, acc * dt);
    const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
    const nx = d.pos.x + fx * this.speed * dt, nz = d.pos.z + fz * this.speed * dt;
    if (map.blocked(nx + fx * 0.14, nz + fz * 0.14)) { this.speed *= 0.2; this.st.blocked = (this.st.blocked || 0) + dt; }
    else { d.pos.x = nx; d.pos.z = nz; }
    // 주인 발 피하기
    const ox = d.pos.x - O.pos.x, oz = d.pos.z - O.pos.z, od = Math.hypot(ox, oz), minD = 0.3;
    if (od < minD && od > 1e-4) { d.pos.x = O.pos.x + ox / od * minD; d.pos.z = O.pos.z + oz / od * minD; }
    // 리드줄 제약
    _bc.copy(d.collarLocal).applyAxisAngle(UP, d.yaw).add(d.pos);
    const L = this.ctx.leash.len, dy = _bc.y - O.grip.y;
    const maxH = Math.sqrt(Math.max(L * L - dy * dy, 0.04));
    const hx = _bc.x - O.grip.x, hz = _bc.z - O.grip.z, hd = Math.hypot(hx, hz);
    this.taut = hd / maxH;
    if (hd > maxH && this.state !== 'menu') { const k = maxH / hd - 1; d.pos.x += hx * k; d.pos.z += hz * k; }
    d.pos.y = damp(d.pos.y, map.heightAt(d.pos.x, d.pos.z), 14, dt);
    // 애니메이션용 속도: 앞으로 가는 성분만 (뒤로 끌리면 발이 미끄러짐 = 버팀)
    const mvx = d.pos.x - _bp.x, mvz = d.pos.z - _bp.z, fwdV = (mvx * fx + mvz * fz) / Math.max(dt, 1e-3);
    d.vel.set(fx * Math.max(0, fwdV), 0, fz * Math.max(0, fwdV));
    // 줄이 팽팽해지는 순간 진동
    this.hapT -= dt;
    const tautNow = this.taut > 0.995 && this.state !== 'menu';
    if (tautNow && !this.wasTaut && this.hapT < 0) { this.ctx.haptic?.(22); this.hapT = 0.5; }
    this.wasTaut = tautNow;
  }

  // 주인이 바라보는 쪽(카메라 시야) 부채꼴 안에서 탐색 지점 고르기
  pickFront(R) {
    const O = this.ctx.O, map = this.ctx.terrain, fy = Math.atan2(O.face.x, O.face.z);
    for (let i = 0; i < 16; i++) {
      const a = fy + rand(-0.75, 0.75) * (i < 10 ? 1 : 1.8), dd = rand(0.55, R);
      const x = O.pos.x + Math.sin(a) * dd, z = O.pos.z + Math.cos(a) * dd;
      const c = map.cellAt(x, z, false);
      if (c && c.block) continue;
      if (!map.flat && i < 12 && !(c && c.walk)) continue;
      return new V3(x, map.heightAt(x, z), z);
    }
    return map.randomWalkable(O.pos, R, O.pos, 0.4);
  }

  /* --- 냄새 지점 관리 --- */
  updateScents() {
    const O = this.ctx.O, map = this.ctx.terrain;
    this.scents = this.scents.filter(s => !s.used && flatDist(s.p, O.pos) < 4.5);
    let guard = 0;
    while (this.scents.length < 6 && guard++ < 10) {
      const r = new V3(-O.fwd.z, 0, O.fwd.x);
      const p = O.pos.clone().addScaledVector(O.fwd, rand(0.6, 3)).addScaledVector(r, rand(-1.3, 1.3));
      if (map.blocked(p.x, p.z)) continue;
      if (!map.flat) { const c = map.cellAt(p.x, p.z, false); if (!c || !c.walk) continue; }
      p.y = map.heightAt(p.x, p.z);
      this.scents.push({ p, used: false });
    }
  }
  nearScent(r) {
    const d = this.dog, f = d.fwd;
    let best = null, bd = r;
    for (const s of this.scents) {
      const dx = s.p.x - d.pos.x, dz = s.p.z - d.pos.z, dist = Math.hypot(dx, dz);
      if (dist < bd && (dx * f.x + dz * f.z) / Math.max(dist, 1e-3) > 0.15) { bd = dist; best = s; }
    }
    return best;
  }

  /* --- 명령 --- */
  command(c, data) {
    const s = this.state;
    if (['menu', 'ghost'].includes(s)) return;
    if (c === 'pet') { if (s !== 'pet' && s !== 'treat') this.go('pet', { back: s }); return; }
    if (c === 'treat') { this.go('treat', data); return; }
    if (c === 'goto') { if (!['treat', 'come'].includes(s)) this.go('sniff', { spot: data.p, called: true }); return; }
    if (c === 'come') { this.go('come'); return; }
    if (c === 'sit') {
      if (s === 'sniff' && this.st.phase === 'sniff' && chance(this.T.stubborn * 0.8)) { this.ctx.toast?.(`${this.name}가 못 들은 척해요… 냄새가 더 궁금한가 봐요`); return; }
      this.go('sitCmd');
    }
  }

  /* --- 매 프레임 --- */
  update(dt) {
    const O = this.ctx.O, N = this.N, T = this.T, d = this.dog;
    this.t += dt;
    for (const k in this.cd) this.cd[k] -= dt;
    N.sniff = Math.min(1.2, N.sniff + dt * 0.022 * (0.5 + T.curiosity));
    N.bladder = Math.min(1.2, N.bladder + dt * (O.walking ? 0.011 : 0.004));
    if (this.speed > 1.85) { N.fatigue += dt * 0.22; N.energy -= dt * 0.03; }
    else N.fatigue = Math.max(0, N.fatigue - dt * 0.035);
    N.energy = clamp(N.energy + dt * 0.004, 0, 1);
    N.excite = damp(N.excite, 0.3, 0.04, dt);
    d.pant(clamp(N.fatigue * 1.2 - 0.15, 0, 1));
    if (!['menu', 'ghost'].includes(this.state)) this.updateScents();
    // 갑자기 소리에 반응
    const busy = ['alert', 'treat', 'pet', 'come', 'zoomies', 'mark', 'kick', 'resist', 'scratch', 'shake', 'stretch', 'menu', 'ghost', 'sitCmd'];
    if (this.cd.alert < 0 && !busy.includes(this.state)) {
      this.cd.alert = rand(25, 70) / (0.5 + T.alert);
      if (chance(0.7)) this.go('alert', { back: this.state, backData: this.data });
    }
    this.S[this.state].update.call(this, dt);
    this.locomote(dt);
  }
}

/* ---------- 상태 정의 ---------- */
Brain.prototype.S = {
  /* 시작 화면: 포즈 쇼케이스 */
  menu: {
    enter() { this.st.i = 0; this.st.next = 0.2; },
    update(dt) {
      const d = this.dog, O = this.ctx.O;
      this.hold(this.st.face || O.pos);
      this.st.next -= dt;
      if (this.st.next <= 0) {
        const seq = ['sitLook', 'tilt', 'standLook', 'shake', 'lie', 'stretch', 'sniff', 'scratch', 'sitLook', 'turn'];
        const k = seq[this.st.i++ % seq.length];
        d.pose('stand'); d.sniffing(0); d.tiltHead(0); d.eyesClose(0); d.mouth(0); d.lookAt(O.cam); d.wag(0.4, 4.5); this.st.face = null;
        this.st.next = rand(2.6, 3.6);
        if (k === 'sitLook') d.pose('sit');
        if (k === 'tilt') { d.pose('sit'); d.tiltHead(pick([-0.4, 0.4])); }
        if (k === 'shake') { d.shake(); this.st.next = 1.6; }
        if (k === 'lie') { d.pose('lie'); d.wag(0.15, 3); }
        if (k === 'stretch') { d.pose('bow'); d.mouth(0.35); this.st.next = 1.8; }
        if (k === 'sniff') { d.sniffing(1); d.lookAt(null); d.wag(0.15, 3); }
        if (k === 'scratch') { d.pose(pick(['scratchL', 'scratchR'])); d.eyesClose(0.6); this.st.next = 2.2; }
        if (k === 'turn') { this.st.face = _b1.set(rand(-1, 1), 0, rand(-1, 1)).clone(); d.lookAt(null); }
      }
    }
  },
  /* 배치 전 미리보기 */
  ghost: {
    enter() { this.dog.pose('sit'); this.dog.wag(0.45, 5); },
    update() { const O = this.ctx.O; this.hold(O.pos); this.dog.lookAt(O.cam); }
  },

  follow: {
    enter(data) {
      const d = this.dog; d.pose('stand'); d.sniffing(0); d.lookAt(null); d.tail(1); d.eyesClose(0); d.tiltHead(0); d.mouth(0);
      this.st.glance = 0; this.st.goSniff = 0;
      this.st.catchUp = data.catchUp ? 2.2 : 0;
      if (data.excited) this.N.excite = 1;
    },
    update(dt) {
      const O = this.ctx.O, d = this.dog, T = this.T, N = this.N;
      if (!O.walking && O.stillT > 0.7) return this.go('explore');
      // 세로 화면 카메라 시야 안: 1m 안팎 앞, 옆으로는 살짝만
      const ahead = 0.85 + T.pull * 0.35, right = _b1.set(-O.fwd.z, 0, O.fwd.x);
      const target = this.frontOfOwner(ahead).addScaledVector(right, this.side * 0.13);
      const tx = target.x - d.pos.x, tz = target.z - d.pos.z;
      const along = tx * O.fwd.x + tz * O.fwd.z, lat = tx * right.x + tz * right.z;
      if (along < 0.25) {
        this.D.yaw = Math.atan2(O.fwd.x, O.fwd.z) - clamp(lat * 1.6, -0.6, 0.6);
        this.D.speed = clamp(O.speed + along * 1.6, 0, 3); this.D.face = false;
      } else this.moveTo(target, clamp(O.speed * 1.15 + along * 2, 0.3, 3), 0.05, O.speed);
      // 표정
      d.wag(0.3 + N.excite * 0.35, 4 + N.excite * 3);
      this.st.catchUp -= dt;
      if (this.st.catchUp > 0) this.say('마지못해 따라가요');
      else if (this.speed > 1.9) this.say('신나서 뛰어가요');
      else if (this.st.goSniff > 0) this.say('걸으면서 킁킁');
      else this.say(T.pull > 0.55 ? '앞장서서 걸어요' : '옆에서 나란히 걸어요');
      // 주인 돌아보기
      if (this.st.glance > 0) { this.st.glance -= dt; if (this.st.glance <= 0) d.lookAt(null); }
      else if (this.cd.glance < 0) {
        this.cd.glance = rand(5, 11) * (1.4 - T.clingy * 0.6);
        this.st.glance = rand(0.7, 1.3); d.lookAt(O.cam); d.wag(0.6, 6); this.say('주인을 슬쩍 돌아봐요');
      }
      // 걸으면서 바닥 냄새
      if (this.st.goSniff > 0) { this.st.goSniff -= dt; if (this.st.goSniff <= 0) d.sniffing(0); }
      else if (this.cd.goSniff < 0) { this.cd.goSniff = rand(4, 9); this.st.goSniff = rand(0.8, 1.8); d.sniffing(0.75); }
      // 냄새 지점 발견
      if (this.st.catchUp <= 0 && N.sniff > (O.walking ? 0.8 : 0.5)) {
        const s = this.nearScent(1.0);
        if (s) return this.go('sniff', { spot: s.p, scent: s });
      }
      // 기둥·벽 근처에서 영역표시 욕구
      if (N.bladder > 0.75 && this.st.catchUp <= 0) {
        const ob = this.ctx.terrain.nearestBlock(d.pos, 0.8);
        if (ob) { const dir = _b1.subVectors(d.pos, ob).setY(0).normalize(); return this.go('sniff', { spot: ob.clone().addScaledVector(dir, 0.22), mark: true }); }
      }
      if (this.cd.side < 0) { this.cd.side = rand(18, 40); this.side *= -1; }
    }
  },

  sniff: {
    enter(data) {
      this.st.spot = data.spot.clone(); this.st.phase = 'go'; this.st.taut = 0;
      // 주인이 걷는 중이면 잠깐만(주인이 지나쳐 강아지가 화면 밖으로 밀리지 않게), 서 있으면 느긋하게
      this.st.dur = this.ctx.O.walking ? rand(0.9, 1.9) : rand(2.2, 6) * (0.6 + this.T.curiosity); this.st.sfx = 0;
      this.say(data.called ? '거기로 가볼게요' : '냄새를 따라가요');
      this.dog.pose('stand'); this.dog.lookAt(this.st.spot, 0.8);
    },
    update(dt) {
      const d = this.dog, O = this.ctx.O, st = this.st, T = this.T;
      if (st.phase === 'go') {
        const reach = d.dims.l * 0.95 + 0.11 * d.sc;
        const dir = _b1.subVectors(d.pos, st.spot).setY(0); const len = dir.length() || 1; dir.divideScalar(len);
        const stand = _b2.copy(st.spot).addScaledVector(dir, reach);
        const dist = this.moveTo(stand, len > 1.2 ? 1.6 : 0.7, 0.04);
        if (dist < 0.05 || this.t > 4 || (this.taut > 0.99 && this.t > 0.8) || (st.blocked || 0) > 0.6) {
          st.phase = 'sniff'; this.t = 0; d.A.sniffSpot = st.spot; d.sniffing(1); d.lookAt(null);
          this.say('킁킁… 냄새 맡는 중'); d.wag(0.16, 3); d.tail(0.95);
        }
        return;
      }
      this.hold(st.spot);
      st.sfx -= dt; if (st.sfx < 0) { st.sfx = rand(0.45, 1); this.ctx.sfx?.('sniff', d); }
      if (this.taut > 0.98 && O.walking) {
        st.taut += dt;
        if (st.taut > 0.45 + T.stubborn * 1.3) {
          if (!st.resisted && chance(T.stubborn * 0.6 + 0.08)) { st.resisted = true; this.finish(); return this.go('resist'); }
          this.finish(); return this.go('follow', { catchUp: true });
        }
      } else st.taut = Math.max(0, st.taut - dt);
      if (this.t > st.dur) {
        this.finish();
        if (this.data.mark || (this.N.bladder > 0.5 && chance(0.6))) return this.go('mark', { toward: st.spot });
        return this.go(O.walking ? 'follow' : 'explore');
      }
    },
    exit() { this.dog.sniffing(0); this.dog.A.sniffSpot = null; this.dog.lookAt(null); }
  },

  resist: {
    enter() { this.dog.pose('brace'); this.dog.sniffing(0.3); this.st.dur = rand(0.8, 1.6); this.say('버티는 중… 더 맡고 싶어요'); this.ctx.haptic?.([30, 70, 30]); },
    update() { this.D.speed = 0; this.D.face = false; if (this.t > this.st.dur) this.go('follow', { catchUp: true }); },
    exit() { this.dog.pose('stand'); this.dog.sniffing(0); }
  },

  mark: {
    enter(data) {
      const d = this.dog;
      if (d.sex === 'm') {
        const left = _b1.set(Math.cos(d.yaw), 0, -Math.sin(d.yaw));
        const lx = data.toward ? (data.toward.x - d.pos.x) * left.x + (data.toward.z - d.pos.z) * left.z : rand(-1, 1);
        d.pose(lx > 0 ? 'markL' : 'markR'); this.st.dur = rand(2, 3.2); this.say('영역 표시 중');
      } else { d.pose('squat'); this.st.dur = rand(3, 4.5); this.say('쉬야 하는 중'); }
      d.tail(1.15); d.wag(0.08, 2); d.lookAt(null);
    },
    update() {
      this.hold();
      const early = this.taut > 0.99 && this.ctx.O.walking && this.t > 1.3;
      if (this.t > this.st.dur || early) {
        this.N.bladder = Math.max(0, this.N.bladder - 0.65); this.stats.mark++;
        this.dog.pose('stand'); this.dog.tail(1);
        if (!early && chance(0.45)) return this.go('kick');
        return this.go(this.ctx.O.walking ? 'follow' : 'explore');
      }
    }
  },
  kick: {
    enter() { this.dog.kick(true); this.st.dur = rand(1.1, 1.6); this.say('뒷발로 흙을 팍팍 차요'); },
    update() { this.hold(); if (this.t > this.st.dur) this.go(this.ctx.O.walking ? 'follow' : 'explore'); },
    exit() { this.dog.kick(false); }
  },

  explore: {
    enter() {
      const d = this.dog; d.pose('stand'); d.lookAt(null); d.tail(1);
      this.st.target = null; this.st.pause = rand(0.3, 1); this.st.patience = rand(7, 15) * (1.4 - this.T.clingy * 0.5);
      this.say('주변을 탐색해요');
    },
    update(dt) {
      const O = this.ctx.O, d = this.dog, st = this.st, N = this.N;
      if (O.walking) { N.excite = Math.min(1, N.excite + 0.3); return this.go('follow'); }
      d.wag(0.25 + N.excite * 0.2, 3.5);
      if (O.stillT > st.patience) return this.go('approach');
      if (this.cd.zoom < 0 && N.excite > 0.6 && N.energy > 0.55) {
        this.cd.zoom = rand(40, 90);
        if (chance(this.T.energy * 0.6)) return this.go('zoomies');
      }
      if (st.pause > 0) { st.pause -= dt; this.hold(); return; }
      if (!st.target) {
        const R = Math.max(Math.min(this.reach() - 0.2, 1.4), 0.6);
        st.target = this.pickFront(R);
        st.blocked = 0;
        if (!st.target) { st.pause = 1; return; }
      }
      const dist = this.moveTo(st.target, 0.35 + N.energy * 0.25, 0.08);
      if (dist < 0.1 || (st.blocked || 0) > 0.5 || (this.taut > 0.99 && this.t > 1)) {
        st.target = null; st.pause = rand(0.8, 2.2); this.t = 0;
        if (chance(this.T.curiosity * 0.55)) {
          const f = d.fwd, sp = d.pos.clone().addScaledVector(f, d.dims.l + 0.12 * d.sc);
          sp.y = this.ctx.terrain.heightAt(sp.x, sp.z);
          return this.go('sniff', { spot: sp });
        }
      }
    }
  },

  approach: {
    enter() { this.say('주인 앞으로 다가와요'); this.dog.pose('stand'); this.dog.lookAt(this.ctx.O.cam, 0.7); },
    update() {
      const O = this.ctx.O;
      if (O.walking) return this.go('follow');
      const dist = this.moveTo(this.frontOfOwner(0.5), 1.0, 0.07);
      this.dog.lookAt(O.cam, 0.7);
      if (dist < 0.08 || this.t > 5 || (this.taut > 0.99 && this.t > 1.5)) this.go('sitWait');
    }
  },

  sitWait: {
    enter(data) {
      const d = this.dog; d.pose('sit'); d.wag(data.beg ? 0.55 : 0.35, data.beg ? 6 : 3.5); d.tail(1);
      this.st.next = rand(3, 7); this.st.dur = data.dur ?? rand(14, 26); this.st.sub = 0; this.st.subT = 0;
      this.say(data.beg ? '더 주세요… 눈빛 발사' : '앉아서 주인을 올려다봐요');
    },
    update(dt) {
      const O = this.ctx.O, d = this.dog, st = this.st;
      if (O.walking) return this.go('getUp', { from: 'sit' });
      this.hold(O.pos);
      if (st.subT > 0) {
        st.subT -= dt;
        if (st.subT <= 0) { d.tiltHead(0); d.mouth(0); d.eyesClose(0); st.sub = 0; this.say('앉아서 주인을 올려다봐요'); }
      } else d.lookAt(O.cam);
      st.next -= dt;
      if (st.next < 0 && st.subT <= 0) {
        st.next = rand(3.5, 8);
        const r = Math.random();
        if (r < 0.3) { d.tiltHead(pick([-0.38, 0.38])); st.subT = 1.4; this.say('고개를 갸웃'); }
        else if (r < 0.5) { d.lookAt(_b1.copy(O.pos).add(new V3(rand(-2, 2), 0.3, rand(-2, 2))).clone()); st.subT = 1.5; this.say('두리번두리번'); }
        else if (r < 0.65) { d.mouth(0.62); d.eyesClose(1); d.lookAt(null); st.subT = 1.3; this.say('하아암… 하품'); }
        else if (r < 0.8) return this.go('scratch', { back: st.dur - this.t });
      }
      if (this.t > st.dur) this.go('lie');
    }
  },
  scratch: {
    enter() { const k = pick(['scratchL', 'scratchR']); this.dog.pose(k); this.dog.tiltHead(k === 'scratchL' ? 0.3 : -0.3); this.dog.eyesClose(0.6); this.st.dur = rand(1.4, 2.4); this.say('뒷발로 귀를 긁어요'); },
    update() { this.hold(); if (this.t > this.st.dur) this.go('sitWait', { dur: Math.max(4, this.data.back || 8) }); },
    exit() { this.dog.tiltHead(0); this.dog.eyesClose(0); }
  },
  lie: {
    enter() { const d = this.dog; d.pose('lie'); d.wag(0.1, 2.5); d.tail(0.75); d.eyesClose(0.35); this.st.next = rand(3, 6); this.st.up = 0; this.say('엎드려서 쉬어요'); },
    update(dt) {
      const O = this.ctx.O, d = this.dog, st = this.st;
      if (O.walking) return this.go('getUp', { from: 'lie' });
      this.hold();
      st.next -= dt;
      if (st.up > 0) { st.up -= dt; d.lookAt(O.cam); if (st.up <= 0) d.eyesClose(0.35); }
      else { const f = d.fwd; d.lookAt(_b1.copy(d.pos).addScaledVector(f, 0.3).setY(d.pos.y), 1); }
      if (st.next < 0) { st.next = rand(6, 12); st.up = rand(1.5, 3); d.eyesClose(0); }
    },
    exit() { this.dog.eyesClose(0); this.dog.tail(1); }
  },
  getUp: {
    enter(data) { this.dog.pose('stand'); this.dog.lookAt(null); this.st.from = data.from; this.say('일어나요'); },
    update() {
      this.hold();
      if (this.t < 0.45) return;
      if (this.st.from === 'lie' && chance(0.6)) return this.go('stretch');
      if (chance(0.25)) return this.go('shake');
      this.go('follow', { excited: true });
    }
  },
  stretch: {
    enter() { this.dog.pose('bow'); this.dog.mouth(0.32); this.dog.eyesClose(0.8); this.say('기지개를 쭉~'); },
    update() { this.hold(); if (this.t > 1.4) chance(0.5) ? this.go('shake') : this.go('follow', { excited: true }); },
    exit() { this.dog.pose('stand'); this.dog.mouth(0); this.dog.eyesClose(0); }
  },
  shake: {
    enter() { this.dog.shake(); this.say('몸을 부르르 털어요'); },
    update() { this.hold(); if (this.t > 1.05) this.go('follow', { excited: true }); }
  },
  zoomies: {
    enter() {
      const d = this.dog, O = this.ctx.O;
      this.st.ang = Math.atan2(d.pos.x - O.pos.x, d.pos.z - O.pos.z); this.st.dir = chance(0.5) ? 1 : -1;
      this.st.dur = rand(3.5, 5.5); this.stats.zoom++; this.say('우다다다! 신났어요'); d.wag(0.65, 7); d.alertEars(0.3);
    },
    update(dt) {
      const O = this.ctx.O;
      if (O.walking && this.t > 1.5) return this.go('follow', { excited: true });
      const R = clamp(this.reach() * 0.75, 0.5, 1.2);
      this.st.ang += this.st.dir * (2.5 / R) * dt;
      this.moveTo(_b1.copy(O.pos).add(_b2.set(Math.sin(this.st.ang) * R, 0, Math.cos(this.st.ang) * R)), 2.6, 0.02);
      if (this.t > this.st.dur) { this.N.energy -= 0.3; this.N.fatigue += 0.7; this.go('explore'); }
    },
    exit() { this.dog.alertEars(0); }
  },
  alert: {
    enter(data) {
      const d = this.dog, f = d.fwd;
      const ang = rand(-1.3, 1.3);
      this.st.look = d.pos.clone().add(_b1.set(Math.sin(d.yaw + ang) * 3, 0.4, Math.cos(d.yaw + ang) * 3));
      d.lookAt(this.st.look); d.alertEars(1); d.tail(1.2); d.wag(0.05, 2);
      this.st.dur = rand(1.2, 2.4); this.st.bark = chance(this.T.alert * 0.55) ? rand(0.4, 0.8) : -1;
      this.say('어? 무슨 소리지…');
      this.st.keepPose = ['sitWait', 'lie', 'sitCmd'].includes(data.back);
      if (!this.st.keepPose) d.pose('stand');
    },
    update(dt) {
      this.hold();
      if (this.st.bark > 0) { this.st.bark -= dt; if (this.st.bark <= 0) { this.ctx.sfx?.('bark', this.dog); this.say('멍! 멍!'); } }
      if (this.t > this.st.dur) {
        const back = this.data.back;
        if (this.ctx.O.walking) return this.go('follow');
        if (back === 'lie') return this.go('lie');
        if (back === 'sitWait' || back === 'sitCmd') return this.go('sitWait', { dur: rand(6, 12) });
        return this.go('explore');
      }
    },
    exit() { this.dog.alertEars(0); this.dog.tail(1); this.dog.lookAt(null); }
  },
  come: {
    enter() { this.say('"이리와!" 하니 달려와요'); this.dog.pose('stand'); this.dog.sniffing(0); this.dog.wag(0.6, 7); this.N.excite = 1; },
    update() {
      const O = this.ctx.O;
      const dist = this.moveTo(this.frontOfOwner(0.48), 2.4, 0.07);
      this.dog.lookAt(O.cam, 0.6);
      if (dist < 0.09 || this.t > 4) this.go('sitWait', { dur: rand(8, 14) });
    }
  },
  sitCmd: {
    enter() { this.st.lat = rand(0.35, 0.9); this.dog.sniffing(0); this.dog.lookAt(this.ctx.O.cam); this.say('"앉아"를 듣고 있어요'); },
    update() {
      const O = this.ctx.O;
      this.hold(O.pos);
      this.dog.lookAt(O.cam);
      if (this.t > this.st.lat && !this.st.sat) { this.st.sat = true; this.dog.pose('sit'); this.dog.wag(0.5, 5); this.say('앉았어요! 착하다'); }
      if (this.st.sat && O.walking && this.t > 2) return this.go('getUp', { from: 'sit' });
      if (this.t > 7) this.go('sitWait', { dur: rand(8, 15) });
    }
  },
  treat: {
    enter(data) { this.st.p = data.p.clone(); this.st.phase = 'go'; this.dog.pose('stand'); this.dog.sniffing(0); this.dog.wag(0.7, 8); this.N.excite = 1; this.say('간식이다! 달려가요'); },
    update(dt) {
      const d = this.dog, st = this.st;
      if (st.phase === 'go') {
        const reach = d.dims.l * 0.95 + 0.1 * d.sc;
        const dir = _b1.subVectors(d.pos, st.p).setY(0); const len = dir.length() || 1; dir.divideScalar(len);
        const dist = this.moveTo(_b2.copy(st.p).addScaledVector(dir, reach), 2.2, 0.03);
        d.lookAt(st.p);
        if (dist < 0.045 || this.t > 5) { st.phase = 'sniff'; this.t = 0; d.A.sniffSpot = st.p; d.sniffing(1); this.say('킁킁, 간식 확인'); }
        return;
      }
      this.hold(st.p);
      if (st.phase === 'sniff' && this.t > 0.5) { st.phase = 'eat'; this.t = 0; this.ctx.eatTreat?.(); d.chew(true); this.say('간식 냠냠'); this.stats.treat++; this.ctx.sfx?.('chew', d); }
      if (st.phase === 'eat' && this.t > 1.8) { st.phase = 'lick'; this.t = 0; d.chew(false); d.sniffing(0); d.tongueOut(1); d.mouth(0.12); this.say('입맛 쩝쩝'); }
      if (st.phase === 'lick' && this.t > 0.7) { d.tongueOut(0); d.mouth(0); this.go('sitWait', { dur: rand(6, 10), beg: true }); }
    },
    exit() { this.dog.chew(false); this.dog.sniffing(0); this.dog.A.sniffSpot = null; this.dog.tongueOut(0); }
  },
  pet: {
    enter(data) {
      const d = this.dog; d.earsBack(1); d.eyesClose(0.55); d.wag(0.75, 8); d.sniffing(0);
      if (!['sitWait', 'lie', 'sitCmd'].includes(data.back) && chance(0.6)) d.pose('sit');
      this.say('쓰다듬어 주니 좋아해요'); this.stats.pet++;
    },
    update() {
      const O = this.ctx.O; this.hold(O.pos); this.dog.lookAt(O.cam);
      if (this.t > 2.3) { if (O.walking) return this.go('follow'); this.data.back === 'lie' ? this.go('lie') : this.go('sitWait', { dur: rand(8, 15) }); }
    },
    exit() { this.dog.earsBack(0); this.dog.eyesClose(0); }
  }
};
Brain.prototype.finish = function () {
  const st = this.st; this.N.sniff = Math.max(0, this.N.sniff - 0.55); this.stats.sniff++;
  for (const s of this.scents) if (flatDist(s.p, st.spot) < 0.5) s.used = true;
};
