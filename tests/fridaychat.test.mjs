/* FRIDAY 대화 — 입력칸 하나(기록/질문 자동 구분) · 계산으로 바로 답 · AI 도구 호출(앱 계산 조회)
 * 날짜를 2026-12-10 으로 고정한다 (하나카드 결제일 13일 → 이번 결제는 12/13, 그다음은 1/13). */
import { chromium, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:430,height:900},timezoneId:'Asia/Seoul',serviceWorkers:'block'});
const p=await ctx.newPage();
await p.clock.install({time:new Date('2026-12-10T10:00:00+09:00')});
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_|Failed to load resource/.test(t))errs.push('CONSOLE: '+t);});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

await p.evaluate(() => {
  S.accounts=[
    {id:'chk',type:'checking',name:'주거래',balance:1500000,cur:'KRW'},
    {id:'sub',type:'checking',name:'생활비통장',balance:300000,cur:'KRW'},
  ];
  S.cards=[
    {id:'c1',type:'credit',name:'하나카드',accountId:'sub',payDay:13,tiers:[],exclCats:[],perks:[]},
    {id:'c2',type:'check',name:'토스 체크',accountId:'chk',tiers:[],exclCats:[],perks:[]},
  ];
  S.fixed=[{id:'f1',kind:'expense',name:'넷플릭스',amount:17000,day:20,payKind:'card',payId:'c1',cat:'구독',since:'2026-01-01'},
           {id:'f2',kind:'income',name:'월급',amount:3000000,day:25,payKind:'account',payId:'chk',cat:'급여',since:'2026-01-01'}];
  S.budgets={}; S.settings.buffer=0; S.reports={}; S.friday=null; S.askLog=[]; S.goals=[];
  S.settings.gemini='';
  S.tx=[
    {id:'t0',type:'expense',date:'2026-11-15',amount:400000,cat:'쇼핑',memo:'겨울옷',payKind:'card',payId:'c1',months:1,paidPortions:0},
    {id:'t1',type:'expense',date:'2026-11-20',amount:600000,cat:'쇼핑',memo:'노트북',payKind:'card',payId:'c1',months:3,paidPortions:0},
    {id:'t2',type:'expense',date:'2026-12-03',amount:12000,cat:'식비',memo:'김밥천국',payKind:'card',payId:'c2'},
    {id:'t3',type:'expense',date:'2026-12-05',amount:23000,cat:'배달',memo:'배민',payKind:'card',payId:'c1',months:1,paidPortions:0},
    {id:'t4',type:'expense',date:'2026-12-08',amount:18000,cat:'배달',memo:'배민',payKind:'card',payId:'c1',months:1,paidPortions:0},
  ];
  _discInvalidate(); save(); switchView('home'); renderHome();
});

/* ══════ ① 입력칸 하나 — 기록인지 질문인지 ══════ */
let r = await p.evaluate(() => ({
  q:['다음 카드값 얼마야?','이번 달 얼마 남았어','할부 언제 끝나','노트북 150만원 사도 돼?','배달 얼마 썼는지 알려줘'].map(frIsQuestion),
  rec:['점심 김밥천국 8000 하나카드','월급 3,200,000','어제 스벅 1만2천','택시 15000 현금'].map(frIsQuestion),
}));
ok('질문은 질문으로', r.q.every(Boolean), JSON.stringify(r.q));
ok('기록은 기록으로', r.rec.every(x=>!x), JSON.stringify(r.rec));

r = await p.evaluate(() => {
  const n0=S.tx.length; renderFriday();
  $('fr-input').value='다음 카드값 얼마야?'; fridaySay();
  const out={sheet:$('sheet').innerText, saved:S.tx.length-n0, nb:nextBillOf(S.cards[0]),
    nx:cardPayOn(S.cards[0],'2027-01',2), btn:[...document.querySelectorAll('#ask-log button')].map(x=>x.textContent)};
  return out;
});
ok('홈 입력칸에 질문 → 대화창에서 답', /FRIDAY/.test(r.sheet)&&/다음 카드값 얼마야/.test(r.sheet), r.sheet.slice(0,60));
ok('  기록은 안 만듦', r.saved===0);
const nbTxt=r.nb.net.toLocaleString('ko-KR');
ok('  이번 결제 = 홈 카드와 같은 계산 (12/13)', r.nb.date==='2026-12-13'&&r.sheet.includes('12/13 결제 '+nbTxt), `${r.nb.date} ${nbTxt}`);
ok('  11월 사용분만 (일시불 40만 + 할부 1회차 20만)', r.nb.net===600000, String(r.nb.net));
ok('  그다음 결제 1/13 예상', r.sheet.includes('1/13엔 약 '+Math.round(r.nx.v).toLocaleString('ko-KR')), String(Math.round(r.nx.v)));
ok('  답 아래에 화면으로 가는 버튼', r.btn.includes('카드 결제 보기'), r.btn.join(','));
ok('  "앱 계산" 표시', /앱 계산/.test(r.sheet));

