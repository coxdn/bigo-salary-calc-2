'use strict';
// Factory data includes both host tenure categories.
const DEFAULT_PLANS = [
 ['E',5000,9999,3500,null],['D',10000,29999,7000,85],['C',30000,49999,21000,240],['B−',50000,79999,35000,400],['B+',80000,119999,56000,600],['A',120000,159999,84000,900],
 ['S1',160000,199999,112000,1200],['S2',200000,259999,140000,1500],['S3',260000,329999,168000,1800],['S4',330000,429999,210000,2200],['S5',430000,549999,266000,2800],['S6',550000,679999,333000,3500],['S7',680000,849999,400000,4200],['S8',850000,1049999,500000,5200],['S9',1050000,1299999,595000,6200],['S10',1300000,1599999,690000,7200],['S11',1600000,1999999,825000,8600],['S12',2000000,2499999,1000000,10400],['S13',2500000,3199999,1250000,13000],['S14',3200000,3999999,1520000,16000],['S15',4000000,4999999,1900000,20000],['S16',5000000,null,2370000,25000]
].map(([name,min,max,regional,commission])=>({name,min,max,regional,commission,noviceCommission:({E:50,D:100,C:280})[name]??commission}));
const WITHDRAWAL_BEANS_PER_USD=210;
const DEFAULT_INPUTS={tenure:'experienced',regional:'28150',foreign:'23411',targetMode:'auto',target:'50000',percent:'70',baselineMode:'auto',manualCommission:'240',policy:'fallback',customMin:'80000',customMax:'119999',customCommission:'600',currency:'USD',rubRate:'87',usdtRate:'1.032',pack:'5000',ratio:'1',priceR:'102.82',priceF:'102.82',packMode:'linear',buyR:'6850',buyF:'0'};
const PLAN_KEY='bigo-calculator.plans.v2', LEGACY_PLAN_KEY='bigo-calculator.plans.v1', INPUT_KEY='bigo-calculator.inputs.v1';
const $=id=>document.getElementById(id);
const clone=x=>JSON.parse(JSON.stringify(x));
const esc=x=>String(x).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const nf=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0});
const mf=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const pf=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4});
const num=x=>Number.isFinite(x)?nf.format(x):'Без ограничения';
const money=x=>Number.isFinite(x)?mf.format(Math.abs(x)<1e-9?0:x)+' $':'Без ограничения';
const signed=x=>(x>1e-9?'+':'')+money(x);
const pct=x=>Number.isFinite(x)?pf.format(x)+' %':'—';
const MAX_BEANS=1e9;
const levelName=p=>p?p.name+' ('+num(p.min)+'–'+(p.max===null?'∞':num(p.max))+')':'Нет выполненного плана';
const status=x=>x>1e-8?'good':x< -1e-8?'bad':'warn';
const ceil=x=>Math.ceil(x-1e-9);
const floor=x=>Math.floor(x+1e-9);
let plans=clone(DEFAULT_PLANS), autoBuy=true, storageMessage='', lastCalculation=null;
const DRAFT_KEY='bigo-calculator.editor-draft.v1';
const PROFILE_KEY='bigo-calculator.profiles.v1';
const APP_VERSION='4.3.1';
let lastRenderedTarget=null;
let profileStore={version:1,activeId:null,entries:[]}, profilesReady=false;
function storageError(){storageMessage='Локальное хранилище недоступно или повреждено. Изменения могут не сохраниться после закрытия страницы.';$('storageStatus').hidden=false;$('storageStatus').textContent=storageMessage;}
function readStorage(key){try{const value=localStorage.getItem(key);return value?JSON.parse(value):null;}catch(e){storageError();return null;}}
function writeStorage(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch(e){storageError();return false;}}
function removeStorage(key){try{localStorage.removeItem(key);}catch(e){storageError();}}
function mark(el,message){el.classList.toggle('invalid',!!message);el.setAttribute('aria-invalid',String(!!message));el.title=message||'';const err=el.parentElement.querySelector('.error');if(err)err.textContent=message;}
function notice(id,text,cls=''){const el=$(id);el.textContent=text;el.className='notice '+cls;}
function planErrors(rows){
 const errors=rows.map(()=>({}));const int=x=>Number.isSafeInteger(x)&&x>=0&&x<=MAX_BEANS;
 rows.forEach((p,i)=>{const e=errors[i];
  if(typeof p.name!=='string'||!p.name.trim())e.name='Введите название';
  if(!int(p.min)||p.min<1)e.min='Целое число от 1 до 1 млрд';
  if(p.max!==null&&(!int(p.max)||p.max<p.min))e.max='Не меньше нижней границы';
  if(!int(p.regional)||p.regional>p.min)e.regional='От 0 до нижней границы';
  for(const key of ['commission','noviceCommission'])if(p[key]!==null&&(!Number.isFinite(p[key])||p[key]<0||p[key]>1e9))e[key]='От 0 до 1 млрд либо пусто';
  if(p.commission===null&&p.noviceCommission===null)e.commission=e.noviceCommission='Уровень должен быть доступен хотя бы одной категории';
  if(i>0){const prev=rows[i-1];if(prev.max===null){errors[i-1].max='Без лимита может быть только последний уровень';e.min='Пересечение диапазонов';}else if(p.min<=prev.max){e.min='Пересечение или неверный порядок';errors[i-1].max='Пересечение диапазонов';}if(p.min<=prev.min)e.min='Уровни должны идти по возрастанию';}
 });
 for(const key of ['commission','noviceCommission']){let prev=-Infinity;rows.forEach((p,i)=>{if(p[key]===null)return;if(p[key]<prev)errors[i][key]='Комиссия не должна уменьшаться в этой категории';prev=p[key];});}
 return errors;
}
function validPlans(rows){return Array.isArray(rows)&&rows.length>0&&rows.length<=200&&rows.every(p=>p&&typeof p==='object')&&!planErrors(rows).some(e=>Object.keys(e).length)&&['commission','noviceCommission'].every(k=>rows.some(p=>p[k]!==null));}
function activePlans(rows,tenure){const key=tenure==='novice'?'noviceCommission':'commission';return rows.filter(p=>p[key]!==null).map(p=>({...p,commission:p[key]}));}
function migratePlans(rows){
 if(!Array.isArray(rows)||!rows.every(p=>p&&typeof p==='object'))return null;
 const migrated=rows.map(p=>({...p,noviceCommission:({10000:100,30000:280})[p.min]??p.commission}));
 const e=DEFAULT_PLANS[0];if(!migrated.some(p=>p.min<=e.max&&(p.max===null||p.max>=e.min)))migrated.push(clone(e));
 migrated.sort((a,b)=>a.min-b.min);
 // Preserve legacy custom commissions and monotonic order if factory novice values conflict.
 if(!validPlans(migrated)){for(const p of migrated)if(p.min===10000||p.min===30000)p.noviceCommission=p.commission;}
 return validPlans(migrated)?migrated:null;
}
function availablePlans(){return activePlans(plans,$('tenure').value);}
function populateTargets(preferred){
 const sel=$('target'),available=availablePlans();sel.replaceChildren();
 const empty=new Option('Нет доступного плана','');empty.disabled=true;empty.hidden=true;sel.add(empty);
 for(const p of available)sel.add(new Option(levelName(p)+' · '+money(p.commission),String(p.min)));
 sel.add(new Option('Custom — свой план','custom'));sel.value=String(preferred);
 if(!sel.value&&preferred!==''){const next=available.find(p=>p.min>=Number(preferred));sel.value=String((next??available.at(-1))?.min??'custom');}
}
function setTargetPercent(){const p=availablePlans().find(p=>String(p.min)===$('target').value);if(p)$('percent').value=String(p.regional/p.min*100);}
function nearestTargetPlan(regional,foreign,table,policy){
 const total=regional+foreign,current=choosePlan(total,regional,table,policy);
 for(const plan of table){
  if(current&&plan.min<=current.min)continue;
  const needs=getNeeds({target:plan,r:regional,total});
  if(needs.reqTotal<=needs.maxAdd)return plan;
 }
 return current&&inRange(total,current)?current:null;
}
function refreshTargetSelection(){
 const select=$('target'),hint=$('targetSelectionStatus');
 const previous=lastRenderedTarget??select.value;
 let message='Цель выбрана вручную. Для автоматического подбора переключите режим.',tone='';
 if($('targetMode').value==='auto'){
  const inputs=[$('regional'),$('foreign')];
  const beans=inputs.map(input=>Number(input.value));
  const valid=inputs.every((input,i)=>input.value.trim()&&!input.validity.badInput&&Number.isSafeInteger(beans[i])&&beans[i]>=0&&beans[i]<=MAX_BEANS);
  if(valid){
   const [regional,foreign]=beans,table=availablePlans();
   const plan=nearestTargetPlan(regional,foreign,table,$('policy').value);
   const value=plan?String(plan.min):'';
   if(select.value!==value){select.value=value;setTargetPercent();autoBuy=true;}
   if(plan){
    const reached=qualify(regional+foreign,regional,plan);
    message=reached?`Достигнут последний доступный план ${plan.name} · ${money(plan.commission)}.`:`Автоматически выбран план ${plan.name} · ${money(plan.commission)}.`;
    tone='good';
   }else{message='Нет достижимого плана для введённых бобов. Можно выбрать цель вручную.';tone='warn';}
  }else{message='Введите корректное количество бобов для автоподбора.';}
 }
 if(hint.textContent!==message)hint.textContent=message;
 hint.className=tone;
 if(previous!==select.value){
  select.classList.remove('target-changed');
  void select.offsetWidth;
  select.classList.add('target-changed');
 }
 lastRenderedTarget=select.value;
}
function restoredInputs(saved){
 const values={...DEFAULT_INPUTS,...saved};
 delete values.rate;
 if(saved?.targetMode!=='auto'&&saved?.targetMode!=='manual')values.targetMode=saved?.target==='custom'?'manual':'auto';
 return values;
}
function showFields(){const custom=$('target').value==='custom';$('customFields').hidden=!custom;$('manualWrap').hidden=$('baselineMode').value!=='manual';$('rubWrap').hidden=$('currency').value!=='RUB';$('usdtWrap').hidden=$('currency').value==='USD';}
function getNumber(id,opts={}){const el=$(id);const v=el.value.trim();const n=Number(v);let msg='';if(!v&&opts.optional){mark(el,'');return null;}if(!v||!Number.isFinite(n)||el.validity.badInput)msg='Введите число';else if(opts.integer&&!Number.isSafeInteger(n))msg='Требуется целое число';else if(n<(opts.min??0)||n>(opts.max??1e9))msg='Допустимо: '+(opts.min??0)+'–'+(opts.max??1e9);mark(el,msg);if(msg)throw new Error(id);return n;}
function collect(){let bad=false;const read=(id,opts)=>{try{return getNumber(id,opts);}catch{bad=true;return NaN;}};const integer={integer:true};const positive={min:0.000001};const r=read('regional',integer),f=read('foreign',integer),percent=read('percent',{max:100}),pack=read('pack',{integer:true,min:1}),ratio=read('ratio',positive),priceR=read('priceR'),priceF=read('priceF');
 const currency=$('currency').value;const rub=currency==='RUB'?read('rubRate',positive):1;const usdt=currency!=='USD'?read('usdtRate',positive):1;const manual=$('baselineMode').value==='manual'?read('manualCommission'):null;
 let target;const custom=$('target').value==='custom';if(custom){const min=read('customMin',{integer:true,min:1}),max=read('customMax',{integer:true,min:1,optional:true}),commission=read('customCommission');if(max!==null&&Number.isFinite(max)&&max<min){mark($('customMax'),'Верхняя граница меньше нижней');bad=true;}target={name:'Custom',min,max,commission,regional:ceil(min*percent/100)};}else{const p=availablePlans().find(p=>String(p.min)===$('target').value);if(!p)return null;target={...p,regional:Math.abs(percent-p.regional/p.min*100)<1e-10?p.regional:ceil(p.min*percent/100)};}
 const buyR=autoBuy?0:read('buyR',integer),buyF=autoBuy?0:read('buyF',integer);if(bad)return null;
 const fx=currency==='RUB'?usdt/rub:currency==='USDT'?usdt:1;const packBeans=pack*ratio;const cR=priceR*fx,cF=priceF*fx;const mode=$('packMode').value;const policy=$('policy').value;
 if(!Number.isSafeInteger(Math.round(packBeans))||packBeans<1||Math.abs(packBeans-Math.round(packBeans))>1e-7){mark($('ratio'),'Один пакет должен давать целое положительное число бобов');return null;}
 return {r,f,total:r+f,percent,rate:WITHDRAWAL_BEANS_PER_USD,packBeans,cR,cF,uR:cR/packBeans,uF:cF/packBeans,mode,policy,manual,target,custom,buyR,buyF};}
