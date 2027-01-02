/* 화면 끊김 — 기록이 많아도 같은 계산을 반복하지 않는지, 그러면서 숫자는 바로 바뀌는지.
 * 시간(ms)은 기계마다 달라서 재지 않고, '몇 번 계산했나'를 센다. */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
await ctx.route('**/*',r=>r.request().url().includes('127.0.0.1')?r.continue():r.abort());
const p=await ctx.newPage();
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
await p.goto(BASE + '/',{waitUntil:'load'}); await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

await p.evaluate(() => {
  S.accounts=[{id:'a1',type:'checking',name:'주거래',balance:2500000,cur:'KRW'},{id:'a2',type:'checking',name:'생활비',balance:400000,cur:'KRW'}];
  S.cards=[1,2,3,4].map(i=>({id:'c'+i,type:i<4?'credit':'check',name:'카드'+i,accountId:'a2',payDay:10+i,tiers:[300000],exclCats:[],perks:[]}));
  S.fixed=[{id:'f0',kind:'income',name:'월급',amount:3000000,day:25,payKind:'account',payId:'a1',cat:'급여',since:'2025-01-01'},
           {id:'f1',kind:'expense',name:'넷플릭스',amount:17000,day:20,payKind:'card',payId:'c1',cat:'구독',since:'2025-01-01'}];
  const cats=['식비','카페/간식','배달','교통','쇼핑','편의점']; S.tx=[]; const t=todayStr();
  for(let i=0;i<1500;i++)S.tx.push({id:'t'+i,type:'expense',date:addDays(t,-Math.floor(i*540/1500)),amount:3000+(i*7919)%50000,
    cat:cats[i%6],memo:'가게'+(i%40),payKind:'card',payId:'c'+(1+i%4),months:i%25===0?3:1,paidPortions:0});
  save(); switchView('home');
});

/* ① 홈 한 번 그릴 때 같은 계산을 반복하지 않는다 */
let r = await p.evaluate(() => {
  const cnt={cb:0,st:0,ss:0};
  const w=(n,k)=>{const f=window[n]; window[n]=function(){cnt[k]++; return f.apply(this,arguments)}; return f;};
  const keep={cb:w('cardBillRaw','cb'),st:w('_discStampRaw','st'),ss:w('safeSpendRaw','ss')};
  _discInvalidate(); renderHome();
  const first={...cnt}; cnt.cb=cnt.st=cnt.ss=0;
  renderHome();                          // 저장 없이 다시 그리면 거의 새로 계산하지 않는다
  const again={...cnt};
  window.cardBillRaw=keep.cb; window._discStampRaw=keep.st; window.safeSpendRaw=keep.ss;
  return {first,again};
});
ok('카드값 계산은 (카드·회차)마다 한 번', r.first.cb<=8, `${r.first.cb}회`);
ok('캐시 도장은 한 번 그릴 때 몇 번만', r.first.st<=3, `${r.first.st}회 (예전엔 380여 회)`);
ok('쓸 수 있는 돈은 한 번', r.first.ss===1, `${r.first.ss}회`);
ok('  저장 없이 다시 그리면 새로 계산 안 함', r.again.cb===0&&r.again.ss===0, JSON.stringify(r.again));

/* ② 그래도 숫자는 바로 바뀐다 */
r = await p.evaluate(() => {
  const c=cardById('c1'), P=ymOf(nextPayDate(c));
  const b0=cardBill(c,P,true).net, s0=safeSpend().usable;
  // 지난달 카드 사용을 하나 더 — 저장하면 다음 결제액이 그만큼 는다
  S.tx.push({id:'new',type:'expense',date:prevYM(P)+'-05',amount:77000,cat:'쇼핑',memo:'추가',payKind:'card',payId:'c1',months:1,paidPortions:0});
  save();
  const b1=cardBill(c,P,true).net;
  // 통장 잔액만 바뀌어도 쓸 수 있는 돈이 바뀐다
  accById('a1').balance+=100000; save();
  const s1=safeSpend().usable;
  // 저장을 거치지 않고 잔액을 바꿔도 (키에 잔액이 들어 있어) 옛 값을 주지 않는다
  accById('a1').balance+=5000;
  const s2=safeSpend().usable;
  renderHome();
  return {b0,b1,s0,s1,s2,home:$('home-cards').innerText.includes(fmt(b1).replace('원',''))};
});
ok('기록 저장 → 카드 결제액 바로 반영', r.b1-r.b0===77000, `${r.b0} → ${r.b1}`);
ok('잔액 저장 → 쓸 수 있는 돈 바로 반영', r.s1-r.s0===100000-77000||r.s1-r.s0===100000, `${r.s0} → ${r.s1}`);
ok('  저장 전 잔액 변경도 옛 값을 주지 않음', r.s2-r.s1===5000, `${r.s1} → ${r.s2}`);
ok('  홈 카드에도 새 결제액', r.home);

/* ③ 결제 처리는 캐시가 아니라 항상 새로 계산 */
r = await p.evaluate(() => /cardBillRaw\(c,P,true\)/.test(String(settleCard)));
ok('결제 처리는 항상 새로 계산', r);

/* ④ 아이폰에서 프레임을 떨어뜨리던 스타일 */
r = await p.evaluate(() => {
  const tb=getComputedStyle(document.querySelector('.tabbar')), ov=getComputedStyle($('modal'));
  const f=s=>(s.backdropFilter||s.webkitBackdropFilter||'none');
  return {tb:f(tb), ov:f(ov), touch:getComputedStyle(document.documentElement).touchAction,
    sheet:getComputedStyle($('sheet')).overscrollBehaviorY};
});
ok('탭바 흐림 없음', r.tb==='none', r.tb);
ok('모달 배경 흐림 없음', r.ov==='none', r.ov);
ok('더블탭 확대 대기 없음', r.touch==='manipulation', r.touch);
ok('시트 스크롤이 뒤 화면으로 번지지 않음', r.sheet==='contain', r.sheet);

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