r = await p.evaluate(() => {
  [...document.querySelectorAll('#ask-log button')].find(x=>x.textContent==='카드 결제 보기').click();
  return {view:curView, cv:cardView, open:$('modal').classList.contains('open')};
});
ok('버튼 누르면 카드 결제 화면', r.view==='cards'&&r.cv==='bill'&&!r.open, JSON.stringify(r));

r = await p.evaluate(() => {
  switchView('home'); renderFriday(); $('fr-input').value='카드값'; fridaySay();
  const a=$('modal').classList.contains('open')&&/결제/.test($('sheet').innerText); closeModal();
  $('fr-input').value='점심 김밥천국 8천 하나카드'; fridaySay();
  const rec={amt:txDraft.amount,pay:txDraft.payId}; closeModal();
  return {a,rec};
});
ok('"카드값" 한 단어도 질문으로', r.a);
ok('  기록은 예전처럼 입력창', r.rec.amt==='8000'&&r.rec.pay==='c1', JSON.stringify(r.rec));

/* ══════ ② 계산으로 바로 답하는 질문 ══════ */
r = await p.evaluate(() => {
  const s=safeSpend();
  return {
    safe:frQuick('이번 달 얼마 더 쓸 수 있어?'), usable:s.usable, perDay:s.perDay,
    inst:frQuick('할부 언제 끝나?'), fixed:frQuick('고정비 얼마 나가?'), acc:frQuick('통장 잔액'),
    spent:frQuick('이번 달 어디에 많이 썼어?'),
    adv:frQuick('카드값 줄이려면 어떻게 해?'), adv2:frQuick('다음 달에 뭘 줄이면 좋을까?'),
  };
});
ok('쓸 수 있는 돈 = safeSpend', r.safe&&r.safe.text.includes(r.usable.toLocaleString('ko-KR'))&&r.safe.text.includes('월급'), r.safe&&r.safe.text.split('\n')[0]);
ok('할부: 남은 회차와 마지막 결제', r.inst&&/노트북 \(하나카드\): 매달 200,000원 · 3회 남음/.test(r.inst.text)&&/2027년 2월 13일 결제가 마지막/.test(r.inst.text), r.inst&&r.inst.text.replace(/\n/g,' | '));
ok('고정비 목록·합계', r.fixed&&/1건, 모두 17,000원/.test(r.fixed.text)&&/넷플릭스/.test(r.fixed.text), r.fixed&&r.fixed.text.split('\n')[0]);
ok('통장 잔액', r.acc&&/1,800,000원/.test(r.acc.text), r.acc&&r.acc.text.split('\n')[0]);
ok('이번 달 지출·상위 카테고리', r.spent&&/53,000원/.test(r.spent.text)&&/배달 41,000원/.test(r.spent.text), r.spent&&r.spent.text.replace(/\n/g,' | '));
ok('조언 질문은 계산으로 답하지 않음 (AI 몫)', r.adv===null&&r.adv2===null);

r = await p.evaluate(() => {
  S.askLog=[]; openAskModal('노트북 150만원 사도 돼?');
  const t=$('sheet').innerText; closeModal(); return t;
});
ok('AI 없을 때 자유 질문 → 연결 안내', /AI 가 있어야/.test(r)&&/카드값·쓸 수 있는 돈/.test(r), '');

