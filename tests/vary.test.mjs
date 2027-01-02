/* 매달 금액이 다른 고정 수입 (스케줄제 알바) — 자동 기록 대신 묻고, 예상 금액은 최근 3달 평균 */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const p=await b.newPage({viewport:{width:430,height:900}});
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_/.test(t))errs.push('CONSOLE: '+t);});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

// ① 화면에서 등록 — '매달 금액이 달라요' 체크
let r = await p.evaluate(() => {
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:100000,cur:'KRW'}];
  S.cards=[]; S.tx=[]; S.fixed=[]; S.autoLog={}; S.settings.setupAt=addDays(todayStr(),-100);
  save();
  openFixedModal(null,'income');
  const label0=$('fx-amt-l').textContent;
  $('fx-name').value='알바비'; $('fx-amt').value='500000'; $('fx-day').value='10';
  $('fx-cat').value='아르바이트';
  $('fx-vary').checked=true; $('fx-vary').onchange();
  const label1=$('fx-amt-l').textContent, hint=$('fx-vary-hint').style.display;
  saveFixed('');
  const f=S.fixed[0];
  return {label0,label1,hint,vary:f&&f.vary,amount:f&&f.amount};
});
ok('고정 수입에 "매달 금액이 달라요" 선택', r.vary===true && r.amount===500000, JSON.stringify(r));
ok('  체크하면 "예상 금액"으로 바뀌고 설명 표시', r.label0==='금액 (원)' && r.label1==='예상 금액 (원)' && r.hint==='');

// 고정 지출에는 이 옵션이 없다
r = await p.evaluate(() => { openFixedModal(null,'expense'); const has=!!$('fx-vary'); closeModal(); return has; });
ok('  고정 지출에는 옵션 없음', r===false);

// ② 입금일이 지나도 자동 기록하지 않고 묻는다
r = await p.evaluate(() => {
  const t=todayStr(), d=addDays(t,-2);
  S.fixed=[
    {id:'v1',kind:'income',name:'알바비',amount:500000,day:+d.slice(8),cat:'아르바이트',payKind:'account',payId:'chk',active:true,vary:true,since:addDays(t,-3)},
    {id:'s1',kind:'income',name:'용돈',amount:100000,day:+d.slice(8),cat:'용돈',payKind:'account',payId:'chk',active:true,since:addDays(t,-3)},
  ];
  S.tx=[]; S.autoLog={}; save();
  autoApplyFixed();
  const f=fridayFindings().map(x=>x.title.replace(/<[^>]+>/g,''));
  return {vtx:S.tx.filter(x=>x.fixedId==='v1').length, stx:S.tx.filter(x=>x.fixedId==='s1').length,
          pend:varyPending().map(x=>x.f.id+'|'+x.ym), find:f, ym:d.slice(0,7)};
});
ok('금액이 다른 수입은 자동 기록 안 함', r.vtx===0, String(r.vtx));
ok('  금액이 같은 수입은 그대로 자동 기록', r.stx===1, String(r.stx));
ok('  "들어왔나요?" 확인 대기', r.pend.length===1 && r.pend[0]===`v1|${r.ym}`, r.pend.join(','));
ok('  FRIDAY 가 먼저 물어봄', r.find.some(x=>/알바비 들어왔나요/.test(x)), r.find.join(' / '));

// 고정 수입 목록 표시
r = await p.evaluate(() => { switchView('assets'); renderFixed(); const el=$('list-fixed-in'); return el?el.innerText:''; });
if(r) ok('  목록에 "매달 달라요"·"금액 확인"·"약"', /매달 달라요/.test(r)&&/금액 확인/.test(r)&&/약 \+500,000/.test(r), r.replace(/\n/g,' ').slice(0,120));

// ③ 실제 금액 기록 → 잔액 반영 · 대기 해제 · 예상 금액 갱신
r = await p.evaluate(() => {
  const ym=varyPending()[0].ym, bal0=accById('chk').balance;
  openVaryModal('v1',ym);
  const title=$('sheet').innerText;
  $('vy-amt').value='432,000';
  varySave('v1',ym);
  const t=S.tx.find(x=>x.fixedId==='v1');
  return {title:/알바비 들어왔나요/.test(title), amt:t&&t.amount, cat:t&&t.cat, bal:accById('chk').balance-bal0,
          pend:varyPending().length, est:S.fixed.find(f=>f.id==='v1').amount};
});
ok('실제 금액으로 수입 기록', r.title && r.amt===432000 && r.cat==='아르바이트', JSON.stringify(r));
ok('  통장 잔액에 반영', r.bal===432000, String(r.bal));
ok('  확인 대기 해제', r.pend===0);
ok('  예상 금액 = 실제 받은 금액(1달)', r.est===432000, String(r.est));