function effectivePlans(d){const available=availablePlans();return d.custom?available:available.map(p=>p.min===d.target.min?d.target:p);}
function qualify(total,regional,p){return total>=p.min&&regional>=p.regional;}
function inRange(total,p){return total>=p.min&&(p.max===null||total<=p.max);}
function choosePlan(total,regional,table,policy){return [...table].reverse().find(p=>qualify(total,regional,p)&&(policy==='fallback'||inRange(total,p)))||null;}
function cost(n,c,d){if(!n)return 0;return d.mode==='whole'?Math.ceil(n/d.packBeans-1e-10)*c:n*c/d.packBeans;}
function getNeeds(d){const p=d.target;const reqR=Math.max(0,p.regional-d.r),reqTotal=Math.max(0,p.min-d.total,reqR),flex=reqTotal-reqR;const maxAdd=p.max===null?Infinity:p.max-d.total;return {reqR,reqTotal,flex,maxAdd,maxForeign:maxAdd-reqR};}
function suggested(d,n){const allR=[n.reqTotal,0],minR=[n.reqR,n.flex];if(d.mode==='linear')return d.uR<d.uF?allR:minR;
 // Check package boundaries near both ends and all boundaries when practical.
 let best=minR,bestCost=cost(best[0],d.cR,d)+cost(best[1],d.cF,d);const consider=r=>{if(r<n.reqR||r>n.reqTotal||!Number.isSafeInteger(r))return;const f=n.reqTotal-r,c=cost(r,d.cR,d)+cost(f,d.cF,d);if(c<bestCost-1e-8){bestCost=c;best=[r,f];}};consider(allR[0]);const first=floor(n.reqR/d.packBeans),last=ceil(n.reqTotal/d.packBeans);const count=last-first;const check=k=>{for(const x of [floor(k*d.packBeans),ceil(k*d.packBeans),n.reqTotal-floor(k*d.packBeans),n.reqTotal-ceil(k*d.packBeans)])for(const delta of [-1,0,1])consider(x+delta);};if(count<=10000){for(let k=first;k<=last;k++)check(k);const fmax=ceil(n.flex/d.packBeans);if(fmax<=10000)for(let k=0;k<=fmax;k++)check(k);}else{for(let k=0;k<20;k++){check(first+k);check(last-k);check(k);check(ceil(n.flex/d.packBeans)-k);}}return best;}