/* ══════ ③ 도구 — AI 가 부르는 앱 계산 ══════ */
r = await p.evaluate(() => ({
  s:frRun('search_tx',{query:'배민'}),
  s2:frRun('search_tx',{from:'2026-11-01',to:'2026-11-30'}),
  sum:frRun('spending_summary',{by:'cat'}),
  sumM:frRun('spending_summary',{by:'month',from:'2026-11-01',to:'2026-12-31'}),
  buy:frRun('buy_check',{amount:300000,months:1}), usable:safeSpend().usable,
  bills:frRun('card_bills',{card:'하나'}),
  bad:frRun('nope',{}),
  decl:frDecls().map(d=>d.name), declBuy:frDecls().find(d=>d.name==='buy_check'),
}));
ok('search_tx: 이번 달 배민 2건 41,000', r.s.건수===2&&r.s.합계===41000, JSON.stringify(r.s).slice(0,120));
ok('  기간 지정', r.s2.건수===2&&r.s2.합계===1000000, `${r.s2.건수} ${r.s2.합계}`);
ok('spending_summary: 카테고리별', r.sum.항목[0].항목==='배달'&&r.sum.항목[0].금액===41000&&r.sum.합계===53000, JSON.stringify(r.sum.항목));
ok('  월별', r.sumM.항목.map(x=>x.항목).join(',')==='2026-11,2026-12', JSON.stringify(r.sumM.항목));
ok('buy_check = 사도 될까 계산', r.buy.산뒤쓸수있는돈===r.usable-300000, JSON.stringify(r.buy));
ok('card_bills: 카드 이름으로 거르기', r.bills.length===1&&r.bills[0].카드==='하나카드'&&r.bills[0].이번결제.금액===600000, JSON.stringify(r.bills[0]).slice(0,160));
ok('  없는 도구는 오류로', !!r.bad.오류);
ok('도구 선언 9개', r.decl.length===9&&r.decl.includes('card_bills')&&r.decl.includes('search_tx'), r.decl.join(','));
ok('  인자 있는 도구는 parameters 스키마', r.declBuy.parameters.type==='object'&&r.declBuy.parameters.required[0]==='amount');

/* ══════ ④ AI 가 도구를 불러 답함 (로컬 키 · Gemini 요청 모양 확인) ══════ */
const reqs=[];
await p.route(/generativelanguage\.googleapis\.com/, async route => {
  const body=JSON.parse(route.request().postData()); reqs.push(body);
  const res=reqs.length===1
    ? {candidates:[{content:{role:'model',parts:[{functionCall:{name:'card_bills',args:{card:'하나'}},thoughtSignature:'SIG1'}]}}]}
    : {candidates:[{content:{role:'model',parts:[{text:'생각',thought:true},{text:'하나카드는 12/13에 600,000원이 나가요.\n\n- 생활비통장 잔액이 모자라니 미리 옮겨 두세요.'}]}}]};
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(res)});
});
r = await p.evaluate(async () => {
  S.settings.gemini='test-key'; S.askLog=[{role:'user',text:'안녕'},{role:'ai',text:'안녕하세요'}];
  openAskModal(); await askAI('카드값 줄이려면 어떻게 해?');
  const log=S.askLog.slice(-1)[0];
  return {log, sheet:$('sheet').innerText, btn:[...document.querySelectorAll('#ask-log button')].map(x=>x.textContent)};
});
const q1=reqs[0]||{}, q2=reqs[1]||{};
ok('Gemini 에 역할 지시(systemInstruction)', /FRIDAY/.test(JSON.stringify(q1.systemInstruction||'')));
ok('  도구 목록 전달', (q1.tools||[])[0]?.functionDeclarations?.length===9);
ok('  낮은 temperature', q1.generationConfig?.temperature===0.3, JSON.stringify(q1.generationConfig));
ok('  이전 대화가 user/model 차례로', q1.contents?.[0]?.role==='user'&&q1.contents?.[1]?.role==='model'&&q1.contents?.[1]?.parts?.[0]?.text==='안녕하세요');
ok('  지금 상태(앱 계산)를 함께', /\[지금 상태\]/.test(JSON.stringify(q1.contents?.slice(-1))) && /다음카드결제/.test(JSON.stringify(q1.contents)));
const fr=(q2.contents||[]).slice(-1)[0]?.parts?.[0]?.functionResponse;
ok('도구 실행 결과를 되돌려 줌', fr&&fr.name==='card_bills'&&fr.response.result[0].이번결제.금액===600000, JSON.stringify(fr).slice(0,120));
ok('  모델 응답(생각 서명 포함)을 그대로 이어 붙임', JSON.stringify(q2.contents).includes('SIG1'));
ok('최종 답 표시 (생각 부분은 빼고)', r.log.text.startsWith('하나카드는 12/13에 600,000원')&&!/생각/.test(r.log.text), r.log.text.slice(0,40));
ok('  쓴 도구로 화면 버튼', r.btn.includes('카드 결제 보기'), r.btn.join(','));
ok('  "AI · 앱 데이터 확인" 표시', /AI · 앱 데이터 확인/.test(r.sheet));
await p.unroute(/generativelanguage\.googleapis\.com/);

