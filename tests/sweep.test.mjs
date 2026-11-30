/* 전 화면 · 전 모달 훑기 — 깨진 글자와 예외를 잡는다.
 *
 * 개별 기능 테스트는 '그 기능' 만 본다. 그런데 실제로 사용자 눈에 띄는 오류는 아무도 안 보는
 * 구석에서 난다 — 날짜를 잃은 빚 하나 때문에 자산 탭 전체가 안 그려지거나, 카테고리 없는
 * 수입이 리포트에 'undefined' 를 찍거나, 31일에 추이가 2월을 건너뛰는 식이다.
 * 그래서 화면 다섯 개 × 하위 보기 × 모든 모달을 실제 데이터로 열어 보고,
 * 화면 글자에 NaN · undefined · Infinity · [object … 가 섞이는지, 예외가 나는지 본다.
 * 데이터는 셋 — 풍부한 실사용 데이터 / 빈 앱 / 가져오기·옛 버전에서 올 법한 이상한 모양.
 * 날짜도 여럿 — 월말 31일 · 연말 · 2월 말 · 윤년. */
import { chromium, BASE as TBASE, makeOk } from './lib/env.mjs';
const ok = makeOk();
const BASE = TBASE;
const b = await chromium.launch();
const BAD = /NaN|undefined|Infinity|\[object|null원|원원|−-|\+-|-−/;

async function run(label, seedFn, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: opts.w || 390, height: 844 }, isMobile: !opts.w, hasTouch: true,
    timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
  await ctx.route('**/*', (r) => (r.request().url().includes('127.0.0.1') ? r.continue() : r.abort()));
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/net::|ERR_|Failed to load|favicon/.test(t)) errs.push('CONSOLE ' + t); });
  p.on('dialog', (d) => d.dismiss());
  if (opts.clock) await p.clock.install({ time: new Date(opts.clock) });
  await p.goto(BASE + '/', { waitUntil: 'load' });
  await p.waitForTimeout(600);
  if (seedFn) await p.evaluate(seedFn);
  await p.waitForTimeout(300);
  const out = await p.evaluate(async (BADsrc) => {
    const BAD = new RegExp(BADsrc);
    const found = [];
    const scan = (where) => {
      const open = document.getElementById('modal').classList.contains('open');
      const roots = [open ? document.getElementById('sheet') : document.querySelector('.view.on')];
      roots.forEach((r) => {
        const t = r.innerText;
        const m = t.match(new RegExp('.{0,30}(' + BADsrc + ').{0,30}', 'g'));
        if (m) found.push(where + ' :: ' + [...new Set(m)].slice(0, 3).join(' ‖ '));
      });
    };
    const tryDo = (where, fn) => { try { fn(); scan(where); } catch (e) { found.push(where + ' THROW ' + (e && e.message) + ' @ ' + String(e && e.stack || '').split('\n').slice(1, 3).join(' | ')); } };
    const views = { home: [null], cal: ['list', 'cat'], assets: [null], cards: ['manage', 'bill', 'detail'], report: ['sum', 'fore', 'style'] };
    for (const [v, subs] of Object.entries(views)) for (const s of subs) {
      tryDo(`view ${v}/${s}`, () => {
        closeModal(); switchView(v);
        if (s && v === 'cal') setTxView(s);
        if (s && v === 'cards') setCardView(s);
        if (s && v === 'report') setRepView(s);
      });
    }
    // 접힌 것 펼치기
    tryDo('home more', () => { closeModal(); switchView('home'); if (!S.settings.homeMore) toggleHomeMore(); });
    tryDo('fold pick', () => { switchView('cards'); setCardView('manage'); if (!foldOpen('pick')) toggleFold('pick'); });
    tryDo('fold alloc', () => { switchView('assets'); if (!foldOpen('alloc')) toggleFold('alloc'); });
    const acc = S.accounts, card = S.cards, tx = S.tx;
    const modals = [
      ['tx new', () => openTxModal()],
      ...tx.slice(0, 40).map((t) => [`tx edit ${t.type} ${t.id}`, () => openTxModal(t.id)]),
      ...acc.map((a) => [`acc ${a.type} ${a.name}`, () => openAccModal(a.id)]),
      ...['checking', 'deposit', 'saving', 'housing', 'invest'].map((t) => [`acc new ${t}`, () => openAccModal(null, t)]),
      ...card.map((c) => [`card ${c.name}`, () => openCardModal(c.id)]),
      ['card new', () => openCardModal()],
      ...card.filter((c) => c.type === 'credit').map((c) => [`prepay ${c.name}`, () => openPrepayModal(c.id)]),
      ...acc.filter((a) => a.type === 'invest').flatMap((a) => [[`invlog ${a.name}`, () => openInvLogModal(a.id)], [`tradecost ${a.name}`, () => openTradeCostModal(a.id)]]),
      ...S.fixed.map((f) => [`fixed ${f.name}`, () => openFixedModal(f.id)]),
      ['fixed new exp', () => openFixedModal(null, 'expense')], ['fixed new inc', () => openFixedModal(null, 'income')],
      ...(S.goals || []).map((g) => [`goal ${g.name}`, () => openGoalModal(g.id)]), ['goal new', () => openGoalModal()],
      ...(S.debts || []).map((d) => [`debt ${d.name}`, () => openDebtModal(d.id)]), ['debt new', () => openDebtModal()],
      ['afterCard', () => openAfterCard()], ['allocExec', () => openAllocExecModal()], ['alloc', () => openAllocModal()],
      ['ask', () => openAskModal()], ['budget', () => openBudgetModal()], ['buy', () => openBuyModal()],
      ['cardPick', () => openCardPickModal()], ['cat exp', () => openCatModal('exp')], ['cat inc', () => openCatModal('inc')],
      ['dcaTarget', () => openDcaTargetModal()], ['fixCheck', () => openFixCheckModal()], ['flowAI', () => openFlowAI()],
      ['fxFail', () => openFxFailModal('시간 초과')], ['fx', () => openFxModal()], ['perkPreset', () => openPerkPreset()],
      ['recon', () => openReconModal()], ['reset', () => openResetModal()], ['safe', () => openSafeModal()],
      ['settings', () => { openSettings(); toggleStAdv(); }], ['wish', () => openWishModal()], ['wizard', () => openWizard()],
      ...[1, 2, 3].map((n) => [`wizard step ${n}`, () => wizGo(n)]),
    ];
    for (const [name, fn] of modals) tryDo('modal ' + name, () => { closeModal(); fn(); });
    // 입력 흐름 몇 개
    tryDo('buy 150만', () => { closeModal(); openBuyModal(); $('buy-amt').value = '1,500,000'; $('buy-months').value = '3'; renderBuyResult(); });
    tryDo('cardPick 3만', () => { closeModal(); openCardPickModal(); const e = $('cp-amt'); if (e) { e.value = '30000'; cpRun(); } });
    tryDo('tx 메모 입력', () => { closeModal(); openTxModal(); $('tx-memo').value = '스타벅스'; onMemoInput(); txToggleCat(); txToggleMore(); });
    tryDo('search', () => { closeModal(); switchView('cal'); $('sq').value = '식'; onSearch(); });
    tryDo('search clear', () => { clearSearch(); });
    for (let i = -3; i <= 2; i++) tryDo(`calMove ${i}`, () => { closeModal(); switchView('cal'); calMove(i < 0 ? -1 : 1); });
    tryDo('report months', () => { switchView('report'); setRepView('sum'); monthsWithData().slice(0, 4).forEach((m) => selectRepMonth(m)); });
    return found;
  }, BAD.source);
  await ctx.close();
  ok(`${label} — 예외 없음`, errs.length === 0 && !out.some((x) => / THROW /.test(x)),
    [...new Set(errs)].concat(out.filter((x) => / THROW /.test(x))).slice(0, 3).join(' | ').slice(0, 400));
  ok(`  ${label} — 깨진 글자 없음`, !out.some((x) => !/ THROW /.test(x)), out.filter((x) => !/ THROW /.test(x)).slice(0, 3).join(' | ').slice(0, 400));
}

