/* FRIDAY Flow — 홈 '지금 내 상태'(통장·카드·이번 달) + FRIDAY 브리핑 · 말로 기록하기 · 월초 자동 리포트 */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const p=await b.newPage({viewport:{width:430,height:900}});
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_/.test(t))errs.push('CONSOLE: '+t);});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

// 공통 시드: 입출금 통장 2개 · 적금 1개 · 신용카드(결제 2일 뒤) · 체크카드
await p.evaluate(() => {
  const t=todayStr(), D=n=>+addDays(t,n).slice(8,10);
  S.accounts=[
    {id:'chk',type:'checking',name:'주거래',balance:1500000,cur:'KRW'},
    {id:'sub',type:'checking',name:'생활비통장',balance:300000,cur:'KRW'},
    {id:'sav',type:'saving',name:'청년적금',balance:2000000,cur:'KRW',monthly:0},
  ];
  S.cards=[
    {id:'c1',type:'credit',name:'하나카드',accountId:'sub',payDay:D(2),tiers:[300000],exclCats:[],perks:[]},
    {id:'c2',type:'check',name:'토스 체크',accountId:'chk',tiers:[],exclCats:[],perks:[]},
  ];
  S.fixed=[]; S.budgets={}; S.settings.buffer=0; S.reports={}; S.friday=null;
  S.settings.gemini='';
  // 지난달 사용분 40만 — 2일 뒤 결제일에 생활비통장(30만)에서 빠진다 → 잔액 부족
  S.tx=[{id:'t0',type:'expense',date:prevYM(thisYM())+'-15',amount:400000,cat:'쇼핑',memo:'지난달',payKind:'card',payId:'c1',months:1,paidPortions:0},
        {id:'t1',type:'expense',date:t,amount:420000,cat:'쇼핑',memo:'옷',payKind:'card',payId:'c1',months:1,paidPortions:0},
        {id:'t2',type:'expense',date:t,amount:12000,cat:'식비',memo:'점심',payKind:'card',payId:'c2'}];
  _discInvalidate(); save(); switchView('home'); renderHome();
});

/* ══════ ① 홈 — 통장별 잔액 · 카드별 사용액 · 이번 달 ══════ */
let r = await p.evaluate(() => ({
  acc:$('home-accounts').innerText, cards:$('home-cards').innerText, month:$('home-month').innerText,
  order:[...document.querySelectorAll('#home-accounts .h-name')].map(e=>e.textContent),
}));
ok('통장마다 잔액', /주거래/.test(r.acc)&&/1,500,000/.test(r.acc)&&/생활비통장/.test(r.acc)&&/300,000/.test(r.acc), r.acc.replace(/\n/g,' '));
ok('  입출금이 적금보다 먼저', r.order.indexOf('주거래')<r.order.indexOf('청년적금'), r.order.join(','));
ok('  적금은 묶인 돈 표시', /묶인 돈/.test(r.acc));
ok('카드마다 이번 달 사용액', /하나카드/.test(r.cards)&&/420,000/.test(r.cards)&&/토스 체크/.test(r.cards)&&/12,000/.test(r.cards), r.cards.replace(/\n/g,' '));
ok('  신용카드는 결제일·결제 예정액', /D-2/.test(r.cards)&&/결제/.test(r.cards));
ok('  체크카드는 바로 출금', /쓰면 바로 출금/.test(r.cards));
ok('  실적 구간까지 남은 금액', /실적 1구간 달성/.test(r.cards), '');
ok('이번 달 지출 합계', /432,000/.test(r.month), r.month.replace(/\n/g,' ').slice(0,80));

r = await p.evaluate(() => {
  const keep={a:S.accounts,c:S.cards};
  S.accounts=[]; S.cards=[]; renderHome();
  const out={acc:$('home-accounts').innerText, cards:$('home-cards').innerText};
  S.accounts=keep.a; S.cards=keep.c; _discInvalidate(); renderHome();
  return out;
});
ok('통장·카드 없으면 추가 안내', /통장 추가/.test(r.acc)&&/카드 추가/.test(r.cards));

/* ══════ ② FRIDAY 브리핑 — 규칙이 고르고, AI 는 말만 ══════ */
r = await p.evaluate(() => {
  const f=fridayFindings();
  return {titles:f.map(x=>x.title.replace(/<[^>]+>/g,'')), pri:f.map(x=>x.pri),
          card:$('friday-card').innerText, tag:$('friday-card').querySelector('.fr-tag').textContent};
});
ok('카드 결제 임박이 챙길 일로', r.titles.some(t=>/하나카드 결제 D-2/.test(t)), r.titles.join(' / '));
ok('  잔액 부족도 짚음', /모자라요/.test(JSON.stringify(r)), '');
ok('  급한 순서로 정렬', r.pri.every((v,i)=>!i||r.pri[i-1]>=v), r.pri.join(','));
ok('AI 없이도 브리핑 문장', /오늘 챙길 게 \d가지/.test(r.card), r.card.slice(0,80));
ok('  AI 꺼져 있으면 "오늘의 브리핑"', r.tag==='오늘의 브리핑', r.tag);

