// 앱에서 저장한 좌표 기록을 판정기에 다시 흘려보내 정답과 비교한다.
//
//   node replay.mjs recordings/*.json                      전체 재생, 파일별 결과와 합계
//   node replay.mjs recordings/*.json --ex squat           한 종목만
//   node replay.mjs recordings/*.json --set depthThigh=12  기준값을 바꿔서 재생
//   node replay.mjs recordings/*.json --sweep depthThigh=0:20:2   값을 바꿔 가며 어느 값이 제일 잘 맞는지
//   node replay.mjs recordings/*.json --strict             정답과 횟수가 다른 파일이 있으면 실패로 끝낸다 (고친 뒤 확인용)
//   node replay.mjs --params squat                         그 종목에서 바꿀 수 있는 기준값 목록
//
// 기준값 이름: 스쿼트·데드리프트는 설정 이름 그대로(depthThigh, lockHip …),
// 나머지 종목은 back·leave·reach·minWork, 자세 조건은 valid, 지적별 기준은 지적 이름(pressLean …).

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SquatAnalyzer, CFG } from './squat.js';
import { DeadliftAnalyzer, DL_CFG } from './deadlift.js';
import { CycleAnalyzer, CYCLES } from './cycle.js';

export const FORMAT = 'gfc-rec-1';
const MATCH_MS = 1000; // 재생에서 센 시각과 정답 회차의 시각이 이 안이면 같은 회차로 본다

function makeAnalyzer(rec) {
  if (rec.exercise === 'squat') { const a = new SquatAnalyzer(); a.tempo = rec.tempo ?? { down: 0, up: 0 }; return a; }
  if (rec.exercise === 'deadlift') return new DeadliftAnalyzer();
  if (CYCLES[rec.exercise]) return new CycleAnalyzer(CYCLES[rec.exercise]);
  throw new Error(`모르는 종목: ${rec.exercise}`);
}

// 바꿀 수 있는 기준값. 이름 → { get, set }
export function params(exercise) {
  const out = {};
  const plain = (obj, k) => (out[k] = { get: () => obj[k], set: (v) => (obj[k] = v) });
  if (exercise === 'squat') for (const k of Object.keys(CFG)) plain(CFG, k);
  else if (exercise === 'deadlift') for (const k of Object.keys(DL_CFG)) plain(DL_CFG, k);
  else if (CYCLES[exercise]) {
    const c = CYCLES[exercise];
    for (const k of ['back', 'leave', 'reach', 'minWork']) plain(c, k);
    if (c.valid) out.valid = { get: () => c.valid[2], set: (v) => (c.valid[2] = v) };
    for (const chk of c.checks ?? []) out[chk[0]] = { get: () => chk[3], set: (v) => (chk[3] = v) };
  }
  return out;
}

export function loadRecording(path) {
  const rec = JSON.parse(readFileSync(path, 'utf8'));
  if (rec.format !== FORMAT) throw new Error(`${basename(path)}: 좌표 기록 파일이 아닙니다`);
  rec.file = basename(path);
  return rec;
}

// 저장된 한 프레임 → 랜드마크 33개 (저장하지 않은 점은 안 보이는 것으로 둔다)
function unpack(frame, keep) {
  if (frame.length === 1) return null;
  const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  keep.forEach((idx, i) => { lm[idx] = { x: frame[1 + i * 3] / 10000, y: frame[2 + i * 3] / 10000, visibility: frame[3 + i * 3] / 100 }; });
  return lm;
}

// 기록 하나를 재생해 정답과 비교한다
export function replay(rec) {
  const a = makeAnalyzer(rec);
  for (const f of rec.frames) a.update(unpack(f, rec.keep), rec.w, rec.h, f[0]);
  const got = a.reps;
  const label = rec.label ?? null;
  // 정답 회차: 앱이 센 회차 중 '세면 안 됨'이 아닌 것. 정답 지적은 사용자가 고른 값.
  const truth = label
    ? rec.app.reps.map((r, i) => ({ at: r.at, cue: label.perRep[i] === 'ok' ? null : label.perRep[i] })).filter((r) => r.cue !== 'none')
    : rec.app.reps.map((r) => ({ at: r.at, cue: r.cue }));
  const used = new Set();
  let agree = 0, differ = 0, extra = 0;
  const diffs = [];
  for (const g of got) {
    let best = -1, bd = MATCH_MS + 1;
    truth.forEach((tr, i) => { const d = Math.abs(tr.at - g.at); if (!used.has(i) && d < bd) { bd = d; best = i; } });
    if (best < 0) { extra++; diffs.push(`${g.n}회째(${(g.at / 1000).toFixed(1)}초): 정답에 없는 회차를 셈`); continue; }
    used.add(best);
    if ((truth[best].cue ?? null) === (g.cue ?? null)) agree++;
    else { differ++; diffs.push(`${g.n}회째(${(g.at / 1000).toFixed(1)}초): 판정 ${g.cue ?? '좋아요'}, 정답 ${truth[best].cue ?? '좋아요'}`); }
  }
  const missed = truth.length - used.size;
  truth.forEach((tr, i) => { if (!used.has(i)) diffs.push(`${(tr.at / 1000).toFixed(1)}초의 회차를 놓침`); });
  const wantCount = label ? label.reps : rec.app.reps.length;
  return {
    file: rec.file, exercise: rec.exercise, labeled: !!label,
    count: got.length, wantCount, countErr: Math.abs(got.length - wantCount),
    agree, differ, extra, missed, diffs,
    track: a.stats.frames ? Math.round((a.stats.tracked / a.stats.frames) * 100) : 0,
  };
}