// ④ 최근 3달 평균
r = await p.evaluate(() => {
  // 위에서 기록한 달(입금일이 아직 안 왔으면 지난달)을 기준으로 그 전 3달을 만든다
  const ym=ymOf(S.tx.find(x=>x.fixedId==='v1').date), p1=prevYM(ym), p2=prevYM(p1), p3=prevYM(p2);
  S.tx.push({id:'a1',type:'income',date:`${p1}-10`,amount:380000,cat:'아르바이트',memo:'알바비',payKind:'cash',payId:'',fixedId:'v1'});
  S.tx.push({id:'a2',type:'income',date:`${p2}-10`,amount:520000,cat:'아르바이트',memo:'알바비',payKind:'cash',payId:'',fixedId:'v1'});
  S.tx.push({id:'a3',type:'income',date:`${p3}-10`,amount:900000,cat:'아르바이트',memo:'알바비',payKind:'cash',payId:'',fixedId:'v1'});
  const f=S.fixed.find(x=>x.id==='v1'); varyRefresh(f);
  return {est:f.amount, n:varyActuals(f).length};
});
const exp=Math.round((432000+380000+520000)/3/100)*100;
ok('예상 금액 = 최근 3달 평균 (4달 전은 제외)', r.est===exp && r.n===3, `${r.est} (기대 ${exp})`);
r = await p.evaluate(() => {
  const t=todayStr(), keep=S.fixed.slice();
  const f=S.fixed.find(x=>x.id==='v1');
  // 월급은 20일 뒤, 알바비 입금일은 3일 뒤로 옮겨서 '쓸 수 있는 돈' 기간 안에 들어오게 한다
  S.fixed=[{id:'m1',kind:'income',name:'월급',amount:3000000,day:+addDays(t,20).slice(8),cat:'급여',payKind:'account',payId:'chk',active:true},
           {...f,day:+addDays(t,3).slice(8)}];
  _discInvalidate();
  const s=safeSpend(), inc=s.items.filter(x=>x.t==='in'&&x.n==='알바비').map(x=>x.v);
  S.fixed=keep; _discInvalidate();
  return {inc, est:f.amount};
});
ok('  쓸 수 있는 돈 계산도 이 예상 금액을 씀', r.inc.length===1 && r.inc[0]===r.est, `${r.inc.join(',')} / ${r.est}`);

// ⑤ 이번 달은 없어요
r = await p.evaluate(() => {
  const t=todayStr(), d=addDays(t,-1);
  S.fixed.push({id:'v2',kind:'income',name:'과외비',amount:300000,day:+d.slice(8),cat:'과외',payKind:'cash',payId:'',active:true,vary:true,since:addDays(t,-2)});
  const ym=d.slice(0,7), n0=S.tx.length;
  const before=varyPending().some(x=>x.f.id==='v2');
  varySkip('v2',ym); autoApplyFixed();
  return {before, after:varyPending().some(x=>x.f.id==='v2'), added:S.tx.length-n0};
});
ok('"이번 달은 없어요" → 기록 없이 대기 해제', r.before && !r.after && r.added===0, JSON.stringify(r));

// ⑥ 다른 곳(말로 기록하기 등)에서 같은 이름으로 수입을 적었으면 다시 묻지 않음
r = await p.evaluate(() => {
  const t=todayStr(), d=addDays(t,-1);
  S.fixed.push({id:'v3',kind:'income',name:'편의점알바',amount:200000,day:+d.slice(8),cat:'아르바이트',payKind:'cash',payId:'',active:true,vary:true,since:addDays(t,-2)});
  const before=varyPending().some(x=>x.f.id==='v3');
  S.tx.push({id:uid(),type:'income',date:t,amount:210000,cat:'아르바이트',memo:'편의점알바 11월분',payKind:'cash',payId:''});
  return {before, after:varyPending().some(x=>x.f.id==='v3')};
});
ok('같은 이름 수입을 이미 적었으면 묻지 않음', r.before && !r.after, JSON.stringify(r));

// ⑦ 말로 기록하기 — '알바비' 는 수입, 등록한 고정 수입 카테고리를 따름
r = await p.evaluate(() => { const a=nlParseLine('알바비 52만'), c=nlParseLine('알바 월급 1,200,000'); return {a,c}; });
ok('"알바비 52만" → 수입 520,000원', r.a.type==='income' && r.a.amount===520000, `${r.a.type} ${r.a.amount}`);
ok('  카테고리는 등록한 알바비의 "아르바이트"', r.a.cat==='아르바이트' && r.a.memo==='알바비', `${r.a.cat} / ${r.a.memo}`);

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
