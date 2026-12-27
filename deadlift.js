// 데드리프트 판정 로직. squat.js 와 같은 방식으로 쓴다 (update 한 번에 한 프레임).
// 측면에서 어깨-엉덩이-무릎 각도(엉덩이 각도)로 바닥과 락아웃을 가른다.
// 바닥에서는 원판이 정강이와 발목을 가리므로 발목은 쓰지 않는다.
// 허리가 말리는지는 관절 좌표로 알 수 없어서 보지 않는다.

// squat.js 와 같은 내용이지만, 브라우저가 파일을 따로 저장해 두므로 서로 기대지 않게 여기에도 둔다
const LM = { LS: 11, RS: 12, LH: 23, RH: 24, LK: 25, RK: 26 };
function angleAt(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!n) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / n))) * 180) / Math.PI;
}

const SIDES = {
  L: { sh: LM.LS, hip: LM.LH, knee: LM.LK },
  R: { sh: LM.RS, hip: LM.RH, knee: LM.RK },
};

// 판정 기준. 헬스장 테스트 결과를 보고 조정할 값들.
export const DL_CFG = {
  minVisibility: 0.5,  // 어깨·엉덩이·무릎이 이 값 이상 보여야 추적 성공
  bottomHip: 115,      // 엉덩이 각도가 이 아래면 바를 잡으러 숙인 것으로 본다
  lockHip: 165,        // 이 위로 펴지면 락아웃, 한 번으로 센다
  partialPeak: 150,    // 여기까지는 올라왔는데 락아웃 없이 다시 내려가면 덜 편 것으로 센다
  partialDrop: 20,     // 최고점에서 이만큼 다시 접히면 내려가는 것으로 본다
  hipsFirstLean: 12,   // 당기는 동안 상체가 시작 자세보다 이만큼 더 숙여지면 엉덩이가 먼저 들린 것
  leanBack: 10,        // 락아웃에서 상체가 수직보다 이만큼 뒤로 넘어가면 지적
  frontRatio: 0.45,
  readyFrames: 15,
  smooth: 0.5,
};

const deg = (r) => (r * 180) / Math.PI;

export class DeadliftAnalyzer {
  constructor() { this.reset(); }

  reset() {
    this.side = null;
    this.phase = 'top';   // 'top': 서 있음(또는 아직 모름), 'bottom': 숙였고 락아웃을 기다리는 중
    this.rep = null;
    this.reps = [];
    this.ready = false;
    this.readyCount = 0;
    this.s = null;
    this.dir = 0;         // 몸이 향한 방향 (+1 이면 화면 오른쪽)
    this.backWarned = true;
    this.stats = { frames: 0, tracked: 0, front: 0 };
  }

  // 반환: { tracked, front, side, hip, lean, phase, good, event }
  //   event: null | {type:'ready'} | {type:'rep', rep} | {type:'cue', cue}
  //     cue 이벤트는 이미 센 회차에 뒤늦게 붙는 지적 (락아웃에서 뒤로 젖힘)
  update(lm, w, h, t) {
    this.stats.frames++;
    if (!lm) { this.readyCount = 0; return { tracked: false, phase: this.phase, event: null }; }

    const vis = (k) => { const s = SIDES[k]; return (lm[s.sh].visibility + lm[s.hip].visibility + lm[s.knee].visibility) / 3; };
    const vL = vis('L'), vR = vis('R');
    if (!this.side) this.side = vL >= vR ? 'L' : 'R';
    else if (this.side === 'L' && vR > vL + 0.1) this.side = 'R';
    else if (this.side === 'R' && vL > vR + 0.1) this.side = 'L';

    const S = SIDES[this.side];
    if (Math.min(lm[S.sh].visibility, lm[S.hip].visibility, lm[S.knee].visibility) < DL_CFG.minVisibility) {
      this.readyCount = 0;
      return { tracked: false, side: this.side, phase: this.phase, event: null };
    }
    this.stats.tracked++;

    const px = (i) => ({ x: lm[i].x * w, y: lm[i].y * h });
    const sh = px(S.sh), hip = px(S.hip), knee = px(S.knee);
    const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y) || 1;
    const front = (Math.abs(lm[LM.LS].x - lm[LM.RS].x) * w) / torso > DL_CFG.frontRatio;
    if (front) this.stats.front++;

