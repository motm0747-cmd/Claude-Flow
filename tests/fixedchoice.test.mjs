/* 고정비 등록 — 이번 달부터 / 다음 달부터 고르기
 * 오늘 2026-12-10 고정, 신용카드 결제일 13일. */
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

const reset=()=>p.evaluate(() => {
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:500000,cur:'KRW'}];
  S.cards=[{id:'cr',type:'credit',name:'신용카드',accountId:'chk',payDay:13,tiers:[],exclCats:[],perks:[]},
           {id:'ck',type:'check',name:'체크카드',accountId:'chk',tiers:[],exclCats:[],perks:[]}];
  S.fixed=[]; S.tx=[]; S.autoLog={}; S.settings.setupAt='2026-09-01'; _discInvalidate(); save();
});
// 모달을 열고 값을 채운 뒤 상태를 돌려준다
const fill=(o)=>p.evaluate((o) => {
  openFixedModal(null,o.kind||'expense');
  $('fx-name').value=o.name; $('fx-amt').value=String(o.amt); $('fx-day').value=String(o.day);
  if(o.pay)$('fx-pay').value=o.pay;
  if(o.from)$('fx-from').value=o.from;
  fxStartHint();
  if(o.pick)fxStartSet(o.pick);
  return {on:(document.querySelector('#fx-start button.on')||{}).dataset?.s, hint:$('fx-start-hint').innerText};
},o);

/* ① 이미 지난 날(8일) — 기본은 '다음 달부터' */
await reset();
let r = await fill({name:'구독',amt:10000,day:8,pay:'card|cr'});
ok('지난 날이면 기본 "다음 달부터"', r.on==='next', r.on);
ok('  안내: 1월 8일부터 · 02/13 카드값', /1월 8일부터/.test(r.hint) && /02\/13 카드값/.test(r.hint), r.hint);
r = await p.evaluate(() => { saveFixed(''); const f=S.fixed[0]; return {from:f.from, tx:S.tx.length}; });
ok('  저장하면 1/8 부터, 이번 달 기록 없음', r.from==='2027-01-08' && r.tx===0, JSON.stringify(r));

/* ② 같은 날을 '이번 달부터' — 이번 달 것(12/8)을 바로 기록, 1/13 카드값에 */
await reset();
r = await fill({name:'구독',amt:10000,day:8,pay:'card|cr',pick:'this'});
ok('"이번 달부터" 고르면 안내가 바뀜', r.on==='this' && /12월 8일분을 지금 바로 기록/.test(r.hint) && /01\/13 카드값/.test(r.hint), r.hint);
r = await p.evaluate(() => {
  saveFixed(''); const f=S.fixed[0];
  const tx=S.tx.filter(t=>t.fixedId===f.id).map(t=>t.date);
  autoApplyFixed(); const again=S.tx.filter(t=>t.fixedId===f.id).length;
  _discInvalidate();
  return {from:f.from||'', since:f.since, tx, again, jan:cardBill(cardById('cr'),'2027-01',true).net, ahead:cardFixedAhead(cardById('cr'),thisYM())};
});
ok('  12/8 분이 바로 기록됨', r.tx.length===1 && r.tx[0]==='2026-12-08' && r.from==='', JSON.stringify(r));
ok('  다시 열어도 두 번 기록 안 함', r.again===1, String(r.again));
ok('  1/13 카드값에 10,000', r.jan===10000, String(r.jan));
ok('  지난 달들은 메우지 않음 (since = 12/8)', r.since==='2026-12-08', r.since);

/* ③ 아직 안 온 날(20일) — 기본은 '이번 달부터', '다음 달부터'도 고를 수 있다 */
await reset();
r = await fill({name:'헬스',amt:50000,day:20,pay:'card|cr'});
ok('아직 안 온 날이면 기본 "이번 달부터"', r.on==='this' && /12월 20일.*에 처음 기록/.test(r.hint) && /01\/13 카드값/.test(r.hint), r.hint);
r = await fill({name:'헬스',amt:50000,day:20,pay:'card|cr',pick:'next'});
ok('  "다음 달부터" 안내', /1월 20일부터/.test(r.hint) && /02\/13 카드값/.test(r.hint), r.hint);
r = await p.evaluate(() => { saveFixed(''); _discInvalidate(); const f=S.fixed[0]; return {from:f.from, ahead:cardFixedAhead(cardById('cr'),thisYM())}; });
ok('  저장: 1/20 부터, 1/13 카드값 예정에 없음', r.from==='2027-01-20' && r.ahead===0, JSON.stringify(r));

/* ④ 체크카드로 이번 달 것 기록 — 통장에서 바로 빠진다 */
await reset();
await fill({name:'통신',amt:55000,day:5,pay:'card|ck',pick:'this'});
r = await p.evaluate(() => { saveFixed(''); return {bal:accById('chk').balance, tx:S.tx.length}; });
ok('체크카드: 이번 달 5일분 기록 → 통장 −55,000', r.tx===1 && r.bal===445000, JSON.stringify(r));

/* ⑤ 금액이 매달 다른 수입 — '이번 달부터' 면 이번 달 받은 금액을 물어본다 */
await reset();
await p.evaluate(() => {
  openFixedModal(null,'income');
  $('fx-name').value='알바비'; $('fx-amt').value='400000'; $('fx-day').value='5';
  $('fx-vary').checked=true; $('fx-vary').onchange(); fxStartSet('this');
});
r = await p.evaluate(() => { saveFixed(''); return {tx:S.tx.length, pend:varyPending().map(x=>x.ym)}; });
ok('알바비(매달 다름) 이번 달부터 → 자동 기록 대신 금액 물어봄', r.tx===0 && r.pend.includes('2026-12'), JSON.stringify(r));

/* ⑥ 시작일을 직접 넣으면 그게 우선 */
await reset();
r = await fill({name:'적금',amt:100000,day:8,pay:'card|cr',from:'2027-03-01'});
ok('시작일을 넣으면 안내가 시작일 기준', /시작일\(2027-03-01\)/.test(r.hint), r.hint);

/* ⑦ 수입/지출 전환해도 고른 값 유지 */
await reset();
r = await p.evaluate(() => {
  openFixedModal(null,'expense'); $('fx-day').value='20'; fxStartSet('next');
  fxSeg(document.querySelector('#fx-seg button[data-k="income"]'),'');
  return (document.querySelector('#fx-start button.on')||{}).dataset?.s;
});
ok('수입/지출을 바꿔도 "다음 달부터" 유지', r==='next', String(r));

/* 수정할 때는 고르기가 없다 */
r = await p.evaluate(() => { S.fixed=[{id:'x',kind:'expense',name:'a',amount:1000,day:3,cat:'기타',payKind:'cash',payId:'',active:true}];
  openFixedModal('x'); const has=!!$('fx-start'); closeModal(); return has; });
ok('기존 항목 수정 화면엔 없음', r===false);

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
