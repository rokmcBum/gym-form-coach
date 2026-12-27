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

function run(reps, tempo) {
  const a = new SquatAnalyzer();
  if (tempo) a.tempo = tempo;
  const events = [];
  let t = 0;
  const feed = (lm) => { const r = a.update(lm, W, H, (t += 33)); if (r.event) events.push(r.event); };
  for (let i = 0; i < 30; i++) feed(pose(0, 5));
  for (const { depth, lean, vis, hold = 0, upFrames = 30 } of reps) {
    for (let i = 0; i <= 30; i++) feed(pose((depth * i) / 30, 5 + ((lean - 5) * i) / 30, vis));
    for (let i = 0; i < hold; i++) feed(pose(depth, lean, vis));
    for (let i = upFrames; i >= 0; i--) { const f = i / upFrames; feed(pose(depth * f, 5 + (lean - 5) * f, vis)); }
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
// ---- 템포 ----
const types = (events) => events.map((e) => e.type).join(',');
{
  const { events } = run([{ depth: 1, lean: 40 }]);
  check('템포를 끄면 go·early 가 나오지 않는다', !events.some((e) => e.type === 'go' || e.type === 'early') && events.some((e) => e.type === 'descend'), types(events));
}
{
  // 약 1초 만에 내려갔다 바로 올라옴, 설정은 3초
  const { events } = run([{ depth: 1, lean: 40 }], { down: 3, up: 0 });
  const rep = events.find((e) => e.type === 'rep')?.rep;
  check('설정 시간 전에 올라오면 early 가 나오고 go 는 나오지 않는다', types(events) === 'ready,descend,early,rep' && rep.cue === 'fastDown', types(events) + ' ' + JSON.stringify(rep));
}
{
  // 내려가서 3초 버팀, 설정은 3초
  const { events } = run([{ depth: 1, lean: 40, hold: 90 }], { down: 3, up: 0 });
  const rep = events.find((e) => e.type === 'rep')?.rep;
  check('바닥에서 버틴 시간은 내려간 시간·올라온 시간에 넣지 않는다', rep.downSec < 1.3 && rep.upSec < 1.3, `${rep.downSec} / ${rep.upSec}`);
  check('설정 시간까지 버티면 go 가 나오고 지적이 없다', types(events) === 'ready,descend,go,rep' && rep.cue === null, types(events) + ' ' + JSON.stringify(rep));
}
{
  // 올라오는 데 약 0.3초, 설정은 2초
  const { events } = run([{ depth: 1, lean: 40, upFrames: 8 }], { down: 0, up: 2 });
  const rep = events.find((e) => e.type === 'rep')?.rep;
  check('너무 빨리 올라오면 지적한다', rep?.cue === 'fastUp', JSON.stringify(rep));
}
{
  // 올라오는 데 약 2.5초, 설정은 2초
  const { events } = run([{ depth: 1, lean: 40, upFrames: 75 }], { down: 0, up: 2 });
  const rep = events.find((e) => e.type === 'rep')?.rep;
  check('설정보다 천천히 올라오면 지적이 없다', rep?.cue === null, JSON.stringify(rep));
}
{
  // 내려가는 중 하체가 가려져도 시간은 흐른다
  const a = new SquatAnalyzer(); a.tempo = { down: 1, up: 0 };
  let t = 0; const ev = [];
  const feed = (lm) => { const r = a.update(lm, W, H, (t += 33)); if (r.event) ev.push(r.event.type); };
  for (let i = 0; i < 30; i++) feed(pose(0, 5));
  for (let i = 0; i <= 10; i++) feed(pose(i / 20, 20));
  for (let i = 0; i < 40; i++) feed(null);
  check('관절이 가려져도 go 는 제때 나온다', ev.join(',') === 'ready,descend,go', ev.join(','));
}
process.exit(fail ? 1 : 0);
