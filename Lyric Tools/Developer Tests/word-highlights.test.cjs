const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),path=require('path');
const core=require('../Import Word Highlight Captions.jsx');
const opt={sourceStart:0,compStart:0,maxWords:4,duration:35};
const data=words=>({segments:[{words:words.map(([word,start,end])=>({word,start,end}))}]});
const fixture=data([[' Faith',1,1.4],[' works',1.5,2],[' today.',2.1,2.6],[' Amen',4,4.5]]);
const p=core.plan(fixture,opt);
assert(p.every(c=>c.words.length>=2));assert.equal(p[0].start,1);
assert.deepEqual(p.flatMap(c=>c.text.split(' ')),['Faith','works','today.','Amen']);
for(const c of p){assert.equal(c.start,c.words[0].start);assert.equal(c.end,c.words.at(-1).end);}
let moved=core.plan(fixture,{...opt,sourceStart:1.2,compStart:3});
assert.equal(moved[0].words[0].start,3);assert.equal(moved[0].keys[0][1],1);
assert(Math.abs(moved[0].words[1].start-3.3)<1e-8);
// Old callers and grouped files cannot reintroduce lead.
assert.deepEqual(core.plan(fixture,{...opt,lead:.5}),p);
assert.deepEqual(core.plan({cues:[{start_ms:0,end_ms:10000,text:'old shifted cue',words:fixture.segments[0].words}]},opt),p);
const overlap=core.plan(data([['one',0,1],['two',.8,1.2]]),opt);
assert.deepEqual(overlap[0].keys,[[0,1],[.8,2],[1.2,0]]);
const clip=core.plan(fixture,{...opt,duration:1.7});assert.equal(clip[0].end,1.7);
for(let n=2;n<=45;n++)for(let limit=3;limit<=12;limit++){
 const words=Array.from({length:n},(_,i)=>['w'+i,i*.5,i*.5+.4]);
 const result=core.plan(data(words),{...opt,maxWords:limit});
 assert(result.every(c=>c.words.length>=2&&c.words.length<=limit));
 assert.equal(result.flatMap(c=>c.words).length,n);
 for(const c of result){assert.equal(c.start,c.words[0].start);assert.equal(c.end,c.words.at(-1).end);}
}
const singles={cues:['But','God','totally','redirected','me.','Right?','Why','focus','on','problems?'].map((word,i)=>({words:[{word,start:i,end:i+.6}]}))};
assert(core.plan(singles,opt).every(c=>c.words.length>=2));
for(const bad of [data([['bad',0,0]]),data([['a',2,3],['b',1,2]]),data([['two words',0,1]]),{segments:[{text:'no words'}]},null,data([['alone',0,1]])])assert.throws(()=>core.plan(bad,opt));
assert.throws(()=>core.plan(fixture,{...opt,sourceStart:99}));assert.throws(()=>core.plan(fixture,{...opt,sourceStart:4}));
assert.equal(core.time('1:02:03.5'),3723.5);assert.throws(()=>core.time('2:99'));
const roundtrip={a:['quotes "','slash \\','line\n','é',true,false,null,1e-8],words:fixture};assert.deepEqual(core.parseJSON('\uFEFF'+JSON.stringify(roundtrip)),roundtrip);
for(const bad of ['{"a":1,}','[1,]','{"__proto__":{}}','{"a":NaN}','{};doBadStuff()','"bad\nstring"'])assert.throws(()=>core.parseJSON(bad));
function selection(text,active,enabled=1,count=3,time=1){const expression=core.selectorExpression(count);const words=text.match(/\S+/g)||[];return words.map((_,i)=>vm.runInNewContext(expression,{time,inPoint:0,outPoint:2,textIndex:i+1,textTotal:words.length,effect:n=>n==='Active Word'?()=>active:()=>({effect:()=>()=>enabled})}));}
assert.deepEqual(selection('Faith works today.',2),[0,100,0]);assert.deepEqual(selection('Faith\rworks today.',2),[0,100,0]);
assert(selection('Faith really works today.',2).every(x=>x===0));assert(selection('Faith works today.',0).every(x=>x===0));
assert(selection('Faith works today.',2,0).every(x=>x===0));assert(selection('Faith works today.',2,1,3,2).every(x=>x===0));
for(const local of [0,1]){const master=[1,1,0,1],own=[0,1,0,1];const value=vm.runInNewContext(core.colorExpression('Highlight'),{effect:n=>()=>n==='Caption Controller'?{effect:()=>()=>master}:n==='Use Local Colours'?local:own});assert.deepEqual(value,local?own:master);}
const defaults={'Scale Highlighted Word':0,'Word Scale Percent':108,'Highlight Enabled':1,'Box Enabled':1,'Box Opacity':100,'Box Padding X':20,'Box Padding Y':10,'Box Roundness':0,'Box Colour':[0,0,0,1]};
function evaluate(expression,controls={},extra={}){const v={...defaults,...controls},c={effect:n=>()=>v[n]};return vm.runInNewContext(expression,{effect:()=>()=>c,parent:{effect:()=>()=>c,active:true,inPoint:1,outPoint:3,transform:{opacity:100},sourceRectAtTime:t=>{assert(t>3);return {left:-100,top:-20,width:200,height:40};}},thisComp:{frameDuration:1/30},time:2,...extra});}
assert.deepEqual(Array.from(evaluate(core.scaleExpression())),[100,100,100]);assert.deepEqual(Array.from(evaluate(core.scaleExpression(),{'Scale Highlighted Word':1})),[108,108,100]);
assert.deepEqual(Array.from(evaluate(core.scaleExpression(),{'Scale Highlighted Word':1,'Word Scale Percent':900})),[120,120,100]);
assert.deepEqual(Array.from(evaluate(core.boxExpression('size'))),[240,60]);assert.equal(evaluate(core.boxExpression('opacity')),100);assert.equal(evaluate(core.boxExpression('opacity'),{'Box Enabled':0}),0);assert.equal(evaluate(core.boxExpression('opacity'),{}, {time:3}),0);assert.equal(evaluate(core.boxExpression('opacity'),{}, {time:.9}),0);assert.equal(evaluate(core.boxExpression('opacity'),{'Box Opacity':35}),35);
// Shared positioning: frame centre wins, manual X survives with horizontal centring off.
function position(controls={},value=[123,456],width=1080,height=1920){return Array.from(evaluate(core.positionExpression(),{'Center Horizontally':1,'Center in Frame':0,'Vertical Position (%)':75,...controls},{value,thisComp:{width,height}}));}
assert.deepEqual(position(),[540,1440]);
assert.deepEqual(position({'Vertical Position (%)':60}),[540,1152]);
assert.deepEqual(position({'Center Horizontally':0}),[123,1440]);
assert.deepEqual(position({'Center in Frame':1,'Center Horizontally':0,'Vertical Position (%)':80}),[540,960]);
assert.deepEqual(position({'Vertical Position (%)':-5}),[540,0]);
assert.deepEqual(position({'Vertical Position (%)':150}),[540,1920]);
assert.deepEqual(position({},[123,456,78],2160,2700),[1080,2025,78]);
assert.deepEqual(position({'Center in Frame':1},[123,456],2160,2700),[1080,1350]);
const dir=path.join(__dirname,'../Transcripts');
for(const run of fs.readdirSync(dir).filter(s=>s.startsWith('C1299_1'))){for(const filename of ['transcript.json','grouped-timings.json']){const file=path.join(dir,run,filename);if(!fs.existsSync(file))continue;
 const parsed=core.parseJSON(fs.readFileSync(file,'utf8'));const planned=core.plan(parsed,opt);
 assert(planned.length>5);for(const c of planned){assert(c.words.length>=2);assert(c.start>=0&&c.end<=35);for(let i=1;i<c.keys.length;i++)assert(c.keys[i][0]>c.keys[i-1][0]);}
 console.log(run+'/'+filename+': '+planned.length+' multiword phrases, no lead/tail.');}}
