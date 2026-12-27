// 공용 판정기. 한 각도가 쉬는 자세에서 힘쓰는 자세로 갔다가 돌아오면 한 번으로 세는 종목은
// 전부 여기서 처리한다. 종목마다 다른 것은 아래 CYCLES 의 설정뿐이다.
// 스쿼트(템포)와 데드리프트(바닥에서 시작)는 사정이 달라 각자 파일이 있다.

const IDX = {
  L: { sh: 11, el: 13, wr: 15, hip: 23, knee: 25, ankle: 27 },
  R: { sh: 12, el: 14, wr: 16, hip: 24, knee: 26, ankle: 28 },
};
const NOSE = 0;
const MIN_VIS = 0.5, READY_FRAMES = 15, SMOOTH = 0.5, FRONT_RATIO = 0.45, SIDE_RATIO = 0.3;
const deg = (r) => (r * 180) / Math.PI;
// 설정의 조건은 ['측정값 이름', '>' 또는 '<', 기준값] 꼴의 데이터다. 코드가 아니라서 기준값만 바꿔 다시 돌려 볼 수 있다.
const holds = (vals, [key, op, limit]) => (op === '>' ? vals[key] > limit : vals[key] < limit);

function angleAt(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!n) return 180;
  return deg(Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / n))));
}

// 한쪽 몸의 측정값
function sideMetrics(lm, w, h, k) {
  const I = IDX[k];
  const p = (i) => ({ x: lm[i].x * w, y: lm[i].y * h });
  const sh = p(I.sh), el = p(I.el), wr = p(I.wr), hip = p(I.hip), knee = p(I.knee), ankle = p(I.ankle), nose = p(NOSE);
  const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y) || 1;
  // 발목이 안 보이면 무릎까지로 몸의 일직선을 본다
  const foot = lm[I.ankle].visibility >= 0.3 ? ankle : knee;
  return {
    elbow: angleAt(sh, el, wr),                                   // 팔꿈치 각도 (펴면 180)
    knee: angleAt(hip, knee, ankle),                              // 무릎 각도
    abd: angleAt(hip, sh, el),                                    // 윗팔이 몸통에서 벌어진 각도
    lean: deg(Math.atan2(Math.abs(sh.x - hip.x), hip.y - sh.y)),  // 상체가 수직에서 기운 각도
    body: angleAt(sh, hip, foot),                                 // 어깨-엉덩이-발 일직선 (곧으면 180)
    wristUp: (sh.y - wr.y) / torso,                               // 손목이 어깨보다 위면 +
    chin: (wr.y - nose.y) / torso,                                // 코가 손목보다 위면 +
    torso,
  };
}

// 랜드마크 → 측정값. 필요한 관절이 안 보이면 null.
export function measure(lm, w, h, cfg, prevSide) {
  const vis = (k) => Math.min(...cfg.joints.map((j) => lm[IDX[k][j]].visibility));
  const avgVis = (k) => cfg.joints.reduce((s, j) => s + lm[IDX[k][j]].visibility, 0) / cfg.joints.length;
  let sides;
  if (cfg.sides === 'both') {
    sides = ['L', 'R'].filter((k) => vis(k) >= MIN_VIS);
  } else {
    const vL = avgVis('L'), vR = avgVis('R');
    let side = prevSide === 'L' || prevSide === 'R' ? prevSide : vL >= vR ? 'L' : 'R';
    if (side === 'L' && vR > vL + 0.1) side = 'R';
    else if (side === 'R' && vL > vR + 0.1) side = 'L';
    sides = vis(side) >= MIN_VIS ? [side] : [];
    if (!sides.length) return { m: null, side };
  }
  if (!sides.length) return { m: null, side: prevSide };

  const per = sides.map((k) => sideMetrics(lm, w, h, k));
  const m = {};
  for (const key of Object.keys(per[0])) m[key] = per.reduce((s, x) => s + x[key], 0) / per.length;
  // 런지는 앞다리·뒷다리 중 더 굽힌 쪽을 본다
  const knees = ['L', 'R'].filter((k) => Math.min(lm[IDX[k].hip].visibility, lm[IDX[k].knee].visibility, lm[IDX[k].ankle].visibility) >= 0.3)
    .map((k) => sideMetrics(lm, w, h, k).knee);
  m.kneeMin = knees.length ? Math.min(...knees) : m.knee;

  const ratio = (Math.abs(lm[11].x - lm[12].x) * w) / m.torso;
  const viewBad = cfg.view === 'side' ? ratio > FRONT_RATIO : cfg.view === 'front' ? ratio < SIDE_RATIO : false;
  return { m, side: sides.length === 2 ? 'B' : sides[0], sides, viewBad };
}