function renderMetric(label,value,cls='',hint=''){return `<div class="metric"><span>${esc(label)}</span><strong class="${cls}">${esc(value)}</strong>${hint?`<small>${esc(hint)}</small>`:''}</div>`;}
function row(label,vals,cls=''){return `<tr class="${cls}"><td>${esc(label)}</td>${vals.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`;}
function uniformThreshold(d,delta,c){const unit=c/d.packBeans-1/d.rate;if(delta<0)return null;if(unit<=1e-14)return Infinity;let n=Math.max(0,floor(delta/unit));if(d.mode==='whole'){const k=Math.max(0,floor(n/d.packBeans));const bound=floor(k*d.packBeans);if(cost(bound,c,d)-bound/d.rate<=delta+1e-8)return bound;return Math.max(0,floor((k-1)*d.packBeans));}return n;}
function cappedThreshold(d,delta,c,cap){const max=uniformThreshold(d,delta,c);if(max===null)return null;let n=Math.max(0,Math.min(cap,max));if(d.mode==='whole'&&cost(n,c,d)-n/d.rate>delta+1e-8)n=Math.max(0,floor(floor(n/d.packBeans)*d.packBeans));return n;}
function currentCommission(d,table){const p=choosePlan(d.total,d.r,table,d.policy);return {p,value:d.manual===null?(p?.commission??0):d.manual};}
function inputNumber(values,key,min=0,max=MAX_BEANS){
 const raw=String(values[key]??'').trim(),number=Number(raw);
 return raw&&Number.isFinite(number)&&number>=min&&number<=max?number:NaN;
}
function thresholdPricing(values){
 const read=(key,min=0,max=MAX_BEANS)=>inputNumber(values,key,min,max);
 const pack=read('pack',1),ratio=read('ratio',0.000001),price=read('priceR');
 const rub=values.currency==='RUB'?read('rubRate',0.000001):1,usdt=values.currency!=='USD'?read('usdtRate',0.000001):1;
 const packBeans=pack*ratio;
 if(!['USD','RUB','USDT'].includes(values.currency)||!['linear','whole'].includes(values.packMode)||![pack,ratio,price,rub,usdt].every(Number.isFinite)||!Number.isSafeInteger(pack)||!Number.isSafeInteger(Math.round(packBeans))||packBeans<1||Math.abs(packBeans-Math.round(packBeans))>1e-7)return null;
 const fx=usdt/rub;
 return {rate:WITHDRAWAL_BEANS_PER_USD,packBeans,cR:price*fx,mode:values.packMode,fx};
}
function calculateThresholds(d,table){
 const rows=[...table].sort((a,b)=>a.min-b.min);
 return rows.map((p,i)=>{
  const prev=rows[i-1]??null,before=prev?.commission??0,delta=p.commission-before;
  const buy=cappedThreshold(d,delta,d.cR,p.min-(prev?.min??0)),minEarn=buy===null?null:p.min-buy;
  const withdrawalIncome=buy===null?null:buy/d.rate,additionalRevenue=buy===null?null:delta+withdrawalIncome,purchaseCost=buy===null?null:cost(buy,d.cR,d),netProfit=buy===null?null:additionalRevenue-purchaseCost;
  return {p,prev,before,delta,minEarn,buy,withdrawalIncome,additionalRevenue,purchaseCost,netProfit,feasible:netProfit!==null&&netProfit>=-1e-8};
 });
}
function currentScenarioInputs(values,pricing){
 const r=inputNumber(values,'regional'),f=inputNumber(values,'foreign'),priceF=inputNumber(values,'priceF');
 const manual=values.baselineMode==='manual'?inputNumber(values,'manualCommission'):null;
 if(!pricing||!Number.isSafeInteger(r)||!Number.isSafeInteger(f)||!Number.isFinite(priceF)||(manual!==null&&!Number.isFinite(manual)))return null;
 const cF=priceF*pricing.fx;
 return {...pricing,r,f,total:r+f,cF,uR:pricing.cR/pricing.packBeans,uF:cF/pricing.packBeans,policy:values.policy,manual};
}
function calculateCurrentScenarios(d,table){
 if(!d)return [];
 const base=currentCommission(d,table);
 return table.map(plan=>{
  const needs=getNeeds({...d,target:plan});
  if(needs.maxAdd<0)return {plan,status:'Диапазон пройден',tone:''};
  if(needs.reqTotal>needs.maxAdd)return {plan,status:'Недостижим',tone:'warn'};
  if(needs.reqTotal===0)return {plan,status:'Уже выполнен',tone:'good',buy:0,buyR:0,buyF:0,purchaseCost:0,netProfit:0};
  const [buyR,buyF]=suggested(d,needs);
  const purchaseCost=cost(buyR,d.cR,d)+cost(buyF,d.cF,d);
  const netProfit=plan.commission-base.value+needs.reqTotal/d.rate-purchaseCost;
  const nearZero=Math.abs(netProfit)<0.005;
  return {plan,buy:needs.reqTotal,buyR,buyF,purchaseCost,netProfit,
   status:nearZero?'Около нуля':netProfit>0?'Окупается':'Не окупается',tone:nearZero?'warn':status(netProfit)};
 });
}
function renderThresholdTable(d,table,current){
 const scenarios=new Map(calculateCurrentScenarios(current,table).map(x=>[x.plan.min,x]));
 const data=calculateThresholds(d,table).map(x=>({...x,currentScenario:scenarios.get(x.p.min)??null}));
 const wrap=$('thresholdTable'),scrollLeft=wrap.scrollLeft;
 let html=`<table class="threshold-table" style="--plan-count:${data.length}"><caption class="sr-only">Порог безубыточности для каждого доступного плана, все суммы в долларах США</caption><colgroup><col class="threshold-label-column">${data.map(()=>'<col class="threshold-plan-column">').join('')}</colgroup><thead><tr><th scope="col">Показатель</th>`;
 html+=data.map(x=>`<th scope="col"><span class="plan-title">План ${num(x.p.min)}</span><small>${esc(x.p.name)}</small></th>`).join('')+'</tr></thead><tbody>';
 const val=(v,fn)=>v==null?'—':fn(v);
 const items=[['Уровень без добива',x=>x.prev?.name??'—'],['Уровень с добивом',x=>x.p.name],['Минимум уже заработанных бобов',x=>val(x.minEarn,num)],['Количество докупаемых бобов',x=>val(x.buy,num)],['Всего бобов после добива',x=>num(x.p.min)],['Минимум СНГ после добива',x=>num(x.p.regional)],['Комиссия без добива',x=>money(x.before)],['Комиссия с добивом',x=>money(x.p.commission)],['Прирост комиссии',x=>money(x.delta)],['Доход от купленных бобов при выводе',x=>val(x.withdrawalIncome,money)],['Прирост комиссии + доход от купленных бобов',x=>val(x.additionalRevenue,money)],['Стоимость добива',x=>val(x.purchaseCost,money)],['Чистая выгода',x=>val(x.netProfit,signed)]];
 for(const [label,fn] of items){const emphasis=['Минимум уже заработанных бобов','Прирост комиссии + доход от купленных бобов','Стоимость добива','Чистая выгода'].includes(label);html+=`<tr${emphasis?' class="emphasis"':''}><th scope="row">${esc(label)}</th>${data.map(x=>`<td>${esc(fn(x))}</td>`).join('')}</tr>`;}
 const actualRows=[
  ['Сколько докупить сейчас',x=>val(x?.buy,num)],
  ['Из них бобы СНГ',x=>val(x?.buyR,num)],
  ['Из них бобы не СНГ',x=>val(x?.buyF,num)],
  ['Стоимость добива сейчас',x=>val(x?.purchaseCost,money)],
  ['Чистая выгода сейчас',x=>val(x?.netProfit,signed),true],
  ['Окупаемость при текущих бобах',x=>x?.status??'—',true]
 ];
 for(const [index,[label,fn,highlight]] of actualRows.entries()){
  html+=`<tr class="current-scenario${index===0?' current-scenario-start':''}${highlight?' emphasis':''}"><th scope="row">${esc(label)}</th>${data.map(x=>`<td${highlight&&x.currentScenario?.tone?` class="${x.currentScenario.tone}"`:''}>${esc(fn(x.currentScenario))}</td>`).join('')}</tr>`;
 }
 wrap.innerHTML=html+'</tbody></table>';wrap.scrollLeft=scrollLeft;return data;
}
function renderThresholdSummary(){
 const values=inputValues(),d=thresholdPricing(values);$('thresholdTable').hidden=!d;$('thresholdStatus').hidden=!!d;$('thresholdPriceSummary').hidden=!d;$('thresholdScrollHint').hidden=!d;$('thresholdCurrentSummary').hidden=!d;
 if(!d){notice('thresholdStatus','Для сводной таблицы укажите корректные цену СНГ, размер пакета и валютные курсы.','bad');return null;}
 $('thresholdPriceSummary').textContent=`Стаж: ${$('tenure').value==='novice'?'первые 2 месяца':'с 3-го месяца'}. Пакет: ${money(d.cR)} за ${num(d.packBeans)} бобов СНГ. Покупка: ${d.mode==='whole'?'целыми пакетами':'пропорционально'}.`;
 const current=currentScenarioInputs(values,d);
 $('thresholdCurrentSummary').textContent=current?`Текущие бобы: ${num(current.total)} (СНГ ${num(current.r)}, не СНГ ${num(current.f)}). В последних шести строках — расчёт минимального добива до каждого плана.`:'Для проверки текущей окупаемости заполните количество бобов, обе цены и ручную комиссию, если она включена.';
 const percent=inputNumber(values,'percent',0,100);
 const table=availablePlans().map(plan=>String(plan.min)===values.target&&Number.isFinite(percent)?{...plan,regional:Math.abs(percent-plan.regional/plan.min*100)<1e-10?plan.regional:ceil(plan.min*percent/100)}:plan);
 return renderThresholdTable(d,table,current);
}
function inputValues(){return Object.fromEntries(Object.keys(DEFAULT_INPUTS).map(id=>[id,$(id).value]));}
function saveInputs(){writeStorage(INPUT_KEY,{values:inputValues(),autoBuy});syncActiveProfile();}
function editorDraft(){return Array.from($('editorRows').rows,tr=>Object.fromEntries(Array.from(tr.querySelectorAll('input'),el=>[el.dataset.key,el.value])));}
function saveDraft(){writeStorage(DRAFT_KEY,{rows:editorDraft(),open:$('editor').open});syncActiveProfile();}
function applyEditorDraft(saved){if(!saved)return;if(Array.isArray(saved.rows)&&saved.rows.length<=200&&saved.rows.every(r=>r&&typeof r==='object')){$('editorRows').replaceChildren();saved.rows.forEach(addEditorRow);validateEditor(false);} $('editor').open=!!saved.open;}
function restoreDraft(){applyEditorDraft(readStorage(DRAFT_KEY));}

