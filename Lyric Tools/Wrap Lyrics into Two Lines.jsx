/* Selected static text layers only. Keeps words, timing, and animation keys. */
(function () {
    function wrapLyrics(text, threshold) {
        if (/[\r\n]/.test(text)) return text;
        var words=text.replace(/^\s+|\s+$/g,'').split(/\s+/);
        if(text.length<=threshold || words.length<2) return text;
        var best=1, score=Infinity;
        for(var i=1;i<words.length;i++) {
            var left=words.slice(0,i).join(' '), right=words.slice(i).join(' ');
            var cost=Math.max(left.length,right.length)+Math.abs(left.length-right.length)*0.4;
            if (/[,;:!?]$/.test(left)) cost-=3;
            if(cost<score) { score=cost; best=i; }
        }
        return words.slice(0,best).join(' ')+'\r'+words.slice(best).join(' ');
    }
    var comp=app.project.activeItem;
    if(!(comp instanceof CompItem) || !comp.selectedLayers.length) { alert('Select the lyric text layers first.'); return; }
    var input=prompt('Wrap lines longer than this many characters. Enter 0 to split every multi-word line. Existing line breaks are kept.', '30');
    if(input===null) return;
    var threshold=Number(input);
    if(!isFinite(threshold) || threshold<0) { alert('Enter 0 or a positive number.'); return; }
    var layers=comp.selectedLayers, changes=[], skipped=0;
    for(var i=0;i<layers.length;i++) {
        var layer=layers[i], group=layer.property('ADBE Text Properties');
        if(!group || layer.locked) { skipped++; continue; }
        var source=group.property('ADBE Text Document');
        if(source.numKeys || source.expressionEnabled) { skipped++; continue; }
        var doc=source.value, text=wrapLyrics(doc.text,threshold);
        if(text!==doc.text) changes.push({source:source,text:text});
    }
    app.beginUndoGroup('Wrap Lyrics into Two Lines');
    try {
        for(var j=0;j<changes.length;j++) {
            var doc=changes[j].source.value;
            doc.text=changes[j].text;
            doc.justification=ParagraphJustification.CENTER_JUSTIFY;
            changes[j].source.setValue(doc);
        }
        alert('Wrapped '+changes.length+' layers. Skipped '+skipped+' locked, non-text, or animated Source Text layers.\nReview line breaks and placement. Existing animation keys were not edited. Undo once to revert.');
    } catch(e) { alert('Stopped: '+e.toString()+'\nUndo once to revert this run.'); }
    finally { app.endUndoGroup(); }
})();
