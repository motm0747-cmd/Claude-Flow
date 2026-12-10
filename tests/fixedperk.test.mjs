/* 카드로 내는 고정비 × 카드 혜택 — 청구할인이 결제 예정·앞날 계산·화면에 반영되는가 */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const p=await (await b.newContext({viewport:{width:430,height:900},timezoneId:'Asia/Seoul',serviceWorkers:'block'})).newPage();
await p.clock.install({time:new Date('2026-12-09T10:00:00+09:00')});   // 결제일 25일 — 날짜에 따라 회차가 달라지지 않게
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_/.test(t))errs.push('CONSOLE: '+t);});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

const PERK=(o)=>Object.assign({id:'p'+Math.random().toString(36).slice(2,7),name:'혜택',cat:'전체',merchants:'',kind:'percent',value:10,
  boost:0,streakDays:0,via:'',minAmt:0,capM:0,maxCnt:0,tier:0,bill:false},o);

await p.evaluate((perks) => {
  const t=todayStr();
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:2000000,cur:'KRW'}];
  S.cards=[{id:'c1',type:'credit',name:'통신카드',accountId:'chk',payDay:25,tiers:[],exclCats:[],perks}];
  S.tx=[]; S.fixed=[]; S.autoLog={}; S.settings.setupAt=addDays(t,-100);
  _discInvalidate(); save();
}, [
  PERK({name:'통신 청구할인',cat:'통신',value:10,capM:5000,bill:true}),
  PERK({name:'OTT 적립',merchants:'넷플릭스,유튜브',value:5}),
]);

// ① 결제일이 지난 카드 고정비 → 자동 기록 → 결제 예정액에서 청구할인이 빠진다
let r = await p.evaluate(() => {
  const t=todayStr(), d=addDays(t,-1);
  S.fixed=[{id:'f1',kind:'expense',name:'SKT 통신비',amount:55000,day:+d.slice(8),cat:'통신',payKind:'card',payId:'c1',active:true,since:addDays(t,-2)}];
  autoApplyFixed(); _discInvalidate();
  const c=cardById('c1');
  return {tx:S.tx.filter(x=>x.fixedId==='f1').length, gross:creditPending(c), net:creditPendingNet(c)};
});
ok('카드 고정비가 자동 기록됨', r.tx===1);
ok('  결제 예정액 = 55,000 − 청구할인 5,000(한도)', r.gross===55000 && r.net===50000, `${r.gross} → ${r.net}`);

// ② 고정비 목록에 혜택이 보인다
r = await p.evaluate(() => {
  const t=todayStr();
  S.fixed.push({id:'f2',kind:'expense',name:'넷플릭스',amount:17000,day:+addDays(t,5).slice(8),cat:'구독',payKind:'card',payId:'c1',active:true,since:t});
  S.fixed.push({id:'f3',kind:'expense',name:'헬스장',amount:60000,day:+addDays(t,5).slice(8),cat:'운동',payKind:'card',payId:'c1',active:true,since:t});
  return {f1:fixedRow(S.fixed[0]).replace(/<[^>]+>/g,''), f2:fixedRow(S.fixed[1]).replace(/<[^>]+>/g,''), f3:fixedRow(S.fixed[2]).replace(/<[^>]+>/g,'')};
});
ok('목록: 청구할인과 실제 나가는 금액', /청구할인 −5,000원 → 실제 50,000원/.test(r.f1), r.f1.replace(/\s+/g,' ').slice(-60));
ok('  가맹점 혜택(적립)도 표시', /적립 \+850원/.test(r.f2), r.f2.replace(/\s+/g,' ').slice(-40));
ok('  걸리는 혜택이 없으면 아무것도 안 붙음', !/💳/.test(r.f3));

// ③ 실적 미달이면 '이번 달은 적용 안 돼요'
r = await p.evaluate(() => {
  const c=cardById('c1'), keep=JSON.stringify(c);
  c.tiers=[300000]; c.perks[0].tier=1; _discInvalidate();
  const line=fixedRow(S.fixed[0]).replace(/<[^>]+>/g,''), net=creditPendingNet(c);
  Object.assign(c,JSON.parse(keep)); _discInvalidate();
  return {line,net};
});
ok('전월 실적 미달이면 할인 없다고 알려줌', /실적 미달로 이번 달은 적용 안 돼요/.test(r.line), r.line.replace(/\s+/g,' ').slice(-50));
ok('  결제 예정액에도 할인 없음', r.net===55000, String(r.net));

// ④ 앞날 계산 — 아직 결제일 전인 고정비도 다음 카드값에 (할인 반영해서) 들어간다
r = await p.evaluate(() => {
  const c=cardById('c1'), ym=thisYM();
  _discInvalidate();
  const spend=cardMonthSpend('c1',ym), disc=monthBillDisc(c,ym);
  return {spend, disc, ahead:cardFixedAhead(c,ym)};
});
ok('결제일 전 고정비(넷플릭스 17,000·헬스장 60,000)도 카드값 추정에', r.ahead===77000, String(r.ahead));
ok('  12월 사용 55,000 · 청구할인 5,000', r.spend===55000 && r.disc===5000, `${r.spend} / ${r.disc}`);
r = await p.evaluate(() => {
  const plan=cashflowPlan(90), evs=[];
  plan.line.forEach(pt=>(pt.ev||[]).forEach(e=>{ if(e.t==='card')evs.push({...e,d:pt.d}); }));
  return {evs, net:creditPendingNet(cardById('c1'))};
});
// 12월 사용분은 1/25 결제 — 할인 후 50,000 + 아직 안 나간 12월 고정비 77,000
ok('  현금흐름: 1/25 결제 = 12월 사용분(할인 후) + 남은 고정비', r.evs.length>=1 && r.evs[0].d==='2027-01-25' && r.evs[0].v===50000+77000, JSON.stringify(r.evs[0]));
// 2/25 = 1월 사용분 추정 — 평소 사용(12월에서 고정비 뺀 것) 0 + 1월 고정비 (통신 50,000 + 넷플릭스 17,000 + 헬스장 60,000)
ok('  현금흐름: 2/25 결제 = 평소 사용 + 1월 고정비(할인 반영)', r.evs.length>1 && r.evs[1].d==='2027-02-25' && r.evs[1].v===127000 && r.evs[1].est, JSON.stringify(r.evs[1]));

// ⑤ 고정비를 입력하는 동안 혜택 미리보기
r = await p.evaluate(() => {
  openFixedModal(null,'expense');
  $('fx-name').value='KT 인터넷'; $('fx-amt').value='33000'; $('fx-cat').value='통신'; $('fx-pay').value='card|c1';
  fxPerkHint(); const a=$('fx-perk').innerText;
  $('fx-name').value='왓챠'; $('fx-cat').value='구독'; fxPerkHint(); const b=$('fx-perk').innerText;
  $('fx-pay').value='cash|'; fxPerkHint(); const c=$('fx-perk').innerText;
  closeModal(); return {a,b,c};
});
ok('입력 중 미리보기: 청구할인 금액', /청구할인 −3,300원 → 실제 29,700원/.test(r.a), r.a);
ok('  안 걸리면 이유(가맹점 이름) 안내', /걸리는 건 없어요/.test(r.b) && /가맹점 이름/.test(r.b), r.b);
ok('  현금이면 표시 없음', r.c==='', r.c);

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
