/* 신용카드 결제 회차 — 이번 달에 쓴 돈(할부 1회차 포함)은 **다음 달** 결제일에 빠진다.
 *
 * '결제 예정' 탭은 이 규칙대로였는데, 홈·쓸 수 있는 돈·현금흐름·FRIDAY·결제 처리는
 * '지금까지 청구된 전부'를 이번 결제일에 빠질 돈으로 봐서, 이번 달 할부 1회차와
 * 이번 달 일시불이 이번 달 결제일에 당겨져 나갔다. 결제 처리를 누르면 이번 달 사용분까지
 * '낸 것'으로 표시돼, 정작 다음 달에는 청구되지 않는 문제도 있었다.
 *
 * 날짜를 2026-12-09 로 고정한다. 카드 결제일 14일.
 *   A 11/20 일시불 100,000           → 12/14 결제
 *   B 12/05 600,000 6개월 할부        → 1회차 100,000 은 1/14 결제
 *   C 12/03 일시불 30,000             → 1/14 결제 */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:430,height:900},timezoneId:'Asia/Seoul',serviceWorkers:'block'});
const p=await ctx.newPage();
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_/.test(t))errs.push('CONSOLE: '+t);});
await p.clock.install({time:new Date('2026-12-09T10:00:00+09:00')});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

const seed=()=>p.evaluate(() => {
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:1000000,cur:'KRW'}];
  S.cards=[{id:'c1',type:'credit',name:'하나카드',accountId:'chk',payDay:14,tiers:[],exclCats:[],perks:[]}];
  S.fixed=[]; S.budgets={}; S.settings.buffer=0; S.settings.setupAt='2026-09-01';
  S.tx=[
    {id:'A',type:'expense',date:'2026-11-20',amount:100000,cat:'쇼핑',memo:'일시불(지난달)',payKind:'card',payId:'c1',months:1,paidPortions:0},
    {id:'B',type:'expense',date:'2026-12-05',amount:600000,cat:'쇼핑',memo:'노트북',payKind:'card',payId:'c1',months:6,paidPortions:0},
    {id:'C',type:'expense',date:'2026-12-03',amount:30000,cat:'식비',memo:'일시불(이번달)',payKind:'card',payId:'c1',months:1,paidPortions:0},
  ];
  _discInvalidate(); save(); switchView('home'); renderHome();
});
await seed();

// ① 이번 결제일(12/14)에 빠질 돈 = 지난달 사용분 100,000
let r = await p.evaluate(() => {
  const s=safeSpend(), plan=cashflowPlan(70), evs=[];
  plan.line.forEach(pt=>(pt.ev||[]).forEach(e=>{ if(e.t==='card')evs.push({d:pt.d,v:e.v,est:!!e.est}); }));
  const f=fridayFindings().find(x=>/하나카드 결제/.test(x.title));
  return {safe:s.items.filter(x=>x.t==='card').map(x=>({d:x.d,v:x.v})), evs,
          home:$('home-cards').innerText.replace(/\n/g,' '), friday:f?f.detail.replace(/<[^>]+>/g,''):'',
          liab:creditPendingNet(cardById('c1'))};
});
ok('쓸 수 있는 돈: 12/14 카드값 100,000 (이번 달 할부·일시불 제외)', r.safe.length>=1 && r.safe[0].d==='2026-12-14' && r.safe[0].v===100000, JSON.stringify(r.safe));
ok('현금흐름: 12/14 100,000', r.evs[0] && r.evs[0].d==='2026-12-14' && r.evs[0].v===100000, JSON.stringify(r.evs[0]));
ok('현금흐름: 1/14 = 할부 1회차 100,000 + 이번 달 일시불 30,000', r.evs[1] && r.evs[1].d==='2027-01-14' && r.evs[1].v===130000, JSON.stringify(r.evs[1]));
ok('  2/14 에는 할부 2회차 100,000 이 들어감', r.evs[2] && r.evs[2].d==='2027-02-14' && r.evs[2].v>=100000, JSON.stringify(r.evs[2]));
ok('홈 카드: 이번 결제 12/14 100,000 · 다음 결제 1/14 130,000', /이번 결제 12\/14 100,000원 D-5/.test(r.home) && /다음 결제 01\/14 130,000원/.test(r.home), r.home.slice(0,120));
ok('갚을 돈(순자산 차감)은 이번 달 사용분까지 전부 230,000', r.liab===230000, String(r.liab));

// FRIDAY 는 결제 3일 전부터 챙긴다 — 12/12 로
await p.clock.setFixedTime(new Date('2026-12-12T10:00:00+09:00'));
r = await p.evaluate(() => { _discInvalidate(); const f=fridayFindings().find(x=>/하나카드 결제/.test(x.title)); return f?f.title+' '+f.detail.replace(/<[^>]+>/g,''):''; });
ok('FRIDAY: 12/14 결제 금액 100,000', /D-2/.test(r) && /100,000원/.test(r) && !/230,000/.test(r), r);

// ② 결제일에 결제 처리 → 지난달 사용분만 빠지고, 이번 달 사용분은 다음 달로 남는다
await p.clock.setFixedTime(new Date('2026-12-14T10:00:00+09:00'));
r = await p.evaluate(() => {
  window.confirm=()=>true;
  const bal0=accById('chk').balance;
  settleCard('c1');
  const tx=id=>S.tx.find(t=>t.id===id);
  return {paid:bal0-accById('chk').balance, A:tx('A').paidPortions, B:tx('B').paidPortions, C:tx('C').paidPortions,
          left:creditPendingNet(cardById('c1'))};
});
ok('결제 처리: 통장에서 100,000 만 빠짐', r.paid===100000, String(r.paid));
ok('  지난달 일시불만 낸 것으로', r.A===1 && r.B===0 && r.C===0, `A${r.A} B${r.B} C${r.C}`);
ok('  남은 갚을 돈 130,000 (할부 1회차 + 이번 달 일시불)', r.left===130000, String(r.left));

// ③ 다음 달 결제일에 결제 처리 → 할부 1회차와 12월 일시불
await p.clock.setFixedTime(new Date('2027-01-14T10:00:00+09:00'));
r = await p.evaluate(() => {
  const bal0=accById('chk').balance;
  _discInvalidate(); settleCard('c1');
  const tx=id=>S.tx.find(t=>t.id===id);
  return {paid:bal0-accById('chk').balance, B:tx('B').paidPortions, C:tx('C').paidPortions};
});
ok('1/14 결제 처리: 130,000 (할부 1회차 + 12월 일시불)', r.paid===130000, String(r.paid));
ok('  할부는 1회차까지만 낸 것으로', r.B===1 && r.C===1, `B${r.B} C${r.C}`);

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
