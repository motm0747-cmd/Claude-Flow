/* 이번 달 날짜가 이미 지난 고정비 — 언제 카드값에 들어가는가
 *
 * 오늘 2026-12-10, 신용카드 결제일 13일. '매달 8일' 고정비를 오늘 처음 등록하면
 * 12/8 은 이미 지나서 기록하지 않고 1/8 부터 기록한다. 1/8 사용분은 **2/13** 결제다.
 *   · 1/13 결제(다음 결제)에 들어가면 안 된다
 *   · 2/13 결제 추정에는 들어가야 한다 (예전엔 어디에도 없었다)
 * 날짜를 고친 기존 고정비도 같다 — 이번 달에 기록되지 않을 것을 '예정' 으로 더하면 안 된다. */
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

const flowCards=()=>p.evaluate(() => {
  const out={}; cashflowPlan(90).line.forEach(pt=>(pt.ev||[]).forEach(e=>{ if(e.t==='card')out[pt.d]=e.v; })); return out;
});

/* ① 처음 등록 — 화면에서 매달 8일, 10,000원, 신용카드 */
let r = await p.evaluate(() => {
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:500000,cur:'KRW'}];
  S.cards=[{id:'cr',type:'credit',name:'신용카드',accountId:'chk',payDay:13,tiers:[],exclCats:[],perks:[]}];
  S.fixed=[]; S.autoLog={}; S.settings.setupAt='2026-09-01';
  // 이번 달 일반 사용 30,000 — 1/13 결제
  S.tx=[{id:'L',type:'expense',date:'2026-12-03',amount:30000,cat:'식비',memo:'점심',payKind:'card',payId:'cr',months:1,paidPortions:0}];
  save();
  openFixedModal(null,'expense');
  $('fx-name').value='구독'; $('fx-amt').value='10000'; $('fx-day').value='8'; $('fx-pay').value='card|cr';
  saveFixed(''); autoApplyFixed(); _discInvalidate(); renderHome();
  const f=S.fixed[0];
  return {from:f.from, rec:S.tx.filter(t=>t.fixedId===f.id).length, ahead:cardFixedAhead(cardById('cr'),thisYM()),
          home:$('home-cards').innerText.replace(/\n/g,' '), row:fixedRow(f).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')};
});
ok('12/8 은 지나서 1/8 부터 기록', r.from==='2027-01-08' && r.rec===0, `${r.from} · 기록 ${r.rec}건`);
ok('  12월 "예정 고정비"에 안 들어감', r.ahead===0, String(r.ahead));
ok('  홈 다음 결제(1/13) = 이번 달 사용 30,000 만', /다음 결제 01\/13 30,000원/.test(r.home) && !/40,000/.test(r.home), r.home.slice(0,140));
ok('  목록에 언제 카드값에 들어가는지 표시', /1\/8 첫 기록/.test(r.row) && /2\/13 카드값/.test(r.row), r.row.slice(-90));

let f = await flowCards();
ok('현금흐름 1/13 카드값 = 30,000 (고정비 제외)', f['2027-01-13']===30000, JSON.stringify(f));
ok('현금흐름 2/13 카드값 = 평소 30,000 + 1/8 고정비 10,000', f['2027-02-13']===40000, JSON.stringify(f));
r = await p.evaluate(() => { const plan=cashflowPlan(90); let parts=null;
  plan.line.forEach(pt=>(pt.ev||[]).forEach(e=>{ if(e.t==='card'&&pt.d==='2027-02-13')parts=e.parts; })); return parts; });
ok('  2/13 내역에 고정비로 표시', !!r && r.some(x=>/고정비/.test(x.n)&&x.v===10000), JSON.stringify(r));

/* ② 기존 고정비의 날짜를 이미 지난 날로 고침 — 이번 달엔 기록되지 않으니 예정에도 없어야 */
r = await p.evaluate(() => {
  S.fixed.push({id:'E',kind:'expense',name:'헬스',amount:50000,day:20,cat:'운동',payKind:'card',payId:'cr',active:true,since:'2026-12-10'});
  const before=cardFixedAhead(cardById('cr'),thisYM());
  openFixedModal('E'); $('fx-day').value='5'; saveFixed('E');
  autoApplyFixed(); _discInvalidate();
  return {before, after:cardFixedAhead(cardById('cr'),thisYM()), rec:S.tx.filter(t=>t.fixedId==='E').length};
});
ok('날짜를 지난 날로 고치면: 이번 달 기록 없음', r.rec===0, String(r.rec));
ok('  예정 고정비에서도 빠짐 (50,000 → 0)', r.before===50000 && r.after===0, `${r.before} → ${r.after}`);
f = await flowCards();
ok('  1/13 카드값에 안 들어감', f['2027-01-13']===30000, JSON.stringify(f));

/* ③ 결제일 전인 고정비는 그대로 다음 결제에 (회귀 방지) */
r = await p.evaluate(() => {
  S.fixed.push({id:'N',kind:'expense',name:'넷플릭스',amount:17000,day:20,cat:'구독',payKind:'card',payId:'cr',active:true,since:'2026-12-01'});
  _discInvalidate(); return cardFixedAhead(cardById('cr'),thisYM());
});
ok('12/20 고정비는 1/13 결제 예정에 포함', r===17000, String(r));

/* ④ 체크카드도 같은 규칙 — 이번 달에 안 빠질 고정비는 '남은 고정비'에 없다 */
r = await p.evaluate(() => {
  S.cards.push({id:'ck',type:'check',name:'체크',accountId:'chk',tiers:[],exclCats:[],perks:[]});
  S.fixed.push({id:'K',kind:'expense',name:'통신',amount:55000,day:15,cat:'통신',payKind:'card',payId:'ck',active:true,since:'2026-12-20'});
  _discInvalidate(); renderHome(); return $('home-cards').querySelector('[data-card="ck"]').innerText;
});
ok('체크카드: 이번 달엔 안 빠질 고정비는 "남은 고정비"에 없음', !/통신/.test(r), r.replace(/\n/g,' '));

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
