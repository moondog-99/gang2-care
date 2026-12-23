// 일정·재고 계산 (화면과 알림 서버가 같은 파일을 사용)
export const DAY = 86400000;
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
export const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay();
// 날짜는 항상 한국 시간 기준 (알림 서버와 동일). 하루가 바뀌는 시각은 설정에서 고른다(기본 새벽 5시): 그 전에 챙긴 것은 전날 기록
export const DAY_START = 5;
let dayStart = DAY_START; // index() 가 가족 설정값으로 맞춘다
export const dayStartHour = () => dayStart;
// 점심·저녁 칸이 시작하는 시각. 설정에 없으면 통상 기준(점심 11시, 저녁 17시)
export const NOON_START = 11, EVE_START = 17;
let noonStart = NOON_START, eveStart = EVE_START;
const hhmm = h => String(h).padStart(2, '0') + ':00';
export const localDate = (t = Date.now()) => new Date(t + (9 - dayStart) * 3600000).toISOString().slice(0, 10);

export const MED_TYPES = ['pre', 'post', 'powder'];
export const HOSPITAL_TYPES = ['pre', 'post', 'powder', 'fluid'];
// 남은 양은 약, 수액, 영양캔만 계산한다
export const tracked = it => !!it && ([...MED_TYPES, 'fluid'].includes(it.type) || it.key === 'can');
const ORDER = { pre: 1, food: 2, topping: 3, powder: 4, post: 5, eye: 6, fluid: 7, etc: 8, poop: 9 };

// 새 항목의 이름을 보고 종류를 짐작한다. 위에서부터 먼저 맞는 것. 모르면 기타(체크만)
const NAME_TYPES = [
  ['eye', /안약|점안|안연고|눈물/],
  ['fluid', /수액/],
  ['poop', /똥|대변|배변|응가/],
  ['pre', /식전.*약/],
  ['powder', /가루약/],
  ['post', /약(?!간)/],
  ['food', /밥|사료|죽$|식사/],
  ['topping', /토핑|간식|캔|치즈|고구마|호박|당근|브로콜리|양배추|두부|사과|바나나|블루베리|닭|오리|고기|연어|참치|생선|황태|북어|계란|달걀|노른자|요거트|요구르트|우유|츄르|육포|트릿|껌|파우치/],
];
export const guessType = name => {
  const n = name.replace(/\s/g, '').replace(/치약/g, '');
  return NAME_TYPES.find(([, re]) => re.test(n))?.[0] || 'etc';
};

export function defaults(today) {
  const out = [];
  const add = (id, kind, data) => out.push({ id, kind, data, ts: 1, by: '', deleted: false });
  [['morning', '아침', '08:00'], ['noon', '점심', '13:00'], ['evening', '저녁', '19:00']]
    .forEach(([k, name, time], i) => add('slot:' + k, 'slot', { key: k, name, time, order: i }));
  [['pre', '식전약', 'pre', '알'], ['post', '식후약', 'post', '알'], ['powder', '가루약', 'powder', '포'],
   ['eye1', '안약 1', 'eye', '방울'], ['eye2', '안약 2', 'eye', '방울'], ['eye3', '안약 3', 'eye', '방울'],
   ['fluid', '수액', 'fluid', 'mL'], ['food', '밥(사료)', 'food', 'g'],
   ['cheese', '치즈', 'topping', '개'], ['sweetpotato', '고구마', 'topping', 'g'],
   ['chicken', '닭가슴살', 'topping', 'g'], ['can', '영양캔', 'topping', '캔'], ['poop', '똥', 'poop', '번']]
    .forEach(([k, name, type, unit], i) => add('item:' + k, 'item', { key: k, name, type, unit, dose: k === 'fluid' ? 70 : 1, order: i, ...(k === 'fluid' && { packSize: 500 }) }));
  for (const item of ['pre', 'post']) for (const slot of ['morning', 'evening'])
    add(`routine:${item}-${slot}`, 'routine', { itemId: item, slot, amount: 1, from: today, to: null });
  return out;
}

// records(배열)를 종류별로 묶는다
export function index(records) {
  const x = { byId: new Map(), kinds: {}, cache: new Map() };
  for (const r of records) x.byId.set(r.id, r);
  for (const r of x.byId.values()) {
    if (!r.deleted) (x.kinds[r.kind] ||= []).push(r);
  }
  dayStart = get(x, 'settings')?.dayStart ?? DAY_START;
  noonStart = get(x, 'settings')?.noonStart ?? NOON_START;
  eveStart = get(x, 'settings')?.eveStart ?? EVE_START;
  return x;
}
const list = (x, kind) => x.kinds[kind] || [];
export const rows = (x, kind) => list(x, kind).map(r => ({ id: r.id, ts: r.ts, by: r.by, ...r.data }));
export const get = (x, id) => { const r = x.byId.get(id); return r && !r.deleted ? r.data : null; };
export const slots = x => rows(x, 'slot').sort((a, b) => a.time.localeCompare(b.time));
export const items = x => rows(x, 'item').sort((a, b) => a.order - b.order);
export const item = (x, key) => get(x, 'item:' + key);
const active = (r, d) => r.from <= d && (!r.to || d <= r.to);

