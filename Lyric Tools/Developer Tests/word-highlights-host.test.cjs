const fs=require('fs'),vm=require('vm'),assert=require('assert');
const script=fs.readFileSync(__dirname+'/../Import Word Highlight Captions.jsx','utf8');
function run({cancel=false,failAnimator=false,zeroDuration=false,singleWord=false}={}){
 let began=0,ended=0,duplicate,originalChanges=0,messages=[];
 class Prop{constructor(value=0){this.value=value;this.keys=[];}setValue(v){this.value=v;}setValueAtTime(t,v){this.keys.push({t,v});}get numKeys(){return this.keys.length;}setInterpolationTypeAtKey(i,a,b){this.keys[i-1].interp=[a,b];}}
 class Group{constructor(kind){this.kind=kind;this.items=[];this.named={};}get numProperties(){return this.items.length;}property(n){if(typeof n==='number')return this.items[n-1];if(!(n in this.named))this.named[n]=new Group(n);return this.named[n];}addProperty(match){if(failAnimator&&match==='ADBE Text Expressible Selector')throw Error('mock unsupported selector');let p;
 if(['ADBE Color Control','ADBE Checkbox Control','ADBE Layer Control','ADBE Slider Control'].includes(match)){p=new Group(match);p.items=[new Prop()];}
 else if(match==='ADBE Text Animator'){p=new Group(match);}
 else if(match==='ADBE Text Expressible Selector'){p=new Group(match);p.named['ADBE Text Expressible Amount']=new Prop();p.named['ADBE Text Range Type2']=new Prop();}
 else if(match==='ADBE Text Fill Color'||match==='ADBE Text Scale 3D'){p=new Prop();}
 else if(match==='ADBE Vector Shape - Rect'){p=new Group(match);for(const n of ['ADBE Vector Rect Size','ADBE Vector Rect Position','ADBE Vector Rect Roundness'])p.named[n]=new Prop();}
 else if(match==='ADBE Vector Graphic - Fill'){p=new Group(match);p.named['ADBE Vector Fill Color']=new Prop();}
 else throw Error('Unexpected property '+match);
 this.items.push(p);return p;}}
 class Layer{constructor(comp,text){this.comp=comp;this.text=text;this.groups={};this.selected=false;this.name='';const tr=new Group();for(const n of ['ADBE Anchor Point','ADBE Position','ADBE Scale','ADBE Rotate Z','ADBE Opacity'])tr.named[n]=new Prop();this.groups['ADBE Transform Group']=tr;const tp=new Group();tp.named['ADBE Text Document']=new Prop({text,fontSize:80});tp.named['ADBE Text More Options']=new Group();for(const n of ['ADBE Text Anchor Point Option','ADBE Text Anchor Point Align'])tp.named['ADBE Text More Options'].named[n]=new Prop();this.groups['ADBE Text Properties']=tp;this.groups['ADBE Root Vectors Group']=new Group();this.groups['ADBE Effect Parade']=new Group();}
 get index(){return this.comp.list.indexOf(this)+1;}property(n){return this.groups[n];}sourceRectAtTime(){return {left:-100,top:-20,width:200,height:40};}moveAfter(other){this.comp.list.splice(this.index-1,1);this.comp.list.splice(other.index,0,this);}moveToBeginning(){this.comp.list.splice(this.index-1,1);this.comp.list.unshift(this);}}
 class CompItem{constructor(){this.name='Short';this.duration=8;this.height=1920;this.width=1080;this.list=[];this.layers={addNull:()=>this.add(),addText:t=>this.add(t),addShape:()=>this.add()};}add(t){if(this===original)originalChanges++;const l=new Layer(this,t);this.list.unshift(l);return l;}get numLayers(){return this.list.length;}layer(i){return this.list[i-1];}duplicate(){duplicate=new CompItem();return duplicate;}openInViewer(){this.opened=true;}remove(){this.removed=true;}}
 const original=new CompItem();
 let singleWidget; function widget(type,value){const w={text:value,add:(type,unused,value)=>widget(type,value),show:()=>{if(singleWord){singleWidget.value=true;singleWidget.onClick();}return cancel?0:1;}};if(value==='One word at a time')singleWidget=w;return w;}
 const contents=JSON.stringify({segments:[{words:[{word:'Faith',start:1,end:1.5},{word:'works.',start:1.5,end:2},{word:'Amen',start:3,end:4}]}]});
 const context={app:{project:{activeItem:original},beginUndoGroup(){began++;},endUndoGroup(){ended++;}},CompItem,File:{openDialog:()=>({open:()=>true,read:()=>zeroDuration?contents.replace('[{"word":"Faith"','[{"word":"We","start":0.5,"end":0.5},{"word":"Faith"'):contents,close(){}})},Window:function(){return widget();},ParagraphJustification:{CENTER_JUSTIFY:2},KeyframeInterpolationType:{HOLD:4},alert:s=>messages.push(s)};
 vm.runInNewContext(script,context);
 assert.equal(originalChanges,0);assert.equal(original.numLayers,0);
 if(cancel){assert(!duplicate);assert.equal(began,0);return;}
 assert.equal(began,1);assert.equal(ended,1);
 if(failAnimator){assert(duplicate.removed);assert(messages[0].includes('Import failed'));return;}
 assert(duplicate.opened);assert.equal(duplicate.numLayers,singleWord?7:3);assert.equal(duplicate.list[0].name,'CAPTION CONTROLS');
 assert.equal(duplicate.list[2].parent,duplicate.list[1]);assert(duplicate.list[2].property('ADBE Transform Group').property('ADBE Opacity').expression);assert.equal(duplicate.list[2].property('ADBE Root Vectors Group').numProperties,2);
 const settings=duplicate.list[0].property('ADBE Effect Parade').items;assert.equal(settings.find(x=>x.name==='Box Enabled').property(1).value,1);assert.equal(settings.find(x=>x.name==='Scale Highlighted Word').property(1).value,0);
 for(const [name,value] of [['Center Horizontally',1],['Center in Frame',0],['Vertical Position (%)',75]])assert.equal(settings.find(x=>x.name===name).property(1).value,value);
 assert(duplicate.list[1].property('ADBE Transform Group').property('ADBE Position').expression.includes('Vertical Position (%)'));
 for(const l of duplicate.list.slice(1).filter(x=>x.text)){assert.equal(l.property('ADBE Text Properties').property('ADBE Text More Options').property('ADBE Text Anchor Point Option').value,2);const effects=l.property('ADBE Effect Parade').items;const active=effects.find(p=>p.name==='Active Word').property(1);assert(active.keys.every(k=>k.interp[0]===4));const anim=l.property('ADBE Text Properties').property('ADBE Text Animators');assert.equal(anim.numProperties,3);for(const a of anim.items){assert(a.property('ADBE Text Animator Properties').items[0].expression);assert(a.property('ADBE Text Selectors').items[0].property('ADBE Text Expressible Amount').expression);assert.equal(a.property('ADBE Text Selectors').items[0].property('ADBE Text Range Type2').value,3);}assert(l.inPoint<l.outPoint);}
 assert(messages[0].includes('Created '+(singleWord?3:1)+' editable captions'));if(singleWord)assert(duplicate.list.filter(l=>l.text).every(l=>l.text.split(' ').length===1));
 if(zeroDuration){assert(messages[0].includes('TIMING REVIEW'));assert(duplicate.list[0].comment.includes('zero duration'));const caption=duplicate.list[1];assert(caption.text.startsWith('We '));assert(caption.comment.includes('individual highlight skipped'));const active=caption.property('ADBE Effect Parade').items.find(p=>p.name==='Active Word').property(1);assert(active.keys.every(k=>k.v!==1));}
}
run();run({zeroDuration:true});run({cancel:true});run({failAnimator:true});console.log('PASS: full importer host mocks, duplicate-only writes, native animators, HOLD keys, cancel, cleanup and undo pairing. Not an AE playback test.');

run({singleWord:true});console.log("PASS: one-word checkbox imports three separate caption layers in duplicate.");
