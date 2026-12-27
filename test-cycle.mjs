// 공용 판정기 테스트:  node test-cycle.mjs
// 1부: 측정값을 직접 넣어 종목별 판정을 본다.  2부: 관절 좌표에서 측정값이 제대로 나오는지 본다.
import { CycleAnalyzer, CYCLES, measure } from './cycle.js';

let fail = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) fail++; };

// 측정값 경유점들을 n 프레임씩 직선으로 이어 넣는다. 각 점은 {측정값…} 묶음.
function run(key, pts, n = 20) {
  const a = new CycleAnalyzer(CYCLES[key]);
  const ev = [];
  let t = 0, cur = pts[0];
  const feed = (m) => { const e = a.step(m, (t += 33)); if (e) ev.push(e.type + (e.type === 'rep' ? (e.rep.cue ? ':' + e.rep.cue : '') : e.cue ? ':' + e.cue : '')); };
  for (let i = 0; i < 20; i++) feed(cur);
  for (const p of pts.slice(1)) {
    for (let i = 1; i <= n; i++) { const m = {}; for (const k of Object.keys(p)) m[k] = cur[k] + ((p[k] - cur[k]) * i) / n; feed(m); }
    cur = p;
  }
  return { a, ev: ev.join(',') };
}
const expect = (name, key, pts, want) => { const { ev } = run(key, pts); check(`${CYCLES[key].name}: ${name}`, ev === want, ev); };

// 오버헤드프레스: 쉬는 자세 = 팔 접음(작은 각), 다 펴면 센다
const P = (elbow, lean = 5, wristUp = 0.3) => ({ elbow, lean, wristUp });
expect('2회를 센다', 'ohp', [P(70, 5, 0), P(172), P(70, 5, 0), P(172), P(70, 5, 0)], 'ready,rep,rep');
expect('덜 밀면 지적', 'ohp', [P(70, 5, 0), P(148), P(70, 5, 0)], 'ready,rep:pressLock');
expect('상체가 기울면 지적', 'ohp', [P(70, 5, 0), P(172, 26), P(70, 5, 0)], 'ready,rep:pressLean');
expect('팔을 내려뜨린 것은 세지 않는다', 'ohp', [P(70, 5, 0), P(172, 5, -0.9), P(70, 5, 0)], 'ready');

// 바벨로우
const R = (elbow, lean = 45) => ({ elbow, lean });
expect('2회를 센다', 'row', [R(165), R(85), R(165), R(85), R(165)], 'ready,rep,rep');
expect('덜 당기면 지적', 'row', [R(165), R(112), R(165)], 'ready,rep:rowPull');
expect('상체가 들썩이면 지적 (세는 순간 또는 내려온 뒤)', 'row', [R(165, 50), R(85, 30), R(165, 50)], 'ready,rep,cue:rowSwing');
expect('서서 팔을 접은 것은 세지 않는다', 'row', [R(165, 5), R(85, 5), R(165, 5)], 'ready');

// 런지: 돌아왔을 때 센다
const L = (kneeMin, lean = 10) => ({ kneeMin, lean });
expect('2회를 센다', 'lunge', [L(172), L(88), L(172), L(88), L(172)], 'ready,rep,rep');
expect('얕으면 지적', 'lunge', [L(172), L(112), L(172)], 'ready,rep:lungeDepth');
expect('상체가 숙여지면 지적', 'lunge', [L(172), L(88, 42), L(172)], 'ready,rep:lungeLean');
expect('살짝 굽힌 것은 세지 않는다', 'lunge', [L(172), L(135), L(172)], 'ready');

// 풀업
const U = (elbow, chin, wristUp = 0.8) => ({ elbow, chin, wristUp });
expect('2회를 센다', 'pullup', [U(170, -0.6), U(60, 0.15), U(170, -0.6), U(60, 0.15), U(170, -0.6)], 'ready,rep,rep');
expect('덜 올라가면 지적', 'pullup', [U(170, -0.6), U(102, -0.2), U(170, -0.6)], 'ready,rep:pullHigh');
expect('팔을 덜 펴고 시작하면 지적', 'pullup', [U(140, -0.4), U(60, 0.15), U(140, -0.4)], 'ready,rep:pullHang');
expect('턱이 바에 못 미치면 내려와서 지적', 'pullup', [U(170, -0.6), U(80, -0.1), U(170, -0.6)], 'ready,rep,cue:pullChin');

// 푸시업
const S = (elbow, body = 175, lean = 80) => ({ elbow, body, lean });
expect('2회를 센다', 'pushup', [S(170), S(80), S(170), S(80), S(170)], 'ready,rep,rep');
expect('얕으면 지적', 'pushup', [S(170), S(110), S(170)], 'ready,rep:pushDepth');
expect('엉덩이가 처지면 지적', 'pushup', [S(170), S(80, 145), S(170)], 'ready,rep:pushLine');

// 컬
const C = (elbow, lean = 4, abd = 10) => ({ elbow, lean, abd });
expect('2회를 센다', 'curl', [C(168), C(50), C(168), C(50), C(168)], 'ready,rep,rep');
expect('덜 올리면 지적', 'curl', [C(168), C(85), C(168)], 'ready,rep:curlTop');
expect('반동을 쓰면 지적 (세는 순간 또는 내려온 뒤)', 'curl', [C(168, 2), C(50, 18), C(168, 2)], 'ready,rep,cue:curlSwing');
expect('팔꿈치가 나가면 지적', 'curl', [C(168), C(50, 4, 48), C(168)], 'ready,rep:curlElbow');

