// 합성한 측면 데드리프트로 판정 로직을 확인한다:  node test-deadlift.mjs
import { DeadliftAnalyzer } from './deadlift.js';

const W = 720, H = 1280;
const rad = (d) => (d * Math.PI) / 180;
// 화면 오른쪽을 보고 선 사람. kneeBend: 무릎 굽힘(0=폄, 1=시작 자세), lean: 상체 숙임(도, 음수면 뒤로 젖힘)
function pose(kneeBend, lean, { ankleVis = 0.9, vis = 0.9 } = {}) {
  const ankle = { x: 360, y: 1100 };
  const shin = 250, thigh = 260, torso = 300;
  const shinA = rad(kneeBend * 15);                       // 정강이 전방 기울기
  const knee = { x: ankle.x + shin * Math.sin(shinA), y: ankle.y - shin * Math.cos(shinA) };
  const thA = rad(90 - kneeBend * 55);                    // 허벅지 수평 위 각도 (90 → 35)
  const hip = { x: knee.x - thigh * Math.cos(thA), y: knee.y - thigh * Math.sin(thA) };
  const sh = { x: hip.x + torso * Math.sin(rad(lean)), y: hip.y - torso * Math.cos(rad(lean)) };
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const put = (i, p, v) => (lm[i] = { x: p.x / W, y: p.y / H, visibility: v });
  put(11, sh, vis); put(23, hip, vis); put(25, knee, vis); put(27, ankle, ankleVis);
  put(12, { x: sh.x + 10, y: sh.y }, 0.4); put(24, hip, 0.4); put(26, knee, 0.4); put(28, ankle, 0.3);
  return lm;
}

// path: [kneeBend, lean] 경유점을 n 프레임씩 직선으로 잇는다
function run(paths, opt) {
  const a = new DeadliftAnalyzer();
  const events = [];
  let t = 0;
  const feed = (kb, ln) => { const r = a.update(pose(kb, ln, opt), W, H, (t += 33)); if (r.event) events.push(note(r.event)); };
  for (let i = 0; i < 20; i++) feed(0, 3);
  for (const pts of paths) {
    let [k0, l0] = [0, 3];
    for (const [k1, l1, n = 25] of pts) {
      for (let i = 1; i <= n; i++) feed(k0 + ((k1 - k0) * i) / n, l0 + ((l1 - l0) * i) / n);
      [k0, l0] = [k1, l1];
    }
  }
  return { a, events };
}
// 지적은 이벤트가 나온 순간의 값으로 적어 둔다 (뒤늦은 지적이 같은 회차 기록을 고치기 때문)
const note = (e) => e.type + (e.rep?.cue ? ':' + e.rep.cue : '') + (e.cue ? ':' + e.cue : '');
const types = (ev) => ev.join(',');
const GOOD = [[1, 50], [1, 50, 8], [0, 3], [0, 3, 10]];             // 숙여서 잡고 → 같이 펴며 당김 → 락아웃
const HIPS_FIRST = [[1, 50], [0.35, 72, 12], [0, 3], [0, 3, 10]];   // 무릎만 먼저 펴져 상체가 더 숙여짐
const PARTIAL = [[1, 50], [0.05, 18], [1, 50]];                      // 다 안 펴고 다시 내려감
const LEAN_BACK = [[1, 50], [0, 3], [0, -16, 8], [0, 3, 8]];        // 락아웃에서 뒤로 젖힘

let fail = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) fail++; };

{
  const { a, events } = run([GOOD, GOOD, GOOD]);
  check('준비 완료 뒤 3회를 지적 없이 센다', types(events) === 'ready,rep,rep,rep', types(events));
}
{
  const { events } = run([HIPS_FIRST]);
  check('엉덩이가 먼저 들리면 지적한다', types(events) === 'ready,rep:hipsFirst', types(events));
}
{
  const { events } = run([PARTIAL, [[0, 3]]]);
  check('덜 펴고 내려가면 세되 지적하고, 다음 회는 정상으로 센다', types(events) === 'ready,rep:lockout,rep', types(events));
}
{
  const { a, events } = run([LEAN_BACK]);
  check('락아웃에서 뒤로 젖히면 뒤늦게 지적한다', types(events) === 'ready,rep,cue:leanBack' && a.reps[0].cue === 'leanBack', types(events));
}
{
  const { a, events } = run([GOOD, GOOD], { ankleVis: 0.05 });
  check('원판에 발목이 가려져도 센다', types(events) === 'ready,rep,rep' && a.stats.tracked === a.stats.frames, types(events));
}
{
  const { events } = run([[[0.3, 20], [0, 3]]]);
  check('살짝 숙였다 편 것은 세지 않는다', types(events) === 'ready', types(events));
}
{
  const { a, events } = run([GOOD], { vis: 0.2 });
  check('몸이 가려지면 세지 않는다', events.length === 0 && a.stats.tracked === 0);
}
{
  const a = new DeadliftAnalyzer();
  check('사람이 없어도 죽지 않는다', a.update(null, W, H, 0).tracked === false);
}
process.exit(fail ? 1 : 0);
