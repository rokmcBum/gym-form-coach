// 재생 도구 테스트:  node test-replay.mjs
// 합성한 스쿼트를 앱과 같은 형식의 기록으로 만들어 재생해 본다.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { SquatAnalyzer, CFG } from './squat.js';
import { FORMAT, loadRecording, replay, params } from './replay.mjs';

const W = 720, H = 1280;
const KEEP = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
function pose(depth, leanDeg) {
  const ankle = { x: 360, y: 1100 }, shin = 250, thighLen = 260, torso = 300;
  const shinA = (depth * 30 * Math.PI) / 180;
  const knee = { x: ankle.x + shin * Math.sin(shinA), y: ankle.y - shin * Math.cos(shinA) };
  const thA = ((90 - depth * 100) * Math.PI) / 180;
  const hip = { x: knee.x - thighLen * Math.cos(thA), y: knee.y - thighLen * Math.sin(thA) };
  const lA = (leanDeg * Math.PI) / 180;
  const sh = { x: hip.x + torso * Math.sin(lA), y: hip.y - torso * Math.cos(lA) };
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const put = (i, p, v) => (lm[i] = { x: p.x / W, y: p.y / H, visibility: v });
  put(11, sh, 0.9); put(23, hip, 0.9); put(25, knee, 0.9); put(27, ankle, 0.9);
  put(12, { x: sh.x + 10, y: sh.y }, 0.4); put(24, hip, 0.4); put(26, knee, 0.4); put(28, ankle, 0.4);
  return lm;
}
// 앱이 하는 것과 똑같이: 판정하면서 프레임을 저장한다. depths: 회차별 깊이
function record(depths, label) {
  const a = new SquatAnalyzer();
  const frames = [];
  let t = 0;
  const feed = (lm) => {
    t += 33;
    a.update(lm, W, H, t);
    frames.push(lm ? [t, ...KEEP.flatMap((i) => [Math.round(lm[i].x * 10000), Math.round(lm[i].y * 10000), Math.round(lm[i].visibility * 100)])] : [t]);
  };
  for (let i = 0; i < 30; i++) feed(pose(0, 5));
  for (const d of depths) {
    for (let i = 0; i <= 30; i++) feed(pose((d * i) / 30, 5 + (35 * i) / 30));
    for (let i = 30; i >= 0; i--) feed(pose((d * i) / 30, 5 + (35 * i) / 30));
    for (let i = 0; i < 10; i++) feed(pose(0, 5));
    feed(null);
  }
  return { format: FORMAT, exercise: 'squat', tempo: { down: 0, up: 0 }, w: W, h: H, keep: KEEP, frames, app: { reps: a.reps }, label };
}

let fail = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) fail++; };
const dir = mkdtempSync(join(tmpdir(), 'gfc-'));
const save = (name, rec) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(rec)); return p; };

// 깊은 것 2회 + 살짝 얕은 것 1회. 앱은 얕은 것을 '더 깊이'로 지적한다.
const base = record([1, 1, 0.78]);
check('기록할 때 앱 판정: 3회, 마지막만 깊이 지적', base.app.reps.map((r) => r.cue ?? 'ok').join(',') === 'ok,ok,depth', JSON.stringify(base.app.reps.map((r) => [r.at, r.cue])));

{
  const r = replay(loadRecording(save('nolabel.json', base)));
  check('정답이 없으면 저장 당시 판정과 비교하고, 같은 코드면 전부 일치', !r.labeled && r.count === 3 && r.agree === 3 && r.differ === 0 && r.extra === 0 && r.missed === 0, JSON.stringify(r));
}
{
  // 사용자가 "3회째는 사실 충분히 깊었다"고 고친 기록
  const p = save('fixed.json', { ...base, label: { reps: 3, perRep: ['ok', 'ok', 'ok'], memo: '' } });
  const r = replay(loadRecording(p));
  check('정답과 판정이 다르면 불일치로 잡는다', r.labeled && r.agree === 2 && r.differ === 1 && r.diffs.length === 1, r.diffs.join(' / '));
  // 깊이 기준을 풀면 일치해야 한다
  const orig = CFG.depthThigh;
  params('squat').depthThigh.set(30);
  const r2 = replay(loadRecording(p));
  params('squat').depthThigh.set(orig);
  check('기준값을 바꾸면 결과가 따라 바뀐다', r2.agree === 3 && r2.differ === 0 && CFG.depthThigh === orig, JSON.stringify(r2));

  const out = execFileSync('node', ['replay.mjs', p, '--sweep', 'depthThigh=0:30:10'], { encoding: 'utf8' });
  const rows = out.trim().split('\n').slice(-4).map((l) => l.split('\t'));
  check('값을 바꿔 가며 돌리면 값마다 한 줄씩 나오고, 풀수록 불일치가 줄어든다', rows.length === 4 && rows[0][3] === '1' && rows[3][3] === '0', JSON.stringify(rows));
}
{
  // 사용자가 "실제로는 4회 했다(앱이 하나 놓침)"와 "2회째는 세면 안 됐다"고 표시한 기록
  const r = replay(loadRecording(save('miss.json', { ...base, label: { reps: 4, perRep: ['ok', 'none', 'depth'], memo: '' } })));
  check('실제 횟수와의 차이, 세면 안 되는 회차를 센 것을 잡는다', r.wantCount === 4 && r.countErr === 1 && r.extra === 1 && r.agree === 2, JSON.stringify(r));
  let code = 0;
  try { execFileSync('node', ['replay.mjs', join(dir, 'miss.json'), '--strict'], { stdio: 'pipe' }); } catch (e) { code = e.status; }
  check('--strict 는 횟수가 정답과 다르면 실패로 끝난다', code === 1);
}
{
  const p = params('curl');
  check('공용 종목의 기준값도 이름으로 바꿀 수 있다', p.reach.get() === 65 && p.curlSwing.get() === 12 && p.valid.get() === 30);
  let code = 0;
  try { execFileSync('node', ['replay.mjs', join(dir, 'nolabel.json'), '--set', 'nope=1'], { stdio: 'pipe' }); } catch (e) { code = e.status; }
  check('없는 기준값 이름은 오류로 알려 준다', code === 2);
}
process.exit(fail ? 1 : 0);