export class CycleAnalyzer {
  constructor(cfg) { this.cfg = cfg; this.reset(); }

  reset() {
    this.side = null;
    this.phase = 'unknown'; // 'unknown' → 'rest'(쉬는 자세) ↔ 'work'(동작 중)
    this.rep = null;
    this.reps = [];
    this.ready = false;
    this.readyCount = 0;
    this.s = null;
    this.restExt = null;
    this.stats = { frames: 0, tracked: 0, front: 0 }; // front: 촬영 방향이 맞지 않은 프레임
  }

  update(lm, w, h, t) {
    this.stats.frames++;
    if (!lm) { this.readyCount = 0; return { tracked: false, phase: this.phase, event: null }; }
    const got = measure(lm, w, h, this.cfg, this.side);
    this.side = got.side;
    if (!got.m) { this.readyCount = 0; return { tracked: false, side: this.side, phase: this.phase, event: null }; }
    this.stats.tracked++;
    if (got.viewBad) this.stats.front++;
    if (!this.s) this.s = got.m;
    else for (const k of Object.keys(got.m)) this.s[k] += SMOOTH * (got.m[k] - this.s[k]);
    const event = this.step(this.s, t);
    const c = this.cfg, x = this.s[c.main];
    return { tracked: true, viewBad: got.viewBad, side: this.side, sides: got.sides, m: this.s, phase: this.phase,
      good: this.toward(x, c.reach) >= 0 && (!c.valid || holds(this.s, c.valid)), event };
  }

  // a 가 b 보다 힘쓰는 쪽으로 더 갔으면 양수
  toward(a, b) { return this.cfg.rest === 'high' ? b - a : a - b; }

  // 관절 좌표와 분리된 판정. m 은 측정값 묶음. 테스트는 여기에 값만 넣는다.
  step(m, t) {
    const c = this.cfg, x = m[c.main];
    const ok = !c.valid || holds(m, c.valid); // 이 종목 자세가 맞을 때만 진행으로 친다 (예: 프레스는 손이 어깨 위)
    let event = null;
    if (!this.ready && ++this.readyCount >= READY_FRAMES) { this.ready = true; event = { type: 'ready' }; }

    if (this.phase === 'unknown') {
      if (this.toward(c.back, x) >= 0) { this.phase = 'rest'; this.restExt = x; }
    } else if (this.phase === 'rest') {
      if (this.toward(this.restExt, x) > 0) this.restExt = x; // 쉬는 쪽으로 가장 멀리 간 값
      if (ok && this.toward(x, c.leave) > 0) {
        this.phase = 'work';
        this.rep = { start: t, ext: x, restExt: this.restExt, counted: false, rec: null, lo: {}, hi: {} };
      }
    }
    if (this.phase === 'work') {
      const r = this.rep;
      if (ok && this.toward(x, r.ext) > 0) r.ext = x;
      for (const k of c.watch ?? []) {
        r.lo[k] = Math.min(r.lo[k] ?? Infinity, m[k]);
        r.hi[k] = Math.max(r.hi[k] ?? -Infinity, m[k]);
      }
      if (!r.counted && c.countAt === 'work' && ok && this.toward(x, c.reach) >= 0) {
        r.counted = true;
        event = this.finish(r, t);
      }
      if (this.toward(c.back, x) >= 0) { // 쉬는 자세로 돌아옴
        if (!r.counted) {
          if (this.toward(r.ext, c.minWork) >= 0) event = this.finish(r, t);
        } else if (!r.rec.cue) {
          // 센 뒤에 생긴 문제는 뒤늦게 지적한다
          const cue = this.judge(r, true);
          if (cue) { r.rec.cue = cue; Object.assign(r.rec, this.record(r)); event = { type: 'cue', cue }; }
        }
        this.phase = 'rest'; this.restExt = x; this.rep = null;
      }
    }
    return event;
  }

