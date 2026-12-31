import * as C from './core.js';
import * as S from './store.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nowTime = () => new Date().toTimeString().slice(0, 5);
const uid = p => `${p}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const md = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일(${'일월화수목금토'[C.weekday(d)]})`;
const when = n => n > 0 ? `${n}일 남음` : n === 0 ? '오늘' : `${-n}일 지남`;
const clockText = h => h < 12 ? `오전 ${h}시` : h === 12 ? '낮 12시' : `오후 ${h - 12}시`;
const hourText = h => h === 0 ? '밤 12시(자정)' : `${h < 6 ? '새벽' : '오전'} ${h}시`;
const TYPES = { pre: '식전약', post: '식후약', powder: '가루약', eye: '안약', fluid: '수액', food: '밥', topping: '토핑', etc: '기타', poop: '똥' };
const UNITS = { pre: '알', post: '알', powder: '포', eye: '방울', fluid: 'mL', food: 'g', topping: '개', etc: '번', poop: '번' };
// 체크할 때 창에서 고르는 것
const LEVELS = { food: { ask: '얼마나 먹었나요?', opts: ['다 먹음', '절반', '조금'] } };

S.index(); // 하루가 바뀌는 시각을 먼저 읽는다
const ui = { tab: 'today', date: C.localDate(), month: C.localDate().slice(0, 7), addSlot: null, repeat: false, showWarnings: false, showNames: false, picking: null, pickTops: false, picks: new Set(), topOpen: null, wipeMenu: false, rem: null, remAll: false, rems: new Set() };
let X, today;