function nextProfileSequence(entries){let next=Math.max(0,...entries.map(p=>p.sequence))+1;while(entries.some(p=>p.name===String(next).padStart(3,'0')))next++;return next;}
function profileNameError(name,entries,exceptId=null){if(name.length>80)return 'Имя должно быть не длиннее 80 символов.';if(entries.some(p=>p.id!==exceptId&&p.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return 'Профиль с таким именем уже существует.';return '';}
function validProfileStore(value){
 if(!value||value.version!==1||!Array.isArray(value.entries))return false;
 const ids=new Set(),names=new Set(),sequences=new Set();
 for(const p of value.entries){
  if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||!Number.isSafeInteger(p.sequence)||p.sequence<1||sequences.has(p.sequence)||typeof p.name!=='string'||!p.name.trim()||p.name!==p.name.trim()||p.name.length>80||names.has(p.name.toLocaleLowerCase())||!p.values||!Object.keys(DEFAULT_INPUTS).every(k=>k==='targetMode'||typeof p.values[k]==='string')||typeof p.autoBuy!=='boolean'||!validPlans(p.plans))return false;
  if(p.values.targetMode!==undefined&&!['auto','manual'].includes(p.values.targetMode))return false;
  if(p.draft&&(!Array.isArray(p.draft.rows)||p.draft.rows.length>200||!p.draft.rows.every(r=>r&&['name','min','max','regional','noviceCommission','commission'].every(k=>typeof r[k]==='string'))))return false;
  ids.add(p.id);names.add(p.name.toLocaleLowerCase());sequences.add(p.sequence);
 }
 return value.activeId===null||ids.has(value.activeId);
}
function profileSnapshot(){return {values:inputValues(),autoBuy,plans:clone(plans),draft:{rows:editorDraft(),open:$('editor').open}};}
function setProfileStatus(text,cls='good'){$('profileStatus').hidden=false;notice('profileStatus',text,cls);}
function syncActiveProfile(){
 if(!profilesReady||!profileStore.activeId)return true;
 const current=profileStore.entries.find(p=>p.id===profileStore.activeId);if(!current)return true;
 const snapshot=profileSnapshot();if(JSON.stringify(snapshot)===JSON.stringify({values:current.values,autoBuy:current.autoBuy,plans:current.plans,draft:current.draft}))return true;
 const next={...profileStore,entries:profileStore.entries.map(p=>p.id===current.id?{...p,...snapshot}:p)};
 if(writeStorage(PROFILE_KEY,next)){profileStore=next;return true;}setProfileStatus('Не удалось сохранить изменения профиля в браузере.','bad');return false;
}
function renderProfiles(){
 const list=$('profileList');list.replaceChildren();
 for(const p of profileStore.entries){const button=document.createElement('button');button.type='button';button.className='profile-chip';button.dataset.profileId=p.id;button.setAttribute('aria-pressed',String(p.id===profileStore.activeId));button.textContent=p.name;button.title='Переключиться на профиль «'+p.name+'»';if(p.id===profileStore.activeId){const badge=document.createElement('span');badge.className='profile-chip-badge';badge.textContent='Выбран';button.append(badge);}button.addEventListener('click',()=>switchProfile(p.id));list.append(button);}
 const active=profileStore.entries.find(p=>p.id===profileStore.activeId);$('activeProfileLabel').textContent=active?'Текущий: '+active.name:'Профиль не выбран';$('renameProfile').disabled=!active;$('profilesEmpty').hidden=!!profileStore.entries.length;$('profileName').placeholder='Автоматически: '+String(nextProfileSequence(profileStore.entries)).padStart(3,'0');
}
function applyProfile(profile){
 profilesReady=false;plans=clone(profile.plans);writeStorage(PLAN_KEY,plans);
 const values=restoredInputs(profile.values);$('tenure').value=values.tenure==='novice'?'novice':'experienced';populateTargets(values.target);for(const id of Object.keys(DEFAULT_INPUTS))if(id!=='target'&&id!=='tenure')$(id).value=values[id];autoBuy=profile.autoBuy;
 drawEditor();applyEditorDraft(profile.draft);writeStorage(DRAFT_KEY,{rows:editorDraft(),open:$('editor').open});profilesReady=true;render();
}
function switchProfile(id){
 if(!syncActiveProfile())return;const profile=profileStore.entries.find(p=>p.id===id);if(!profile)return;
 const next={...profileStore,activeId:id};if(!writeStorage(PROFILE_KEY,next)){setProfileStatus('Не удалось запомнить выбранный профиль.','bad');return;}profileStore=next;
 applyProfile(profile);$('renameProfileForm').hidden=true;renderProfiles();setProfileStatus('Переключено на профиль «'+profile.name+'». Данные и таблица планов восстановлены.');
 const section=$('profilesSection');section.classList.remove('profile-switched');void section.offsetWidth;section.classList.add('profile-switched');
}
function createProfile(event){
 event.preventDefault();const sequence=nextProfileSequence(profileStore.entries),name=$('profileName').value.trim()||String(sequence).padStart(3,'0'),error=profileNameError(name,profileStore.entries);if(error){setProfileStatus(error,'bad');return;}
 if(!syncActiveProfile())return;const id=globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),entry={id,sequence,name,...profileSnapshot()},next={version:1,activeId:id,entries:[...profileStore.entries,entry]};
 if(!writeStorage(PROFILE_KEY,next)){setProfileStatus('Не удалось сохранить профиль в браузере.','bad');return;}profileStore=next;$('profileName').value='';$('renameProfileForm').hidden=true;renderProfiles();setProfileStatus('Профиль «'+name+'» сохранён и выбран. Дальнейшие изменения сохраняются автоматически.');
}
function renameProfile(event){
 event.preventDefault();const current=profileStore.entries.find(p=>p.id===profileStore.activeId);if(!current)return;
 const name=$('renameProfileName').value.trim()||String(current.sequence).padStart(3,'0'),error=profileNameError(name,profileStore.entries,current.id);if(error){setProfileStatus(error,'bad');return;}
 const next={...profileStore,entries:profileStore.entries.map(p=>p.id===current.id?{...p,name}:p)};if(!writeStorage(PROFILE_KEY,next)){setProfileStatus('Не удалось сохранить имя профиля.','bad');return;}profileStore=next;$('renameProfileForm').hidden=true;renderProfiles();setProfileStatus('Профиль переименован в «'+name+'».');
}
function initProfiles(){
 const saved=readStorage(PROFILE_KEY);if(saved){if(validProfileStore(saved))profileStore=saved;else storageError();}
 const active=profileStore.entries.find(p=>p.id===profileStore.activeId);profilesReady=true;if(active)applyProfile(active);renderProfiles();
 $('createProfileForm').addEventListener('submit',createProfile);$('renameProfileForm').addEventListener('submit',renameProfile);$('cancelRenameProfile').addEventListener('click',()=>{$('renameProfileForm').hidden=true;});
 $('renameProfile').addEventListener('click',()=>{const active=profileStore.entries.find(p=>p.id===profileStore.activeId);if(!active)return;$('renameProfileForm').hidden=false;$('renameProfileName').value=active.name;$('renameProfileName').focus();$('renameProfileName').select();});
}
function validationState(){return Array.from(document.querySelectorAll('input,select')).map(el=>({field:el.id||el.dataset.key,editorRow:el.dataset.key?el.closest('tr').rowIndex:null,value:el.value,hidden:!!el.closest('[hidden]'),invalid:el.getAttribute('aria-invalid')==='true'||el.validity.badInput,message:el.title||el.validationMessage||''})).filter(x=>x.invalid);}
function displayedTable(id){return Array.from($(id).querySelectorAll('tr'),tr=>Array.from(tr.cells,td=>td.textContent));}
function displayedMetrics(id){return Array.from($(id).querySelectorAll('.metric'),el=>({label:el.querySelector('span')?.textContent,value:el.querySelector('strong')?.textContent,hint:el.querySelector('small')?.textContent||''}));}
function diagnosticReport(){
 const valid=lastCalculation!==null;
 return {app:'BIGO Calculator',version:APP_VERSION,schemaVersion:1,activeProfile:profileStore.entries.find(p=>p.id===profileStore.activeId)?.name??null,generatedAt:new Date().toISOString(),currencyOfResults:'USD',calculationStatus:valid?'valid':'invalid',inputs:inputValues(),autoBuy,appliedPlans:plans,availablePlans:availablePlans(),editorDraft:editorDraft(),editorOpen:$('editor').open,validationErrors:validationState(),storageWarning:storageMessage||null,calculation:lastCalculation,displayed:{currentSummary:$('currentSummary').textContent,priceSummary:$('priceSummary').textContent,rangeMessage:$('rangeMessage').textContent,planStatus:$('planStatus').textContent,requirements:displayedMetrics('requirements'),profitCards:valid?displayedMetrics('profitCards'):null,comparison:valid?displayedTable('comparison'):null,economics:valid?displayedTable('economics'):null,thresholdTable:!$('thresholdTable').hidden?displayedTable('thresholdTable'):null,commissionNote:valid?$('commissionNote').textContent:null,thresholdNote:valid?$('thresholdNote').textContent:null,editorMessage:$('editorError').hidden?null:$('editorError').textContent}};
}
function diagnosticJson(){return JSON.stringify(diagnosticReport(),(key,value)=>typeof value==='number'&&!Number.isFinite(value)?String(value):value,2);}
async function copyDiagnostic(){
 const report=diagnosticJson(),area=$('logText');area.value=report;
 try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(report);area.hidden=true;notice('copyStatus','Отчёт скопирован в буфер обмена.','good');return;}}catch(e){}
 // Local files and restricted browser contexts may not support the asynchronous clipboard API.
 area.hidden=false;area.focus();area.select();let copied=false;try{copied=document.execCommand('copy');}catch(e){}
 if(copied){area.hidden=true;notice('copyStatus','Отчёт скопирован в буфер обмена.','good');}else{notice('copyStatus','Браузер запретил копирование. Отчёт выделен: скопируйте его вручную (Ctrl+C).','warn');}
}