// 가루약 주기: 복용 onDays → 단약 offMin~offMax (단약 offMin+1일째부터 가족이 선택)
export function cycleDay(x, c, date, today) {
  if (date < c.from) return null;
  const key = `cyc|${c.id}|${today}`;
  let m = x.cache.get(key);
  if (!m) x.cache.set(key, m = { map: new Map(), next: c.from, onLeft: c.onDays, rest: 0 });
  while (m.next <= date) {
    const d = m.next;
    let res;
    if (m.onLeft > 0) {
      m.onLeft--; m.rest = 0; res = { status: 'on' };
    } else {
      const n = m.rest + 1;
      const dec = get(x, `decision:${c.id}:${d}`);
      const start = () => { m.onLeft = c.onDays - 1; m.rest = 0; };
      const rest = status => { m.rest = n; res = { status, n, over: n > c.offMax }; };
      if (n <= c.offMin) rest('rest');
      else if (dec?.choice === 'start') { start(); res = { status: 'on', canRest: true, restDays: n - 1 }; }
      else if (dec?.choice === 'rest') rest('rest');
      else if (n === c.offMin + 1 && d < today) rest('rest');
      else if (n === c.offMin + 1 && d === today) {
        res = { status: 'pending', n };
        // 이후 날짜는 "단약 offMin일" 기준으로 예상
        m.map.set(d, res); m.next = addDays(d, 1); m.onLeft = c.onDays - 1; m.rest = 0;
        continue;
      }
      else { start(); res = { status: 'on', canRest: d >= today, restDays: n - 1 }; }
    }
    m.map.set(d, res);
    m.next = addDays(d, 1);
  }
  return m.map.get(date);
}

export function cyclesOn(x, date, today) {
  return rows(x, 'cycle').filter(c => active(c, date) && item(x, c.itemId))
    .map(c => ({ cycle: c, ...cycleDay(x, c, date, today) }));
}

function logsByDate(x) {
  let m = x.cache.get('logs');
  if (!m) {
    x.cache.set('logs', m = new Map());
    for (const l of rows(x, 'log')) (m.get(l.date) || m.set(l.date, []).get(l.date)).push(l);
  }
  return m;
}

// 식전약·식후약·가루약은 항상 1회 1알(포), 하루 2번
export const FIXED_UNITS = { pre: '알', post: '알', powder: '포' };
export const FIXED_TYPES = Object.keys(FIXED_UNITS);
export function dayEntries(x, date, today) {
  const out = new Map();
  const put = e => {
    const it = item(x, e.itemId);
    if (it && !get(x, `skip:${date}:${e.key}`)) out.set(e.key, { ...e, name: it.name, unit: it.unit, type: it.type, ...(FIXED_TYPES.includes(it.type) && { amount: 1, unit: FIXED_UNITS[it.type] }) });
  };
  for (const r of rows(x, 'routine')) if (active(r, date))
    put({ key: `${r.itemId}-${r.slot}-r-${r.id}`, itemId: r.itemId, slot: r.slot, amount: r.amount, source: 'daily', routineId: r.id, parent: r.parent });
  for (const c of cyclesOn(x, date, today)) if (c.status === 'on')
    for (const slot of c.cycle.slots)
      put({ key: `${c.cycle.itemId}-${slot}-c-${c.cycle.id}`, itemId: c.cycle.itemId, slot, amount: c.cycle.amount, source: 'cycle', routineId: c.cycle.id });
  for (const o of rows(x, 'once')) if (o.date === date)
    put({ key: o.id, itemId: o.itemId, slot: o.slot, amount: o.amount, source: 'once', onceId: o.id, parent: o.parent });

  // 과거 기록은 루틴이 바뀌어도 그대로 보존
  for (const l of logsByDate(x).get(date) || []) {
    const e = out.get(l.key) || { key: l.key, itemId: l.itemId, slot: l.slot, source: 'log', type: l.type, unit: l.unit, parent: l.parent };
    out.set(l.key, { ...e, name: l.name, amount: l.amount, log: l });
  }
  // 밥·약에 섞는 토핑은 붙어 있는 항목이 있는 날에만 나온다
  return [...out.values()].filter(e => !e.parent || e.log || out.has(e.parent)).sort((a, b) => (ORDER[a.type] - ORDER[b.type]) || a.name.localeCompare(b.name, 'ko'));
}