// ---------- 창 ----------
function openDialog(html, onSubmit) {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog">${html}<div class="row between" style="margin-top:14px">
    <button type="button" data-a="close">닫기</button>${onSubmit ? '<button value="ok" class="primary">저장</button>' : ''}</div></form>`;
  d.querySelector('form').onsubmit = e => {
    if (e.submitter?.value === 'ok') onSubmit(Object.fromEntries(new FormData(e.target)), e.target);
  };
  d.showModal();
}
const field = (label, name, value = '', attrs = 'type="text"') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const select = (label, name, opts, value) => `<label>${label}<select name="${name}">${opts.map(([v, t]) =>
  `<option value="${esc(v)}" ${v == value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const NUM = 'type="number" step="0.01" min="0" inputmode="decimal"';

// ---------- 경고 ----------
const dday = n => n > 0 ? `D-${n}` : 'D-DAY';
function banners() {
  const out = [];
  const b = (cls, html) => out.push(`<div class="banner ${cls}">${html}</div>`);
  if (!S.net.online) b('amber', '인터넷이 끊겼어요. 다른 가족의 기록이 안 보일 수 있으니 약을 주기 전에 확인하세요.');
  else if (S.state.family && !S.net.connected) b('amber', '가족 공유에 연결 중이에요. 다른 가족의 기록이 안 보일 수 있어요.');
  if (S.net.error) b('amber', '저장 문제: ' + esc(S.net.error));
  // 어제 체크도 "못 먹음"도 남기지 않은 항목. 누르면 어제 화면으로 간다
  if (ui.tab === 'today' && ui.date === today) {
    const y = C.addDays(today, -1);
    const slots = C.slots(X);
    const left = slots.flatMap(s => C.due(C.dayEntries(X, y, today)).filter(e => e.slot === s.key && !e.parent && !e.log).map(e => `${s.name} ${e.name}`));
    if (left.length) out.push(`<button class="banner amber line" data-a="open" data-v="${y}">어제 안 한 것 ${left.length}개 ▶ · ${esc(left.slice(0, 2).join(', '))}</button>`);
  }
  // 가루약은 2일 복용·3일 단약 고정이라 고를 것이 없다. 쉬는 날만 알려준다
  for (const c of C.cyclesOn(X, today, today)) {
    if (c.status === 'rest') b('blue', `오늘은 ${esc(C.item(X, c.cycle.itemId)?.name)} 쉬는 날 (${c.n}/${C.OFF_DAYS}일째)`);
  }
  if (!['today', 'calendar'].includes(ui.tab)) return out.join('');
  // 약·병원 경고는 여러 개면 한 줄로 접는다 (병원 방문이 맨 앞)
  const red = [];
  const h = C.hospitalVisit(X, today);
  // 병원 방문은 5일 전부터 가까울수록 진하게
  if (h && h.days <= 5 && ui.tab !== 'calendar') b(`hosp h${Math.max(0, h.days)}`, `<span class="dday">${dday(h.days)}</span><span>🏥 병원 ${md(h.date)}<small> · ${esc(h.name)} 기준${h.moved ? ' · 휴무일이라 앞당김' : ''}${h.closed ? ' · 휴무일이에요! 전화해 보세요' : ''}</small></span>`);
  for (const w of C.warnings(X, today)) {
    if (w.kind === 'low') red.push(`⚠ ${esc(w.name)} 1팩 이하로 남았어요 (${w.left}mL)`);
    else red.push(`⚠ ${esc(w.name)} 곧 떨어져요: ${md(w.date)}부터 부족 (${when(w.days)})`);
  }
  if (red.length === 1) b('red', red[0]);
  else if (red.length) {
    out.push(`<button class="banner red line" data-a="warnings" aria-expanded="${ui.showWarnings}">${ui.showWarnings ? `경고 ${red.length}건 · 접기 ▲` : `⚠ 경고 ${red.length}건 ▼ · ${red[0].replace('⚠ ', '')}`}</button>`);
    if (ui.showWarnings) red.forEach(t => b('red', t));
  }
  return out.join('');
}

// ---------- 체크리스트 ----------
const CAN_TOP = ['food', 'pre', 'post', 'powder']; // 토핑을 섞을 수 있는 종류
// 체크 화면의 모든 줄은 같은 틀을 쓴다: 이름 | 동그라미 칸 3개 | ⋯ (동그라미가 세로로 나란히 선다)
// 먹인 뒤에도 토핑을 고칠 수 있다. "못 먹음"으로 남긴 칸만 막는다
const canEdit = e => !e.log || e.log.status === 'done';
// 매일 붙는 토핑은 작게 "매일"을 달아 오늘만 넣은 것과 구별한다
const chipText = t => `<span>${esc(t.name)}${t.source === 'daily' ? '<em>매일</em>' : ''}</span>`;
const chips = (e, tops) => tops.length ? `<span class="tops">${tops.map(t => !canEdit(e) ? chipText(t)
  : `<button class="topchip" data-a="topshow" data-k="${esc(e.key)}" aria-label="${esc(t.name)} 빼기 열기">${chipText(t)}</button>`).join('')}</span>` : '';
// 토핑 이름을 누르면 그 칸에 붙은 토핑만 아래에 나오고, 누르면 바로 빠진다
const topRow = (e, tops) => canEdit(e) && tops.length && ui.topOpen === `${ui.date}|${e.key}`
  ? `<div class="toprow">${tops.map(t => `<button data-a="topremove" data-k="${esc(t.key)}" aria-label="${esc(t.name)} 빼기">${esc(t.name)} ✕</button>`).join('')}</div>` : '';
const addTop = e => canEdit(e) && CAN_TOP.includes(e.type) ? `<button class="addtop" data-a="topping" data-k="${esc(e.key)}">+ 토핑</button>` : '';
// 토핑이 여러 개 쌓였을 때 한 번에 뺀다
const clearTops = (e, tops) => !e.log && tops.length > 1 ? `<button class="addtop cleartop" data-a="topclear" data-k="${esc(e.key)}">토핑 모두 빼기</button>` : '';
const checkBtn = (e, text, locked) => `<button class="check ${e.log?.status || ''}" data-a="check" data-k="${esc(e.key)}" aria-label="${esc(e.name)} ${e.log ? '체크 취소' : '완료'}"${locked ? ' disabled' : ''}>${text}</button>`;
// 순서 잠금: 같은 시간대의 첫 안약을 먼저 체크해야 나머지 안약을 체크할 수 있다.
// '못 먹음'으로 남긴 것도 처리한 것으로 본다
const isBasicEye = e => /^eye[123]$/.test(e.itemId);
function isLocked(e) {
  if (e.log || !isBasicEye(e)) return false;
  const first = groupEntries('eye', C.dayEntries(X, ui.date, today).filter(x => x.slot === e.slot)).find(isBasicEye);
  return !!first && first.key !== e.key && !first.log;
}
// 모든 줄은 같은 구조: 네모 체크박스 · 이름, 그 아래에 토핑·시각. 끝에는 ⋯ 자리
const removingSlot = e => ui.rem === `${ui.date}|${e.view}`;
// 화면에 보여줄 시간대(view)를 붙인다. 토핑은 붙어 있는 항목을 따라간다
function viewEntries() {
  const es = C.dayEntries(X, ui.date, today);
  return es.map(e => ({ ...e, view: C.shownSlot(es.find(p => p.key === e.parent) || e, ui.date) }));
}
// 다른 시간대에서 옮겨온 항목은 원래 몫을 적는다 (다른 가족이 두 번 먹이지 않게)
const origin = e => e.view !== e.slot ? `<span>${esc(C.slots(X).find(s => s.key === e.slot)?.name)}분</span>` : '';
function pickBox(e) {
  const on = ui.rems.has(e.key) || ui.rems.has(e.parent);
  return `<button class="check pick ${on ? 'on' : ''}" data-a="rempick" data-v="${esc(e.key)}" aria-pressed="${on}" aria-label="${esc(e.name)} 삭제 선택">${on ? '−' : ''}</button>`;
}
const pickChips = (e, tops) => tops.length ? `<span class="tops">${tops.map(t => { const on = ui.rems.has(t.key) || ui.rems.has(e.key);
  return `<button class="${on ? 'on' : ''}" data-a="rempick" data-v="${esc(t.key)}" aria-pressed="${on}">${esc(t.name)}</button>`; }).join('')}</span>` : '';
function cell(e, tops, ready) {
  const l = e.log;
  if (removingSlot(e)) return `<div class="cell k-${esc(e.itemId)}${tops.length ? ' topped' : ''}">${pickBox(e)}
    <div class="info"><div class="nameline"><b>${esc(e.name)}</b>${pickChips(e, tops)}</div></div></div>`;
  const rec = l ? X.byId.get(`log:${ui.date}:${e.key}`) : null;
  const why = l && l.status !== 'done' ? `<span class="why">못 먹음(${esc(l.reason)})${l.note ? ' · ' + esc(l.note) : ''}</span>` : '';
  return `<div class="cell k-${esc(e.itemId)}${tops.length ? ' topped' : ''}">${checkBtn(e, l ? (l.status === 'done' ? '✓' : '✕') : '', isLocked(e))}
    <div class="info"><div class="nameline"><b>${esc(e.name)}</b>${chips(e, tops)}</div>${topRow(e, tops)}<div class="sub">${origin(e)}${addTop(e)}${clearTops(e, tops)}${why}${l?.level ? `<span>${esc(l.level)}</span>` : ''}${ready ? `<span>${ready}부터</span>` : ''}
      ${l ? `<button class="when" data-a="time" data-k="${esc(e.key)}">${esc(l.at)} ${esc(rec?.by)}</button>` : ''}</div></div></div>`;
}
function entryHtml(e, tops) {
  // 못 먹음과 빼기는 ⋯ 안에. 체크한 줄도 자리는 남겨 세로줄이 흔들리지 않게 한다
  return `<div class="entry task"><div class="cells">${cell(e, tops, '')}</div>
    ${e.log || removingSlot(e) ? '<span class="more"></span>' : `<button class="more" data-a="more" data-k="${esc(e.key)}" aria-label="${esc(e.name)} 못 먹음, 빼기">⋯</button>`}
  </div>`;
}// 안약은 시간대마다 한 줄로 모으고, 앞 안약에서 10분 뒤 시각을 알려준다
const EYE_GAP = 10;
const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const sinceStart = t => (toMin(t) - C.dayStartHour() * 60 + 1440) % 1440; // 하루가 시작한 뒤 지난 분
const toTime = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function eyeReadyAt(es) { // 아직 10분이 안 지났으면 넣어도 되는 시각, 지났으면 ''
  if (ui.date !== C.localDate()) return '';
  const last = Math.max(-1, ...es.filter(e => e.type === 'eye' && e.log?.status === 'done').map(e => sinceStart(e.log.at)));
  return last >= 0 && sinceStart(nowTime()) < last + EYE_GAP ? toTime(last + EYE_GAP + C.dayStartHour() * 60) : '';
}
// 약(식전·식후·가루)과 안약은 각각 한 줄에 가로로 놓는다
const GROUPS = { med: { title: '약', types: C.FIXED_TYPES }, eye: { title: '안약', types: ['eye'] } };
const groupOf = e => Object.keys(GROUPS).find(g => GROUPS[g].types.includes(e.type));
function groupEntries(g, es) {
  return es.filter(e => groupOf(e) === g)
    .sort((a, b) => C.FIXED_TYPES.indexOf(a.type) - C.FIXED_TYPES.indexOf(b.type) || (g === 'eye' ? isBasicEye(b) - isBasicEye(a) : 0) || a.name.localeCompare(b.name, 'ko', { numeric: true }));
}
function groupRow(g, slot, list, inSlot, ready) {
  const items = groupEntries(g, list);
  const next = items.find(e => !e.log);
  return `<div class="entry task group ${g}"><div class="cells">${items.map(e =>
    cell(e, inSlot.filter(t => t.parent === e.key), g === 'eye' && e === next ? ready : '')).join('')}</div>
    ${ui.rem === `${ui.date}|${slot}` ? '<span class="more"></span>' : `<button class="more" data-a="groupmore" data-v="${slot}" data-g="${g}" data-o="${items[0].slot}" aria-label="${GROUPS[g].title} 못 먹음, 빼기, 시각">⋯</button>`}</div>`;
}function todayView() {
  const es = viewEntries();
  return `<div class="row between"><button data-a="day" data-v="-1" aria-label="전날">◀</button>
    <h1>${md(ui.date)}${ui.date === today ? ' 오늘' : ''}</h1><button data-a="day" data-v="1" aria-label="다음날">▶</button></div>
    ${ui.date !== today ? '<button data-a="gotoday">오늘로 가기</button>' : ''}
    ${C.items(X).length ? '' : '<div class="card muted">아직 항목이 없어요. 아래 아침·점심·저녁 칸의 <b>+ 추가</b>를 누르고, 목록 맨 끝의 <b>+</b>로 약·밥·간식 이름을 적어보세요.</div>'}
    ${C.slots(X).map(s => {
      const inSlot = es.filter(e => e.view === s.key);
      const list = inSlot.filter(e => !e.parent || !inSlot.some(p => p.key === e.parent));
      const open = ui.addSlot === s.key;
      const removing = ui.rem === `${ui.date}|${s.key}`;
      const picked = inSlot.filter(e => ui.rems.has(e.key) || ui.rems.has(e.parent)).length;
      return `<section class="card slot ${s.key}${removing ? ' removing' : ''}"><div class="row between"><h2>${{ morning: '🌅', noon: '☀️', evening: '🌙' }[s.key] || ''} ${esc(s.name)} <span class="muted">${list.filter(e => e.log).length}/${list.length}</span></h2>
        <span>${inSlot.length ? `<button data-a="rem" data-v="${s.key}" class="${removing ? 'on' : ''}">${removing ? '닫기' : '삭제'}</button>` : ''}
        <button data-a="add" data-v="${s.key}" class="${open ? 'on' : ''}">${open ? '닫기' : '+ 추가'}</button></span></div>
        ${removing ? `<div class="row between rembar"><span class="row"><button data-a="remscope" data-v="0" class="${ui.remAll ? '' : 'on'}">오늘만</button>
          <button data-a="remscope" data-v="1" class="${ui.remAll ? 'on' : ''}">매일</button></span>
          <button class="danger" data-a="remsel" ${picked ? '' : 'disabled'}>${picked ? `${picked}개 ` : ''}삭제</button></div>` : ''}
        ${open ? `<div class="addpanel"><div class="row"><button data-a="repeat" data-v="0" class="${ui.repeat ? '' : 'on'}">오늘만</button>
          <button data-a="repeat" data-v="1" class="${ui.repeat ? 'on' : ''}">매일</button></div>
          <div class="row">${C.items(X).filter(i => i.type !== 'topping').map(i => `<button data-a="pick" data-v="${i.key}" class="${ui.picks.has(i.key) ? 'on' : ''}" aria-pressed="${ui.picks.has(i.key)}">${ui.picks.has(i.key) ? '✓ ' : ''}${esc(i.name)}</button>`).join('')}<button data-a="newitem" aria-label="새 항목 만들기">+</button></div>
          <div class="row"><button class="primary" data-a="addsel" ${ui.picks.size ? '' : 'disabled'}>${ui.picks.size ? `${ui.picks.size}개 ` : ''}추가</button></div></div>` : ''}
        ${list.map(e => {
          const g = groupOf(e);
          if (!g) return entryHtml(e, inSlot.filter(t => t.parent === e.key));
          if (e !== list.find(x => groupOf(x) === g)) return '';
          // 다른 시간대에서 옮겨온 몫은 섞지 않고 원래 시간대별로 한 줄씩 놓는다
          return C.slots(X).map(o => list.filter(x => x.slot === o.key && groupOf(x) === g))
            .filter(l => l.length).map(l => groupRow(g, s.key, l, inSlot, eyeReadyAt(es))).join('');
        }).join('')}</section>`;
    }).join('')}`;
}

// ---------- 달력 ----------
function calendarView() {
  const first = ui.month + '-01';
  const start = C.addDays(first, -C.weekday(first));
  const h = C.hospitalVisit(X, today);
  const outs = C.items(X).filter(C.tracked).map(i => [C.runOut(X, i.key, today), i.name]);
  const mark = { done: '✓', partial: '△', todo: '□', missed: '✕', none: '' };
  // 이번 달이 걸친 주까지만 그린다
  const days = new Date(Date.UTC(+ui.month.slice(0, 4), +ui.month.slice(5), 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((C.weekday(first) + days) / 7) * 7 }, (_, i) => {
    const d = C.addDays(start, i);
    let st = C.dayStatus(X, d, today);
    if (d > today && st === 'todo') st = 'none';
    // 가루약을 먹는 날만 표시한다. 그날의 가루약을 모두 지웠으면 숨긴다
    const powder = C.cyclesOn(X, d, today).some(c => c.status === 'on' && c.cycle.slots.some(s => !C.get(X, `skip:${d}:${c.cycle.itemId}-${s}-c-${c.cycle.id}`)));
    // 병원 방문 5일 전부터 가까울수록 진하게
    const left = h ? C.diffDays(d, h.date) : -1;
    const near = d >= today && left >= 0 && left <= 5 ? left : null;
    const short = outs.some(o => o[0] === d);
    const cls = [d === today ? 'today' : '', d.startsWith(ui.month) ? '' : 'out', ui.picking && d >= ui.picking ? 'picked' : '', near === null ? '' : `hosp h${near}`].filter(Boolean).join(' ');
    return `<button data-a="open" data-v="${d}" class="${cls}" aria-label="${md(d)}${powder ? ' 가루약 먹는 날' : ''}${near === null ? '' : near ? ` 병원 방문 ${near}일 전` : ' 병원 방문일'}">
      <span class="num">${d.startsWith(ui.month) ? +d.slice(8) : `${+d.slice(5, 7)}/${+d.slice(8)}`}</span><span class="st ${st}">${mark[st]}</span>
      ${powder ? '<span class="tag powder">가루</span>' : ''}${near === null ? '' : `<span class="tag visit">${near ? `D-${near}` : '병원'}</span>`}${short ? '<span class="tag short">부족</span>' : ''}</button>`;
  }).join('');
  return `<div class="calpage"><div class="row between monthbar"><button data-a="month" data-v="-1" aria-label="이전 달">◀</button><h1>${+ui.month.slice(0, 4)}년 ${+ui.month.slice(5)}월</h1><button data-a="month" data-v="1" aria-label="다음 달">▶</button></div>
    ${h ? `<div class="visitcard ${h.days <= 5 ? `hosp h${Math.max(0, h.days)}` : ''}"><span class="dday">${dday(h.days)}</span><span>🏥 병원 방문 <b>${md(h.date)}</b><small>${esc(h.name)} 기준</small></span></div>` : ''}
    <div class="cal">${[...'일월화수목금토'].map(d => `<b>${d}</b>`).join('')}${cells}</div>
    <p class="muted legend"><span><i class="st done">✓</i>완료</span><span><i class="st partial">△</i>일부</span><span><i class="st todo">□</i>미완료</span><span><i class="st missed">✕</i>못 먹음</span><span><i class="tag powder">가루</i>먹는 날</span><span><i class="tag short">부족</i>약 부족</span></p>
    ${ui.picking === null && ui.wipeMenu ? '<div class="row between"><button class="small" data-a="wipemenu" aria-expanded="true">닫기</button><span class="row"><button class="small" data-a="picktops">토핑 삭제</button><button class="small" data-a="pickdays">삭제</button></span></div>' : ui.picking === null ? '<div class="row between"><span class="muted">날짜를 누르면 그날 기록이 보여요.</span><button class="small" data-a="wipemenu" aria-expanded="false">정리 ▾</button></div>'
      : `<div class="row"><b class="grow">${ui.picking ? `${+ui.picking.slice(5, 7)}/${+ui.picking.slice(8)}부터` : '시작 날짜 선택'}</b><button class="small danger" data-a="${ui.pickTops ? 'wipetops' : 'wipe'}" ${ui.picking ? '' : 'disabled'}>${ui.pickTops ? '토핑 삭제' : '전부 삭제'}</button><button class="small" data-a="pickdays">취소</button></div>`}
    ${cycleCard()}</div>`;
}

function cycleCard() {
  const slotName = k => C.slots(X).find(s => s.key === k)?.name || k;
  return `<div class="card"><h2>가루약 주기</h2>
    ${C.rows(X, 'cycle').filter(c => !c.to || c.to >= today).map(c => `<div class="entry"><div class="info"><b>${esc(C.item(X, c.itemId)?.name || '삭제한 항목')}</b><div class="muted">${md(c.from)}부터 · ${C.ON_DAYS}일 복용(${c.slots.map(slotName).join(', ')}) → ${C.OFF_DAYS}일 단약</div></div>
      <button class="small" data-a="cycle" data-v="${c.id}">변경</button><button class="small danger" data-a="cycledel" data-v="${c.id}">삭제</button></div>`).join('') || '<button class="primary" data-a="cycle" data-v="">주기 설정하기</button>'}
    ${C.rows(X, 'cycle').filter(c => c.to && c.to < today).map(c => `<div class="entry"><div class="info muted">지난 주기 ${md(c.from)} ~ ${md(c.to)}</div>
      <button class="small danger" data-a="cyclepurge" data-v="${c.id}">지우기</button></div>`).join('')}</div>`;
}
// ---------- 약·재고 ----------
// 수액은 팩 단위로 입력하고 계산은 mL 로 한다
const packSize = i => i.type === 'fluid' ? Number(i.packSize) || 500 : 0;
const amountText = (i, n) => packSize(i) ? `${Math.round(n / packSize(i) * 100) / 100}팩 (${n}mL)` : `${n}${esc(i.unit)}`;
// 양을 입력하지 않는 종류
const noQty = type => type !== 'fluid';
// 남은 양을 계산하지 않는 항목에 남아 있는 옛 기록을 지운다
function purgeStock() {
  const x = S.index();
  for (const s of C.rows(x, 'stock')) {
    const it = C.item(x, s.itemId);
    if (it && !C.tracked(it)) S.del(s.id);
  }
}
function medsView() {
  return `<h1>약·재고</h1>
    <div class="stocks">${C.items(X).filter(C.tracked).map(i => {
      const can = C.isCan(i);
      const left = C.stockLeft(X, i.key);
      const out = C.runOut(X, i.key, today);
      const soon = i.type === 'fluid' ? left !== null && left <= packSize(i) : !!out && C.diffDays(today, out) <= 5;
      const amount = left === null ? '남은 양 미입력' : can ? `${left}캔` : amountText(i, left);
      const note = [out ? (out <= today ? '오늘 부족' : `${+out.slice(5, 7)}/${+out.slice(8)}부터 부족`) : '',
        can ? `한 끼 ${i.spoon || C.SPOONS_PER_MEAL}스푼(약 ${Math.round((i.spoon || C.SPOONS_PER_MEAL) * (i.spoonG || C.SPOON_G))}g) · 1캔 약 ${Math.round(C.spoonsPerCan(i))}스푼` : ''].filter(Boolean).join(' · ');
      return `<div class="entry line card stock${soon ? ' soon' : ''}"><div class="info"><button class="name" data-a="item" data-v="${i.key}">${esc(i.name)} ✎</button>
        <div class="amount${left === null ? ' none' : ''}">${amount}</div>${note ? `<div class="muted note">${note}</div>` : ''}</div>
        <button class="small" data-a="stock" data-v="${i.key}" data-t="set">입력</button>${left === null ? '' : `<button class="small" data-a="stock" data-v="${i.key}" data-t="add" aria-label="${esc(i.name)} 더 받았어요">+</button>`}</div>`;
    }).join('')}</div>
    <p class="muted">입력: 지금 남은 양 · +: 새로 받은 양</p>
    <button data-a="item" data-v="" class="primary wide">+ 새 항목 만들기</button>`;
}
// ---------- 건강 ----------
const HEALTH = { water: ['물', ['', '안 마심', '적게', '보통', '많이']],
  vomit: ['구토', ['', '없음', '1회', '2회', '3회 이상']] };
const healthText = h => [h.meal ? `식사량 ${h.meal}` : '', ...Object.entries(HEALTH).filter(([k]) => h[k]).map(([k, v]) => `${v[0]} ${h[k]}`), h.weight ? `체중 ${h.weight}kg` : '', h.memo].filter(Boolean).join(', ');

// 산책은 하루에 여러 번, 한 번마다 따로 저장한다 (가족이 동시에 적어도 덮어쓰지 않게)
const walksOn = d => C.rows(X, 'walk').filter(w => w.date === d).sort((a, b) => sinceStart(a.at) - sinceStart(b.at));
const walkText = ws => ws.length ? `산책 ${ws.length}회 ${ws.reduce((n, w) => n + w.minutes, 0)}분` : '';
const walkList = () => walksOn(ui.date).map(w => `<div class="entry line"><div class="info"><b>${esc(w.at)}</b> · ${w.minutes}분 <span class="muted">${esc(w.by)}</span></div>
  <button class="small danger" data-a="walkdel" data-v="${w.id}">삭제</button></div>`).join('') || '<p class="muted">아직 기록이 없어요.</p>';

// 최근 2주: 밥 먹은 양과 건강 기록을 날짜별로 한눈에. 기록이 있는 날만 보여준다
const LEVEL_SHORT = { '다 먹음': ['다', 'all'], '절반': ['절반', 'half'], '조금': ['조금', 'few'] };
function recentCard() {
  const rows = Array.from({ length: 14 }, (_, i) => {
    const d = C.addDays(today, -i);
    const meals = C.dayEntries(X, d, today).filter(e => e.type === 'food' && e.log)
      .sort((a, b) => sinceStart(a.log.at) - sinceStart(b.log.at))
      .map(e => e.log.status === 'done' ? LEVEL_SHORT[e.log.level] || ['먹음', 'all'] : ['못 먹음', 'none']);
    const h = C.get(X, 'health:' + d);
    const note = [h ? healthText(h) : '', walkText(walksOn(d))].filter(Boolean).join(', ');
    return meals.length || note ? `<div class="recent"><b>${+d.slice(5, 7)}/${+d.slice(8)}(${'일월화수목금토'[C.weekday(d)]})</b><div>${meals.length ? `<span class="meals">밥 ${meals.map(([t, c]) => `<i class="${c}">${t}</i>`).join('')}</span>` : ''}${note ? `<small>${esc(note)}</small>` : ''}</div></div>` : '';
  }).join('');
  return `<div class="card" id="recent"><h2>최근 2주</h2>${rows || '<p class="muted">아직 기록이 없어요.</p>'}</div>`;
}

function healthView() {
  const h = C.get(X, 'health:' + ui.date) || {};
  return `<h1>건강 기록</h1>
    <div class="row between"><button data-a="day" data-v="-1">◀</button><b>${md(ui.date)}</b><button data-a="day" data-v="1">▶</button></div>
    <form class="card" id="health">${Object.entries(HEALTH).map(([k, [label, opts]]) => select(label, k, opts.map(o => [o, o || '선택 안 함']), h[k] || '')).join('')}
      ${field('체중(kg)', 'weight', h.weight, NUM)}${field('메모', 'memo', h.memo)}<button class="primary">저장</button></form>
    <div class="card"><h2>산책</h2><div id="walks">${walkList()}</div>
      <form id="walk"><div class="row walkin">${field('나간 시각', 'at', ui.date === today ? nowTime() : '', 'type="time" required')}${field('걸은 시간(분)', 'minutes', '', 'type="number" min="1" max="600" step="1" inputmode="numeric" required')}</div>
        <div class="row">${[10, 20, 30, 60].map(n => `<button type="button" class="chip" data-a="walkmin" data-v="${n}">${n}분</button>`).join('')}</div>
        <button class="primary">산책 기록 추가</button></form></div>
    ${recentCard()}
    <button data-a="report">병원용 요약 보기 (최근 2주)</button>`;
}

function reportView() {
  const days = Array.from({ length: 14 }, (_, i) => C.addDays(today, -i));
  return `<div class="row between noprint"><button data-a="tab" data-v="health">← 돌아가기</button><button class="primary" data-a="print">인쇄 / PDF 저장</button></div>
    <h1>병원용 요약</h1><p>${md(days[13])} ~ ${md(today)}</p>
    <table><tr><th>날짜</th><th>투약·식사</th><th>가루약 주기</th><th>컨디션</th></tr>
    ${days.map(d => {
      const es = C.due(C.dayEntries(X, d, today)).filter(e => !e.parent && e.type !== 'poop');
      const levels = es.filter(e => e.log?.level).map(e => `${e.name} ${e.log.level}`);
      const done = es.filter(e => e.log?.status === 'done').length;
      const missed = es.filter(e => e.log?.status === 'missed').map(e => `못 먹음: ${e.name}(${e.log.reason}${e.log.note ? ', ' + e.log.note : ''})`);
      // 그날의 가루약을 모두 지웠으면 '가루' 표시도 숨긴다
    const cyc = C.cyclesOn(X, d, today).filter(c => c.status !== 'on' || c.cycle.slots.some(s => !C.get(X, `skip:${d}:${c.cycle.itemId}-${s}-c-${c.cycle.id}`)))
        .map(c => c.status === 'on' ? '복용' : `단약 ${c.n}일째`);
      const h = C.get(X, 'health:' + d);
      const care = [h ? healthText(h) : '', walkText(walksOn(d))].filter(Boolean).join(', ');
      return `<tr><td>${d.slice(5)}</td><td>${es.length ? `${done}/${es.length} 완료` : '-'}<br>${[...levels, ...missed].map(esc).join('<br>')}</td><td>${cyc.map(esc).join('<br>')}</td><td>${esc(care)}</td></tr>`;
    }).join('')}</table>`;
}

// ---------- 설정 ----------
function settingsView() {
  const s = C.settings(X);
  const f = S.state.family;
  const p = { meds: true, remind: true, stock: true, hospital: true, ...S.state.prefs };
  return `<h1>설정</h1>
    <div class="card"><h2>내 이름</h2><p>${esc(S.state.name) || '<span class="muted">미입력</span>'}</p><button data-a="name">바꾸기</button></div>
    <div class="card"><h2>가족 공유</h2>
      ${!S.cloudReady ? '<p class="muted">아직 공유 서버가 설정되지 않아 이 휴대폰에만 저장돼요. 설치안내.md를 따라 설정하세요.</p>'
      : f ? `<p>가족 코드 <b>${esc(f.code)}</b></p><button data-a="invite">초대 링크 복사</button>`
      : '<div class="row"><button class="primary" data-a="create">가족 만들기</button><button data-a="join">코드로 참여</button></div>'}</div>
    <div class="card"><h2>${S.pushReady ? '알림' : '캘린더'}</h2>${!S.pushReady ? '' : `<form id="push">${[['meds', '투약 시간'], ['remind', '30분 지난 미완료'], ['stock', '약·수액 부족'], ['hospital', '병원 방문']]
      .map(([k, t]) => `<label><input type="checkbox" name="${k}" ${p[k] ? 'checked' : ''}>${t}</label>`).join('')}<button class="primary">이 휴대폰 알림 켜기/저장</button></form>`}
      <p><button data-a="ics">휴대폰 캘린더로 내보내기 (30일)</button></p></div>
    <div class="card"><button class="fold" data-a="names" aria-expanded="${ui.showNames}">${ui.showNames ? '▼' : '▶'} 항목 이름 관리</button>${!ui.showNames ? '' : C.items(X).map(i => `<div class="entry"><div class="info">${esc(i.name)} <span class="muted">${TYPES[i.type]}</span></div><button class="small" data-a="item" data-v="${i.key}">수정·삭제</button></div>`).join('')}</div>
    <div class="card"><h2>병원 휴무일</h2><p>매주: ${s.closedDays.map(d => '일월화수목금토'[d]).join(', ') || '없음'}<br>날짜: ${s.holidays.map(md).join(', ') || '없음'}</p><button data-a="holiday">수정</button></div>
    <div class="card"><h2>하루가 바뀌는 시각</h2><p>${hourText(s.dayStart)}</p><button data-a="daystart">바꾸기</button></div>
    <div class="card"><h2>아침·점심·저녁 나누기</h2><p>🌅 아침 ${hourText(s.dayStart)}부터<br>☀️ 점심 ${clockText(s.noonStart)}부터<br>🌙 저녁 ${clockText(s.eveStart)}부터</p><button data-a="slotsplit">바꾸기</button></div>
    <div class="card"><h2>백업</h2><div class="row"><button data-a="export">백업 파일 저장</button><button data-a="import">백업 복원</button></div></div>`;
}

// ---------- 그리기 ----------
let lastBanners = '';
let lastToday, lastViewKey, formDirty = false;
function render() {
  X = S.index();
  today = C.localDate();
  // 앱을 켜둔 채 날짜가 바뀌면 새 날짜를 보여준다 (어제 칸에 체크하는 것 방지)
  if (lastToday && lastToday !== today) {
    if (ui.date === lastToday) ui.date = today;
    if (ui.month === lastToday.slice(0, 7)) ui.month = today.slice(0, 7);
  }
  lastToday = today;
  const views = { today: todayView, calendar: calendarView, meds: medsView, health: healthView, report: reportView, settings: settingsView };
  // 같은 화면에서 입력 중이거나 저장 전이면 갈아엎지 않는다 (다른 화면으로 가면 항상 새로 그린다)
  const viewKey = `${ui.tab}|${ui.date}`;
  if (viewKey !== lastViewKey) formDirty = false;
  const typing = document.activeElement?.matches('#view form input, #view form select');
  if (viewKey !== lastViewKey || !(formDirty || typing)) $('#view').innerHTML = views[ui.tab]();
  else if (ui.tab === 'health') $('#walks').innerHTML = walkList(); // 입력 중이어도 산책 목록은 갱신
  lastViewKey = viewKey;
  const b = ui.tab === 'report' ? '' : banners();
  if (b !== lastBanners) $('#banners').innerHTML = lastBanners = b;
  $('#tabs').innerHTML = [['today', '✔', '체크'], ['health', '❤', '건강'], ['calendar', '📅', '달력'], ['meds', '💊', '약·재고'], ['settings', '⚙', '설정']]
    .map(([k, i, t]) => `<button data-a="tab" data-v="${k}" class="${ui.tab === k ? 'on' : ''}"${ui.tab === k ? ' aria-current="page"' : ''}><span class="ic">${i}</span>${t}</button>`).join('');
}

// ---------- 동작 ----------
const entry = k => C.dayEntries(X, ui.date, today).find(e => e.key === k);
const logId = k => `log:${ui.date}:${k}`;
const toppingsOf = e => C.dayEntries(X, ui.date, today).filter(t => t.parent === e.key);
const saveLog = (e, extra) => S.put(logId(e.key), 'log', { date: ui.date, slot: e.slot, key: e.key, itemId: e.itemId, name: e.name, type: e.type, unit: e.unit, amount: e.amount, parent: e.parent || '',
  status: 'done', at: nowTime(), reason: '', note: '', wasted: false, created: Date.now(), ...extra });
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// 되돌리기: 지우거나 빼거나 체크를 푼 것을 최근 것부터 하나씩 원래대로 돌린다. 닫기 전까지 남는다
const toast = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'undo', hidden: true }));
let undoStack = [];
function showUndo() {
  const top = undoStack.at(-1);
  toast.hidden = !top;
  if (top) toast.innerHTML = `<span>${esc(top.text)}</span><span class="row"><button data-a="undo">되돌리기</button><button data-a="undoclose" aria-label="닫기">✕</button></span>`;
}
function undoable(text, change) {
  const before = { ...S.state.records };
  change();
  const changes = Object.values(S.state.records).filter(r => before[r.id] !== r).map(r => ({ id: r.id, ts: r.ts, prev: before[r.id] }));
  if (!changes.length) return;
  undoStack = [...undoStack.slice(-19), { text, changes }]; // 최근 20번까지
  showUndo();
}

// ⋯ 창의 "토핑 빼기 [치즈] [고구마]" 한 줄
const topRemove = tops => tops.length ? `<div class="row toprm"><span>토핑 빼기</span>${tops.map(t => `<button type="button" data-a="topremove" data-k="${esc(t.key)}">${esc(t.name)}</button>`).join('')}</div>` : '';

const actions = {
  // 그 사이에 다시 체크했거나 다른 가족이 바꾼 기록은 건드리지 않는다
  undo: () => {
    for (const { id, ts, prev } of undoStack.pop()?.changes || []) {
      if (S.state.records[id]?.ts !== ts) continue;
      if (prev) S.put(id, prev.kind, prev.data, prev.deleted, prev.by); else S.del(id);
      // 같은 기록을 그 전에도 바꿨다면 이어서 되돌릴 수 있게 맞춰 둔다
      for (const step of undoStack) for (const c of step.changes) if (c.id === id && c.ts === prev?.ts) c.ts = S.state.records[id].ts;
    }
    showUndo();
  },
  undoclose: () => { undoStack = []; showUndo(); },
  close: () => $('#dlg').close(),
  warnings: () => { ui.showWarnings = !ui.showWarnings; },
  names: () => { ui.showNames = !ui.showNames; },
  tab: v => { ui.tab = v; ui.picking = null; ui.wipeMenu = false; scrollTo(0, 0); },
  day: v => { ui.date = C.addDays(ui.date, +v); },
  gotoday: () => { ui.date = today; },
  open: v => {
    if (ui.picking !== null) { ui.picking = v; return; }
    ui.date = v; ui.tab = 'today'; scrollTo(0, 0);
  },
  wipemenu: () => { ui.wipeMenu = !ui.wipeMenu; },
  pickdays: () => { ui.picking = ui.picking === null ? '' : null; ui.pickTops = false; },
  picktops: () => { ui.picking = ''; ui.pickTops = true; },
  // 고른 날부터 모든 칸의 토핑만 뺀다. 밥·약과 이미 체크한 기록은 남는다
  wipetops: () => {
    const from = ui.picking;
    if (!from) return;
    S.onChange(() => {});
    undoable(`${md(from)}부터 토핑을 모두 뺐어요`, () => {
      for (const { id } of C.rows(S.index(), 'routine')) {
        const r = C.get(S.index(), id);
        if (r?.parent && !(r.to && r.to < from)) endRoutine('routine', id, from);
      }
      for (const r of C.rows(S.index(), 'once')) if (r.parent && r.date >= from) S.del(r.id);
    });
    ui.picking = null;
    S.onChange(render);
    render();
  },
  // 고른 날부터 이후의 체크 목록을 모두 지운다. 매일 항목과 가루약 주기는 전날에서 끝나고 지난 기록은 남는다
  wipe: () => {
    const from = ui.picking;
    if (!from || !confirm(`${md(from)}부터의 체크 목록을 모두 지울까요?\n매일 등록한 항목과 가루약 주기도 끝나요.\n그날부터의 체크 기록도 지워져요.`)) return;
    S.onChange(() => {});
    undoable(`${md(from)}부터 삭제했어요`, () => {
      for (const kind of ['log', 'once']) for (const r of C.rows(S.index(), kind)) if (r.date >= from) S.del(r.id);
      for (const kind of ['routine', 'cycle']) for (const { id } of C.rows(S.index(), kind)) {
        const r = C.get(S.index(), id);
        if (r && !(r.to && r.to < from)) endRoutine(kind, id, from);
      }
    });
    ui.picking = null;
    S.onChange(render);
  },
  month: v => { const d = new Date(ui.month + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + +v); ui.month = d.toISOString().slice(0, 7); },
  add: v => { ui.addSlot = ui.addSlot === v ? null : v; ui.picks.clear(); ui.rem = null; },
  // 삭제 창은 날짜까지 기억해서 다른 날로 넘어가면 닫힌다. 열 때마다 "오늘만"부터
  rem: v => { const id = `${ui.date}|${v}`; ui.rem = ui.rem === id ? null : id; ui.remAll = false; ui.rems.clear(); ui.addSlot = null; },
  remscope: v => { ui.remAll = v === '1'; },
  rempick: v => { if (!ui.rems.delete(v)) ui.rems.add(v); },
  remsel: () => {
    const es = C.dayEntries(X, ui.date, today);
    // 붙어 있는 토핑도 함께 빠진다. 토핑부터 처리한다
    const list = es.filter(e => ui.rems.has(e.key) || ui.rems.has(e.parent)).sort((a, b) => !!b.parent - !!a.parent);
    if (!list.length) return;
    S.onChange(() => {});
    undoable(`${list.length}개 삭제했어요`, () => {
      for (const e of list) {
        if (e.log) S.del(`log:${ui.date}:${e.key}`);
        if (e.onceId) S.del(e.onceId);
        else if (e.source === 'daily' && ui.remAll) {
          const r = C.get(S.index(), e.routineId);
          if (r && !(r.to && r.to < ui.date)) endRoutine('routine', e.routineId, ui.date);
        } else if (e.source === 'daily' || e.source === 'cycle') S.put(`skip:${ui.date}:${e.key}`, 'skip', {});
      }
    });
    ui.rem = null;
    ui.rems.clear();
    S.onChange(render);
  },
  repeat: v => { ui.repeat = v === '1'; },
  pick: v => { if (!ui.picks.delete(v)) ui.picks.add(v); },
  addsel: () => {
    for (const v of ui.picks) {
      const { type, name, dose } = C.item(S.index(), v);
      const fixed = C.FIXED_TYPES.includes(type);
      if (fixed && C.dayEntries(S.index(), ui.date, today).filter(e => e.itemId === v).length >= 2
        && !confirm(`${name}은(는) 하루 2번이에요. 이미 2번 있는데 더 추가할까요?`)) continue;
      const amount = fixed ? 1 : dose;
      if (ui.repeat) S.put(uid('routine'), 'routine', { itemId: v, slot: ui.addSlot, amount, from: ui.date, to: null });
      else S.put(uid('once'), 'once', { date: ui.date, itemId: v, slot: ui.addSlot, amount });
    }
    ui.picks.clear();
    ui.addSlot = null;
  },
  // 이름만 적으면 종류를 짐작해 채운다. 틀리면 바꿀 수 있다
  newitem: () => {
    openDialog(`<h2>새 항목</h2>${field('이름', 'name', '', 'type="text" required maxlength="20"')}
      ${select('종류 (이름을 보고 자동 선택)', 'kind', Object.entries(TYPES), 'etc')}`, f => {
      const name = f.name.trim();
      if (!name) return;
      const same = C.items(X).find(i => i.name === name);
      const type = same?.type || f.kind;
      const key = same?.key || Date.now().toString(36);
      if (!same) S.put('item:' + key, 'item', { key, name, type, unit: UNITS[type], dose: type === 'fluid' ? 70 : 1, order: Date.now(), ...(type === 'fluid' && { packSize: 500 }) });
      if (type === 'topping') alert(`'${name}'은(는) 토핑이에요. 밥·약의 "+ 토핑"에서 고를 수 있어요.`);
      else ui.picks.add(key);
    });
  },
  check: (_, el) => {
    const e = entry(el.dataset.k);
    const lv = LEVELS[e.type];
    if (lv) {
      const k = esc(e.key);
      openDialog(`<h2>${esc(e.name)}</h2><p class="muted">${lv.ask}</p>
        <div class="row">${lv.opts.map(o => `<button type="button" data-a="level" data-v="${o}" data-k="${k}" class="${e.log?.level === o ? 'on' : ''}">${o}</button>`).join('')}</div>
        ${e.log ? `<p><button type="button" data-a="uncheck" data-k="${k}">체크 풀기</button></p>` : ''}`);
    } else if (e.log) actions.uncheck('', el);
    else for (const x of [e, ...toppingsOf(e)]) saveLog(x);
  },
  uncheck: (_, el) => {
    const e = entry(el.dataset.k);
    undoable(`${e.name} 체크를 풀었어요`, () => { for (const x of [e, ...toppingsOf(e)]) S.del(logId(x.key)); });
    $('#dlg').close();
  },
  // 이미 체크한 것은 시각을 두고 값만 바꾼다
  level: (v, el) => {
    const e = entry(el.dataset.k);
    if (e.log?.status === 'done') S.put(logId(e.key), 'log', { ...C.get(X, logId(e.key)), level: v });
    else for (const x of [e, ...toppingsOf(e)]) saveLog(x, x === e ? { level: v } : {});
    $('#dlg').close();
  },
  time: (_, el) => {
    const e = entry(el.dataset.k);
    openDialog(`<h2>${esc(e.name)} 시각</h2>${field('시각', 'at', e.log.at, 'type="time" required')}${field('메모', 'note', e.log.note)}`,
      f => {
        for (const x of [e, ...toppingsOf(e)]) if (x.log) S.put(logId(x.key), 'log', { ...C.get(X, logId(x.key)), at: f.at, note: x === e ? f.note : x.log.note });
      });
  },
  missed: (_, el) => {
    const e = entry(el.dataset.k);
    openDialog(`<h2>${esc(e.name)} 못 먹음</h2>${select('이유', 'reason', [['거부', '거부'], ['뱉음', '뱉음'], ['토함', '토함']])}
      ${select('약(음식)은?', 'wasted', [['1', '버렸어요 (재고에서 빼기)'], ['', '남아 있어요']], '1')}${field('메모', 'note')}`,
      f => {
        for (const x of [e, ...toppingsOf(e)]) saveLog(x, { status: 'missed', reason: f.reason, wasted: !!f.wasted, note: x === e ? f.note : '' });
      });
  },
  more: (_, el) => {
    const e = entry(el.dataset.k);
    const k = esc(e.key);
    openDialog(`<h2>${esc(e.name)}</h2>
      ${e.type === 'poop' ? '' : `<p><button type="button" data-a="missed" data-k="${k}">못 먹음</button></p>`}
      ${topRemove(toppingsOf(e))}
      <p><button type="button" class="danger" data-a="remove" data-k="${k}">이 항목 빼기</button></p>`);
  },
  groupmore: (v, el) => {
    const g = el.dataset.g;
    const all = viewEntries();
    openDialog(`<h2>${GROUPS[g].title}</h2>${groupEntries(g, all.filter(e => e.view === v && e.slot === el.dataset.o)).map(e => {
      const k = esc(e.key);
      return `<div class="row between" style="margin:8px 0"><b>${esc(e.name)} ${origin(e)}</b><span class="row">${e.log
        ? `<button type="button" data-a="time" data-k="${k}">${esc(e.log.at)} 수정</button>`
        : `<button type="button" data-a="missed" data-k="${k}">못 먹음</button><button type="button" class="danger" data-a="remove" data-k="${k}">빼기</button>`}</span></div>
        ${e.log ? '' : topRemove(all.filter(t => t.parent === e.key))}`;
    }).join('')}`);
  },
  // 토핑은 이름을 누르면 바로 빠진다 (보고 있는 날짜에서만. 매일 빼기는 "삭제"에서)
  topshow: (_, el) => { const id = `${ui.date}|${el.dataset.k}`; ui.topOpen = ui.topOpen === id ? null : id; },
  topremove: (_, el) => {
    const t = entry(el.dataset.k);
    $('#dlg').close();
    undoable(`${t.name} 뺐어요`, () => {
      if (t.log) S.del(logId(t.key)); // 기록을 지워야 목록에서 빠지고 재고도 돌아온다
      if (t.onceId) S.del(t.onceId); else if (t.source !== 'log') S.put(`skip:${ui.date}:${t.key}`, 'skip', {});
    });
  },
  remove: (_, el) => {
    const e = entry(el.dataset.k);
    const kids = toppingsOf(e);
    const note = kids.length ? `<p>붙어 있는 ${kids.map(t => esc(t.name)).join(', ')}도 함께 빠져요.</p>` : '';
    if (e.source === 'once') {
      undoable(`${e.name} 뺐어요`, () => {
        for (const t of kids) if (t.onceId) S.del(t.onceId);
        S.del(e.onceId);
      });
      return;
    }
    openDialog(`<h2>${esc(e.name)} 빼기</h2>${note}${select('범위', 'scope', e.source === 'daily' ? [['day', '오늘만'], ['all', '매일']] : [['day', '오늘만']])}`, f => {
      undoable(`${e.name} 뺐어요`, () => {
        if (f.scope === 'day') S.put(`skip:${ui.date}:${e.key}`, 'skip', {});
        else endRoutine('routine', e.routineId, ui.date);
      });
    });
  },
  topping: (_, el) => {
    const e = entry(el.dataset.k);
    const repeats = e.source === 'daily' || e.source === 'cycle';
    openDialog(`<h2>${esc(e.name)}에 섞을 토핑</h2>
      ${repeats ? '<div class="row scope"><button type="button" class="on" data-a="topscope" data-v="0" aria-pressed="true">오늘만</button><button type="button" data-a="topscope" data-v="1" aria-pressed="false">매일</button></div>' : ''}
      <div class="row">${C.items(X).filter(i => i.type === 'topping').map(i => toppingsOf(e).some(t => t.itemId === i.key)
        ? `<button type="button" disabled>${esc(i.name)} (이미 있음)</button>`
        : `<button type="button" data-a="toppick" data-v="${i.key}" aria-pressed="false">${esc(i.name)}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button type="button" class="primary" data-a="addtop" data-k="${esc(e.key)}" disabled>추가</button></div>
      ${e.log ? '<p class="muted">이미 체크한 칸이라 넣는 토핑도 먹은 것으로 기록돼요.</p>' : ''}
      ${e.source === 'cycle' ? '<p class="muted">가루약 쉬는 날에는 이 토핑도 안 보여요.</p>' : ''}`);
  },
  topscope: (_, el) => {
    for (const b of $('#dlg').querySelectorAll('[data-a=topscope]')) { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el); }
  },
  addtop: (_, el) => {
    const e = entry(el.dataset.k);
    const have = new Set(toppingsOf(e).map(t => t.itemId)); // 창을 연 사이 다른 가족이 넣었을 수 있다
    const daily = $('#dlg [data-a=topscope][data-v="1"]')?.classList.contains('on');
    for (const b of [...$('#dlg').querySelectorAll('[data-a=toppick][aria-pressed=true]')]) {
      if (have.has(b.dataset.v)) continue;
      const t = { itemId: b.dataset.v, slot: e.slot, amount: C.item(X, b.dataset.v).dose, parent: e.key };
      // 오늘만 뺐던 매일 토핑을 "매일"로 다시 넣으면 되살린다. "오늘만"이면 되살리지 않고 오늘 것만 새로 넣는다
      const old = C.rows(S.index(), 'routine').find(r => r.parent === e.key && r.itemId === t.itemId && r.from <= ui.date && (!r.to || r.to >= ui.date));
      if (old && daily) { S.del(`skip:${ui.date}:${t.itemId}-${old.slot}-r-${old.id}`); continue; }
      if (!daily) { S.put(uid('once'), 'once', { date: ui.date, ...t }); continue; }
      // 뒤 날짜에 이미 넣어 둔 같은 토핑은 지워야 그날부터 두 개가 되지 않는다
      for (const r of C.rows(S.index(), 'routine')) if (r.parent === e.key && r.itemId === t.itemId && r.from > ui.date) S.del(r.id);
      S.put(uid('routine'), 'routine', { ...t, from: ui.date, to: null });
    }
    // 이미 먹인 칸에 넣은 토핑은 같은 시각의 기록을 남겨 재고에서도 뺀다
    if (e.log?.status === 'done') for (const t of C.dayEntries(S.index(), ui.date, today)) {
      if (t.parent === e.key && !t.log && !have.has(t.itemId)) saveLog(t, { at: e.log.at, created: e.log.created });
    }
    $('#dlg').close();
  },
  // 보고 있는 날짜부터, 매일 붙는 것까지 뺀다. 지난 기록은 남는다
  topclear: (_, el) => {
    const e = entry(el.dataset.k);
    undoable(`${e.name} 토핑을 모두 뺐어요`, () => moveToppings(e.key, null, ui.date));
  },
  // 토핑은 여러 개를 골라 한 번에 붙인다
  toppick: (_, el) => {
    el.setAttribute('aria-pressed', el.classList.toggle('on'));
    el.textContent = (el.classList.contains('on') ? '✓ ' : '') + el.textContent.replace('✓ ', '');
    const n = $('#dlg').querySelectorAll('[data-a=toppick].on').length;
    const add = $('#dlg [data-a=addtop]');
    add.disabled = !n;
    add.textContent = n ? `${n}개 추가` : '추가';
  },
  item: v => {
    const i = v ? C.item(X, v) : { name: '', type: 'topping', unit: '개', dose: 1 };
    openDialog(`<h2>${v ? '항목 수정' : '새 항목'}</h2>${field('이름', 'name', i.name, 'required')}
      ${select('종류', 'type', Object.entries(TYPES), i.type)}<div id="qty" ${noQty(i.type) ? 'hidden' : ''}>${field('단위(알, 포, g, mL, 캔)', 'unit', i.unit)}
      ${field('1회 양 (남은 양 계산에만 사용)', 'dose', i.dose, NUM + ' required')}</div>
      ${C.isCan(i) ? field('한 끼에 먹는 양(베스킨라빈스 스푼)', 'spoon', i.spoon || C.SPOONS_PER_MEAL, NUM + ' required') + field('1스푼 무게(g)', 'spoonG', i.spoonG || C.SPOON_G, NUM + ' required') + field('1캔 용량(g)', 'canG', i.canG || C.CAN_G, NUM + ' required') : ''}
      <div id="pack" ${i.type === 'fluid' ? '' : 'hidden'}>${field('1팩 용량(mL)', 'packSize', i.packSize || 500, 'type="number" min="1"')}<p class="muted">수액의 1회 양은 합친 양이에요. (35mL씩 2번이면 70)</p></div>
      ${v ? '<button type="button" class="danger" data-a="itemdel" data-v="' + v + '">이 항목 삭제</button>' : ''}`, f => {
      const key = v || Date.now().toString(36);
      if (f.type === 'fluid') f.unit = 'mL';
      if (C.FIXED_TYPES.includes(f.type)) { f.unit = C.FIXED_UNITS[f.type]; f.dose = 1; }
      S.put('item:' + key, 'item', { ...i, key, name: f.name, type: f.type, unit: f.unit, dose: +f.dose, packSize: +f.packSize, order: i.order ?? Date.now(), ...(f.spoon !== undefined && { spoon: +f.spoon, spoonG: +f.spoonG, canG: +f.canG || 0 }) });
      if (!v || +f.dose === i.dose) return;
      for (const kind of ['routine', 'cycle', 'once']) for (const { id, ts, by, ...r } of C.rows(X, kind)) {
        const current = kind === 'once' ? r.date >= today : !r.to || r.to >= today;
        if (r.itemId === key && current && r.amount === i.dose) S.put(id, kind, { ...r, amount: +f.dose });
      }
    });
  },
  itemdel: v => {
    undoable('항목을 삭제했어요', () => {
      for (const kind of ['routine', 'cycle']) C.rows(X, kind).filter(r => r.itemId === v).forEach(r => endRoutine(kind, r.id, today));
      S.del('item:' + v);
    });
    $('#dlg').close();
  },
  stock: (v, el) => {
    const i = C.item(X, v), type = el.dataset.t, can = C.isCan(i);
    openDialog(`<h2>${esc(i.name)} ${type === 'set' ? '지금 남은 양' : '새로 받은 양'}</h2>${packSize(i) ? `<p class="muted">1팩은 ${packSize(i)}mL예요. 반쯤 쓴 팩은 0.5로 적어주세요.</p>` : ''}${can ? '<p class="muted">캔 수로 적어주세요. 반쯤 남은 캔은 0.5예요. 먹일 때마다 스푼만큼 줄어요.</p>' : ''}${field(packSize(i) ? '팩 수' : can ? '캔 수' : `양(${esc(i.unit)})`, 'qty', '', NUM + ' required')}${can ? field('1캔 용량(g) — a/d캔은 156g', 'canG', i.canG || C.CAN_G, 'type="number" step="1" min="1" inputmode="numeric" required') : ''}`,
      f => {
        if (can) S.put('item:' + v, 'item', { ...C.get(S.index(), 'item:' + v), canG: +f.canG });
        S.put(uid('stock'), 'stock', { itemId: v, type, qty: +f.qty * (packSize(i) || 1), at: Date.now() });
      });
  },
  cycle: v => {
    const c = v ? C.get(X, v) : { itemId: 'powder', amount: 1, slots: ['morning', 'evening'] };
    openDialog(`<h2>가루약 주기</h2><p class="muted">${C.ON_DAYS}일 먹고 ${C.OFF_DAYS}일 쉬는 것을 반복해요.</p>
      ${select('약', 'itemId', C.items(X).filter(i => i.type === 'powder').map(i => [i.key, i.name]), c.itemId)}
      ${field('복용을 시작하는 날', 'from', today, 'type="date" required')}
      ${C.slots(X).map(s => `<label><input type="checkbox" name="s_${s.key}" ${c.slots.includes(s.key) ? 'checked' : ''}>${esc(s.name)}에 복용</label>`).join('')}
      ${v ? select('처리', 'op', [['change', '바꾸기'], ['stop', '이 날부터 중단']]) : ''}`, f => {
      const id = uid('cycle'), slots = C.slots(X).map(s => s.key).filter(k => f['s_' + k]);
      if (v) endRoutine('cycle', v, f.from, f.op === 'stop' ? null : slot => slots.includes(slot) && { key: `${f.itemId}-${slot}-c-${id}`, slot });
      if (f.op !== 'stop') S.put(id, 'cycle', { itemId: f.itemId, amount: 1, slots,
        from: f.from, to: null, onDays: C.ON_DAYS, offMin: C.OFF_DAYS, offMax: C.OFF_DAYS });
    });
  },
  // 오늘부터 주기를 없애고 지난 기록은 남긴다
  cycledel: v => {
    undoable('가루약 주기를 삭제했어요', () => endRoutine('cycle', v, today));
  },
  // 끝난 주기를 완전히 지워 달력의 가루·단약 표시를 없앤다 (체크한 기록은 남는다)
  cyclepurge: v => {
    undoable('지난 주기를 지웠어요', () => S.del(v));
  },
  holiday: () => {
    const s = C.settings(X);
    openDialog(`<h2>병원 휴무일</h2>${[...'일월화수목금토'].map((d, i) => `<label><input type="checkbox" name="w${i}" ${s.closedDays.includes(i) ? 'checked' : ''}>매주 ${d}요일</label>`).join('')}
      ${field('휴무 날짜 (쉼표로 구분, 예: 2027-01-01)', 'holidays', s.holidays.join(', '))}`, f =>
      S.put('settings', 'settings', { ...C.get(S.index(), 'settings'), closedDays: [0, 1, 2, 3, 4, 5, 6].filter(i => f['w' + i]), holidays: f.holidays.match(/\d{4}-\d{2}-\d{2}/g) || [] }));
  },
  slotsplit: () => openDialog(`<h2>아침·점심·저녁 나누기</h2><p class="muted">체크한 시각이 어느 칸에 들어갈지 정해요. 아침은 하루가 바뀌는 시각부터이고, 저녁은 다음 날 그 시각 전까지예요. 가족 모두에게 적용돼요.</p>
    ${select('점심 시작', 'noonStart', [9, 10, 11, 12, 13, 14].map(h => [h, clockText(h)]), C.settings(X).noonStart)}
    ${select('저녁 시작', 'eveStart', [15, 16, 17, 18, 19, 20, 21].map(h => [h, clockText(h)]), C.settings(X).eveStart)}`,
    f => S.put('settings', 'settings', { ...C.settings(S.index()), noonStart: +f.noonStart, eveStart: +f.eveStart })),
  daystart: () => openDialog(`<h2>하루가 바뀌는 시각</h2><p class="muted">이 시각 전에 챙긴 것은 전날 기록이 되고, 아침 칸은 이 시각부터예요. 가족 모두에게 적용돼요.</p>
    ${select('시각', 'dayStart', [0, 1, 2, 3, 4, 5, 6, 7, 8].map(h => [h, hourText(h)]), C.settings(X).dayStart)}`,
    f => S.put('settings', 'settings', { ...C.settings(S.index()), dayStart: +f.dayStart })),
  walkmin: v => { $('#walk [name=minutes]').value = v; formDirty = true; },
  walkdel: v => undoable('산책 기록을 지웠어요', () => S.del(v)),
  report: () => { ui.tab = 'report'; scrollTo(0, 0); },
  print: () => print(),
  name: () => askName(),
  startnew: () => { S.startEmpty(); $('#dlg').close(); },
  startsample: () => { S.keepSample(); $('#dlg').close(); },
  create: async () => { if (!S.state.name) return askName(); await S.createFamily(); },
  join: () => {
    if (!S.state.name) return askName();
    const code = new URLSearchParams(location.hash.slice(1)).get('join') || '';
    openDialog(`<h2>가족 참여</h2><p class="muted">참여하면 이 휴대폰의 기록은 가족의 기록으로 바뀝니다.</p>${field('가족 코드', 'code', code, 'required')}`,
      f => S.joinFamily(f.code).catch(e => alert(e.message)));
  },
  invite: async () => {
    const url = `${location.origin}${location.pathname}#join=${S.state.family.code}`;
    try { await navigator.clipboard.writeText(url); alert('복사했어요. 가족에게만 보내세요.'); }
    catch { prompt('이 주소를 복사하세요', url); }
  },
  ics: () => download('돌봄일정.ics', ics(), 'text/calendar'),
  export: () => download(`돌봄백업-${today}.json`, JSON.stringify({ app: 'dogcare', records: Object.values(S.state.records) }), 'application/json'),
  import: () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json' });
    input.onchange = async () => {
      try {
        const data = JSON.parse(await input.files[0].text());
        if (data.app !== 'dogcare') throw new Error();
        if (!confirm('백업 내용으로 덮어쓸까요? 가족에게도 반영됩니다.')) return;
        for (const r of data.records) S.put(r.id, r.kind, r.data, r.deleted);
      } catch { alert('백업 파일을 읽을 수 없어요.'); }
    };
    input.click();
  },
};

