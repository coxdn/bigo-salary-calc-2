const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DEFAULT_PLANS,DEFAULT_INPUTS,activePlans,thresholdPricing,calculateThresholds,cost,nextProfileSequence,profileNameError,validProfileStore,nearestTargetPlan,restoredInputs,currentScenarioInputs,calculateCurrentScenarios,minimumEarnToProfit,recommendProfitablePlan,choosePlan,getNeeds,suggested}=require('../app.js');

test('the first four thresholds match the supplied reference and each is the exact integer boundary',()=>{
 const pricing=thresholdPricing(DEFAULT_INPUTS);
 const rows=calculateThresholds(pricing,activePlans(DEFAULT_PLANS,'experienced'));
 assert.equal(rows.length,21);
 assert.deepEqual(rows.slice(0,4).map(x=>x.minEarn),[4621,20192,39875,67344]);
 for(const x of rows){
  assert.equal(x.minEarn+x.buy,x.p.min);
  assert.ok(x.netProfit>=-1e-8);
  assert.ok(x.minEarn>=(x.prev?.min??0));
  if(x.buy<x.p.min-(x.prev?.min??0))assert.ok(x.delta+(x.buy+1)/pricing.rate-cost(x.buy+1,pricing.cR,pricing)<0);
 }
});

test('all tenure plans, edited commissions, currency and package prices affect the summary',()=>{
 const novice=calculateThresholds(thresholdPricing(DEFAULT_INPUTS),activePlans(DEFAULT_PLANS,'novice'));
 assert.equal(novice.length,22);assert.equal(novice[0].p.name,'E');assert.equal(novice[0].before,0);
 const rub=thresholdPricing({...DEFAULT_INPUTS,currency:'RUB',priceR:'8700',rubRate:'87',usdtRate:'1.032'});
 assert.ok(Math.abs(rub.cR-103.2)<1e-10);
 const table=activePlans(DEFAULT_PLANS,'experienced');
 const expensive=calculateThresholds(thresholdPricing({...DEFAULT_INPUTS,priceR:'150'}),table);
 const normal=calculateThresholds(thresholdPricing(DEFAULT_INPUTS),table);
 assert.ok(expensive[3].minEarn>normal[3].minEarn);
 const edited=calculateThresholds(thresholdPricing(DEFAULT_INPUTS),table.map((p,i)=>i===0?{...p,commission:100}:p));
 assert.notEqual(edited[0].minEarn,normal[0].minEarn);
});

test('whole-package thresholds agree with exhaustive search including capped partial packages',()=>{
 for(const packBeans of [1,7,50,100])for(const cR of [0,0.01,2,80])for(const delta of [0,1,7,85])for(const cap of [1,13,99,251]){
  const d={rate:210,packBeans,cR,mode:'whole'},table=[{name:'A',min:500,max:999,regional:0,commission:0},{name:'B',min:500+cap,max:null,regional:0,commission:delta}];
  const actual=calculateThresholds(d,table)[1];let expected=0;
  for(let n=0;n<=cap;n++)if(delta+n/d.rate-cost(n,cR,d)>=-1e-8)expected=n;
  assert.equal(actual.buy,expected,JSON.stringify({packBeans,cR,delta,cap}));
 }
});

test('free purchases remain capped and invalid pricing suspends the summary',()=>{
 const pricing=thresholdPricing({...DEFAULT_INPUTS,priceR:'0'});
 for(const x of calculateThresholds(pricing,activePlans(DEFAULT_PLANS,'experienced')))assert.equal(x.minEarn,x.prev?.min??0);
 for(const change of [{priceR:''},{priceR:'-1'},{pack:'1.5'},{ratio:'0.0003'},{currency:'RUB',rubRate:''},{currency:'USDT',usdtRate:'NaN'}])assert.equal(thresholdPricing({...DEFAULT_INPUTS,...change}),null);
 assert.ok(thresholdPricing({...DEFAULT_INPUTS,regional:'',target:'custom',customMin:'',priceF:''}));
});

test('withdrawal rate remains fixed when restoring older profiles or pricing inputs',()=>{
 const oldValues={...DEFAULT_INPUTS,rate:'999'};
 const profile={id:'old-rate',sequence:1,name:'001',values:oldValues,autoBuy:true,plans:structuredClone(DEFAULT_PLANS)};
 assert.ok(validProfileStore({version:1,activeId:profile.id,entries:[profile]}));
 assert.equal('rate' in restoredInputs(oldValues),false);
 for(const rate of ['999','0',''])assert.equal(thresholdPricing({...DEFAULT_INPUTS,rate}).rate,210);
 assert.deepEqual(calculateThresholds(thresholdPricing(oldValues),activePlans(DEFAULT_PLANS,'experienced')),calculateThresholds(thresholdPricing(DEFAULT_INPUTS),activePlans(DEFAULT_PLANS,'experienced')));
});