// 챙길 일이 없을 때
r = await p.evaluate(() => {
  const keep={a:S.accounts,c:S.cards,t:S.tx};
  S.accounts=[{id:'chk',type:'checking',name:'주거래',balance:9000000,cur:'KRW'}]; S.cards=[]; S.tx=[];
  _discInvalidate(); const f=fridayFindings(); const line=fridayRuleLine(f);
  S.accounts=keep.a; S.cards=keep.c; S.tx=keep.t; _discInvalidate();
  return {n:f.length,line};
});
ok('챙길 일 없으면 그렇게 말함', r.n===0&&/따로 챙길 일이 없어요/.test(r.line), r.line);

// AI 브리핑: 하루 한 번, 상황이 같으면 다시 묻지 않음
r = await p.evaluate(async () => {
  let calls=0, lastPrompt='';
  window.gemini=async q=>{calls++; lastPrompt=q; return '**하나카드** 결제가 이틀 뒤예요. 생활비통장에 미리 옮겨 두세요.';};
  S.settings.gemini='test-key'; S.friday=null;
  const f=fridayFindings();
  await fridayAsk(f); await fridayAsk(f);
  renderFriday();
  const out={calls, facts:/하나카드 결제 D-2/.test(lastPrompt), text:S.friday&&S.friday.text,
    card:$('friday-card').innerText, tag:$('friday-card').querySelector('.fr-tag').textContent};
  return out;
});
ok('AI 에게 계산된 사실을 넘김', r.facts);
ok('  같은 상황이면 한 번만 물음', r.calls===1, `${r.calls}회`);
ok('  마크다운 걷어내고 저장', r.text&&!/\*\*/.test(r.text), r.text);
ok('  카드에 AI 브리핑 표시', r.tag==='AI 브리핑'&&/이틀 뒤예요/.test(r.card), r.tag);

// AI 실패: 그날은 다시 묻지 않고, 규칙 문장으로 돈다
r = await p.evaluate(async () => {
  let calls=0;
  window.gemini=async()=>{calls++; throw new Error('quota');};
  S.friday=null;
  const f=fridayFindings();
  await fridayAsk(f); await fridayAsk(f);
  renderFriday();
  return {calls, fail:S.friday&&S.friday.failDay===todayStr(), card:$('friday-card').innerText};
});
ok('AI 실패해도 하루 한 번만 시도', r.calls===1&&r.fail, `${r.calls}회`);
ok('  규칙 브리핑으로 계속', /오늘 챙길 게/.test(r.card));

/* ══════ ③ 말로 기록하기 ══════ */
r = await p.evaluate(() => {
  const P=s=>nlParseLine(s);
  return {
    a:P('점심 김밥천국 8천 하나카드'),
    b:P('어제 스벅 1만2천'),
    c:P('3/2 쿠팡 12,000원 토스 체크'),
    d:P('월급 3,200,000'),
    e:P('맛있는 점심'),
    f:P('하나카드 노트북 1200000 3개월'),
    g:P('택시 15000 현금'),
    today:todayStr(), yst:addDays(todayStr(),-1),
  };
});
ok('"8천" → 8,000원', r.a.ok&&r.a.amount===8000, String(r.a.amount));
ok('  카드 이름으로 결제수단', r.a.payKind==='card'&&r.a.payId==='c1', `${r.a.payKind}|${r.a.payId}`);
ok('  키워드로 카테고리', r.a.cat==='식비', r.a.cat);
ok('  가맹점 메모만 남김', r.a.memo==='점심 김밥천국', `"${r.a.memo}"`);
ok('"1만2천" → 12,000원', r.b.amount===12000, String(r.b.amount));
ok('  "어제" → 어제 날짜', r.b.date===r.yst, r.b.date);
ok('  스벅 → 카페/간식', r.b.cat==='카페/간식', r.b.cat);
ok('"3/2" 날짜 · 콤마 금액 · 체크카드', r.c.amount===12000&&/-03-02$/.test(r.c.date)&&r.c.payId==='c2', `${r.c.date} ${r.c.payId}`);
ok('월급은 수입', r.d.type==='income'&&r.d.amount===3200000&&r.d.cat==='급여', `${r.d.type} ${r.d.cat}`);
ok('금액 없으면 ok=false', r.e.ok===false);
ok('신용카드 할부 개월', r.f.amount===1200000&&r.f.months===3, `${r.f.amount} ${r.f.months}개월`);
ok('현금 결제', r.g.payKind==='cash'&&r.g.cat==='택시', `${r.g.payKind} ${r.g.cat}`);