// 시작일 전날까지만 유지 (과거 기록 보존)
// next(시간대)가 새 항목을 알려주면 붙어 있던 토핑을 옮기고, 없으면 함께 끝낸다
function endRoutine(kind, id, from, next) {
  const r = C.get(S.index(), id);
  if (r.from >= from) S.del(id);
  else S.put(id, kind, { ...r, to: C.addDays(from, -1) });
  for (const slot of kind === 'routine' ? [r.slot] : r.slots) {
    const oldKey = `${r.itemId}-${slot}-${kind === 'routine' ? 'r' : 'c'}-${id}`;
    const target = next && next(slot);
    if (target) moveLogs(oldKey, target, from);
    moveToppings(oldKey, target, from);
  }
}
// 이미 먹인 기록을 옮기지 않으면 같은 약이 미체크로 다시 나타나 두 번 먹일 수 있다
function moveLogs(oldKey, target, from) {
  for (const { id, ts, by, ...l } of C.rows(S.index(), 'log')) {
    if (l.key !== oldKey || l.date < from) continue;
    S.del(id);
    S.put(`log:${l.date}:${target.key}`, 'log', { ...l, key: target.key, slot: target.slot, ...(target.parent && { parent: target.parent }) });
  }
}
function moveToppings(oldKey, target, from) {
  const x = S.index();
  for (const { id, ts, by, ...t } of C.rows(x, 'routine')) {
    if (t.parent !== oldKey || (t.to && t.to < from)) continue;
    const start = t.from > from ? t.from : from;
    const newId = uid('routine');
    endRoutine('routine', id, start, target && (() => ({ key: `${t.itemId}-${target.slot}-r-${newId}`, slot: target.slot, parent: target.key })));
    if (target) S.put(newId, 'routine', { ...t, slot: target.slot, parent: target.key, from: start });
  }
  for (const { id, ts, by, ...t } of C.rows(x, 'once')) {
    if (t.parent !== oldKey || t.date < from) continue;
    if (target) {
      S.put(id, 'once', { ...t, slot: target.slot, parent: target.key });
      moveLogs(id, { key: id, slot: target.slot, parent: target.key }, t.date);
    } else S.del(id);
  }
}