function render(){refreshTargetSelection();showFields();lastCalculation=null;saveInputs();const thresholds=renderThresholdSummary();const d=collect();if(!d){$('results').hidden=true;$('requirements').innerHTML='';notice('rangeMessage',$('target').value?'Исправьте подсвеченные поля.':'Выберите доступный целевой план.','bad');notice('planStatus','Расчёт приостановлен.','bad');notice('currentSummary','Проверьте исходные данные.','bad');notice('priceSummary','Проверьте параметры.','bad');return;}const table=effectivePlans(d),n=getNeeds(d);if(autoBuy){[d.buyR,d.buyF]=suggested(d,n);$('buyR').value=d.buyR;$('buyF').value=d.buyF;mark($('buyR'),'');mark($('buyF'),'');}
 const target=d.target;const base=currentCommission(d,table);const endR=d.r+d.buyR,endF=d.f+d.buyF,end=endR+endF,buy=d.buyR+d.buyF;const targetMet=qualify(end,endR,target)&&inRange(end,target);let after=choosePlan(end,endR,table,d.policy);if(d.custom&&targetMet)after=target;const afterC=after?.commission??0;const beforeIncome=d.total/d.rate,afterIncome=end/d.rate;const delta=afterC-base.value,increment=buy/d.rate,extra=delta+increment;const costR=cost(d.buyR,d.cR,d),costF=cost(d.buyF,d.cF,d),spend=costR+costF,profit=extra-spend;
 $('results').hidden=false;const sourceP=plans.find(p=>p.min===target.min);$('percentHint').textContent=d.custom?'Фиксированный минимум от нижней границы.':`По сохранённой таблице: ${num(sourceP.regional)} (${pct(sourceP.regional/sourceP.min*100)}).`;
 notice('currentSummary',`Стаж: ${$('tenure').value==='novice'?'первые 2 месяца включительно':'с 3-го месяца'}.\nВсего сейчас: ${num(d.total)} · СНГ: ${num(d.r)} (${pct(d.total?d.r/d.total*100:0)}) · Не СНГ: ${num(d.f)}.\nКомиссия без добива: ${money(base.value)} (${d.manual===null?levelName(base.p):'ручное значение'}).`);
 notice('priceSummary',`Пакет: ${money(d.cR)} СНГ / ${money(d.cF)} не СНГ. Цена за 1 000 бобов: ${money(d.uR*1000)} / ${money(d.uF*1000)}. Доход при выводе 1 000 бобов: ${money(1000/d.rate)}.`);
 $('requirements').innerHTML=renderMetric('Обязательно добить СНГ',num(n.reqR),n.reqR?'warn':'good',`Минимум СНГ: ${num(target.regional)}`)+renderMetric('Дополнительно любыми бобами',num(n.flex),'', 'Не обязательно зарубежными')+renderMetric('Минимальный добив всего',num(n.reqTotal),'',`Итого не менее ${num(target.min)}`)+renderMetric('Максимум дополнительного не СНГ',n.maxForeign<0?'Недоступно':num(n.maxForeign),n.maxForeign<0?'bad':'', 'При минимальном добиве СНГ');
 const rangeImpossible=n.maxAdd<n.reqTotal;notice('rangeMessage',rangeImpossible?'В выбранный диапазон уже невозможно попасть при этих исходных данных и обязательном региональном добиве.':`Диапазон: ${num(target.min)}–${target.max===null?'∞':num(target.max)}. Региональный минимум фиксирован: ${num(target.regional)}. Дополнительные зарубежные бобы возможны до верхней границы.`,rangeImpossible?'bad':'');
 let planMessage=targetMet?'Условия выбранного плана выполнены.':`Выбранный план не выполнен: ${end<target.min?'не хватает '+num(target.min-end)+' бобов всего; ':''}${endR<target.regional?'не хватает '+num(target.regional-endR)+' СНГ; ':''}${target.max!==null&&end>target.max?'превышена верхняя граница на '+num(end-target.max)+'; ':''}`;planMessage+=`\nИтог: ${num(end)} всего, ${num(endR)} СНГ, ${num(endF)} не СНГ. Расчётная комиссия: ${money(afterC)} (${levelName(after)}).`;notice('planStatus',planMessage,targetMet?'good':'bad');
 $('profitCards').innerHTML=renderMetric('Чистый доход без добива',money(beforeIncome+base.value))+renderMetric('Чистый доход с добивом',money(afterIncome+afterC-spend))+renderMetric('Чистая выгода от добива',signed(profit),status(profit),spend?pct(profit/spend*100)+' от затрат':'Без затрат');
 const rows=[['Уже заработано бобов',num(d.total),num(d.total)],['Докупается СНГ','0',num(d.buyR)],['Докупается не СНГ','0',num(d.buyF)],['Всего куплено','0',num(buy)],['Итоговое количество бобов',num(d.total),num(end)],['Итоговое количество СНГ',num(d.r),num(endR)],['Итоговое количество не СНГ',num(d.f),num(endF)],['Выполненный план',d.manual===null?levelName(base.p):'Комиссия вручную',levelName(after)],['Доход от вывода всех бобов',money(beforeIncome),money(afterIncome)],['Комиссия ведущего',money(base.value),money(afterC)],['Общая выручка',money(beforeIncome+base.value),money(afterIncome+afterC)],['Стоимость добива',money(0),money(spend)],['Чистый доход',money(beforeIncome+base.value),money(afterIncome+afterC-spend)]];$('comparison').innerHTML=rows.map(([l,...v])=>row(l,v,l==='Чистый доход'?'emphasis':'')).join('');
 const fallbackUsed=after&&!inRange(end,after)||base.p&&!inRange(d.total,base.p);
 const commissionNote=$('commissionNote');
 commissionNote.textContent=[fallbackUsed?'Применено правило начисления комиссии нижнего уровня при превышении его диапазона.':'',d.custom?'Custom — гипотетический план для сценария с добивом; базовая комиссия определяется по сохранённой таблице.':'',d.manual!==null?'Базовая комиссия указана вручную.':''].filter(Boolean).join(' ');
 commissionNote.hidden=!commissionNote.textContent;
 const targetDelta=target.commission-base.value,maxR=uniformThreshold(d,targetDelta,d.cR),maxF=uniformThreshold(d,targetDelta,d.cF);const maxPrice=buy?extra/(d.mode==='whole'?Math.ceil(d.buyR/d.packBeans-1e-10)+Math.ceil(d.buyF/d.packBeans-1e-10):buy/d.packBeans):NaN;const theoretical=maxR===null?null:Math.max(0,target.min-maxR);const minAllocation=suggested(d,n),minSpend=cost(minAllocation[0],d.cR,d)+cost(minAllocation[1],d.cF,d),minProfit=targetDelta+n.reqTotal/d.rate-minSpend;const econ=[['Комиссия без добива',money(base.value)],['Комиссия с добивом',money(afterC)],['Прирост комиссии',signed(delta)],['Доход от купленных бобов при выводе',money(increment)],['Прирост комиссии + доход от купленных бобов',money(extra)],['Стоимость добива СНГ',money(costR)],['Стоимость добива не СНГ',money(costF)],['Стоимость добива всего',money(spend)],['Чистая выгода',signed(profit)],['Рентабельность вложений',spend?pct(profit/spend*100):'—'],['Максимальная безубыточная стоимость данного добива',extra<0?'Недостижима':money(extra)],['Максимальная средняя цена пакета для данного добива',buy&&extra>=0?money(maxPrice):'—'],['Запас до убытка / нехватка выручки',signed(profit)],['Безубыточный объём добива только СНГ (целевой план)',maxR===null?'Недостижим':num(maxR)],['Безубыточный объём добива только не СНГ (целевой план)',maxF===null?'Недостижим':num(maxF)],['Минимум уже заработанных бобов (если весь добив СНГ)',theoretical===null?'Недостижим':num(theoretical)],['Чистая выгода минимального добива до выбранного плана',rangeImpossible?'План недостижим':signed(minProfit)]];
 $('economics').innerHTML=econ.map(([l,v])=>row(l,[v],['Чистая выгода','Стоимость добива всего','Минимум уже заработанных бобов (если весь добив СНГ)'].includes(l)?'emphasis':'')).join('');$('thresholdNote').textContent='Порог выбранного плана использует текущую комиссию без добива и предполагает получение комиссии выбранного плана. При разных ценах показаны отдельные пороги для каждого типа; покупать только не СНГ можно лишь при выполненном региональном минимуме. Для оплаты пакетами справочный порог рассчитан по полностью оплачиваемым пакетам; конкретный сценарий проверяется по фактической цене. Если комиссия меняется при перебиве, сравнение двух сценариев учитывает фактический расчётный уровень.';
 lastCalculation={normalizedInputs:d,effectivePlans:table,requirements:{...n,rangeImpossible,minimumAllocation:{regional:minAllocation[0],foreign:minAllocation[1],total:n.reqTotal,cost:minSpend,profit:minProfit}},targetMet,selectedTarget:target,baseline:{plan:base.p,commission:base.value,regional:d.r,foreign:d.f,total:d.total,withdrawalIncome:beforeIncome,revenue:beforeIncome+base.value,purchaseCost:0,netIncome:beforeIncome+base.value},withPurchase:{plan:after,commission:afterC,regional:endR,foreign:endF,total:end,purchasedRegional:d.buyR,purchasedForeign:d.buyF,purchasedTotal:buy,withdrawalIncome:afterIncome,revenue:afterIncome+afterC,purchaseCost:spend,netIncome:afterIncome+afterC-spend},economics:{commissionIncrease:delta,purchasedBeansWithdrawalIncome:increment,additionalRevenue:extra,regionalPurchaseCost:costR,foreignPurchaseCost:costF,totalPurchaseCost:spend,netProfit:profit,returnOnInvestmentPercent:spend?profit/spend*100:null,maximumBreakEvenSpend:extra<0?null:extra,maximumBreakEvenAveragePackPrice:buy&&extra>=0?maxPrice:null,marginToLoss:profit,targetCommissionIncrease:targetDelta,breakEvenRegionalBeans:maxR,breakEvenForeignBeans:maxF,minimumEarnedBeansAllRegional:theoretical,minimumPurchaseProfit:minProfit},fallbackUsed:!!fallbackUsed,thresholds};
 saveInputs();}
