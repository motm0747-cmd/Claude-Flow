/* 과거 패턴 기반 AI 예측(cashflowHistory/flowForecast) */
import { chromium, APP, BASE } from './lib/env.mjs';
const errs=[];
const b=await chromium.launch();
const p=await b.newPage({viewport:{width:430,height:900}});
p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!/net::|ERR_/.test(t))errs.push('CONSOLE: '+t);});
await p.goto(BASE + '/',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(600);
const ok=(n,v,x='')=>{console.log(`${v?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!v)process.exitCode=1;};

let r;
/* ══════════ C) 과거 패턴 기반 AI 예측 ══════════ */

// 6개월치 수입·지출 시드: 최근 3개월은 지출이 이전 3개월보다 뚜렷이 늘어남 + 반복되는 비고정 지출(경조사비)
r = await p.evaluate(() => {
  S.accounts=[]; S.cards=[]; S.fixed=[]; S.tx=[]; S.invLogs=[]; S.flowForecast=null;
  for(let i=1;i<=6;i++){
    const d=new Date(); d.setMonth(d.getMonth()-i);
    const ym=`${d.getFullYear()}-${pad(d.getMonth()+1)}`;
    const expBase = i<=3 ? 2200000 : 1600000;  // 최근(i 작을수록 최근) 3개월이 더 높음
    S.tx.push({id:uid(),type:'income',date:ym+'-25',amount:3000000,cat:'급여',memo:'월급',payKind:'account',payId:'x'});
    S.tx.push({id:uid(),type:'expense',date:ym+'-10',amount:expBase,cat:'식비',memo:'생활비',payKind:'cash'});
    if(i%2===0)S.tx.push({id:uid(),type:'expense',date:ym+'-15',amount:150000,cat:'경조사비',memo:'축의금',payKind:'cash'});
  }
  _discInvalidate(); save();
  return cashflowHistory();
});
ok('6개월 데이터 인식', r.months===6, String(r.months));
ok('지출 증가 추세 감지', r.trendPct>0, r.trendPct+'%');
ok('비정기 반복 지출 감지(경조사비)', r.irregular.some(x=>x.cat==='경조사비'&&x.count===3), JSON.stringify(r.irregular));
ok('고정 등록된 카테고리는 반복지출에서 제외', !r.irregular.some(x=>x.cat==='식비'));

// 데이터 1개월 이하면 예측 불가 안내만
r = await p.evaluate(() => { S.tx=[]; _discInvalidate(); save(); return cashflowHistory(); });
ok('데이터 부족 시 0개월', r.months===0);

// AI 호출 — gemini 모킹, 원본 거래가 아니라 요약만 넘기는지 확인
r = await p.evaluate(async () => {
  // 다시 6개월 시드
  S.tx=[];
  for(let i=1;i<=6;i++){
    const d=new Date(); d.setMonth(d.getMonth()-i);
    const ym=`${d.getFullYear()}-${pad(d.getMonth()+1)}`;
    S.tx.push({id:uid(),type:'income',date:ym+'-25',amount:3000000,cat:'급여',memo:'월급',payKind:'account',payId:'x'});
    S.tx.push({id:uid(),type:'expense',date:ym+'-10',amount:2000000,cat:'식비',memo:'생활비',payKind:'cash'});
  }
  S.settings.gemini='test-key'; _discInvalidate(); save();
  window.gemini = async (prompt) => { window.__fcPrompt=prompt; return '다음 달 예상: 수입 300만원, 지출 200만원\n\n- 큰 변화 없어요\n\n다음 달 준비할 것: 여유자금 확보'; };
  openFlowAI();
  await flowForecast();
  const out=$('flow-fc-out').innerHTML;
  closeModal();
  return {out, prompt: window.__fcPrompt, saved: S.flowForecast};
});
ok('예측 결과 렌더', /다음 달 예상/.test(r.out), r.out.slice(0,60));
ok('결과 저장(S.flowForecast)', !!r.saved && r.saved.months===6, JSON.stringify(r.saved && {months:r.saved.months}));
ok('프롬프트에 월별 요약 포함', r.prompt.includes('월별수입지출') && r.prompt.includes('지출추세'));
ok('프롬프트에 개별 거래(memo) 미포함', !r.prompt.includes('생활비') && !r.prompt.includes('memo'),
  '프롬프트 길이 '+r.prompt.length+'자');

// 다시 열면 저장된 예측이 바로 보이는지
r = await p.evaluate(() => { openFlowAI(); const html=$('sheet').innerHTML; closeModal(); return html; });
ok('다시 열면 저장된 예측 표시', /다시 예측받기/.test(r) && /다음 달 예상/.test(r));

// 데이터 부족하면 버튼 비활성 + 안내문
r = await p.evaluate(() => {
  S.tx=[]; S.flowForecast=null; _discInvalidate(); save();
  openFlowAI();
  const disabled=$('flow-fc-btn').hasAttribute('disabled');
  const html=$('flow-fc-out').innerHTML;
  closeModal();
  return {disabled, html};
});
ok('기록 부족하면 버튼 비활성', r.disabled===true);
ok('기록 부족 안내 문구', /2개월 이상/.test(r.html));

console.log(errs.length? '❌ 콘솔/페이지 오류:\n'+errs.join('\n') : '✅ 오류 없음');
if(errs.length)process.exitCode=1;
await b.close();
