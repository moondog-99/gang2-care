// 휴대폰 저장 + 가족 공유(Supabase)
import { SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY } from '../config.js';
import * as C from './core.js';

const KEY = 'dogcare-v1';
const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
export const state = saved || { records: {}, dirty: {}, name: '', family: null, prefs: {}, setup: true }; // setup: 처음 설치해서 시작 방식을 아직 안 고름
if (!saved) for (const r of C.defaults(C.localDate())) state.records[r.id] = r;
for (const r of C.defaults(C.localDate())) if (r.kind === 'item') state.records[r.id] ||= r;

export const cloudReady = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
export const pushReady = !!VAPID_PUBLIC_KEY; // 알림 키가 없으면 알림 켜기를 보여주지 않는다
export const net = { online: navigator.onLine, connected: false, error: '' };
let sb = null, channel = null, listener = () => {};
export const onChange = f => { listener = f; };
export const persist = () => localStorage.setItem(KEY, JSON.stringify(state));
export const index = () => C.index(Object.values(state.records));
const changed = () => { persist(); listener(); };

export function put(id, kind, data, deleted = false, by = state.name) { // by: 되돌릴 때 원래 기록한 사람을 지킨다
  const ts = Math.max(Date.now(), (state.records[id]?.ts || 0) + 1);
  state.records[id] = { id, kind, data, ts, by, deleted };
  state.dirty[id] = true;
  changed();
  flush();
}
export function del(id) {
  const r = state.records[id];
  if (r) put(id, r.kind, r.data, true);
}

function merge(r) {
  const mine = state.records[r.id];
  if (mine && mine.ts > r.ts && mine.ts > 1) return false;
  state.records[r.id] = { id: r.id, kind: r.kind, data: r.data, ts: Number(r.ts), by: r.by_name, deleted: r.deleted };
  delete state.dirty[r.id];
  return true;
}

let flushing = false;
export async function flush() {
  if (!sb || !state.family || flushing || !navigator.onLine) return;
  flushing = true;
  try {
    let ids = Object.keys(state.dirty);
    while (ids.length) {
      const batch = ids.slice(0, 200).map(id => state.records[id]);
      const { error } = await sb.from('records').upsert(batch.map(r => (
        { family_id: state.family.id, id: r.id, kind: r.kind, data: r.data, ts: r.ts, by_name: r.by, deleted: r.deleted })),
        { onConflict: 'family_id,id' });
      if (error) throw error;
      for (const r of batch) if (state.records[r.id].ts === r.ts) delete state.dirty[r.id];
      persist();
      ids = Object.keys(state.dirty);
    }
    net.error = '';
  } catch (e) { net.error = e.message; }
  flushing = false;
  listener();
}

export async function pull() {
  if (!sb || !state.family) return;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('records').select('*').eq('family_id', state.family.id).order('id').range(from, from + 999);
    if (error) { net.error = error.message; break; }
    data.forEach(merge);
    if (data.length < 1000) break;
  }
  changed();
}

async function client() {
  if (sb) return sb;
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  const c = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data } = await c.auth.getSession();
  if (!data.session) {
    const { error } = await c.auth.signInAnonymously();
    if (error) throw error;
  }
  return sb = c;
}

export async function connect() {
  if (!cloudReady || !state.family || !navigator.onLine) return listener();
  try {
    await client();
    if (channel) await sb.removeChannel(channel);
    channel = sb.channel('family')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `family_id=eq.${state.family.id}` },
        p => { if (p.new?.id && merge(p.new)) changed(); })
      .subscribe(s => { net.connected = s === 'SUBSCRIBED'; listener(); });
    await pull();
    await flush();
  } catch (e) { net.error = e.message; listener(); }
}

// 새 체크리스트: 미리 들어 있는 항목과 매일 루틴을 치우고 아침·점심·저녁 칸만 남긴다
export function startEmpty() {
  for (const r of C.defaults(C.localDate())) if (r.kind === 'item' || r.kind === 'routine') state.records[r.id] = { ...r, ts: 2, deleted: true };
  state.setup = false;
  changed();
}
export function keepSample() { state.setup = false; persist(); }

export async function createFamily() {
  await client();
  state.setup = false;
  const { data, error } = await sb.rpc('create_family', { member_name: state.name });
  if (error) throw error;
  state.family = { id: data[0].family_id, code: data[0].code };
  for (const id in state.records) state.dirty[id] = true;
  persist();
  await connect();
}

export async function joinFamily(code) {
  await client();
  const clean = code.trim().toUpperCase();
  const { data, error } = await sb.rpc('join_family', { join_code: clean, member_name: state.name });
  if (error) throw error;
  // 가족의 기록을 그대로 받는다
  state.records = {}; state.dirty = {}; state.setup = false;
  for (const r of C.defaults(C.localDate())) state.records[r.id] = r;
  state.family = { id: data, code: clean };
  persist();
  await connect();
}

const bytes = s => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export async function savePush(prefs) {
  if (!state.family) throw new Error('먼저 가족 공유를 연결해주세요.');
  if (!VAPID_PUBLIC_KEY) throw new Error('알림 키(VAPID)가 설정되지 않았어요.');
  if (!('PushManager' in window)) throw new Error('이 화면에서는 알림을 쓸 수 없어요. 아이폰은 홈 화면에 추가한 앱에서 열어주세요.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('휴대폰 설정에서 알림을 허용해주세요.');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(VAPID_PUBLIC_KEY) });
  await client();
  const { data: u } = await sb.auth.getUser();
  const { error } = await sb.from('push_subs').upsert(
    { endpoint: sub.endpoint, family_id: state.family.id, user_id: u.user.id, sub: sub.toJSON(), prefs });
  if (error) throw error;
  state.prefs = prefs; persist();
}

addEventListener('online', () => { net.online = true; connect(); });
addEventListener('offline', () => { net.online = false; net.connected = false; listener(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { listener(); if (sb) pull().then(flush); } });