/* ══════ ⑤ 예전 서버(도구 모름)여도 답은 온다 ══════ */
r = await p.evaluate(async () => {
  let got=null; const keep={ready:Sync.aiReady,raw:Sync.callAIRaw};
  Sync.aiReady=()=>true; Sync.callAIRaw=async body=>{got=body; return {text:'예전 서버 답이에요.'};};
  S.settings.gemini=''; S.askLog=[];
  openAskModal(); await askAI('이번 달 소비 분석해줘');
  Sync.aiReady=keep.ready; Sync.callAIRaw=keep.raw;
  const last=S.askLog.slice(-1)[0]; closeModal();
  return {last, prompt:got&&got.prompt, tools:got&&got.tools&&got.tools.length, sys:!!(got&&got.system)};
});
ok('서버로 도구·역할·대화 함께 보냄', r.tools===9&&r.sys, `${r.tools} ${r.sys}`);
ok('  예전 서버용 한 덩어리 prompt 도', /\[질문\] 이번 달 소비 분석해줘/.test(r.prompt||'')&&/\[지금 상태\]/.test(r.prompt||'')&&(r.prompt||'').length<=11500);
ok('  예전 서버 답도 표시', r.last.text==='예전 서버 답이에요.', r.last.text);

/* ══════ ⑥ 저장된 대화의 버튼은 우리 목록에 있는 것만 ══════ */
r = await p.evaluate(() => {
  S.askLog=[{role:'ai',text:'x',acts:[{label:'나쁜버튼',js:'alert(1)'},{label:'카드 결제 보기',js:"closeModal();switchView('cards');setCardView('bill')"}]}];
  openAskModal(); const b=[...document.querySelectorAll('#ask-log button')].map(x=>x.textContent); closeModal(); S.askLog=[];
  return b;
});
ok('모르는 코드 버튼은 그리지 않음', !r.includes('나쁜버튼')&&r.includes('카드 결제 보기'), r.join(','));

/* ══════ ⑦ 리포트·브리핑·말로 기록도 앱 계산·설정을 받음 ══════ */
r = await p.evaluate(async () => {
  const calls=[]; const keep=window.gemini;
  window.gemini=async (q,o)=>{calls.push({q,o}); return /JSON/.test(q)?'{"headline":"h","commentary":"c","tips":["a","b","c"]}':'브리핑';};
  S.settings.gemini='test-key'; S.friday=null; S.reports={};
  await genReport('2026-12',{quiet:true});
  await fridayAsk(fridayFindings());
  window.gemini=keep; S.settings.gemini='';
  const prof=aiProfile('2026-12');
  return {rep:calls[0], brief:calls[1], prof};
});
ok('리포트는 JSON 모드', r.rep&&r.rep.o&&r.rep.o.json===true);
ok('  리포트 데이터에 다음 카드 결제·할부', /다음카드결제/.test(r.rep.q)&&/"할부"/.test(r.rep.q));
ok('aiProfile: 카드 결제 = 앱 계산', r.prof.다음카드결제[0].금액===600000&&r.prof.다음카드결제[0].날짜==='2026-12-13', JSON.stringify(r.prof.다음카드결제));
ok('  쓸 수 있는 돈', typeof r.prof.지금쓸수있는돈.금액==='number');
ok('브리핑에 지금 상태', r.brief&&/\[지금 상태\]/.test(r.brief.q)&&/쓸수있는돈/.test(r.brief.q));

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