// 사이드 레터럴 레이즈
const A = (abd) => ({ abd });
expect('2회를 센다', 'raise', [A(12), A(88), A(12), A(88), A(12)], 'ready,rep,rep');
expect('덜 올리면 지적', 'raise', [A(12), A(60), A(12)], 'ready,rep:raiseHigh');
expect('너무 높이 올리면 내려와서 지적', 'raise', [A(12), A(118), A(12)], 'ready,rep,cue:raiseOver');

// 딥스
const D = (elbow, wristUp = -0.9) => ({ elbow, wristUp });
expect('2회를 센다', 'dips', [D(170), D(85), D(170), D(85), D(170)], 'ready,rep,rep');
expect('얕으면 지적', 'dips', [D(170), D(108), D(170)], 'ready,rep:dipDepth');

// ---- 2부: 관절 좌표 → 측정값 ----
const W = 720, H = 1280;
// 화면 오른쪽을 보고 선 사람(측면). 팔은 어깨에서 forward 도 앞으로 든 윗팔 + elbow 도로 굽힌 아래팔.
function standing({ upper = 0, elbow = 180, vis = 0.9, frontal = false } = {}) {
  const rad = (d) => (d * Math.PI) / 180;
  const hip = { x: 360, y: 700 }, sh = { x: 360, y: 400 }, knee = { x: 360, y: 950 }, ankle = { x: 360, y: 1200 }, nose = { x: 380, y: 320 };
  const el = { x: sh.x + 150 * Math.sin(rad(upper)), y: sh.y + 150 * Math.cos(rad(upper)) };
  const fa = rad(upper + (180 - elbow)); // 아래팔 방향
  const wr = { x: el.x + 140 * Math.sin(fa), y: el.y + 140 * Math.cos(fa) };
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const put = (i, p, v) => (lm[i] = { x: p.x / W, y: p.y / H, visibility: v });
  const dx = frontal ? 180 : 8; // 정면이면 좌우 어깨가 멀리 떨어져 보인다
  put(0, nose, vis);
  put(11, sh, vis); put(13, el, vis); put(15, wr, vis); put(23, hip, vis); put(25, knee, vis); put(27, ankle, vis);
  put(12, { x: sh.x + dx, y: sh.y }, 0.4); put(14, el, 0.4); put(16, wr, 0.4); put(24, { x: hip.x + dx, y: hip.y }, 0.4); put(26, knee, 0.4); put(28, ankle, 0.4);
  return lm;
}
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
{
  const { m, side, viewBad } = measure(standing({ upper: 0, elbow: 90 }), W, H, CYCLES.curl, null);
  check('측정: 팔꿈치 90도, 선 자세 상체 0도, 카메라 쪽 팔을 고른다', near(m.elbow, 90) && near(m.lean, 0) && side === 'L' && !viewBad, JSON.stringify({ elbow: m.elbow, lean: m.lean, side }));
}
{
  const { m } = measure(standing({ upper: 180, elbow: 180 }), W, H, CYCLES.ohp, null);
  check('측정: 팔을 머리 위로 뻗으면 손목이 어깨 위, 윗팔 180도', m.wristUp > 0.8 && near(m.abd, 180) && near(m.elbow, 180), JSON.stringify({ wristUp: m.wristUp, abd: m.abd }));
}
{
  const { m } = measure(standing({ upper: 0, elbow: 180 }), W, H, CYCLES.ohp, null);
  check('측정: 팔을 내리면 손목이 어깨 아래', m.wristUp < -0.8 && near(m.abd, 0) && near(m.body, 180), JSON.stringify({ wristUp: m.wristUp }));
}
{
  const a = measure(standing({ frontal: true }), W, H, CYCLES.curl, null);
  const b = measure(standing({ frontal: false }), W, H, CYCLES.raise, null);
  check('측정: 측면 종목을 정면에서, 정면 종목을 측면에서 찍으면 경고', a.viewBad === true && b.viewBad === true);
}
{
  const { m } = measure(standing({ vis: 0.2 }), W, H, CYCLES.curl, null);
  check('측정: 관절이 안 보이면 값을 내지 않는다', m === null);
}
{
  const a = new CycleAnalyzer(CYCLES.curl);
  let n = 0;
  for (let rep = 0; rep < 2; rep++) for (const seq of [[170, 50], [50, 170]]) for (let i = 0; i <= 20; i++) {
    const r = a.update(standing({ elbow: seq[0] + ((seq[1] - seq[0]) * i) / 20 }), W, H, (n += 33));
    if (r.event?.type === 'rep') check(`좌표부터 끝까지: 컬 ${r.event.rep.n}회째를 센다`, r.event.rep.cue === null, JSON.stringify(r.event.rep));
  }
  check('좌표부터 끝까지: 컬 2회', a.reps.length === 2 && a.update(null, W, H, 0).tracked === false);
}
process.exit(fail ? 1 : 0);