const RICH = () => {
  const t = todayStr();
  S.accounts = [
    { id: 'chk', type: 'checking', name: '하나 주거래', balance: 2400000, cur: 'KRW' },
    { id: 'chk2', type: 'checking', name: '카뱅', balance: 150000, cur: 'KRW' },
    { id: 'dep', type: 'deposit', name: '정기예금', balance: 10000000, cur: 'KRW', rate: 3.5, maturity: addDays(t, 200) },
    { id: 'sav', type: 'saving', name: '청년적금', balance: 1200000, cur: 'KRW', monthly: 300000, payDay: 10, payFrom: 'chk', rate: 5, maturity: addDays(t, 400) },
    { id: 'hou', type: 'housing', name: '청약', balance: 2400000, cur: 'KRW', monthly: 100000, payDay: 5, payFrom: 'chk', joinDate: '2023-03-01', rate: 2.8 },
    { id: 'isa', type: 'invest', name: 'ISA', balance: 5300000, cur: 'KRW', invKind: 'tax', taxKind: 'isa', yearCap: 20000000, fees: { buy: 0.015, sell: 0.015, etc: 0.0036, min: 0, from: '', to: '' } },
    { id: 'us', type: 'invest', name: '해외주식', balance: 3200.55, cur: 'USD', invKind: 'overseas', fees: { buy: 0.07, sell: 0.07, etc: 0, min: 0, from: '', to: addDays(t, 10) }, fxPref: { spread: 1, pref: 95, from: '', to: addDays(t, -3) } },
  ];
  S.cards = [
    { id: 'c1', type: 'credit', name: '하나 MOVING', accountId: 'chk', payDay: 14, tiers: [300000, 700000], exclCats: ['세금/공과금'],
      perks: [{ id: 'p1', name: '기본적립', cat: '전체', kind: 'percent', value: 1, tier: 0 },
        { id: 'p2', name: '커피 20%', cat: '카페/간식', kind: 'percent', value: 20, tier: 1, merchants: '스타벅스,메가커피', boost: 40, streakDays: 3 },
        { id: 'p3', name: '교통 건당', cat: '교통', kind: 'fixed', value: 200, tier: 2, capM: 5000, maxCnt: 20, bill: true }],
      autoPre: { on: true, weekday: 5, min: 300000, lastRun: addDays(t, -3) }, open: { ym: '', pending: 0, perf: 0 }, prepays: [], annualFee: 15000, issued: addDays(t, -20), exemptM: 1 },
    { id: 'c2', type: 'credit', name: '삼성 iD', accountId: 'chk', payDay: 31, tiers: [], exclCats: [], perks: [], prepays: [], open: { ym: thisYM(), pending: 120000, perf: 0 } },
    { id: 'c3', type: 'check', name: '토스 체크', accountId: 'chk2', payDay: 1, tiers: [], exclCats: [], perks: [{ id: 'p4', name: '편의점', cat: '편의점', kind: 'percent', value: 5, tier: 0 }], prepays: [] },
  ];
  S.fixed = [
    { id: 'rent', kind: 'expense', name: '월세', amount: 750000, day: 25, cat: '주거', payKind: 'account', payId: 'chk', active: true, from: '', to: '', since: '2026-01-01' },
    { id: 'pay', kind: 'income', name: '급여', amount: 3600000, day: 10, cat: '급여', payKind: 'account', payId: 'chk', active: true, from: '', to: '', since: '2026-01-01' },
    { id: 'tel', kind: 'expense', name: '통신비', amount: 55000, day: 31, cat: '통신', payKind: 'card', payId: 'c1', active: true, from: '', to: addDays(t, 20), since: '2026-01-01' },
    { id: 'off', kind: 'expense', name: '헬스', amount: 60000, day: 3, cat: '운동', payKind: 'cash', payId: '', active: false, from: '', to: '', since: '2026-01-01' },
  ];
  S.goals = [{ id: 'g1', name: '여행', target: 3000000, saved: 800000, due: addDays(t, 180) }, { id: 'g2', name: '비상금', target: 5000000, accountId: 'dep', due: '' }];
  S.debts = [{ id: 'd1', name: '친구', amount: 50000, kind: 'lend', accountId: 'chk', date: addDays(t, -10), settled: false }];
  S.wish = [{ id: 'w1', name: '에어팟', price: 350000, date: addDays(t, -5), days: 30, status: 'wait' }];
  S.budgets = { [thisYM()]: { total: 1200000, cats: { 식비: 400000, '카페/간식': 80000 }, rollover: true } };
  S.alloc = { cash: 20, safe: 50, invest: 30 };
  S.invLogs = [{ id: 'L1', accountId: 'isa', date: addDays(t, -60), amount: 2000000, cur: 'KRW', fxAt: 1 },
    { id: 'L2', accountId: 'us', date: addDays(t, -40), amount: 1500, cur: 'USD', fxAt: 1350 },
    { id: 'L3', accountId: 'us', date: addDays(t, -10), amount: 800, cur: 'USD', fxAt: 1420 }];
  S.settings.dcaM = 500000;
  S.settings.fx.hist = {}; for (let i = 0; i < 40; i++) S.settings.fx.hist[addDays(t, -i * 4)] = 1300 + (i * 7) % 120;
  S.settings.fx.at = t; S.settings.fx.usdkrw = 1388.5;
  S.quick = [{ memo: '점심', cat: '식비', amount: 9000, payKind: 'card', payId: 'c1' }];
  S.recon = [{ id: 'r1', date: addDays(t, -30), items: [{ accountId: 'chk', cur: 'KRW', recorded: 2300000, actual: 2310000, diff: 10000 }] }];
  S.tx = [];
  const cats = ['식비', '카페/간식', '교통', '쇼핑', '생활용품', '의료', '편의점', '세금/공과금'];
  const shops = ['김밥천국', '스타벅스', '지하철', '쿠팡', '다이소', '약국', 'GS25', '재산세'];
  for (let i = 0; i < 260; i++) {
    const pay = i % 5 === 0 ? { payKind: 'cash', payId: '' } : i % 5 === 1 ? { payKind: 'card', payId: 'c3' } : i % 7 === 0 ? { payKind: 'card', payId: 'c2' } : { payKind: 'card', payId: 'c1' };
    S.tx.push({ id: 'g' + i, type: 'expense', date: addDays(t, -(i % 150)), amount: 3000 + (i * 1373) % 60000,
      cat: cats[i % 8], memo: shops[i % 8], ...pay, months: 1, paidPortions: i % 150 > 40 ? 1 : 0, at: '12:' + String(i % 60).padStart(2, '0') });
  }
  S.tx.push({ id: 'inst', type: 'expense', date: addDays(t, -70), amount: 1200000, cat: '쇼핑', memo: '노트북', payKind: 'card', payId: 'c1', months: 6, paidPortions: 2 });
  S.tx.push({ id: 'ref', type: 'expense', date: addDays(t, -2), amount: -30000, cat: '쇼핑', memo: '반품', payKind: 'card', payId: 'c1', months: 1, paidPortions: 0 });
  S.tx.push({ id: 'tr', type: 'transfer', date: addDays(t, -4), amount: 300000, fromId: 'chk', toId: 'sav', memo: '적금' });
  S.tx.push({ id: 'disc', type: 'discount', date: addDays(t, -15), amount: 2400, cat: '청구할인', memo: '하나 청구할인', payKind: 'card', payId: 'c1', cardId: 'c1' });
  for (let m = 0; m < 5; m++) S.tx.push({ id: 'inc' + m, type: 'income', date: addDays(t, -m * 30 - 3), amount: 3600000, cat: '급여', memo: '급여', payKind: 'account', payId: 'chk' });
  S.settings.setupAt = '2026-01-01';
  _discInvalidate(); save(); renderAll();
};