  view(r) {
    const v = { ext: r.ext, rest: r.restExt };
    for (const k of this.cfg.watch ?? []) { v[k + 'Min'] = r.lo[k]; v[k + 'Max'] = r.hi[k]; v[k + 'Range'] = r.hi[k] - r.lo[k]; }
    return v;
  }
  // 지적은 한 번에 하나. 가동 범위가 먼저.
  // final: 쉬는 자세로 돌아온 뒤인가. 'late' 표시가 붙은 검사는 동작이 다 끝나야 알 수 있어 그때만 본다.
  judge(r, final = this.cfg.countAt === 'return') {
    const c = this.cfg;
    if (this.toward(c.reach, r.ext) > 0) return c.partial;
    const v = this.view(r);
    for (const [cue, key, op, limit, late] of c.checks ?? []) if ((final || !late) && holds(v, [key, op, limit])) return cue;
    return null;
  }
  record(r) {
    const v = this.view(r), out = {};
    for (const k of Object.keys(v)) out[k] = Math.round(v[k]);
    return out;
  }
  finish(r, t) {
    r.rec = { n: this.reps.length + 1, at: Math.round(t), ...this.record(r), sec: +((t - r.start) / 1000).toFixed(1), cue: this.judge(r) };
    this.reps.push(r.rec);
    return { type: 'rep', rep: r.rec };
  }
}

