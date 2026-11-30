const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DEFAULT_PLANS,DEFAULT_INPUTS,activePlans,thresholdPricing,calculateThresholds,cost,nextProfileSequence,profileNameError,validProfileStore}=require('../app.js');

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
 for(const change of [{priceR:''},{priceR:'-1'},{rate:'0'},{pack:'1.5'},{ratio:'0.0003'},{currency:'RUB',rubRate:''},{currency:'USDT',usdtRate:'NaN'}])assert.equal(thresholdPricing({...DEFAULT_INPUTS,...change}),null);
 assert.ok(thresholdPricing({...DEFAULT_INPUTS,regional:'',target:'custom',customMin:'',priceF:''}));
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
