// 합성한 측면 스쿼트로 판정 로직을 확인한다:  node test.mjs
import { SquatAnalyzer } from './squat.js';

const W = 720, H = 1280;
// 측면에서 본 사람. depth 0(선 자세)~1(풀스쿼트), lean 은 상체 숙임(도).
function pose(depth, leanDeg, vis = 0.9) {
  const ankle = { x: 360, y: 1100 };
  const shin = 250, thighLen = 260, torso = 300;
  const shinA = (depth * 30 * Math.PI) / 180;            // 정강이 전방 기울기
  const knee = { x: ankle.x + shin * Math.sin(shinA), y: ankle.y - shin * Math.cos(shinA) };
  const thA = ((90 - depth * 100) * Math.PI) / 180;      // 허벅지 수평 위 각도 (90 → -10)
  const hip = { x: knee.x - thighLen * Math.cos(thA), y: knee.y - thighLen * Math.sin(thA) };
  const lA = (leanDeg * Math.PI) / 180;
  const sh = { x: hip.x + torso * Math.sin(lA), y: hip.y - torso * Math.cos(lA) };
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const put = (i, p, v) => (lm[i] = { x: p.x / W, y: p.y / H, visibility: v });
  // 왼쪽이 카메라 쪽, 오른쪽은 살짝 어긋나고 덜 보인다
  put(11, sh, vis); put(23, hip, vis); put(25, knee, vis); put(27, ankle, vis);
  put(12, { x: sh.x + 10, y: sh.y }, 0.4); put(24, hip, 0.4); put(26, knee, 0.4); put(28, ankle, 0.4);
  return lm;
}

function run(reps) {
  const a = new SquatAnalyzer();
  const events = [];
  let t = 0;
  const feed = (lm) => { const r = a.update(lm, W, H, (t += 33)); if (r.event) events.push(r.event); };
  for (let i = 0; i < 30; i++) feed(pose(0, 5));
  for (const { depth, lean, vis } of reps) {
    for (let i = 0; i <= 30; i++) feed(pose((depth * i) / 30, 5 + ((lean - 5) * i) / 30, vis));
    for (let i = 30; i >= 0; i--) feed(pose((depth * i) / 30, 5 + ((lean - 5) * i) / 30, vis));
    for (let i = 0; i < 10; i++) feed(pose(0, 5));
  }
  return { a, events };
}

let fail = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) fail++; };

{
  const { events } = run([{ depth: 1, lean: 40 }, { depth: 1, lean: 40 }, { depth: 1, lean: 40 }]);
  const reps = events.filter((e) => e.type === 'rep').map((e) => e.rep);
  check('준비 완료가 먼저 한 번 나온다', events[0]?.type === 'ready' && events.filter((e) => e.type === 'ready').length === 1);
  check('풀스쿼트 3회를 3회로 센다', reps.length === 3, JSON.stringify(reps));
  check('깊이 충분하면 지적 없음', reps.every((r) => r.cue === null));
}
{
  const { events } = run([{ depth: 0.7, lean: 40 }]);
  const reps = events.filter((e) => e.type === 'rep').map((e) => e.rep);
  check('얕은 스쿼트는 세되 깊이를 지적한다', reps.length === 1 && reps[0].cue === 'depth', JSON.stringify(reps));
}
{
  const { events } = run([{ depth: 1, lean: 70 }]);
  const reps = events.filter((e) => e.type === 'rep').map((e) => e.rep);
  check('상체가 많이 숙여지면 지적한다', reps.length === 1 && reps[0].cue === 'lean', JSON.stringify(reps));
}
{
  const { events } = run([{ depth: 0.3, lean: 10 }]);
  check('살짝 굽혔다 편 것은 세지 않는다', events.filter((e) => e.type === 'rep').length === 0);
}
{
  const { a, events } = run([{ depth: 1, lean: 40, vis: 0.2 }]);
  check('하체가 가려지면 세지 않고 추적 실패로 기록한다', events.filter((e) => e.type === 'rep').length === 0 && a.stats.tracked < a.stats.frames,
    `${a.stats.tracked}/${a.stats.frames}`);
}
{
  const a = new SquatAnalyzer();
  const r = a.update(null, W, H, 0);
  check('사람이 없어도 죽지 않는다', r.tracked === false);
}
process.exit(fail ? 1 : 0);
