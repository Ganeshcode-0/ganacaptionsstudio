(function () {
  'use strict';

  const engine = window.GanaCaptionAccuracyEngine;
  const bridge = window.GanaCaptionStudioBridge;
  if (!engine || !bridge) {
    console.error('[Gana] Caption accuracy editor could not connect to the Studio state.');
    return;
  }

  const panel = document.getElementById('panelCueList');
  if (!panel) return;
  let renderQueued = false;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }

  function currentCaption() {
    return bridge.getSelectedCaption?.() || null;
  }

  function queueInspectorRender() {
    if (renderQueued) return;
    renderQueued = true;
    Promise.resolve().then(function () {
      renderQueued = false;
      renderInspector();
    });
  }

  function timingLabel(word) {
    if (word.timing_source === 'asr_word' || word.timing_source === 'word_timestamp' || word.timing_source === 'word_timestamps') return 'ASR';
    if (word.timing_source === 'manual') return 'MANUAL';
    if (word.timing_source === 'estimated' || word.timing_source === 'segment_estimated') return 'ESTIMATED';
    if (word.timing_source === 'unknown') return 'UNVERIFIED';
    return 'UNMATCHED';
  }

  function renderInspector() {
    const caption = currentCaption();
    let root = panel.querySelector('[data-gana-word-inspector]');
    const captionId = caption ? String(caption.id) : '';
    if (root && root.dataset.captionId === captionId) return;
    if (!root) {
      root = document.createElement('section');
      root.setAttribute('data-gana-word-inspector', 'true');
      root.className = 'mt-3 rounded-xl border border-[#F97316]/35 bg-[#0B0E16] p-3 space-y-2.5';
      panel.appendChild(root);
    }
    root.dataset.captionId = captionId;

    if (!caption) {
      root.innerHTML = '<div class="text-xs font-semibold text-white">Word timing inspector</div><p class="text-[11px] text-slate-400">Select a caption to inspect and edit its words.</p>';
      return;
    }

    const words = engine.normalizeWords(caption.words || []);
    if (!words.length) {
      root.innerHTML = '<div class="flex items-center justify-between"><div class="text-xs font-semibold text-white">Word timing inspector</div><span class="text-[9px] text-amber-300">NO WORD RECORDS</span></div><p class="text-[11px] text-slate-400">This caption has no word-level records. Generate captions with measured word timings before editing individual word times.</p>';
      return;
    }

    root.innerHTML = [
      '<div class="flex items-center justify-between gap-2">',
      '<div><div class="text-xs font-bold text-white">Word timing inspector</div><div class="text-[10px] text-slate-400">Edit words and integer-millisecond boundaries. ASR timing is retained unless you change it.</div></div>',
      '<span class="shrink-0 rounded-md bg-white/5 px-2 py-1 text-[9px] font-mono text-slate-300">' + words.length + ' WORDS</span>',
      '</div>',
      words.map(function (word, index) {
        const start = word.startMs === null ? '' : String(word.startMs);
        const end = word.endMs === null ? '' : String(word.endMs);
        return [
          '<div class="rounded-lg border border-white/10 bg-[#111722] p-2 space-y-2" data-word-row="' + index + '">',
          '<div class="flex items-center justify-between"><span class="text-[10px] font-semibold text-slate-300">Word ' + (index + 1) + '</span><span class="text-[9px] tracking-wide ' + (word.hasMeasuredTiming ? 'text-emerald-300' : 'text-amber-300') + '">' + timingLabel(word) + '</span></div>',
          '<input type="text" data-word-text="' + index + '" value="' + esc(word.text) + '" aria-label="Word ' + (index + 1) + ' text" class="w-full rounded-md border border-white/10 bg-[#07090F] px-2 py-1.5 text-xs text-white outline-none focus:border-[#F97316]" />',
          '<div class="grid grid-cols-2 gap-2">',
          '<label class="text-[9px] text-slate-400">Start (ms)<input type="number" step="1" min="0" data-word-time="startMs" data-word-index="' + index + '" value="' + start + '" placeholder="—" class="mt-1 w-full rounded-md border border-white/10 bg-[#07090F] px-2 py-1.5 text-[11px] text-white outline-none focus:border-[#F97316]" /></label>',
          '<label class="text-[9px] text-slate-400">End (ms)<input type="number" step="1" min="1" data-word-time="endMs" data-word-index="' + index + '" value="' + end + '" placeholder="—" class="mt-1 w-full rounded-md border border-white/10 bg-[#07090F] px-2 py-1.5 text-[11px] text-white outline-none focus:border-[#F97316]" /></label>',
          '</div>',
          '<label class="inline-flex items-center gap-2 text-[10px] text-slate-300"><input type="checkbox" data-word-emphasis="' + index + '" ' + (word.emphasis ? 'checked' : '') + ' class="accent-[#F97316]" /> Emphasis word</label>',
          '</div>'
        ].join('');
      }).join(''),
      '<div class="text-[9px] text-slate-500">ASR and manual values are timed. Estimated values are visibly labelled and are not used as measured script-alignment anchors.</div>'
    ].join('');
  }

  function pushUndoFor(element) {
    if (element.dataset.ganaUndoPushed === '1') return;
    bridge.pushUndo?.();
    element.dataset.ganaUndoPushed = '1';
  }

  function getWord(caption, index) {
    if (!Array.isArray(caption.words)) caption.words = [];
    const normalized = engine.normalizeWords(caption.words);
    const existing = caption.words[index] || {};
    const word = normalized[index];
    return word ? Object.assign({}, existing, word) : null;
  }

  function storeWord(caption, index, patch) {
    const word = getWord(caption, index);
    if (!word) return null;
    const next = Object.assign({}, word, patch);
    next.word = next.text;
    next.start = next.startMs === null ? null : next.startMs / 1000;
    next.end = next.endMs === null ? null : next.endMs / 1000;
    next.timingSource = next.timing_source;
    caption.words[index] = next;
    caption.text = caption.words.map(function (item) { return String(item.text || item.word || '').trim(); }).filter(Boolean).join(' ');
    const timingWasEdited = Object.prototype.hasOwnProperty.call(patch, 'startMs') ||
      Object.prototype.hasOwnProperty.call(patch, 'endMs');
    const normalizedWords = engine.normalizeWords(caption.words);
    const allWordsMeasured = normalizedWords.length === caption.words.length && normalizedWords.length > 0 &&
      normalizedWords.every(function (item) {
        return item.hasMeasuredTiming && item.startMs !== null && item.endMs !== null && item.endMs > item.startMs;
      });
    if (timingWasEdited && allWordsMeasured) {
      caption.start = Math.min.apply(null, normalizedWords.map(function (item) { return item.startMs; })) / 1000;
      caption.end = Math.max.apply(null, normalizedWords.map(function (item) { return item.endMs; })) / 1000;
      caption.startMs = Math.round(caption.start * 1000);
      caption.endMs = Math.round(caption.end * 1000);
    }
    return next;
  }

  function refreshProject(caption) {
    const textInput = document.getElementById('styleTextInput');
    if (textInput && caption && bridge.getSelectedCaption?.()?.id === caption.id) textInput.value = caption.text;
    bridge.renderStageCaptions?.(false);
    bridge.renderTimeline?.();
    bridge.saveStorage?.();
  }

  panel.addEventListener('focusin', function (event) {
    const target = event.target;
    if (target.matches('[data-word-text], [data-word-time]')) pushUndoFor(target);
  });

  panel.addEventListener('focusout', function (event) {
    if (event.target?.dataset) delete event.target.dataset.ganaUndoPushed;
  });

  panel.addEventListener('input', function (event) {
    const target = event.target;
    if (!target.matches('[data-word-text]')) return;
    const caption = currentCaption();
    if (!caption) return;
    const index = Number(target.getAttribute('data-word-text'));
    const word = getWord(caption, index);
    if (!word) return;
    storeWord(caption, index, { text: target.value, word: target.value });
    refreshProject(caption);
  });

  panel.addEventListener('change', function (event) {
    const target = event.target;
    const caption = currentCaption();
    if (!caption) return;
    if (target.matches('[data-word-time]')) {
      const index = Number(target.getAttribute('data-word-index'));
      const word = getWord(caption, index);
      if (!word) return;
      const row = target.closest('[data-word-row]');
      const startInput = row?.querySelector('[data-word-time="startMs"]');
      const endInput = row?.querySelector('[data-word-time="endMs"]');
      const startMs = startInput && startInput.value !== '' ? Math.round(Number(startInput.value)) : null;
      const endMs = endInput && endInput.value !== '' ? Math.round(Number(endInput.value)) : null;
      if (startMs === null || endMs === null || !Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs) {
        target.setCustomValidity('Enter a valid start and end time; end must be later than start.');
        target.reportValidity?.();
        target.setCustomValidity('');
        if (startInput) startInput.value = word.startMs === null ? '' : String(word.startMs);
        if (endInput) endInput.value = word.endMs === null ? '' : String(word.endMs);
        return;
      }
      storeWord(caption, index, { startMs, endMs, timing_source: 'manual', timingSource: 'manual' });
      queueInspectorRender();
      refreshProject(caption);
      return;
    }
    if (target.matches('[data-word-emphasis]')) {
      const index = Number(target.getAttribute('data-word-emphasis'));
      pushUndoFor(target);
      storeWord(caption, index, { emphasis: Boolean(target.checked), isKeyword: Boolean(target.checked) });
      refreshProject(caption);
      return;
    }
  });

  panel.addEventListener('click', function (event) {
    const row = event.target.closest('[data-cue-row]');
    if (row) queueInspectorRender();
  }, true);

  const observer = new MutationObserver(function () {
    queueInspectorRender();
  });
  observer.observe(panel, { childList: true });
  queueInspectorRender();

  function renderAlignmentResult(result) {
    const output = document.getElementById('spellCheckResults');
    if (!output) return;
    output.innerHTML = '';
    const summary = document.createElement('div');
    summary.className = 'rounded-lg border border-white/10 bg-[#0B0E16] p-2 text-[11px] text-slate-200';
    summary.textContent = 'Aligned ' + result.matchedCount + ' of ' + result.scriptWordCount + ' script words to measured speech timings.';
    output.appendChild(summary);

    if (result.unmatchedScriptWords.length) {
      const warning = document.createElement('div');
      warning.className = 'rounded-lg border border-amber-400/25 bg-amber-400/5 p-2 text-[11px] text-amber-200';
      const words = result.unmatchedScriptWords.map(function (word) { return word.text; }).join(', ');
      warning.textContent = 'Not placed on the timeline because no reliable measured timing was found: ' + words;
      output.appendChild(warning);
    }
    if (result.unmatchedSpeechWords.length) {
      const note = document.createElement('div');
      note.className = 'rounded-lg border border-white/10 bg-[#0B0E16] p-2 text-[10px] text-slate-400';
      note.textContent = 'Speech words not replaced by the script were kept with their original recognized text.';
      output.appendChild(note);
    }
  }

  function alignExistingScript(rawScript) {
    const project = bridge.getActiveProject?.();
    const captions = Array.isArray(project?.captions) ? project.captions : [];
    const references = [];
    captions.forEach(function (caption, captionIndex) {
      (Array.isArray(caption.words) ? caption.words : []).forEach(function (sourceWord, wordIndex) {
        const normalized = engine.normalizeWord(Object.assign({}, sourceWord, {
          id: String(caption.id) + ':' + wordIndex
        }), references.length);
        if (!normalized.text) return;
        references.push({ caption, captionIndex, wordIndex, normalized });
      });
    });

    if (!references.length || !references.some(function (item) { return item.normalized.hasMeasuredTiming; })) {
      bridge.showToast?.('No measured word timings found. Generate timed captions before script alignment.');
      renderAlignmentResult({
        matchedCount: 0, scriptWordCount: String(rawScript || '').split(/\s+/u).filter(Boolean).length,
        unmatchedScriptWords: [], unmatchedSpeechWords: []
      });
      return;
    }

    const tokenNormalizer = function (value) {
      const text = String(value == null ? '' : value);
      const transliterator = window.transliterationEngine;
      if (/[\u0C00-\u0C7F]/.test(text) && typeof transliterator?.toTenglish === 'function') {
        try { return transliterator.toTenglish(text); } catch (_) {}
      }
      return text;
    };
    const result = engine.alignScriptToTimedWords(rawScript, references.map(function (item) { return item.normalized; }), {
      tokenNormalizer,
      matchThreshold: 0.72
    });
    if (!result.matchedCount) {
      renderAlignmentResult(result);
      bridge.showToast?.('No reliable script-to-speech word matches were found. Existing captions were left unchanged.');
      return;
    }

    bridge.pushUndo?.();
    result.alignedWords.forEach(function (word, index) {
      const reference = references[index];
      if (!reference) return;
      const original = reference.caption.words[reference.wordIndex] || {};
      reference.caption.words[reference.wordIndex] = Object.assign({}, original, {
        id: word.id,
        word: word.text,
        text: word.text,
        originalText: word.originalText,
        startMs: word.startMs,
        endMs: word.endMs,
        start: word.start,
        end: word.end,
        timing_source: word.timing_source,
        timingSource: word.timing_source,
        alignmentStatus: word.alignmentStatus,
        emphasis: word.emphasis,
        isKeyword: word.isKeyword
      });
    });

    captions.forEach(function (caption) {
      const words = Array.isArray(caption.words) ? caption.words : [];
      if (words.length) caption.text = words.map(function (word) { return String(word.text || word.word || '').trim(); }).filter(Boolean).join(' ');
      const timedWords = engine.normalizeWords(words);
      const allWordsMeasured = timedWords.length === words.length && timedWords.length > 0 &&
        timedWords.every(function (word) {
          return word.hasMeasuredTiming && word.startMs !== null && word.endMs !== null && word.endMs > word.startMs;
        });
      if (allWordsMeasured) {
        caption.start = Math.min.apply(null, timedWords.map(function (word) { return word.startMs; })) / 1000;
        caption.end = Math.max.apply(null, timedWords.map(function (word) { return word.endMs; })) / 1000;
        caption.startMs = Math.round(caption.start * 1000);
        caption.endMs = Math.round(caption.end * 1000);
      }
    });

    project.scriptAlignment = {
      matchedCount: result.matchedCount,
      scriptWordCount: result.scriptWordCount,
      unmatchedScriptWords: result.unmatchedScriptWords.map(function (word) { return word.text; }),
      unmatchedSpeechWords: result.unmatchedSpeechWords.map(function (word) { return word.text; })
    };
    project.scriptFormat = bridge.state?.lang || project.scriptFormat || 'en';
    bridge.saveStorage?.();
    bridge.renderAll?.();
    bridge.selectCaption?.(captions[0]?.id || null, true);
    renderAlignmentResult(result);
    bridge.showToast?.('Aligned ' + result.matchedCount + ' words. Unmatched script words were not assigned invented timestamps.');
  }

  const alignButton = document.getElementById('btnGenerateFromScript');
  if (alignButton) {
    alignButton.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      alignExistingScript(document.getElementById('refScriptInput')?.value || '');
    }, true);
  }

  if (document.fonts?.ready) {
    document.fonts.ready.then(function () {
      engine.clearInkCache?.();
      bridge.renderStageCaptions?.(false);
    }).catch(function () {});
  }
})();
