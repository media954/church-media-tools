const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const code=fs.readFileSync(path.join(__dirname,'../Align Keyframes to Layer.jsx'),'utf8');
function run(count,options={}){
 const p={keys:Array.from({length:count},(_,i)=>({time:i+20,value:37+i})),propertyValueType:1,canVaryOverTime:true,expressionEnabled:!!options.expression,
 get numKeys(){return this.keys.length},removeKey(k){this.keys.splice(k-1,1)},setValueAtTime(time,value){this.keys.push({time,value})},
 setInterpolationTypeAtKey(k,a,b){this.keys[k-1].interp=[a,b]},keyTime(k){return this.keys[k-1].time},keyValue(k){return this.keys[k-1].value}};
 const before=JSON.stringify(p.keys),untouched={delay:1.8,scale:75,expression:'preset expression'};
 const effect={matchName:options.other?'Other':'Pseudo/textevo',property(name){assert.equal(name,'Pseudo/textevo-0001');return p}};
 const layer={name:'Lyric',locked:!!options.locked,inPoint:options.start??2.01,outPoint:options.end??5,property(name){assert.equal(name,'ADBE Effect Parade');return {numProperties:1,property(){return effect}}}};
 class CompItem{};const comp=new CompItem();comp.frameDuration=1/30;comp.selectedLayers=[layer];
 let begin=0,end=0;const messages=[];
 vm.runInNewContext(code,{CompItem,PropertyValueType:{OneD:1},KeyframeInterpolationType:{LINEAR:2},alert:s=>messages.push(s),app:{project:{activeItem:comp},beginUndoGroup(){begin++},endUndoGroup(){end++}}});
 assert.deepEqual(untouched,{delay:1.8,scale:75,expression:'preset expression'});
 if(options.skip){assert.equal(JSON.stringify(p.keys),before);assert.equal(begin,0)}else{assert.equal(p.numKeys,2);assert.equal(p.keys[0].value,100);assert.equal(p.keys[1].value,0);assert(Math.abs(p.keys[0].time-Math.ceil(layer.inPoint*30-1e-6)/30)<1e-8);assert(Math.abs(p.keys[1].time-(Math.ceil(layer.outPoint*30-1e-6)-1)/30)<1e-8);assert.deepEqual(p.keys.map(k=>k.interp),[[2,2],[2,2]]);assert.equal(begin,1);assert.equal(end,1)}
}
for(const count of [0,1,2,3,7])run(count);
run(3,{start:4,end:4+2/30});
for(const opt of [{expression:true},{locked:true},{other:true},{start:4,end:4+1/30}])run(3,{...opt,skip:true});
console.log('PASS: full-script reset, 0/1/2/3/7 old keys, fractional boundaries, two-frame layers, linear keys, guarded skips and undo grouping. Host mocks only; not an AE playback test.');