const EMPTY = null;
const ODD = () => {
  // 가져오기·옛 버전·반쯤 끊긴 동기화에서 올 수 있는 모양
  S.accounts = [{ id: 'a', type: 'checking', name: '통장', balance: '12,000', cur: 'KRW' }, { id: 'b', type: 'saving', name: '적금', balance: 0, monthly: '', payDay: '', cur: '' },
    { id: 'c', type: 'invest', name: '투자', balance: null }];
  S.cards = [{ id: 'k', type: 'credit', name: '카드', accountId: 'zzz', payDay: '', perks: [{ name: 'x', cat: '전체', kind: 'percent', value: '' }] }];
  S.fixed = [{ id: 'f', name: '이상', amount: '', day: 0, kind: 'expense' }];
  S.tx = [{ id: 't1', type: 'expense', date: todayStr(), amount: 5000, cat: '없는카테고리', memo: '', payKind: 'card', payId: '지운카드' },
    { id: 't2', type: 'income', date: todayStr(), amount: 1000, payKind: 'account', payId: '지운계좌' },
    { id: 't3', type: 'transfer', date: todayStr(), amount: 100, fromId: 'x', toId: 'y' },
    { id: 't4', type: 'expense', date: '', amount: 1 }];
  S.goals = [{ id: 'g', name: '목표', target: 0 }]; S.debts = [{ id: 'd', name: '빚', amount: 0 }];
  S.budgets = { [thisYM()]: { total: 0, cats: {} } };
  S.wish = [{ id: 'w', name: '물건' }];
  S.settings.setupAt = todayStr();
  migrate(); _discInvalidate(); save(); renderAll();
};

await run('풍부한 데이터 · 폰', RICH, { clock: '2026-11-30T21:00:00+09:00' });
await run('풍부한 데이터 · 넓은 화면', RICH, { w: 1280, clock: '2026-11-30T21:00:00+09:00' });
for (const d of ['2027-01-01T00:10:00+09:00', '2027-03-31T12:00:00+09:00', '2028-02-29T12:00:00+09:00'])
  await run('날짜 ' + d.slice(0, 10), RICH, { clock: d });
await run('빈 앱', EMPTY);
await run('이상한 모양의 데이터', ODD);
await b.close();