// 한 줄 → 평소 입력창이 채워져 열림 (바로 저장하지 않음)
r = await p.evaluate(() => {
  S.settings.gemini='';
  const n0=S.tx.length;
  renderFriday(); $('fr-input').value='점심 김밥천국 8천 하나카드'; fridaySay();
  const out={open:$('modal').classList.contains('open'), amt:txDraft.amount, pay:txDraft.payId, memo:txDraft.memo, saved:S.tx.length-n0};
  closeModal(); return out;
});
ok('한 줄이면 입력창을 채워 엶', r.open&&r.amt==='8000'&&r.pay==='c1'&&r.memo==='점심 김밥천국', JSON.stringify(r));
ok('  확인 전에는 저장 안 함', r.saved===0);

// 여러 줄 → 한꺼번에 확인 → 저장 (잔액 반영)
r = await p.evaluate(() => {
  const n0=S.tx.length, cash0=accById('chk').balance;
  renderFriday(); $('fr-input').value='점심 김밥 8000 현금\n커피 4500 주거래\n뭔지 모름';
  fridaySay();
  const sheet=$('sheet').innerText;
  nlSaveAll();
  const added=S.tx.slice(n0);
  return {sheet, n:added.length, kinds:added.map(x=>x.payKind+'|'+x.payId), chk:cash0-accById('chk').balance};
});
ok('여러 줄은 확인창에 모아 보여줌', /2건 기록할까요/.test(r.sheet)&&/금액을 못 찾은 줄: 뭔지 모름/.test(r.sheet), r.sheet.slice(0,60));
ok('  한 번에 저장', r.n===2, String(r.n));
ok('  통장 결제는 잔액에서 빠짐', r.chk===4500&&r.kinds.includes('account|chk'), `${r.chk} ${r.kinds}`);

// 금액을 못 찾은 줄만 AI 에게 (응답은 결제수단 이름을 실제 수단으로 다시 매칭)
r = await p.evaluate(async () => {
  let got='';
  window.gemini=async q=>{got=q; return '```json\n[{"date":"'+addDays(todayStr(),-1)+'","amount":"6500","memo":"편의점","type":"expense","pay":"토스 체크","cat":"편의점"},{"date":"2999-01-01","amount":3000,"memo":"미래","type":"expense","pay":"","cat":"없는카테고리"}]\n```';};
  S.settings.gemini='test-key';
  const n0=S.tx.length;
  renderFriday(); $('fr-input').value='김밥 5000\n어제 편의점에서 육천오백원';
  await fridaySay();
  const rows=nlDraft.map(x=>({...x}));
  closeModal(); S.settings.gemini='';
  return {onlyMiss:/육천오백원/.test(got)&&!/김밥 5000/.test(got), rows, saved:S.tx.length-n0, today:todayStr()};
});
ok('규칙으로 못 읽은 줄만 AI 에게', r.onlyMiss);
ok('  AI 결과도 확인창으로', r.rows.length===3&&r.saved===0, `${r.rows.length}건`);
const ai=r.rows.find(x=>x.memo==='편의점'), fut=r.rows.find(x=>x.memo==='미래');
ok('  결제수단 이름 → 실제 카드', ai&&ai.payKind==='card'&&ai.payId==='c2'&&ai.amount===6500&&ai.from==='ai', JSON.stringify(ai));
ok('  미래 날짜·모르는 카테고리는 바로잡음', fut&&fut.date===r.today&&fut.cat!=='없는카테고리', fut&&`${fut.date} ${fut.cat}`);

/* ══════ ④ 월초 자동 리포트 ══════ */
r = await p.evaluate(async () => {
  const ym=thisYM(), pm=prevYM(ym), day=new Date().getDate();
  S.reports={}; S.settings.gemini='';
  for(let i=1;i<=6;i++)S.tx.push({id:uid(),type:'expense',date:`${pm}-${pad(i+1)}`,amount:10000*i,cat:'식비',memo:'밥',payKind:'cash',payId:''});
  const view=curView;
  autoMonthlyReport();
  await new Promise(res=>setTimeout(res,300));
  return {day, has:!!S.reports[pm], view:curView===view, again:(()=>{const a=S.reports[pm]; autoMonthlyReport(); return S.reports[pm]===a;})()};
});
if(r.day<=10){
  ok('월초엔 지난달 리포트를 자동 생성', r.has);
  ok('  화면은 그대로', r.view);
  ok('  이미 있으면 다시 안 만듦', r.again);
}else{
  ok('11일 이후엔 자동 생성 안 함', !r.has);
}

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
