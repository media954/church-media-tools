/* Import SRT into a duplicate of the active comp. Native, editable text layers. */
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

    var comp = app.project.activeItem;
    if (!(comp instanceof CompItem)) { alert('Open your lyric composition first.'); return; }
    var file = File.openDialog('Choose the timed lyrics (.srt)');
    if (!file) return;
    file.encoding = 'UTF-8';
    if (!file.open('r')) { alert('Could not read the file.'); return; }
    var contents = file.read().replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    file.close();
    var offset = prompt('Offset in seconds (0 if the source starts at comp time 0):', '0');
    if (offset === null) return;
    offset = Number(offset);
    if (!isFinite(offset)) { alert('Enter a numeric offset.'); return; }
    // Line-based parsing avoids multi-line regexp differences in ExtendScript.
    function seconds(stamp) {
        var parts = stamp.replace(',', '.').split(':');
        return Number(parts[0])*3600 + Number(parts[1])*60 + Number(parts[2]);
    }
    var lines = contents.split('\n');
    var cues = [], parsed = 0;
    for (var n = 0; n < lines.length; n++) {
        if (lines[n].indexOf('-->') < 0) continue;
        var stamps = lines[n].match(/[0-9]+:[0-9]{2}:[0-9]{2}[,.][0-9]{3}/g);
        if (!stamps || stamps.length < 2) continue;
        parsed++;
        var start = seconds(stamps[0]) + offset;
        var end = seconds(stamps[1]) + offset;
        var words = [];
        for (n++; n < lines.length && lines[n].replace(/\s/g, '') !== ''; n++) words.push(lines[n]);
        var text = words.join('\r').replace(/<[^>]*>/g, '').replace(/^\s+|\s+$/g, '');
        if (text && end > start && end > 0 && start < comp.duration) cues.push({start:Math.max(0,start), end:Math.min(comp.duration,end), text:text});
    }
    if (!cues.length) {
        alert('Could not import lyrics.\nFile: ' + file.name + '\nTiming lines found: ' + parsed + '\nComposition: ' + comp.name + '\nDuration: ' + comp.duration + ' seconds\nOffset: ' + offset + '\nFile beginning: ' + contents.substring(0,100));
        return;
    }
    var layout=prompt('Line layout: 1 = automatic two-line wrap for long lyrics; 2 = keep SRT line breaks as supplied.', '1');
    if(layout===null) return;
    if(layout!=='1' && layout!=='2') { alert('Enter 1 or 2.'); return; }
    app.beginUndoGroup('Import Editable Lyrics');
    try {
        var target = comp.duplicate();
        target.name = comp.name + ' - Editable Lyrics';
        for (var i = cues.length - 1; i >= 0; i--) {
            var cue = cues[i];
            var layer = target.layers.addText(layout==='1' ? wrapLyrics(cue.text,30) : cue.text);
            layer.name = 'Lyric ' + (i+1) + ' - ' + cue.text.substring(0,60);
            layer.startTime = cue.start;
            layer.inPoint = cue.start;
            layer.outPoint = cue.end;
            var prop = layer.property('ADBE Text Properties').property('ADBE Text Document');
            var doc = prop.value;
            doc.font = 'ArialMT';
            doc.fontSize = target.height * 0.055;
            doc.applyFill = true; doc.fillColor = [1,1,1]; doc.applyStroke = false;
            doc.justification = ParagraphJustification.CENTER_JUSTIFY;
            prop.setValue(doc);
            var rect = layer.sourceRectAtTime(cue.start, false);
            layer.property('ADBE Transform Group').property('ADBE Anchor Point').setValue([rect.left+rect.width/2,rect.top+rect.height/2]);
            layer.property('ADBE Transform Group').property('ADBE Position').setValue([target.width/2,target.height/2]);
            if (rect.width > target.width*0.85) {
                doc.fontSize *= target.width*0.85/rect.width;
                prop.setValue(doc);
                rect = layer.sourceRectAtTime(cue.start, false);
                layer.property('ADBE Transform Group').property('ADBE Anchor Point').setValue([rect.left+rect.width/2,rect.top+rect.height/2]);
            }
            layer.comment = 'Automatic transcript draft: verify wording and timing. Native editable text.';
        }
        target.time = cues[0].start;
        target.openInViewer();
        alert('Created ' + cues.length + ' editable lyric layers in a duplicate composition. Review wording and timing before use.');
    } catch (error) { alert('Import failed: ' + error.toString() + '\nUndo to remove the partial import.'); }
    finally { app.endUndoGroup(); }
})();