// ---- 종목 설정 ----
// main: 횟수를 세는 측정값.  rest: 쉬는 자세에서 그 값이 큰가('high') 작은가('low').
// back: 이 선을 쉬는 쪽으로 넘으면 쉬는 자세.  leave: 이 선을 넘으면 동작 시작.
// reach: 여기까지 가야 제대로 한 것.  minWork: 최소한 여기는 가야 한 번으로 센다.
// countAt: 'work' 면 reach 에 닿는 순간 세고, 'return' 이면 돌아왔을 때 센다.
// valid: 이 조건이 맞을 때만 동작으로 친다.  checks: [지적, 측정값, 부등호, 기준값, 'late'(돌아온 뒤에만 판단)]
// 기준값은 전부 출발점이다. 실제 영상을 보고 맞춰야 한다.
export const CYCLES = {
  ohp: {
    name: '오버헤드프레스', view: 'side', sides: 'one', joints: ['sh', 'el', 'wr', 'hip'], bones: ['arm', 'torso'],
    main: 'elbow', rest: 'low', back: 100, leave: 110, reach: 160, minWork: 135, countAt: 'work',
    valid: ['wristUp', '>', -0.15],
    partial: 'pressLock', watch: ['lean'],
    checks: [['pressLean', 'leanMax', '>', 20]],
    cues: { pressLock: '끝까지 밀어', pressLean: '허리 젖히지 마' },
    intro: '팔을 다 폈을 때 셉니다. 끝까지 미는지, 상체가 기우는지를 봅니다.',
    hud: [['팔꿈치', 'elbow', '°'], ['상체', 'lean', '°']],
    cols: [['다 폈을 때', 'ext', '°'], ['상체 기울기', 'leanMax', '°'], ['시간', 'sec', '초']],
    note: '다 폈을 때는 팔꿈치 각도이며 160도를 넘어야 끝까지 민 것으로 봅니다. 상체 기울기가 20도를 넘으면 지적합니다.',
  },
  row: {
    name: '바벨로우', view: 'side', sides: 'one', joints: ['sh', 'el', 'wr', 'hip'], bones: ['arm', 'torso'],
    main: 'elbow', rest: 'high', back: 150, leave: 140, reach: 100, minWork: 120, countAt: 'work',
    valid: ['lean', '>', 20],
    partial: 'rowPull', watch: ['lean'],
    checks: [['rowSwing', 'leanRange', '>', 15]],
    cues: { rowPull: '더 당겨', rowSwing: '상체 고정' },
    intro: '상체를 숙인 채 당겼을 때 셉니다. 충분히 당기는지, 상체가 들썩이는지를 봅니다.',
    hud: [['팔꿈치', 'elbow', '°'], ['상체', 'lean', '°']],
    cols: [['당겼을 때', 'ext', '°'], ['상체 흔들림', 'leanRange', '°'], ['시간', 'sec', '초']],
    note: '당겼을 때는 팔꿈치 각도이며 100도 아래로 접혀야 충분히 당긴 것으로 봅니다. 한 번 하는 동안 상체 각도가 15도 넘게 변하면 지적합니다.',
  },
  lunge: {
    name: '런지', view: 'side', sides: 'one', joints: ['sh', 'hip', 'knee', 'ankle'], bones: ['leg', 'torso'],
    main: 'kneeMin', rest: 'high', back: 155, leave: 140, reach: 100, minWork: 125, countAt: 'return',
    partial: 'lungeDepth', watch: ['lean'],
    checks: [['lungeLean', 'leanMax', '>', 35]],
    cues: { lungeDepth: '더 깊이', lungeLean: '가슴 들어' },
    intro: '내려갔다 일어서면 셉니다. 깊이와 상체 숙임을 봅니다. 좌우는 구분하지 않습니다.',
    hud: [['무릎', 'kneeMin', '°'], ['상체', 'lean', '°']],
    cols: [['무릎 최소', 'ext', '°'], ['상체 숙임', 'leanMax', '°'], ['시간', 'sec', '초']],
    note: '무릎 최소는 두 다리 중 더 굽힌 쪽의 각도이며 100도 아래로 내려가야 깊이 통과입니다. 상체가 35도 넘게 숙여지면 지적합니다.',
  },
  pullup: {
    name: '풀업', view: 'any', sides: 'both', joints: ['sh', 'el', 'wr'], bones: ['arm'],
    main: 'elbow', rest: 'high', back: 135, leave: 125, reach: 90, minWork: 110, countAt: 'work',
    valid: ['wristUp', '>', 0.2],
    partial: 'pullHigh', watch: ['chin'],
    checks: [['pullHang', 'rest', '<', 155], ['pullChin', 'chinMax', '<', 0, 'late']],
    cues: { pullHigh: '더 올라가', pullHang: '팔 다 펴고 시작', pullChin: '턱이 바 위로' },
    intro: '당겨 올라갔을 때 셉니다. 충분히 올라가는지, 팔을 다 펴고 시작하는지를 봅니다. 정면이나 뒤에서 찍어도 됩니다.',
    hud: [['팔꿈치', 'elbow', '°']],
    cols: [['당겼을 때', 'ext', '°'], ['매달렸을 때', 'rest', '°'], ['시간', 'sec', '초']],
    note: '팔꿈치 각도입니다. 90도 아래로 접혀야 충분히 올라간 것으로, 매달렸을 때 155도를 넘어야 팔을 다 편 것으로 봅니다.',
  },
  pushup: {
    name: '푸시업', view: 'side', sides: 'one', joints: ['sh', 'el', 'wr', 'hip'], bones: ['arm', 'torso'],
    main: 'elbow', rest: 'high', back: 150, leave: 140, reach: 95, minWork: 120, countAt: 'return',
    valid: ['lean', '>', 50],
    partial: 'pushDepth', watch: ['body'],
    checks: [['pushLine', 'bodyMin', '<', 155]],
    cues: { pushDepth: '더 내려가', pushLine: '몸 일자로' },
    intro: '내려갔다 올라오면 셉니다. 깊이와 몸이 일자인지를 봅니다. 폰은 바닥에 가깝게 둡니다.',
    hud: [['팔꿈치', 'elbow', '°'], ['몸 일직선', 'body', '°']],
    cols: [['내려갔을 때', 'ext', '°'], ['몸 일직선', 'bodyMin', '°'], ['시간', 'sec', '초']],
    note: '내려갔을 때는 팔꿈치 각도이며 95도 아래여야 깊이 통과입니다. 몸 일직선은 어깨-엉덩이-발 각도로, 155도 아래면 엉덩이가 처지거나 솟은 것으로 봅니다.',
  },
  curl: {
    name: '컬', view: 'side', sides: 'one', joints: ['sh', 'el', 'wr', 'hip'], bones: ['arm', 'torso'],
    main: 'elbow', rest: 'high', back: 150, leave: 140, reach: 65, minWork: 100, countAt: 'work',
    valid: ['lean', '<', 30],
    partial: 'curlTop', watch: ['lean', 'abd'],
    checks: [['curlSwing', 'leanRange', '>', 12], ['curlElbow', 'abdMax', '>', 40]],
    cues: { curlTop: '끝까지 올려', curlSwing: '반동 쓰지 마', curlElbow: '팔꿈치 고정' },
    intro: '끝까지 올렸을 때 셉니다. 반동을 쓰는지, 팔꿈치가 앞으로 나가는지를 봅니다. 바벨·덤벨 모두 됩니다.',
    hud: [['팔꿈치', 'elbow', '°'], ['상체', 'lean', '°']],
    cols: [['올렸을 때', 'ext', '°'], ['상체 흔들림', 'leanRange', '°'], ['팔꿈치 이동', 'abdMax', '°'], ['시간', 'sec', '초']],
    note: '올렸을 때는 팔꿈치 각도이며 65도 아래로 접혀야 끝까지 올린 것으로 봅니다. 상체가 12도 넘게 흔들리거나 윗팔이 몸통에서 40도 넘게 벌어지면 지적합니다.',
  },
  raise: {
    name: '사이드 레터럴 레이즈', view: 'front', sides: 'both', joints: ['sh', 'el', 'hip'], bones: ['upperArm', 'torso'],
    main: 'abd', rest: 'low', back: 25, leave: 35, reach: 70, minWork: 50, countAt: 'work',
    partial: 'raiseHigh',
    checks: [['raiseOver', 'ext', '>', 105, 'late']],
    cues: { raiseHigh: '더 올려', raiseOver: '어깨 높이까지만' },
    intro: '팔을 옆으로 올렸을 때 셉니다. 충분히 올리는지, 너무 높이 올리는지를 봅니다. 정면에서 찍습니다.',
    hud: [['팔 각도', 'abd', '°']],
    cols: [['올린 각도', 'ext', '°'], ['시간', 'sec', '초']],
    note: '올린 각도는 윗팔이 몸통에서 벌어진 각도입니다. 70도를 넘어야 충분히 올린 것이고 105도를 넘으면 너무 높은 것으로 봅니다.',
  },
  dips: {
    name: '딥스', view: 'any', sides: 'both', joints: ['sh', 'el', 'wr'], bones: ['arm'],
    main: 'elbow', rest: 'high', back: 150, leave: 140, reach: 95, minWork: 120, countAt: 'return',
    valid: ['wristUp', '<', 0],
    partial: 'dipDepth',
    cues: { dipDepth: '더 내려가' },
    intro: '내려갔다 올라오면 셉니다. 깊이를 봅니다.',
    hud: [['팔꿈치', 'elbow', '°']],
    cols: [['내려갔을 때', 'ext', '°'], ['시간', 'sec', '초']],
    note: '내려갔을 때는 팔꿈치 각도이며 95도 아래여야 깊이 통과입니다.',
  },
};
