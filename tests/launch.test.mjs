/* 앱을 켤 때마다 "동기화 충돌을 합쳤어요" 가 뜨던 문제.
 *
 * ① 켤 때 pull 이 두 번 동시에 돈다 (getSession · onAuthStateChange 둘 다 부른다).
 *    부팅 중 저장(순자산 스냅샷 등)으로 로컬이 서버와 달라져 있으면 두 pull 이 모두 올리려 하고,
 *    늦은 쪽은 거절돼 '충돌' 경로로 빠진다 — 실제로 합칠 게 없는데도 알림이 떴다.
 * ② 기기마다 따로 만드는 캐시(FRIDAY 브리핑 문장 등)는 서로 다를 수밖에 없다 — 충돌이 아니다.
 * ③ 그래도 진짜 충돌(같은 거래를 두 기기가 다르게 고침)은 알려야 한다. */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { ROOT, makeOk } from './lib/env.mjs';

const ok = makeOk();
const SRC = fs.readFileSync(path.join(ROOT, 'sync.js'), 'utf8');

/* ── 가짜 서버 (sync.test.mjs 와 같은 의미) ── */
function makeServer() {
  const row = { data: null, rev: 0 };
  return {
    row,
    client(name, log) {
      return {
        from() {
          const q = { _upd: null, _eq: {} };
          q.select = () => {
            if (!q._upd) return q;
            const exists = row.data !== null || row.rev > 0;
            if (exists && row.rev === q._eq.rev) {
              row.data = q._upd.data; row.rev = q._upd.rev;
              log.push(`${name} 저장 rev=${row.rev}`);
              return Promise.resolve({ data: [{ rev: row.rev }], error: null });
            }
            log.push(`${name} 거절 (내가 알던 rev ${q._eq.rev} ≠ 서버 ${row.rev})`);
            return Promise.resolve({ data: [], error: null });
          };
          q.update = (v) => { q._upd = v; return q; };
          q.insert = (v) => {
            if (row.data !== null || row.rev > 0) return { select: () => Promise.resolve({ error: { code: '23505' } }) };
            row.data = v.data; row.rev = v.rev;
            log.push(`${name} 생성 rev=${row.rev}`);
            return { select: () => Promise.resolve({ data: [{ rev: row.rev }], error: null }) };
          };
          q.eq = (k, v) => { q._eq[k] = v; return q; };
          q.maybeSingle = () => Promise.resolve({
            data: (row.data !== null || row.rev > 0) ? { data: row.data, rev: row.rev } : null, error: null });
          return q;
        },
        channel: () => ({ on() { return this; }, subscribe() { return this; } }),
        removeChannel() {},
        auth: {
          getSession: () => Promise.resolve({ data: { session: null } }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
          signOut: () => Promise.resolve({ error: null }),
        },
      };
    },
  };
}

/* ── 기기 한 대. data 를 주지 않으면 '방금 산 폰'(저장된 것이 아무것도 없음) ── */
function makeDevice(name, server, log, { data, rev = 0, base } = {}) {
  const store = {};
  let reloaded = 0; const toasts = [];
  const ctx = {
    console, setTimeout, clearTimeout, Promise, JSON, Date, Math, Array, Object, String, Error,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    document: { addEventListener() {}, visibilityState: 'visible' },
    navigator: { onLine: true },
    addEventListener() {},
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  const Sync = ctx.window.Sync;
  if (data !== undefined) store['claudeflow_v1'] = JSON.stringify(data);
  if (rev) store['claudeflow_sync_rev'] = String(rev);
  if (base !== undefined) store['claudeflow_sync_base'] = JSON.stringify(base);
  Sync.client = server.client(name, log);
  Sync.session = { user: { id: 'u1' } };
  Sync.knownRev = rev;
  Sync.setStatus = () => {};
  Sync.emit = () => {};
  ctx.window.toast = (m) => { toasts.push(m); };
  ctx.window.reloadStateFromStorage = () => { reloaded++; };
  return {
    Sync, store, toasts,
    reloads: () => reloaded,
    read: () => (store['claudeflow_v1'] ? JSON.parse(store['claudeflow_v1']) : null),
  };
}

const TX = (id, memo) => ({ id, type: 'expense', date: '2026-12-08', amount: 12000, cat: '식비', memo, payKind: 'cash' });
const BASE = { accounts: [{ id: 'chk', type: 'checking', name: '주거래', balance: 500000, cur: 'KRW' }],
  tx: [TX('t1', '점심')], netHist: { '2026-12-08': 500000 }, anomAck: ['a1'], settings: { buffer: 0 } };
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ══════ ① 켤 때 pull 두 번 + 부팅 중 저장 ══════ */
{
  const log = [], srv = makeServer();
  srv.row.data = clone(BASE); srv.row.rev = 5;
  const local = clone(BASE); local.netHist['2026-12-09'] = 500000;         // 부팅 중 오늘 스냅샷
  const d = makeDevice('폰', srv, log, { data: local, rev: 5, base: clone(BASE) });
  await Promise.all([d.Sync.pull(true), d.Sync.pull(true)]);
  await new Promise((r) => setTimeout(r, 20));
  ok('켤 때 두 번 받아와도 알림 없음', d.toasts.length === 0, d.toasts.join(' | ') || '알림 없음');
  ok('  오늘 스냅샷은 올라감', srv.row.data.netHist['2026-12-09'] === 500000, log.join(' | '));
  ok('  거절되는 쓰기가 없다', !log.some((l) => /거절/.test(l)), log.join(' | '));
}

/* ══════ ② 다른 기기가 먼저 올렸고, 이 기기도 부팅 중 저장 ══════ */
{
  const log = [], srv = makeServer();
  const pc = clone(BASE); pc.tx.push(TX('t2', '커피')); pc.friday = { stamp: 'x', text: 'PC 에서 만든 브리핑', at: '2026-12-09T00:00:00Z' };
  pc.anomAck = ['a1', 'a2'];
  srv.row.data = pc; srv.row.rev = 6;
  const local = clone(BASE); local.netHist['2026-12-09'] = 500000;
  local.friday = { stamp: 'y', text: '폰에서 만든 브리핑', at: '2026-12-09T01:00:00Z' };
  local.anomAck = ['a1', 'a3'];
  const base = clone(BASE); base.friday = { stamp: 'old', text: '어제', at: '2026-12-08T00:00:00Z' };
  local.friday && (base.friday = base.friday);
  const d = makeDevice('폰', srv, log, { data: local, rev: 5, base });
  await Promise.all([d.Sync.pull(true), d.Sync.pull(true)]);
  await new Promise((r) => setTimeout(r, 20));
  const got = srv.row.data;
  ok('다른 기기 기록 + 내 스냅샷이 합쳐짐', got.tx.length === 2 && got.netHist['2026-12-09'] === 500000, `거래 ${got.tx.length}`);
  ok('  기기마다 다른 브리핑 문장은 충돌로 안 침', d.toasts.length === 0, d.toasts.join(' | ') || '알림 없음');
  ok('  더 최근 브리핑을 남김', got.friday && got.friday.text === '폰에서 만든 브리핑', got.friday && got.friday.text);
  ok('  이상지출 확인은 양쪽 다 남김', ['a1', 'a2', 'a3'].every((x) => got.anomAck.includes(x)), JSON.stringify(got.anomAck));
}

/* ══════ ③ 진짜 충돌은 여전히 알린다 ══════ */
{
  const log = [], srv = makeServer();
  const pc = clone(BASE); pc.tx[0].memo = '점심(PC)';
  srv.row.data = pc; srv.row.rev = 6;
  const local = clone(BASE); local.tx[0].memo = '점심(폰)';
  const d = makeDevice('폰', srv, log, { data: local, rev: 5, base: clone(BASE) });
  d.Sync.dirty = true;
  await d.Sync.push();
  await new Promise((r) => setTimeout(r, 20));
  ok('같은 거래를 서로 다르게 고치면 알림', d.toasts.length === 1 && /같은 항목 1건/.test(d.toasts[0]), d.toasts.join(' | '));
}