// 시각이 속한 시간대: 아침 하루 시작~점심 전, 점심 점심 시작~저녁 전, 저녁 저녁 시작~다음 날 하루 시작 전
export const slotAt = t => t >= hhmm(dayStart) && t < hhmm(noonStart) ? 'morning' : t >= hhmm(noonStart) && t < hhmm(eveStart) ? 'noon' : 'evening';
// 체크 화면에서 보여줄 시간대. 완료한 것은 완료 시각의 시간대로 옮긴다 (저장된 시간대는 그대로).
// 지난 날짜를 나중에 체크한 것은 그 시각에 먹인 것이 아니므로 옮기지 않는다
export function shownSlot(e, date) {
  const l = e.log;
  if (l?.status !== 'done') return e.slot;
  return localDate(l.created) === date ? slotAt(l.at) : e.slot;
}

// 빠뜨렸는지 따질 항목. 체크한 것은 모두 세고, 체크하지 않은 것 중에서는
// 똥(안 누는 때도 있음)과, 그날 이미 한 번 맞은 수액(하루 1번이면 됨)을 뺀다
export function due(es) {
  const fluid = es.some(e => e.type === 'fluid' && e.log?.status === 'done');
  return es.filter(e => e.log || (e.type !== 'poop' && !(fluid && e.type === 'fluid')));
}

export function dayStatus(x, date, today) {
  const es = due(dayEntries(x, date, today));
  if (!es.length) return 'none';
  if (es.some(e => e.log?.status === 'missed')) return 'missed';
  const done = es.filter(e => e.log?.status === 'done').length;
  return done === es.length ? 'done' : done ? 'partial' : 'todo';
}

// 재고를 센 시점 이후의 추가분과 사용분을 반영
export function stockLeft(x, key) {
  if (!tracked(item(x, key))) return null;
  const st = rows(x, 'stock').filter(s => s.itemId === key).sort((a, b) => a.at - b.at);
  const base = st.filter(s => s.type === 'set').pop();
  if (!base) return null;
  let left = base.qty;
  for (const s of st) if (s.type === 'add' && s.at >= base.at) left += s.qty;
  for (const l of rows(x, 'log')) {
    if (l.itemId !== key) continue;
    if (l.status === 'missed' && !l.wasted) continue;
    // 지난 날짜를 나중에 체크하면 그 날짜의 사용으로 계산
    const used = localDate(l.created) === l.date ? l.created : Date.parse(addDays(l.date, 1) + 'T00:00:00+09:00') + dayStart * 3600000 - 60000;
    if (used > base.at) left -= l.amount;
  }
  return Math.round(left * 100) / 100;
}

// 처음으로 모자라는 날짜
export function runOut(x, key, today) {
  let left = stockLeft(x, key);
  if (left === null) return null;
  for (let i = 0; i <= 365; i++) {
    const d = addDays(today, i);
    const pending = cyclesOn(x, d, today).filter(c => c.status === 'pending')
      .flatMap(c => c.cycle.slots.map(() => ({ itemId: c.cycle.itemId, amount: c.cycle.amount })));
    for (const e of [...dayEntries(x, d, today), ...pending]) {
      if (e.itemId !== key || e.log) continue;
      if (left < e.amount - 1e-9) return d;
      left -= e.amount;
    }
  }
  return null;
}

export const settings = x => ({ closedDays: [], holidays: [], dayStart: DAY_START, noonStart: NOON_START, eveStart: EVE_START, ...get(x, 'settings') });

export function warnings(x, today) {
  const out = [];
  for (const it of items(x)) {
    if (it.type === 'fluid') {
      // 수액은 놓는 횟수가 일정하지 않아 날짜 대신 남은 양으로 경고 (1팩 이하)
      const left = stockLeft(x, it.key);
      if (left !== null && left <= (Number(it.packSize) || 500)) out.push({ kind: 'low', itemId: it.key, name: it.name, left });
    } else if (tracked(it)) {
      const d = runOut(x, it.key, today);
      if (d && diffDays(today, d) <= 5) out.push({ kind: 'stock', itemId: it.key, name: it.name, date: d, days: diffDays(today, d) });
    }
  }
  return out;
}

export function hospitalVisit(x, today) {
  const list = items(x).filter(i => HOSPITAL_TYPES.includes(i.type))
    .map(i => ({ name: i.name, out: runOut(x, i.key, today) })).filter(i => i.out)
    .sort((a, b) => a.out.localeCompare(b.out));
  if (!list.length) return null;
  const { closedDays, holidays } = settings(x);
  const closed = d => closedDays.includes(weekday(d)) || holidays.includes(d);
  let date = addDays(list[0].out, -1);
  if (date < today) date = today;
  const planned = date;
  while (date > today && closed(date)) date = addDays(date, -1);
  return { date, moved: planned !== date, closed: closed(date), name: list[0].name, out: list[0].out, days: diffDays(today, date) };
}