console.log('PASS: 440 grouping cases, clip-edge regrouping, offsets, malformed data, zero lead/tail, selector edits, local colours, optional scale and box controls.');
// Zero-duration words stay in the text and word index, without invented highlight time.
for(const words of [
 [['We',0,0],['want',0,.12],['hot',.12,.38]],
 [['We',1,1.2],['want',1.2,1.2],['hot',1.2,1.5]],
 [['We',1,1.2],['want',1.2,1.5],['hot',1.5,1.5]],
 [['We',0,0],['really',0,0],['want',0,.2],['coffee',.2,.5]],
]){
 const cues=core.plan(data(words),opt);
 assert.deepEqual(cues.flatMap(c=>c.text.split(' ')),words.map(w=>w[0]));
 assert.equal(cues.flatMap(c=>c.review).length,words.filter(w=>w[1]===w[2]).length);
 for(const c of cues){assert(c.end>c.start);c.words.forEach((w,i)=>{if(w.start===w.end)assert(!c.keys.some(k=>k[1]===i+1));});}
 assert(core.reviewSummary(cues).includes('individual highlight skipped'));
}
assert.throws(()=>core.plan(data([['No',1,1],['time',1,1]]),opt),/positive duration/);
for(const bad of [data([['bad',2,1],['word',3,4]]),data([['bad',-1,0],['word',1,2]]),data([['bad',NaN,1],['word',1,2]])])assert.throws(()=>core.plan(bad,opt));
const edge=core.plan(data([['before',0,.5],['We',1,1],['want',1,1.2],['it',1.2,1.5],['outside',2,2]]),{...opt,sourceStart:1,compStart:3,duration:4});
assert.equal(edge.map(c=>c.text).join(' '),'We want it');assert.equal(edge[0].start,3);
assert(!edge[0].keys.some(k=>k[1]===1));
for(const run of fs.readdirSync(dir).filter(s=>s.startsWith('get captions - 2026-10-06'))){
 for(const filename of ['transcript.json','aligned-transcript.json','grouped-timings.json']){
  const file=path.join(dir,run,filename);if(!fs.existsSync(file))continue;
  const input=core.parseJSON(fs.readFileSync(file,'utf8'));const src=(input.segments||input.cues).flatMap(s=>s.words).filter(w=>w.word.trim());
  const result=core.plan(input,{...opt,duration:Math.max(...src.map(w=>w.end))+1});
  assert.deepEqual(result.flatMap(c=>c.text.split(' ')),src.map(w=>w.word.trim()));
  assert.equal(result.flatMap(c=>c.review).length,1);
  for(const c of result){assert(c.words.length>=2);assert(c.end>c.start);for(let i=1;i<c.keys.length;i++)assert(c.keys[i][0]>c.keys[i-1][0]);c.words.forEach((w,i)=>{if(w.start===w.end)assert(!c.keys.some(k=>k[1]===i+1));});}
  console.log('Regression PASS: '+run+'/'+filename+'; all words retained, one timing review flag.');
 }
}
console.log('PASS: zero-duration positions, consecutive zero words, cut boundaries, invalid timing rejection, and actual We transcript regression.');