test('profile numbering is stable after renames and avoids manually occupied names',()=>{
 assert.equal(nextProfileSequence([]),1);
 assert.equal(nextProfileSequence([{sequence:1,name:'Alice'}]),2);
 assert.equal(nextProfileSequence([{sequence:1,name:'002'}]),3);
 assert.equal(String(nextProfileSequence([{sequence:99,name:'Alice'}])).padStart(3,'0'),'100');
 assert.ok(profileNameError('alice',[{id:'1',name:'Alice'}]));
 assert.equal(profileNameError('Alice',[{id:'1',name:'Alice'}],'1'),'');
});

test('profile storage validation preserves arbitrary entered strings and rejects damaged snapshots',()=>{
 const entry={id:'one',sequence:1,name:'001',values:{...DEFAULT_INPUTS,regional:''},autoBuy:false,plans:structuredClone(DEFAULT_PLANS),draft:{rows:[],open:true}};
 const store={version:1,activeId:'one',entries:[entry]};assert.ok(validProfileStore(store));
 assert.equal(validProfileStore({...store,activeId:'missing'}),false);
 assert.equal(validProfileStore({...store,entries:[entry,{...entry,id:'two'}]}),false);
 assert.equal(validProfileStore({...store,entries:[{...entry,plans:[]}]}),false);
 assert.equal(validProfileStore({...store,entries:[{...entry,values:{}}]}),false);
 assert.equal(validProfileStore({...store,entries:[{...entry,draft:{rows:[{}]}}]}),false);
});

test('nearest target selects the first reachable incomplete plan, including the current total range',()=>{
 const experienced=activePlans(DEFAULT_PLANS,'experienced'),novice=activePlans(DEFAULT_PLANS,'novice');
 const target=(r,f,table=experienced)=>nearestTargetPlan(r,f,table)?.name;
 assert.equal(target(0,0),'D');assert.equal(target(0,0,novice),'E');
 assert.equal(target(3000,26999),'C');
 assert.equal(target(3000,27000),'C');
 assert.equal(target(10000,20000),'C');
 assert.equal(target(21000,9000),'B−');
 assert.equal(target(3000,27000,novice),'C');
 assert.equal(target(28150,23411),'B−');
 assert.equal(target(35000,15000),'B+');
 assert.equal(target(20000,59000),'B+');
 assert.equal(target(0,79000),'S1'); // B+ and A would exceed their upper bounds after the regional top-up.
 assert.equal(target(2370000,2630000),'S16');
 assert.equal(target(1000000,4000000),'S16');
 const finite=experienced.slice(0,1);
 assert.equal(target(9000,12000,finite),'D');
 assert.equal(target(30000,0,finite),undefined);
});

test('saved profiles from the previous version adopt automatic selection and preserve Custom',()=>{
 const {targetMode,...legacy}=DEFAULT_INPUTS;
 const entry={id:'old',sequence:1,name:'001',values:legacy,autoBuy:true,plans:structuredClone(DEFAULT_PLANS)};
 assert.ok(validProfileStore({version:1,activeId:'old',entries:[entry]}));
 assert.equal(restoredInputs(legacy).targetMode,'auto');
 assert.equal(restoredInputs({...legacy,target:'custom'}).targetMode,'manual');
 assert.equal(restoredInputs({...legacy,targetMode:'manual'}).targetMode,'manual');
 assert.equal(restoredInputs({...legacy,targetMode:'profit'}).targetMode,'profit');
 assert.ok(validProfileStore({version:1,activeId:'old',entries:[{...entry,values:{...legacy,targetMode:'profit'}}]}));
});

test('the supplied current scenario distinguishes required purchases and extra earned СНГ from its reference threshold',()=>{
 const values={...DEFAULT_INPUTS,regional:'10256',foreign:'19918',priceR:'102.88',priceF:'102.88'};
 const pricing=thresholdPricing(values),table=activePlans(DEFAULT_PLANS,'experienced'),current=currentScenarioInputs(values,pricing);
 const reference=calculateThresholds(pricing,table)[1],actual=calculateCurrentScenarios(current,table)[1];
 assert.equal(reference.minEarn,20199);assert.equal(reference.buy,9801);
 assert.equal(actual.buy,10744);assert.equal(actual.regionalAfter,21000);assert.equal(actual.totalAfter,40918);
 assert.equal(actual.extraEarn,943);assert.ok(Math.abs(actual.netProfit+14.906639238095238)<1e-8);
 assert.equal(recommendProfitablePlan(current,table).plan.name,'C');
 const future={...current,r:current.r+943,total:current.total+943};
 assert.ok(calculateCurrentScenarios(future,table)[1].netProfit>=0);
});

