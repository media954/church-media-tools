/* Victory Faith word highlights. Standalone ES3-compatible importer; no dependencies.
   Native text + native fill animators. The original composition is never edited. */
var VFWordHighlights = (function () {
    function fail(s) { throw new Error(s); }
    function trim(s) { return s.replace(/^\s+|\s+$/g, ''); }
    // Parse JSON without eval, including on ExtendScript hosts without JSON.parse.
    function parseJSON(s) {
        s=s.replace(/^\uFEFF/,''); var p=0;
        function ws(){while (/\s/.test(s.charAt(p)) && p<s.length) p++;}
        function str(){var out='',c,e; p++; while(p<s.length){c=s.charAt(p++); if(c==='"')return out;
            if(c==='\\'){e=s.charAt(p++);if(e==='u'){e=s.substr(p,4);if(!/^[0-9a-fA-F]{4}$/.test(e))fail('Invalid JSON escape');out+=String.fromCharCode(parseInt(e,16));p+=4;}
                else {var a='"\\/bfnrt',b=['"','\\','/','\b','\f','\n','\r','\t'],k=a.indexOf(e);if(k<0)fail('Invalid JSON escape');out+=b[k];}}
            else {if(c.charCodeAt(0)<32)fail('Invalid JSON string');out+=c;}}
            fail('Unclosed JSON string');}
        function val(depth){if(depth>100)fail('JSON too deeply nested');ws();var c=s.charAt(p),o,k,m;
            if(c==='"')return str();
            if(c==='{' || c==='['){var arr=c==='[',end=arr?']':'}';o=arr?[]:{};p++;ws();if(s.charAt(p)===end){p++;return o;}
                while(p<s.length){if(arr)o.push(val(depth+1));else{ws();if(s.charAt(p)!=='"')fail('Invalid JSON key');k=str();if(k==='__proto__'||k==='constructor'||k==='prototype')fail('Unsupported JSON key');ws();if(s.charAt(p++)!==':')fail('Missing colon');o[k]=val(depth+1);}ws();c=s.charAt(p++);if(c===end)return o;if(c!==',')fail('Invalid JSON separator');}fail('Unclosed JSON container');}
            m=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(s.substring(p));if(m){p+=m[0].length;var n=Number(m[0]);if(!isFinite(n))fail('Non-finite JSON number');return n;}
            var literals=['true','false','null'],values=[true,false,null];for(k=0;k<3;k++)if(s.substr(p,literals[k].length)===literals[k]){p+=literals[k].length;return values[k];}fail('Invalid JSON at character '+p);}
        var result=val(0);ws();if(p!==s.length)fail('Unexpected text after JSON');return result;
    }
    function number(n){return typeof n==='number' && isFinite(n);}
    function time(s){s=trim(String(s));if(!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(s))fail('Use seconds, mm:ss, or hh:mm:ss.');var a=s.split(':'),n=0;for(var i=0;i<a.length;i++){if(i>0&&Number(a[i])>=60)fail('Minutes/seconds must be below 60.');n=n*60+Number(a[i]);}return n;}
    function readWords(data){
        var src=data && (data.cues || data.segments),out=[],previous=-Infinity;
        if(!src || !(src instanceof Array))fail('Choose word-timestamp JSON, not an SRT.');
        for(var i=0;i<src.length;i++){
            var raw=src[i].words;if(!raw || !(raw instanceof Array))fail('A segment has no word timestamps.');
            for(var j=0;j<raw.length;j++){
                var w=raw[j],txt=typeof w.word==='string'?trim(w.word):'';if(!txt)continue;
                if(!number(w.start)||!number(w.end)||w.start<0||w.end<w.start)fail('Invalid or reversed timing near "'+txt+'".');
                if(w.start<previous)fail('Out-of-order timing near "'+txt+'".');previous=w.start;
                if(/\s/.test(txt))fail('One timing contains multiple words: "'+txt+'".');
                out.push({text:txt,start:w.start,end:w.end});
            }
        }return out;
    }
    function sentenceEnd(s){return /[!?]["'\u2019\u201d]*$/.test(s) || (/\.["'\u2019\u201d]*$/.test(s) && !/^(?:[A-Za-z]\.)+$/.test(s));}
    // Balance 2..maxWords words across old cue boundaries. No orphan one-word cues.
    function groups(words,maxWords){
        var n=words.length;
        if(maxWords===1){
            var singles=[];
            for(var w=0;w<n;w++){
                if(words[w].end<=words[w].start)fail('One-word mode needs positive duration for "'+words[w].text+'" at source '+words[w].start+'s. Correct this word timing or use grouped phrases; no word was dropped.');
                singles.push([words[w]]);
            }
            return singles;
        }
        if(n<2)fail('Fewer than two words overlap this clip. Extend the clip or use a transcript with neighbouring words; single-word captions are disabled.');
        var score=[],take=[],i,k,j;score[n]=0;
        for(i=n-1;i>=0;i--){score[i]=Infinity;
            for(k=2;k<=maxWords && i+k<=n;k++){
                if(score[i+k]===undefined || score[i+k]===Infinity)continue;
                // A phrase needs a real interval; never invent time for zero-duration words.
                if(words[i+k-1].end<=words[i].start)continue;
                var cost=Math.pow(maxWords-k,2)*0.8+3;
                for(j=i;j<i+k-1;j++){
                    if(sentenceEnd(words[j].text))cost+=7;
                    cost+=Math.min(30,Math.max(0,words[j+1].start-words[j].end-0.35)*15);
                }
                var last=words[i+k-1].text.replace(/[^A-Za-z']/g,'').toLowerCase();
                if(/^(a|an|the|to|of|for|with|and|or|but|if|so|my|your|our|their)$/.test(last))cost+=9;
                if(i+k<n){if(sentenceEnd(words[i+k-1].text))cost-=3;if(words[i+k].start-words[i+k-1].end>=0.55)cost-=3;}
                cost+=score[i+k];if(cost<score[i]){score[i]=cost;take[i]=k;}
            }
        }
        if(!take[0])fail('Cannot form multiword captions with positive duration. Review the word timings or increase the phrase limit.');
        var out=[];for(i=0;i<n;i+=take[i])out.push(words.slice(i,i+take[i]));return out;
    }
    function plan(data,opt){
        if(!number(opt.duration)||opt.duration<=0||!number(opt.sourceStart)||opt.sourceStart<0||!number(opt.compStart)||opt.compStart<0||opt.compStart>=opt.duration||!number(opt.maxWords)||(opt.maxWords!==1 && opt.maxWords<3)||opt.maxWords>12||opt.maxWords!==Math.floor(opt.maxWords))fail('Invalid settings: choose 1 word or a phrase limit of 3 to 12.');
        var raw=readWords(data),words=[],shift=opt.compStart-opt.sourceStart,i,j;
        // Filter BEFORE grouping: a source cut must not create a one-word remainder.
        for(i=0;i<raw.length;i++)if((raw[i].end>opt.sourceStart || (raw[i].end===raw[i].start && raw[i].start>=opt.sourceStart)) && raw[i].start+shift<opt.duration)words.push(raw[i]);
        if(!words.length)fail('No words overlap this composition. Check the source start.');
        var all=groups(words,opt.maxWords),cues=[];
        for(i=0;i<all.length;i++){
            var g=all[i],c={text:'',words:[],start:Math.max(opt.compStart,g[0].start+shift),end:Math.min(opt.duration,g[g.length-1].end+shift),keys:[],review:[]};
            for(j=0;j<g.length;j++){if(j)c.text+=' ';c.text+=g[j].text;if(g[j].end===g[j].start)c.review.push('"'+g[j].text+'" at source '+g[j].start+'s: zero duration; text kept, individual highlight skipped.');c.words.push({start:Math.max(opt.compStart,g[j].start+shift),end:Math.min(opt.duration,g[j].end+shift)});}cues.push(c);
        }
        for(i=0;i<cues.length;i++){
            var cue=cues[i];if(i+1<cues.length)cue.end=Math.min(cue.end,cues[i+1].start);
            if(cue.end<=cue.start)fail('Overlapping phrase timestamps produce a zero-length caption. Review the timing JSON.');
            function key(t,v){var keys=cue.keys;if(keys.length&&Math.abs(keys[keys.length-1][0]-t)<0.000001)keys[keys.length-1][1]=v;else keys.push([t,v]);}
            key(cue.start,0);
            for(j=0;j<cue.words.length;j++){var start=Math.max(cue.start,cue.words[j].start),end=Math.min(cue.end,cue.words[j].end,j+1<cue.words.length?cue.words[j+1].start:cue.end);if(end>start){key(start,j+1);key(end,0);}}
        }return cues;
    }
    function reviewSummary(cues){var notes=[];for(var i=0;i<cues.length;i++)for(var j=0;j<cues[i].review.length;j++)notes.push('Caption '+(i+1)+': '+cues[i].review[j]);return notes.join('\n');}
    function colorExpression(which){return 'var c=effect("Caption Controller")(1);\n(effect("Use Local Colours")(1)>0.5 ? effect("Local '+which+' Colour")(1) : c.effect("'+which+' Colour")(1));';}
    function selectorExpression(count){return 'var active=Math.round(effect("Active Word")(1));\nvar enabled=effect("Caption Controller")(1).effect("Highlight Enabled")(1);\n(time>=inPoint && time<outPoint && enabled>0.5 && textTotal==='+count+' && active>0 && textIndex===active) ? 100 : 0;';}
    function scaleExpression(){return 'var c=effect("Caption Controller")(1);\nvar n=(c.effect("Scale Highlighted Word")(1)>0.5)?Math.max(100,Math.min(120,c.effect("Word Scale Percent")(1))):100;\n[n,n,100];';}
    // Measure outside the caption interval, where word scaling is inactive, to avoid box/anchor jitter.
    function anchorExpression(){return 'var r=sourceRectAtTime(outPoint+thisComp.frameDuration,false); [r.left+r.width/2,r.top+r.height/2];';}
    function positionExpression(){return 'var c=effect("Caption Controller")(1);\nvar middle=c.effect("Center in Frame")(1)>0.5;\nvar x=(middle || c.effect("Center Horizontally")(1)>0.5)?thisComp.width/2:value[0];\nvar y=middle?thisComp.height/2:thisComp.height*Math.max(0,Math.min(100,c.effect("Vertical Position (%)")(1)))/100;\n(value.length>2)?[x,y,value[2]]:[x,y];';}
    function boxExpression(kind){
        var base='var t=parent; var c=t.effect("Caption Controller")(1);\n';
        if(kind==='opacity')return base+'(t.active && time>=t.inPoint && time<t.outPoint && c.effect("Box Enabled")(1)>0.5)?Math.max(0,Math.min(100,c.effect("Box Opacity")(1)))*t.transform.opacity/100:0;';
        if(kind==='colour')return base+'c.effect("Box Colour")(1);';
        if(kind==='roundness')return base+'Math.max(0,c.effect("Box Roundness")(1));';
        base+='var r=t.sourceRectAtTime(t.outPoint+thisComp.frameDuration,false);\n';
        if(kind==='position')return base+'[r.left+r.width/2,r.top+r.height/2];';
        return base+'var padX=Math.max(0,c.effect("Box Padding X")(1)); var padY=Math.max(0,c.effect("Box Padding Y")(1));\nvar grow=(c.effect("Scale Highlighted Word")(1)>0.5 && c.effect("Highlight Enabled")(1)>0.5)?Math.max(0,Math.min(20,c.effect("Word Scale Percent")(1)-100))/100:0;\n[r.width*(1+grow)+2*padX,r.height*(1+grow)+2*padY];';
    }
    return {parseJSON:parseJSON,time:time,plan:plan,reviewSummary:reviewSummary,colorExpression:colorExpression,selectorExpression:selectorExpression,scaleExpression:scaleExpression,anchorExpression:anchorExpression,positionExpression:positionExpression,boxExpression:boxExpression};
})();

if(typeof module!=='undefined' && module.exports){module.exports=VFWordHighlights;} else (function(){
    var comp=app.project.activeItem;
    if(!(comp instanceof CompItem)){alert('Open your short composition first.');return;}
    var file=File.openDialog('Choose transcript.json, aligned-transcript.json or grouped-timings.json');if(!file)return;
    var data;
    try{file.encoding='UTF-8';if(!file.open('r'))throw new Error('Could not read file.');var content=file.read();file.close();data=VFWordHighlights.parseJSON(content);}catch(e){alert('Cannot read word timings: '+e.toString());return;}
    var win=new Window('dialog','Word Highlight Captions');win.orientation='column';win.alignChildren='fill';
    win.add('statictext',undefined,'Creates captions in a DUPLICATE of your active composition.');
    function field(label,value){var row=win.add('group');row.add('statictext',undefined,label);var f=row.add('edittext',undefined,value);f.characters=14;return f;}
    var source=field('Source time where this clip begins (seconds or mm:ss):','0');
    var start=field('Place that source moment at comp seconds:','0');
    var single=win.add('checkbox',undefined,'One word at a time');single.value=false;
    var max=field('Maximum words per phrase (3 to 12; minimum 2):','4');
    single.onClick=function(){max.enabled=!single.value;};
    var boxes=win.add('checkbox',undefined,'Add background boxes');boxes.value=true;
    var scaleWords=win.add('checkbox',undefined,'Slightly enlarge highlighted words (108%)');scaleWords.value=false;
    var font=field('Font PostScript name:','Arial-BoldMT');
    var size=field('Font size (pixels):',String(Math.round(comp.height*0.045)));
    win.add('statictext',undefined,'Use source time 0 for audio exported from this short.\nUse the sermon time for a clip cut from a full sermon.\nCaptions start at the first word and end at the last. No reading lead.',{multiline:true});
    var buttons=win.add('group');buttons.add('button',undefined,'Cancel',{name:'cancel'});buttons.add('button',undefined,'Import',{name:'ok'});if(win.show()!==1)return;
    var cues,opt;
    try{opt={sourceStart:VFWordHighlights.time(source.text),compStart:VFWordHighlights.time(start.text),maxWords:single.value?1:Number(max.text),duration:comp.duration};if(!isFinite(Number(size.text))||Number(size.text)<=0)throw new Error('Font size must be positive.');cues=VFWordHighlights.plan(data,opt);if(cues.length>500)throw new Error('This would create '+cues.length+' captions. Use a short composition and set its source start. Maximum: 500 phrases.');}catch(e){alert(e.toString());return;}
    var target=null;
    function effect(layer,match,name,value){var p=layer.property('ADBE Effect Parade').addProperty(match);p.name=name;p.property(1).setValue(value);return p;}
    function animator(layer,name,color,amount,scale){
        var a=layer.property('ADBE Text Properties').property('ADBE Text Animators').addProperty('ADBE Text Animator');a.name=name;
        a.property('ADBE Text Animator Properties').addProperty(scale?'ADBE Text Scale 3D':'ADBE Text Fill Color').expression=color;
        var selectors=a.property('ADBE Text Selectors');while(selectors.numProperties)selectors.property(1).remove();
        var s=selectors.addProperty('ADBE Text Expressible Selector');s.property('ADBE Text Range Type2').setValue(3);s.property('ADBE Text Expressible Amount').expression=amount;
    }
    function addBox(layer,cue){
        var box=target.layers.addShape();box.name='Box - '+layer.name;box.label=9;box.parent=layer;
        box.inPoint=0;box.outPoint=target.duration;
        var tr=box.property('ADBE Transform Group');tr.property('ADBE Anchor Point').setValue([0,0]);tr.property('ADBE Position').setValue([0,0]);tr.property('ADBE Scale').setValue([100,100]);tr.property('ADBE Rotate Z').setValue(0);
        tr.property('ADBE Opacity').expression=VFWordHighlights.boxExpression('opacity');
        var contents=box.property('ADBE Root Vectors Group'),rect=contents.addProperty('ADBE Vector Shape - Rect');
        rect.property('ADBE Vector Rect Size').expression=VFWordHighlights.boxExpression('size');
        rect.property('ADBE Vector Rect Position').expression=VFWordHighlights.boxExpression('position');
        rect.property('ADBE Vector Rect Roundness').expression=VFWordHighlights.boxExpression('roundness');
        contents.addProperty('ADBE Vector Graphic - Fill').property('ADBE Vector Fill Color').expression=VFWordHighlights.boxExpression('colour');
        box.moveAfter(layer);box.comment='Automatic background. Follows its parent caption and its visibility interval. Adjust CAPTION CONTROLS box settings; move the caption, not this box.';
    }
    app.beginUndoGroup('Import Word Highlight Captions');
    try{
        target=comp.duplicate();target.name=comp.name+' - Word Highlights';
        var control=target.layers.addNull();control.name='CAPTION CONTROLS';control.label=9;control.guideLayer=true;control.inPoint=0;control.outPoint=target.duration;
        effect(control,'ADBE Color Control','Normal Colour',[1,1,1,1]);effect(control,'ADBE Color Control','Highlight Colour',[1,0.72,0.04,1]);effect(control,'ADBE Checkbox Control','Highlight Enabled',1);
        effect(control,'ADBE Checkbox Control','Scale Highlighted Word',scaleWords.value?1:0);effect(control,'ADBE Slider Control','Word Scale Percent',108);
        effect(control,'ADBE Checkbox Control','Box Enabled',boxes.value?1:0);effect(control,'ADBE Color Control','Box Colour',[0,0,0,1]);effect(control,'ADBE Slider Control','Box Opacity',100);
        effect(control,'ADBE Slider Control','Box Padding X',Math.round(Number(size.text)*0.22));effect(control,'ADBE Slider Control','Box Padding Y',Math.round(Number(size.text)*0.14));effect(control,'ADBE Slider Control','Box Roundness',0);
        effect(control,'ADBE Checkbox Control','Center Horizontally',1);effect(control,'ADBE Checkbox Control','Center in Frame',0);effect(control,'ADBE Slider Control','Vertical Position (%)',75);
        control.comment='Select this layer > Effect Controls for shared position, colours, boxes and word scale. Center in Frame overrides Vertical Position. Each caption has local colour overrides and editable Active Word HOLD keys.';
        var review=VFWordHighlights.reviewSummary(cues);
        if(review)control.comment+='\nTIMING REVIEW\n'+review;
        for(var i=cues.length-1;i>=0;i--){
            var c=cues[i],layer=target.layers.addText(c.text);layer.name='Caption '+(i+1)+' - '+c.text.substring(0,50);layer.label=9;
            layer.startTime=0;layer.inPoint=c.start;layer.outPoint=c.end;
            var text=layer.property('ADBE Text Properties').property('ADBE Text Document'),doc=text.value;
            doc.font=font.text;doc.fontSize=Number(size.text);doc.applyFill=true;doc.fillColor=[1,1,1];doc.applyStroke=false;doc.justification=ParagraphJustification.CENTER_JUSTIFY;text.setValue(doc);
            var rect=layer.sourceRectAtTime(c.start,false);if(rect.width>target.width*0.85){doc.fontSize*=target.width*0.85/rect.width;text.setValue(doc);}
            var tr=layer.property('ADBE Transform Group');tr.property('ADBE Anchor Point').expression=VFWordHighlights.anchorExpression();tr.property('ADBE Position').setValue([target.width/2,target.height*0.75]);
            effect(layer,'ADBE Layer Control','Caption Controller',control.index);
            tr.property('ADBE Position').expression=VFWordHighlights.positionExpression();
            effect(layer,'ADBE Checkbox Control','Use Local Colours',0);
            effect(layer,'ADBE Color Control','Local Normal Colour',[1,1,1,1]);effect(layer,'ADBE Color Control','Local Highlight Colour',[1,0.72,0.04,1]);
            var active=effect(layer,'ADBE Slider Control','Active Word',0).property(1);
            for(var j=0;j<c.keys.length;j++)active.setValueAtTime(c.keys[j][0],c.keys[j][1]);
            for(j=1;j<=active.numKeys;j++)active.setInterpolationTypeAtKey(j,KeyframeInterpolationType.HOLD,KeyframeInterpolationType.HOLD);
            animator(layer,'Normal Text Colour',VFWordHighlights.colorExpression('Normal'),'100;');
            animator(layer,'Spoken Word Highlight',VFWordHighlights.colorExpression('Highlight'),VFWordHighlights.selectorExpression(c.words.length));
            layer.property('ADBE Text Properties').property('ADBE Text More Options').property('ADBE Text Anchor Point Option').setValue(2);
            layer.property('ADBE Text Properties').property('ADBE Text More Options').property('ADBE Text Anchor Point Align').setValue([0,0]);
            animator(layer,'Highlighted Word Scale',VFWordHighlights.scaleExpression(),VFWordHighlights.selectorExpression(c.words.length),true);
            addBox(layer,c);
            layer.comment='Word highlights v3.2 | '+c.words.length+' timed words. Active Word: 0=none, 1=first word. Edit spelling/line breaks freely; changing word count disables highlighting until re-imported. Source shift '+(opt.compStart-opt.sourceStart)+'s; zero reading lead. Transcription/timing draft; review with audio.';
            if(c.review.length)layer.comment+='\nTIMING REVIEW\n'+c.review.join('\n');
        }
        control.moveToBeginning();for(i=1;i<=target.numLayers;i++)target.layer(i).selected=false;control.selected=true;
        target.time=cues[0].start;target.openInViewer();
        alert('Created '+cues.length+' editable captions in a duplicate.\nSelect CAPTION CONTROLS > Effect Controls for centering, vertical position, colours and boxes.\nSelect a caption and press U to adjust Active Word timing keys.\nReview wording and sync against your audio.'+(review?'\n\nTIMING REVIEW: Zero-duration words were kept without individual highlights. Details are in the caption and CAPTION CONTROLS layer comments.\n'+review.substring(0,1200):''));
    }catch(e){if(target){try{target.remove();}catch(cleanup){}}alert('Import failed: '+e.toString()+'\nThe original composition was not changed.');}
    finally{app.endUndoGroup();}
})();