// One-word mode: preserve timing and gaps, trim overlaps, and support single-word cuts.
const one=core.plan(fixture,{...opt,maxWords:1});
assert.deepEqual(one.map(c=>c.text),['Faith','works','today.','Amen']);
assert.deepEqual(one.map(c=>[c.start,c.end]),[[1,1.4],[1.5,2],[2.1,2.6],[4,4.5]]);
for(const c of one)assert.deepEqual(c.keys,[[c.start,1],[c.end,0]]);
assert.equal(core.plan(fixture,{...opt,maxWords:1,sourceStart:4})[0].text,'Amen');
const shiftedOne=core.plan(fixture,{...opt,maxWords:1,sourceStart:1.2,compStart:3,duration:3.5});
assert.equal(shiftedOne[0].start,3);assert.equal(shiftedOne.at(-1).end,3.5);
const overlapOne=core.plan(data([['one',0,1],['two',.8,1.2]]),{...opt,maxWords:1});
assert.equal(overlapOne[0].end,.8);assert.equal(overlapOne[1].start,.8);
assert.deepEqual(selection('Faith',1,1,1),[100]);
assert.throws(()=>core.plan(data([['zero',0,0],['word',0,1]]),{...opt,maxWords:1}),/positive duration.*zero/);
assert.throws(()=>core.plan(data([['same',0,1],['start',0,2]]),{...opt,maxWords:1}),/zero-length/);
for(const maxWords of [0,2,13,NaN,1.5])assert.throws(()=>core.plan(fixture,{...opt,maxWords}));
console.log('PASS: one-word captions, clipped offsets, silence, overlaps, selector and invalid durations.');