export function total(results) {
  const t = { files: results.length, countErr: 0, agree: 0, differ: 0, extra: 0, missed: 0 };
  for (const r of results) { t.countErr += r.countErr; t.agree += r.agree; t.differ += r.differ; t.extra += r.extra; t.missed += r.missed; }
  t.cueAcc = t.agree + t.differ ? Math.round((t.agree / (t.agree + t.differ)) * 100) : null;
  return t;
}

function applySet(recs, name, value) {
  let hit = 0;
  for (const ex of new Set(recs.map((r) => r.exercise))) { const p = params(ex)[name]; if (p) { p.set(value); hit++; } }
  if (!hit) throw new Error(`'${name}' 이라는 기준값이 이 종목들에 없습니다. node replay.mjs --params <종목> 으로 확인하세요.`);
}

function main(argv) {
  const files = [], sets = [];
  let sweep = null, only = null, strict = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--set') sets.push(argv[++i]);
    else if (a === '--sweep') sweep = argv[++i];
    else if (a === '--ex') only = argv[++i];
    else if (a === '--strict') strict = true;
    else if (a === '--params') {
      const ex = argv[++i], p = params(ex);
      if (!Object.keys(p).length) { console.error(`모르는 종목: ${ex}. 가능한 종목: squat, deadlift, ${Object.keys(CYCLES).join(', ')}`); process.exit(2); }
      for (const [k, v] of Object.entries(p)) console.log(`${k} = ${v.get()}`);
      return;
    } else files.push(a);
  }
  if (!files.length) { console.error('기록 파일을 주세요. 예: node replay.mjs recordings/*.json'); process.exit(2); }
  let recs = files.map(loadRecording);
  if (only) recs = recs.filter((r) => r.exercise === only);
  if (!recs.length) { console.error('조건에 맞는 기록이 없습니다.'); process.exit(2); }
  for (const s of sets) { const [k, v] = s.split('='); applySet(recs, k, +v); console.log(`기준값 변경: ${k} = ${+v}`); }

  if (sweep) {
    const [name, range] = sweep.split('=');
    const [from, to, step = 1] = range.split(':').map(Number);
    const orig = params(recs[0].exercise)[name]?.get();
    console.log(`${name} 을 ${from}~${to} 로 바꿔 가며 ${recs.length}개 기록 재생 (현재 값 ${orig})\n`);
    console.log('값\t횟수오차\t지적일치\t지적불일치\t헛셈\t놓침');
    for (let v = from; v <= to + 1e-9; v += step) {
      applySet(recs, name, v);
      const t = total(recs.map(replay));
      console.log(`${+v.toFixed(3)}\t${t.countErr}\t${t.agree}\t${t.differ}\t${t.extra}\t${t.missed}`);
    }
    return;
  }

  const results = recs.map(replay);
  for (const r of results) {
    const mark = r.countErr === 0 && r.differ === 0 && r.extra === 0 && r.missed === 0 ? '일치' : '차이';
    console.log(`[${mark}] ${r.file} (${r.exercise}${r.labeled ? '' : ', 정답 미입력: 저장 당시 앱 판정과 비교'}) 횟수 ${r.count}/${r.wantCount} · 지적 일치 ${r.agree} 불일치 ${r.differ} · 헛셈 ${r.extra} 놓침 ${r.missed} · 추적 ${r.track}%`);
    for (const d of r.diffs) console.log(`    ${d}`);
  }
  const t = total(results);
  console.log(`\n합계: 기록 ${t.files}개 · 횟수 오차 ${t.countErr} · 지적 일치율 ${t.cueAcc === null ? '–' : t.cueAcc + '%'} (${t.agree}/${t.agree + t.differ}) · 헛셈 ${t.extra} · 놓침 ${t.missed}`);
  if (strict && t.countErr > 0) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
}