test('profit mode changes plan with prices while nearest mode is independent of prices',()=>{
 const table=activePlans(DEFAULT_PLANS,'experienced');
 const values={...DEFAULT_INPUTS,regional:'37000',foreign:'15000',priceR:'60'};
 const cheap=recommendProfitablePlan(currentScenarioInputs(values,thresholdPricing(values)),table);
 const expensiveValues={...values,priceR:'160'};
 const expensive=recommendProfitablePlan(currentScenarioInputs(expensiveValues,thresholdPricing(expensiveValues)),table);
 assert.equal(cheap.plan.name,'A');assert.equal(cheap.extraEarn,0);
 assert.equal(expensive.plan.name,'B+');assert.ok(expensive.extraEarn>0);
 assert.equal(nearestTargetPlan(37000,15000,table).name,'B+');
});

test('additional earned СНГ threshold matches exhaustive calculations in linear and whole-package modes',()=>{
 const table=[{name:'A',min:5,max:12,regional:3,commission:0.1},{name:'B',min:13,max:22,regional:8,commission:0.8},{name:'C',min:23,max:40,regional:15,commission:2},{name:'D',min:42,max:null,regional:24,commission:3}];
 for(const mode of ['linear','whole'])for(const policy of ['fallback','strict'])for(const packBeans of [4,7])for(const cR of [0.05,0.7,2])for(const cF of [0.1,1.1])for(const manual of [null,0.5])for(const [r,f] of [[0,0],[2,9],[10,2],[5,17],[22,2]]){
  const d={mode,policy,packBeans,cR,cF,uR:cR/packBeans,uF:cF/packBeans,rate:210,manual,r,f,total:r+f};
  for(const plan of table){
   const initial=getNeeds({...d,target:plan});let expected=null;
   if(initial.reqTotal<=initial.maxAdd)for(let x=0;x<initial.reqTotal;x++){
    const future={...d,r:r+x,total:r+f+x},needs=getNeeds({...future,target:plan});
    const [buyR,buyF]=suggested(future,needs),base=manual??(choosePlan(future.total,future.r,table,policy)?.commission??0);
    const profit=plan.commission-base+needs.reqTotal/d.rate-cost(buyR,cR,d)-cost(buyF,cF,d);
    if(profit>=-1e-8){expected=x;break;}
   }
   assert.equal(minimumEarnToProfit(d,plan,table),expected,JSON.stringify({d,plan}));
  }
 }
});

test('current profitability uses entered beans instead of assuming the theoretical break-even amount',()=>{
 const values=DEFAULT_INPUTS,pricing=thresholdPricing(values),table=activePlans(DEFAULT_PLANS,'experienced');
 const rows=calculateCurrentScenarios(currentScenarioInputs(values,pricing),table);
 assert.equal(rows[0].status,'Диапазон пройден');
 assert.equal(rows[1].status,'Диапазон пройден');
 assert.equal(rows[2].buy,6850);assert.equal(rows[2].buyR,6850);assert.equal(rows[2].status,'Окупается');
 assert.equal(rows[3].buy,28439);assert.equal(rows[3].status,'Не окупается');
 assert.ok(Math.abs(rows[3].netProfit+89.40)<0.01);
 const already=calculateCurrentScenarios(currentScenarioInputs({...values,regional:'35000',foreign:'15000'},pricing),table);
 assert.equal(already[2].status,'Уже выполнен');assert.equal(already[2].netProfit,0);
 const impossible=calculateCurrentScenarios(currentScenarioInputs({...values,regional:'0',foreign:'79999'},pricing),table);
 assert.equal(impossible[2].status,'Недостижим');
 assert.equal(currentScenarioInputs({...values,priceF:''},pricing),null);
});

test('current profitability accounts for both prices, packages and a manual starting commission',()=>{
 const values={...DEFAULT_INPUTS,regional:'35000',foreign:'34000',packMode:'whole',priceR:'100',priceF:'10',baselineMode:'manual',manualCommission:'500'};
 const current=currentScenarioInputs(values,thresholdPricing(values));
 const row=calculateCurrentScenarios(current,activePlans(DEFAULT_PLANS,'experienced'))[3];
 assert.equal(row.buy,21000);assert.equal(row.buyR,21000);assert.equal(row.buyF,0);
 assert.equal(row.purchaseCost,500);assert.equal(row.netProfit,-300);assert.equal(row.status,'Не окупается');
 const mixed={...values,regional:'56000',foreign:'13000',packMode:'linear'};
 const mixedRow=calculateCurrentScenarios(currentScenarioInputs(mixed,thresholdPricing(mixed)),activePlans(DEFAULT_PLANS,'experienced'))[3];
 assert.equal(mixedRow.buyR,0);assert.equal(mixedRow.buyF,11000);assert.equal(mixedRow.purchaseCost,22);assert.equal(mixedRow.status,'Окупается');
});
