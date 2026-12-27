// 스쿼트 판정 로직. 화면·카메라와 분리해 두어 Node 에서 그대로 테스트할 수 있다.
// 입력: MediaPipe Pose 랜드마크 33개(정규화 좌표 0~1, visibility 포함)와 영상 크기.

export const LM = { LS: 11, RS: 12, LH: 23, RH: 24, LK: 25, RK: 26, LA: 27, RA: 28 };

const SIDES = {
  L: { sh: LM.LS, hip: LM.LH, knee: LM.LK, ankle: LM.LA },
  R: { sh: LM.RS, hip: LM.RH, knee: LM.RK, ankle: LM.RA },
};

// 판정 기준. 헬스장 테스트 결과를 보고 조정할 값들.
export const CFG = {
  minVisibility: 0.5,   // 엉덩이·무릎·발목이 이 값 이상 보여야 추적 성공으로 친다
  downStart: 140,       // 무릎 각도가 이 아래로 내려가면 하강 시작
  upEnd: 155,           // 이 위로 올라오면 한 번 끝
  minRepKnee: 115,      // 무릎이 이만큼도 안 굽혀졌으면 스쿼트로 치지 않는다 (걸어 나오기 등)
  depthThigh: 8,        // 허벅지가 수평에서 이 각도 이내까지 내려와야 깊이 통과
  maxLean: 60,          // 상체가 수직에서 이보다 더 숙여지면 지적
  frontRatio: 0.45,     // 어깨 폭 / 몸통 길이가 이보다 크면 정면 촬영으로 본다
  readyFrames: 15,      // 선 자세로 이만큼 연속 추적되면 준비 완료
  smooth: 0.5,          // 각도 지수평활 계수 (1 이면 평활 없음)
};

const deg = (r) => (r * 180) / Math.PI;

// b 를 꼭짓점으로 하는 각도
export function angleAt(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const dot = v1x * v2x + v1y * v2y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!n) return 180;
  return deg(Math.acos(Math.max(-1, Math.min(1, dot / n))));
}

export class SquatAnalyzer {
  constructor() { this.reset(); }

  reset() {
    this.side = null;
    this.phase = 'up';
    this.rep = null;
    this.reps = [];
    this.ready = false;
    this.readyCount = 0;
    this.s = null; // 평활된 각도
    this.stats = { frames: 0, tracked: 0, front: 0 };
  }

  // lm: 랜드마크 배열 또는 null(사람 없음). w,h: 영상 픽셀 크기. t: ms.
  // 반환: { tracked, front, side, knee, thigh, lean, phase, event }
  //   event: null | {type:'ready'} | {type:'rep', rep}
  update(lm, w, h, t) {
    this.stats.frames++;
    if (!lm) return { tracked: false, phase: this.phase, event: null };

    const vis = (k) => {
      const s = SIDES[k];
      return (lm[s.sh].visibility + lm[s.hip].visibility + lm[s.knee].visibility + lm[s.ankle].visibility) / 4;
    };
    const vL = vis('L'), vR = vis('R');
    // 카메라 쪽 다리를 쓴다. 좌우가 자주 바뀌지 않게 차이가 뚜렷할 때만 바꾼다.
    if (!this.side) this.side = vL >= vR ? 'L' : 'R';
    else if (this.side === 'L' && vR > vL + 0.1) this.side = 'R';
    else if (this.side === 'R' && vL > vR + 0.1) this.side = 'L';

    const S = SIDES[this.side];
    const px = (i) => ({ x: lm[i].x * w, y: lm[i].y * h });
    const lowerVis = Math.min(lm[S.hip].visibility, lm[S.knee].visibility, lm[S.ankle].visibility);
    if (lowerVis < CFG.minVisibility) {
      this.readyCount = 0;
      return { tracked: false, side: this.side, phase: this.phase, event: null };
    }
    this.stats.tracked++;

    const sh = px(S.sh), hip = px(S.hip), knee = px(S.knee), ankle = px(S.ankle);
    const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y) || 1;
    const shoulderW = Math.abs(lm[LM.LS].x - lm[LM.RS].x) * w;
    const front = shoulderW / torso > CFG.frontRatio;
    if (front) this.stats.front++;

    const raw = {
      knee: angleAt(hip, knee, ankle),
      // 허벅지가 수평보다 얼마나 위에 있나. 0 이면 수평, 음수면 엉덩이가 무릎보다 아래.
      thigh: deg(Math.atan2(knee.y - hip.y, Math.abs(knee.x - hip.x))),
      // 상체가 수직에서 얼마나 숙여졌나
      lean: deg(Math.atan2(Math.abs(sh.x - hip.x), hip.y - sh.y)),
    };
    const a = CFG.smooth;
    this.s = this.s
      ? { knee: this.s.knee + a * (raw.knee - this.s.knee), thigh: this.s.thigh + a * (raw.thigh - this.s.thigh), lean: this.s.lean + a * (raw.lean - this.s.lean) }
      : raw;
    const { knee: k, thigh, lean } = this.s;

    let event = null;
    if (this.phase === 'up') {
      if (!this.ready) {
        this.readyCount = k > CFG.upEnd ? this.readyCount + 1 : 0;
        if (this.readyCount >= CFG.readyFrames) { this.ready = true; event = { type: 'ready' }; }
      }
      if (k < CFG.downStart) {
        this.phase = 'down';
        this.rep = { start: t, minKnee: k, minThigh: thigh, maxLean: lean };
      }
    } else {
      const r = this.rep;
      r.minKnee = Math.min(r.minKnee, k);
      r.minThigh = Math.min(r.minThigh, thigh);
      r.maxLean = Math.max(r.maxLean, lean);
      if (k > CFG.upEnd) {
        this.phase = 'up';
        this.rep = null;
        if (r.minKnee < CFG.minRepKnee) {
          // 지적은 한 번에 하나만. 깊이가 먼저.
          let cue = null;
          if (r.minThigh > CFG.depthThigh) cue = 'depth';
          else if (r.maxLean > CFG.maxLean) cue = 'lean';
          const rep = {
            n: this.reps.length + 1,
            minKnee: Math.round(r.minKnee),
            minThigh: Math.round(r.minThigh),
            maxLean: Math.round(r.maxLean),
            sec: +((t - r.start) / 1000).toFixed(1),
            cue,
          };
          this.reps.push(rep);
          this.ready = true;
          event = { type: 'rep', rep };
        }
      }
    }
    return { tracked: true, front, side: this.side, knee: k, thigh, lean, phase: this.phase, event };
  }
}