function ics() {
  const stamp = d => d.replace(/-/g, '');
  const text = s => String(s).replace(/([\\;,])/g, '\\$1');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//dogcare//KO'];
  const ev = (id, start, title) => out.push('BEGIN:VEVENT', `UID:${id}@dogcare`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, start,
    `SUMMARY:${text(title)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(title)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
  for (let i = 0; i < 30; i++) {
    const d = C.addDays(today, i);
    const es = C.dayEntries(X, d, today);
    for (const s of C.slots(X)) {
      const names = es.filter(e => e.slot === s.key && !e.log && e.type !== 'poop').map(e => e.name);
      if (names.length) ev(`${d}-${s.key}`, `DTSTART:${stamp(d)}T${s.time.replace(':', '')}00`, `${s.name}: ${names.join(', ')}`);
    }
  }
  const h = C.hospitalVisit(X, today);
  if (h) ev('hospital', `DTSTART:${stamp(h.date)}T090000`, '병원 방문 (약 받기)');
  return [...out, 'END:VCALENDAR'].join('\r\n');
}

// 초대 링크로 들어온 경우 참여 창 열기
function inviteJoin() {
  if (S.cloudReady && !S.state.family && location.hash.startsWith('#join=')) setTimeout(() => actions.join(), 0);
}

// 처음 설치한 사람에게: 새 체크리스트로 시작할지, 예시 항목으로 시작할지
function askStart() {
  if (!S.state.setup || S.state.family) return;
  openDialog(`<h2>어떻게 시작할까요?</h2>
    <p class="muted">우리 강아지에 맞게 항목을 직접 만들 수 있어요.</p>
    <div class="col"><button class="primary" data-a="startnew">새 체크리스트 만들기</button>
    <p class="muted">비어 있는 체크리스트로 시작해요. 아침·점심·저녁 칸에서 항목을 직접 만들어요.</p>
    <button data-a="startsample">예시 항목으로 시작</button>
    <p class="muted">식전약·식후약·밥·토핑 등이 미리 들어 있어요. 필요 없으면 지우면 돼요.</p>
    <button data-a="join">가족 코드로 참여</button></div>`);
}

function askName() {
  openDialog(`<h2>누구신가요?</h2><p class="muted">기록에 표시할 이름이에요.</p>${field('이름 (예: 엄마, 아빠)', 'name', S.state.name, 'required maxlength="10"')}`,
    f => { S.state.name = f.name.trim(); S.persist(); render(); location.hash.startsWith('#join=') ? inviteJoin() : askStart(); });
}

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-a]');
  if (!el) return;
  // ⋯ 창에서 고른 경우에는 창을 닫고 이어서 처리한다
  if (['missed', 'remove', 'time'].includes(el.dataset.a) && el.closest('#dlg')) $('#dlg').close();
  try { await actions[el.dataset.a](el.dataset.v, el); }
  catch (e) { alert(e.message); }
  render();
});
document.addEventListener('submit', async ev => {
  if (ev.target.id === 'health') {
    ev.preventDefault();
    S.put('health:' + ui.date, 'health', { ...C.get(X, 'health:' + ui.date), date: ui.date, ...Object.fromEntries(new FormData(ev.target)) });
    formDirty = false; document.activeElement?.blur(); render(); alert('저장했어요.');
  }
  if (ev.target.id === 'walk') {
    ev.preventDefault();
    const f = new FormData(ev.target);
    S.put(uid('walk'), 'walk', { date: ui.date, at: f.get('at'), minutes: +f.get('minutes') });
    ev.target.reset();
    document.activeElement?.blur();
    // 위의 건강 입력을 저장하기 전이면 그대로 둔다
    formDirty = [...document.querySelectorAll('#health input, #health select')]
      .some(el => el.options ? ![...el.options].find(o => o.selected).defaultSelected && el.value !== '' : el.value !== el.defaultValue);
    render();
  }
  if (ev.target.id === 'push') {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const prefs = Object.fromEntries(['meds', 'remind', 'stock', 'hospital'].map(k => [k, f.has(k)]));
    try { await S.savePush(prefs); formDirty = false; alert('알림을 켰어요.'); } catch (e) { alert(e.message); }
  }
});
for (const type of ['input', 'change']) $('#view').addEventListener(type, ev => { if (ev.target.closest('form')) formDirty = true; });
$('#dlg').addEventListener('close', () => render());
// 새 항목 창: 종류를 직접 고르기 전까지는 이름에 맞춰 바꾼다
$('#dlg').addEventListener('input', ev => {
  const kind = $('#dlg [name=kind]');
  if (!kind) return;
  if (ev.target === kind) kind.dataset.picked = '1';
  else if (!kind.dataset.picked) kind.value = C.guessType(ev.target.value);
});
$('#dlg').addEventListener('change', ev => {
  if (ev.target.name !== 'type') return;
  $('#qty').hidden = noQty(ev.target.value);
  $('#pack').hidden = ev.target.value !== 'fluid';
});

S.onChange(render);
render();
if (!S.state.name) askName(); else if (location.hash.startsWith('#join=')) inviteJoin(); else askStart();
purgeStock();
S.connect().then(purgeStock);
setInterval(render, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// 홈 화면 앱은 꺼지지 않고 이어지므로, 돌아올 때 게시된 파일이 바뀌었으면 새로 불러온다
const version = () => Promise.all(['index.html', 'style.css', 'js/app.js', 'js/core.js', 'js/store.js']
  .map(f => fetch(f, { method: 'HEAD', cache: 'no-store' }).then(r => r.ok ? r.headers.get('etag') || r.headers.get('last-modified') : '')))
  .then(v => v.join(), () => ''); // 인터넷이 끊겨 있으면 확인하지 않는다
let loaded = '';
version().then(v => { loaded = v; });
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  const now = await version();
  if (!loaded) loaded = now;
  // 입력하던 내용이 있으면 다음에 돌아올 때 적용한다
  else if (now && now !== loaded && !formDirty && !$('#dlg').open) location.reload();
});
