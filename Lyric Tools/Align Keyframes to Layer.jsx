/* TextEvo 2: rebuild ONLY Strength on selected layers.
   Deletes all existing Strength keys; creates linear 100 -> 0.
   No middle key. Other controls, expressions and layer boundaries are untouched.
*/
(function () {
    var comp = app.project.activeItem;
    if (!(comp instanceof CompItem)) { alert('Open your lyric composition first.'); return; }
    var layers = comp.selectedLayers;
    if (!layers.length) { alert('Select your lyric layers first.'); return; }
    var jobs = [], skipped = [], frame = comp.frameDuration;
    for (var i = 0; i < layers.length; i++) {
        var layer = layers[i];
        if (layer.locked) { skipped.push(layer.name + ': locked.'); continue; }
        var first = Math.ceil(layer.inPoint / frame - 0.000001) * frame;
        var last = (Math.ceil(layer.outPoint / frame - 0.000001) - 1) * frame;
        if (last - first < frame * 0.0001) {
            skipped.push(layer.name + ': needs at least two visible frames.'); continue;
        }
        var effects = layer.property('ADBE Effect Parade'), found = false;
        if (effects) for (var j = 1; j <= effects.numProperties; j++) {
            var effect = effects.property(j);
            if (effect.matchName !== 'Pseudo/textevo') continue;
            found = true;
            var strength = effect.property('Pseudo/textevo-0001');
            if (!strength || strength.propertyValueType !== PropertyValueType.OneD || !strength.canVaryOverTime) {
                skipped.push(layer.name + ': Strength unavailable.'); continue;
            }
            if (strength.expressionEnabled) {
                skipped.push(layer.name + ': Strength has an active expression.'); continue;
            }
            jobs.push({property: strength, first: first, last: last});
        }
        if (!found) skipped.push(layer.name + ': no TextEvo 2 effect.');
    }
    if (!jobs.length) { alert('Nothing changed.\n' + skipped.join('\n')); return; }
    var completed = 0, failure = '';
    app.beginUndoGroup('TextEvo Strength 100 to 0');
    try {
        for (i = 0; i < jobs.length; i++) {
            var job = jobs[i], p = job.property;
            for (var k = p.numKeys; k >= 1; k--) p.removeKey(k);
            p.setValueAtTime(job.first, 100);
            p.setValueAtTime(job.last, 0);
            for (k = 1; k <= 2; k++) p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
            if (p.numKeys !== 2 || Math.abs(p.keyTime(1) - job.first) > 0.000001 ||
                Math.abs(p.keyTime(2) - job.last) > 0.000001 || p.keyValue(1) !== 100 || p.keyValue(2) !== 0)
                throw Error('Could not verify the new Strength keys.');
            completed++;
        }
    } catch (error) { failure = '\nStopped: ' + error.toString() + '\nUndo once to restore this run, including any partial changes.'; }
    finally { app.endUndoGroup(); }
    alert('Created 100 → 0 Strength keys on ' + completed + ' TextEvo effects.\nNo middle key. Timing is linear. Undo once to revert.' + failure +
        (skipped.length ? '\n\nSkipped:\n' + skipped.slice(0, 10).join('\n') + (skipped.length > 10 ? '\n…and ' + (skipped.length - 10) + ' more.' : '') : ''));
})();
