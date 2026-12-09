/* 카드로 내는 고정비가 앞날 계산에서 빠지던 문제 + 홈 카드 섹션 (이번 결제·다음 결제·할부)
 *
 * 날짜 2026-12-10 고정. 신용카드 결제일 13일, 체크카드 1장.
 *   신용: 11/20 일시불 50,000 (→ 12/13), 12/05 선물 137,400 3개월 할부 (1회차 45,800 → 1/13),
 *         12/03 일시불 20,000 (→ 1/13), 고정비 넷플릭스 17,000 매월 20일 (12/20 사용 → 1/13)
 *   체크: 고정비 통신비 55,000 매월 15일 — 체크카드는 쓰는 날 통장에서 바로 빠진다 */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:430,height:900},timezoneId:'Asia/Seoul',serviceWorkers:'block'});
const p=await ctx.newPage();
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_/.test(t))errs.push('CONSOLE: '+t);});
await p.clock.install({time:new Date('2026-12-10T10:00:00+09:00')});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

await p.evaluate(() => {
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:1000000,cur:'KRW'}];
  S.cards=[{id:'cr',type:'credit',name:'우리 카드의정석',accountId:'chk',payDay:13,tiers:[],exclCats:[],perks:[]},
           {id:'ck',type:'check',name:'신한 체크',accountId:'chk',tiers:[],exclCats:[],perks:[]}];
  S.settings.buffer=0; S.settings.setupAt='2026-09-01'; S.budgets={}; S.autoLog={};
  S.fixed=[
    {id:'fN',kind:'expense',name:'넷플릭스',amount:17000,day:20,cat:'구독',payKind:'card',payId:'cr',active:true,since:'2026-11-01'},
    {id:'fT',kind:'expense',name:'통신비',amount:55000,day:15,cat:'통신',payKind:'card',payId:'ck',active:true,since:'2026-11-01'},
    {id:'fI',kind:'income',name:'용돈',amount:400000,day:1,cat:'용돈',payKind:'account',payId:'chk',active:true,since:'2026-11-01'},
  ];
  S.tx=[
    {id:'A',type:'expense',date:'2026-11-20',amount:50000,cat:'쇼핑',memo:'지난달',payKind:'card',payId:'cr',months:1,paidPortions:0},
    {id:'G',type:'expense',date:'2026-12-05',amount:137400,cat:'선물',memo:'선물',payKind:'card',payId:'cr',months:3,paidPortions:0},
    {id:'C',type:'expense',date:'2026-12-03',amount:20000,cat:'식비',memo:'점심',payKind:'card',payId:'cr',months:1,paidPortions:0},
  ];
  _discInvalidate(); save(); switchView('home'); renderHome();
});

/* ① 체크카드 고정비는 그날 통장에서 빠진다 */
let r = await p.evaluate(() => {
  const s=safeSpend(), plan=cashflowPlan(60), out=[];
  plan.line.forEach(pt=>(pt.ev||[]).forEach(e=>out.push({d:pt.d,...e})));
  return {safe:s.items.map(x=>`${x.d}|${x.n}|${x.v}|${x.t}`), flow:out};
});
ok('쓸 수 있는 돈: 체크카드 통신비 12/15 −55,000', r.safe.includes('2026-12-15|통신비|55000|fixed'), r.safe.join(' / '));
ok('현금흐름: 체크카드 통신비가 그날 빠짐', r.flow.some(e=>e.d==='2026-12-15'&&e.n==='통신비'&&e.t==='out'&&e.v===55000), JSON.stringify(r.flow.filter(e=>e.n==='통신비')));
ok('  신용카드 넷플릭스는 그날이 아니라 카드값으로', !r.flow.some(e=>e.n==='넷플릭스'), '');

/* ② 카드 결제에 무엇이 들었는지 — 1/13 = 할부 1회차 45,800 + 일시불 20,000 + 넷플릭스(예정) 17,000 */
const jan = r.flow.find(e=>e.t==='card'&&e.d==='2027-01-13');
ok('1/13 카드값 = 45,800 + 20,000 + 17,000', jan && jan.v===82800, JSON.stringify(jan));
const parts = jan && jan.parts ? jan.parts.map(x=>`${x.n}:${x.v}`) : [];
ok('  내역: 일시불·할부·고정비가 나뉘어 있음', parts.includes('일시불:20000') && parts.includes('할부:45800') && parts.includes('고정비 (예정):17000'), parts.join(' / '));
const dec = r.flow.find(e=>e.t==='card'&&e.d==='2026-12-13');
ok('12/13 카드값 = 11월 사용분 50,000', dec && dec.v===50000, JSON.stringify(dec));

r = await p.evaluate(() => { openAfterCard(); const t=$('sheet').innerText; closeModal(); return t; });
ok('카드값 내고 나면: 카드값 아래 내역 표시', /12\/13 · 우리 카드의정석/.test(r) && /일시불/.test(r), r.replace(/\n/g,' ').slice(0,200));

/* ③ 홈 카드 섹션 — 이번 달 사용 · 이번 결제 · 다음 결제 · 할부 */
r = await p.evaluate(() => {
  const el=$('home-cards');
  const card=el.querySelector('[data-card="cr"]'), chk=el.querySelector('[data-card="ck"]');
  return {cr:card?card.innerText.replace(/\n/g,' '):'', ck:chk?chk.innerText.replace(/\n/g,' '):'', foot:(el.querySelector('.h-foot')||{}).innerText||''};
});
ok('신용: 이번 달 사용 157,400', /157,400원/.test(r.cr), r.cr);
ok('  이번 결제 12/13 D-3 · 50,000', /이번 결제/.test(r.cr) && /12\/13/.test(r.cr) && /D-3/.test(r.cr) && /50,000원/.test(r.cr));
ok('  다음 결제 1/13 · 82,800 (할부 구분)', /다음 결제/.test(r.cr) && /82,800원/.test(r.cr) && /할부 45,800/.test(r.cr) && /고정비 17,000/.test(r.cr));
ok('  할부 잔액 137,400 · 1건 · 월 45,800', /할부 잔액/.test(r.cr) && /137,400원/.test(r.cr) && /1건/.test(r.cr));
ok('체크: 이번 달 사용 + 바로 출금 + 남은 고정비', /쓰면 바로 출금/.test(r.ck) && /통신비/.test(r.ck) && /55,000/.test(r.ck), r.ck);
ok('합계: 이번 결제·다음 결제', /이번 결제 50,000원/.test(r.foot.replace(/\n/g,' ')) && /다음 결제 82,800원/.test(r.foot.replace(/\n/g,' ')), r.foot.replace(/\n/g,' '));

/* ④ 결제일이 지났는데 결제 처리를 안 했으면 알려준다 */
await p.clock.setFixedTime(new Date('2026-12-14T10:00:00+09:00'));
r = await p.evaluate(() => { _discInvalidate(); renderHome(); return $('home-cards').querySelector('[data-card="cr"]').innerText.replace(/\n/g,' '); });
ok('결제일 지나고 미처리면 "결제 처리" 안내', /결제 처리 안 됨/.test(r) || /결제 처리/.test(r), r);
r = await p.evaluate(() => { window.confirm=()=>true; settleCard('cr'); renderHome(); return $('home-cards').querySelector('[data-card="cr"]').innerText.replace(/\n/g,' '); });
ok('  처리하면 "결제 완료"', /결제 완료/.test(r), r);

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