    const raw = {
      hip: angleAt(sh, hip, knee),
      lean: deg(Math.atan2(Math.abs(sh.x - hip.x), hip.y - sh.y)), // 상체가 수직에서 얼마나 숙여졌나
      hipY: hip.y / h,
    };
    const a = DL_CFG.smooth;
    this.s = this.s
      ? { hip: this.s.hip + a * (raw.hip - this.s.hip), lean: this.s.lean + a * (raw.lean - this.s.lean), hipY: this.s.hipY + a * (raw.hipY - this.s.hipY) }
      : raw;
    const { hip: hipA, lean, hipY } = this.s;
    // 숙였을 때 무릎은 엉덩이보다 앞에 있다. 그걸로 몸이 향한 방향을 안다.
    if (hipA < DL_CFG.bottomHip && Math.abs(knee.x - hip.x) > torso * 0.15) this.dir = Math.sign(knee.x - hip.x);
    // 앞으로 숙이면 +, 뒤로 젖히면 -
    const signedLean = this.dir ? deg(Math.atan2((sh.x - hip.x) * this.dir, hip.y - sh.y)) : lean;

    let event = null;
    if (!this.ready) {
      if (++this.readyCount >= DL_CFG.readyFrames) { this.ready = true; event = { type: 'ready' }; }
    }

    const fresh = () => ({ start: t, minHip: hipA, peak: hipA, lowY: hipY, leanAtLow: lean, maxLeanAfter: lean, pullT: t });
    const done = (r, cue) => {
      const rep = {
        n: this.reps.length + 1,
        at: Math.round(t),
        minHip: Math.round(r.minHip),
        peak: Math.round(r.peak),
        leanRise: Math.round(r.maxLeanAfter - r.leanAtLow),
        pullSec: +((t - r.pullT) / 1000).toFixed(1),
        cue,
      };
      this.reps.push(rep);
      return { type: 'rep', rep };
    };

    if (this.phase === 'top') {
      // 락아웃 뒤 서 있는 동안 뒤로 젖히는지 본다 (회차당 한 번만)
      if (!this.backWarned && hipA > DL_CFG.lockHip - 10 && signedLean < -DL_CFG.leanBack) {
        this.backWarned = true;
        const last = this.reps[this.reps.length - 1];
        if (last && !last.cue) { last.cue = 'leanBack'; event = { type: 'cue', cue: 'leanBack' }; }
      }
      if (hipA < DL_CFG.bottomHip) { this.phase = 'bottom'; this.rep = fresh(); }
    } else {
      const r = this.rep;
      r.minHip = Math.min(r.minHip, hipA);
      if (hipY > r.lowY) {
        // 엉덩이가 아직 내려가는 중: 여기가 새 시작 자세
        r.lowY = hipY; r.leanAtLow = lean; r.maxLeanAfter = lean; r.pullT = t; r.peak = hipA;
      } else {
        r.maxLeanAfter = Math.max(r.maxLeanAfter, lean);
        r.peak = Math.max(r.peak, hipA);
      }
      if (hipA > DL_CFG.lockHip) {
        event = done(r, r.maxLeanAfter - r.leanAtLow > DL_CFG.hipsFirstLean ? 'hipsFirst' : null);
        this.phase = 'top'; this.rep = null; this.backWarned = false; this.ready = true;
      } else if (r.peak >= DL_CFG.partialPeak && hipA < r.peak - DL_CFG.partialDrop) {
        // 다 펴지 않고 다시 내려갔다
        event = done(r, 'lockout');
        this.rep = fresh(); this.ready = true;
      }
    }
    return { tracked: true, front, side: this.side, hip: hipA, lean: signedLean, phase: this.phase, good: hipA > DL_CFG.lockHip, event };
  }
}