function addEditorRow(p){const tr=document.createElement('tr');for(const key of ['name','min','max','regional','noviceCommission','commission']){const td=document.createElement('td'),input=document.createElement('input');input.dataset.key=key;input.type=key==='name'?'text':'number';if(key!=='name'){input.min='0';input.step=['commission','noviceCommission'].includes(key)?'any':'1';if(['commission','noviceCommission'].includes(key))input.placeholder='Закрыт';}input.value=p[key]??'';input.setAttribute('aria-label',key);td.append(input);tr.append(td);}const td=document.createElement('td'),button=document.createElement('button');button.textContent='Удалить';button.className='secondary';button.addEventListener('click',()=>{tr.remove();validateEditor(false);saveDraft();});td.append(button);tr.append(td);$('editorRows').append(tr);}
function drawEditor(){ $('editorRows').replaceChildren();plans.forEach(addEditorRow);$('editorError').hidden=true;}
function readEditor(){return Array.from($('editorRows').rows).map(tr=>{const p={};for(const el of tr.querySelectorAll('input')){const key=el.dataset.key,v=el.value.trim();p[key]=key==='name'?v:['max','commission','noviceCommission'].includes(key)&&!v&&!el.validity.badInput?null:!v||el.validity.badInput?NaN:Number(v);}return p;});}
function validateEditor(showSuccess){const rows=readEditor(),errors=planErrors(rows);let bad=!rows.length||rows.length>200||!['commission','noviceCommission'].every(k=>rows.some(p=>p[k]!==null));Array.from($('editorRows').rows).forEach((tr,i)=>{for(const el of tr.querySelectorAll('input')){const msg=errors[i][el.dataset.key]||'';mark(el,msg);if(msg)bad=true;}});$('editorError').hidden=!bad&&!showSuccess;notice('editorError',bad?'Исправьте выделенные поля. Нужен хотя бы один доступный уровень для каждой категории; диапазоны не должны пересекаться.':showSuccess?'Таблица корректна.':'',bad?'bad':'good');return bad?null:rows;}
function init(){const saved=readStorage(PLAN_KEY);if(saved){if(validPlans(saved))plans=saved;else storageError();}else{const legacy=readStorage(LEGACY_PLAN_KEY);if(legacy){const migrated=migratePlans(legacy);if(migrated){plans=migrated;writeStorage(PLAN_KEY,plans);}else storageError();}}const state=readStorage(INPUT_KEY);const values=restoredInputs(state?.values);$('tenure').value=values.tenure==='novice'?'novice':'experienced';populateTargets(values.target);for(const id of Object.keys(DEFAULT_INPUTS)){if(id!=='target'&&id!=='tenure')$(id).value=values[id];}if($('target').value!==values.target||!state)setTargetPercent();autoBuy=state?.autoBuy!==false;drawEditor();restoreDraft();initProfiles();$('copyLog').addEventListener('click',copyDiagnostic);$('editor').addEventListener('toggle',saveDraft);for(const id of Object.keys(DEFAULT_INPUTS)){
  const event=['tenure','targetMode','target','baselineMode','currency','packMode','policy'].includes(id)?'change':'input';
  $(id).addEventListener(event,()=>{
   if(id==='tenure'){
    const old=$('target').value;populateTargets(old);
    if($('target').value!==old){setTargetPercent();autoBuy=true;}
   }
   if(id==='target'){
    $('targetMode').value='manual';setTargetPercent();autoBuy=true;
   }
   if(id==='buyR'||id==='buyF')autoBuy=false;
   render();
  });
 } $('autoFill').addEventListener('click',()=>{autoBuy=true;render();});$('resetInputs').addEventListener('click',()=>{removeStorage(INPUT_KEY);$('tenure').value=DEFAULT_INPUTS.tenure;populateTargets(DEFAULT_INPUTS.target);for(const id of Object.keys(DEFAULT_INPUTS))if(id!=='target')$(id).value=DEFAULT_INPUTS[id];setTargetPercent();autoBuy=true;render();});$('editorRows').addEventListener('input',()=>{validateEditor(false);saveDraft();});$('addRow').addEventListener('click',()=>{const rows=readEditor(),last=rows.at(-1);let min=last?.max!==null&&Number.isFinite(last?.max)?last.max+1:(last?.min||0)+10000;addEditorRow({name:'',min,max:null,regional:Math.round(min*.7),commission:[...rows].reverse().find(p=>p.commission!==null)?.commission??0,noviceCommission:[...rows].reverse().find(p=>p.noviceCommission!==null)?.noviceCommission??0});validateEditor(false);saveDraft();});$('saveRows').addEventListener('click',()=>{const rows=validateEditor(true);if(!rows)return;const old=$('target').value;plans=rows;writeStorage(PLAN_KEY,plans);saveDraft();populateTargets(old);if($('target').value!=='custom')setTargetPercent();autoBuy=true;render();notice('editorError','Таблица сохранена и применяется к расчётам.','good');});$('resetRows').addEventListener('click',()=>{if(!confirm('Восстановить заводскую таблицу? Все изменения уровней будут удалены.'))return;const old=$('target').value;plans=clone(DEFAULT_PLANS);removeStorage(PLAN_KEY);removeStorage(LEGACY_PLAN_KEY);populateTargets(old);if($('target').value!=='custom')setTargetPercent();drawEditor();saveDraft();autoBuy=true;render();});render();}
if(typeof document!=='undefined')init();
if(typeof module!=='undefined')module.exports={DEFAULT_PLANS,choosePlan,uniformThreshold,cappedThreshold,cost,getNeeds,suggested,planErrors,validPlans,activePlans,migratePlans,thresholdPricing,calculateThresholds,nextProfileSequence,profileNameError,validProfileStore,DEFAULT_INPUTS,nearestTargetPlan,restoredInputs,currentScenarioInputs,calculateCurrentScenarios};
