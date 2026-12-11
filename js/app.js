/**
 * Gana Caption Studio - Application Coordinator
 * Connects the real video upload pipeline, speech-to-text API transcription,
 * SRT subtitle import, project dashboard, and settings modal.
 */

document.addEventListener('DOMContentLoaded', async () => {
  // Initialize Toast Helper
  window.showToast = (message, type = 'success') => {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  };

  // Initialize Sub-Controllers
  window.editorController = new window.EditorController();
  window.timelineController = new window.TimelineController();
  window.videoExporter = new window.VideoExporter();
  window.dashboardController = new window.DashboardController();
  window.dashboardController.initEvents();

  window.openNewProjectModal = () => {
    resetUploadModal();
    uploadModal?.classList.add('active');
  };

  // ==========================================
  // REAL VIDEO UPLOAD & PROJECT CREATION
  // ==========================================
  const uploadModal = document.getElementById('uploadModal');
  const openUploadBtns = [
    document.getElementById('navCreateBtn'),
    document.getElementById('mediaReplaceVideoBtn')
  ];

  openUploadBtns.forEach(btn => {
    btn?.addEventListener('click', () => {
      resetUploadModal();
      uploadModal.classList.add('active');
    });
  });

  document.getElementById('closeUploadModalBtn')?.addEventListener('click', () => {
    uploadModal.classList.remove('active');
  });

  document.getElementById('cancelUploadModalBtn')?.addEventListener('click', () => {
    uploadModal.classList.remove('active');
  });

  // Direct Drag & Drop of Video files onto the Preview Frame
  const previewFrame = document.getElementById('previewFrame');
  previewFrame?.addEventListener('dragover', (e) => {
    e.preventDefault();
    previewFrame.style.outline = '2px dashed var(--accent-cyan)';
    previewFrame.style.outlineOffset = '-4px';
  });
  previewFrame?.addEventListener('dragleave', () => {
    previewFrame.style.outline = '';
    previewFrame.style.outlineOffset = '';
  });
  previewFrame?.addEventListener('drop', (e) => {
    e.preventDefault();
    previewFrame.style.outline = '';
    previewFrame.style.outlineOffset = '';
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('video/')) {
        const url = URL.createObjectURL(file);
        const project = window.appStore.currentProject;
        if (project) {
          window.appStore.replaceProjectMedia(file, url).then((updated) => {
            window.editorController.loadProject(updated || project);
            window.showToast(`Loaded video: ${file.name} 🎬`);
          }).catch((err) => {
            window.showToast(`Could not store video locally: ${err.message}`, 'error');
          });
        }
      } else {
        window.showToast('Please drop a valid MP4 or WebM video file', 'error');
      }
    }
  });

  // SubRip (.SRT) Export Functionality
  function exportSRTFile() {
    const project = window.appStore.currentProject;
    if (!project || !project.captions || project.captions.length === 0) {
      window.showToast('No captions to export', 'error');
      return;
    }

    const formatSRTTime = (seconds) => {
      const pad = (n, w = 2) => n.toString().padStart(w, '0');
      const hrs = Math.floor(seconds / 3600);
      const mins = Math.floor((seconds % 3600) / 60);
      const secs = Math.floor(seconds % 60);
      const ms = Math.floor((seconds % 1) * 1000);
      return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
    };

    let srtContent = '';
    project.captions.forEach((cap, idx) => {
      const text = window.transliterationEngine.getCaptionText(cap, project.scriptMode);
      srtContent += `${idx + 1}\n${formatSRTTime(cap.start)} --> ${formatSRTTime(cap.end)}\n${text}\n\n`;
    });

    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(project.title || 'captions').replace(/[^a-z0-9_-]/gi, '_')}.srt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.showToast('Exported .SRT subtitle file! 📥');
  }

  document.getElementById('toolbarExportSrtBtn')?.addEventListener('click', exportSRTFile);

  // Aspect ratio option buttons
  let selectedModalRatio = '9:16';
  document.querySelectorAll('.aspect-option').forEach(opt => {
    opt.addEventListener('click', () => {
      document.querySelectorAll('.aspect-option').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      selectedModalRatio = opt.dataset.ratio;
    });
  });

  // Video file picker & dropzone
  const dropzone = document.getElementById('videoDropzone');
  const videoFileInput = document.getElementById('videoFileInput');
  const fileInfoBar = document.getElementById('fileInfoBar');
  let pendingVideoFile = null;
  let pendingVideoDuration = 0;
  let pendingVideoSrc = null;

  function resetUploadModal() {
    pendingVideoFile = null;
    pendingVideoDuration = 0;
    if (pendingVideoSrc) {
      URL.revokeObjectURL(pendingVideoSrc);
      pendingVideoSrc = null;
    }
    if (fileInfoBar) {
      fileInfoBar.style.display = 'none';
      fileInfoBar.innerHTML = '';
    }
    if (videoFileInput) videoFileInput.value = '';
    const titleInput = document.getElementById('newProjectTitle');
    if (titleInput) titleInput.value = '';
  }

  dropzone?.addEventListener('click', () => videoFileInput.click());

  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });

  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  videoFileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelected(e.target.files[0]);
    }
  });

  function handleFileSelected(file) {
    const isVideoOrAudio = Boolean(
      file && (
        (file.type && (file.type.startsWith('video/') || file.type.startsWith('audio/'))) ||
        /\.(mp4|webm|mov|mp3|wav|m4a|ogg|aac)$/i.test(file.name || '')
      )
    );
    if (!isVideoOrAudio) {
      window.showToast('Please select a valid video or audio file (.mp4, .webm, .mov, .mp3, .wav, .m4a)', 'error');
      return;
    }

    pendingVideoFile = file;
    pendingVideoSrc = URL.createObjectURL(file);

    // Auto-fill title with filename
    const cleanName = file.name.replace(/\.[^/.]+$/, "");
    const titleInput = document.getElementById('newProjectTitle');
    if (titleInput && !titleInput.value) {
      titleInput.value = cleanName;
    }

    const isAudioOnly = (file.type && file.type.startsWith('audio/')) || /\.(mp3|wav|m4a|ogg|aac)$/i.test(file.name || '');
    const probeEl = document.createElement(isAudioOnly ? 'audio' : 'video');
    probeEl.preload = 'metadata';
    probeEl.src = pendingVideoSrc;
    probeEl.onloadedmetadata = () => {
      pendingVideoDuration = probeEl.duration || 0;
      fileInfoBar.style.display = 'flex';
      const dimsLabel = isAudioOnly ? 'Voice-Over Audio' : `${probeEl.videoWidth}x${probeEl.videoHeight}`;
      fileInfoBar.innerHTML = `<span><strong>${file.name}</strong> (${(file.size / (1024 * 1024)).toFixed(1)} MB)</span> <span>${dimsLabel} • ${pendingVideoDuration.toFixed(1)}s</span>`;
    };

    probeEl.onerror = () => {
      window.showToast('Unable to read media metadata. File might be corrupted or unsupported.', 'error');
    };
  }

  // Start Project Button
  document.getElementById('startProjectBtn')?.addEventListener('click', async () => {
    if (!pendingVideoFile) {
      window.showToast('Please select a video file first', 'error');
      return;
    }

    const titleInput = document.getElementById('newProjectTitle');
    const langSelect = document.getElementById('uploadLanguageSelect');
    const providerSelect = document.getElementById('uploadProviderSelect');
    const autoTranscribe = document.getElementById('autoTranscribeCheck')?.checked;

    const title = titleInput.value.trim() || pendingVideoFile.name.replace(/\.[^/.]+$/, "");
    const language = langSelect.value;
    const provider = providerSelect.value;

    const startBtn = document.getElementById('startProjectBtn');
    startBtn.disabled = true;
    startBtn.textContent = 'Processing Video...';

    let generatedCaptions = [];

    // Run real transcription if requested
    if (autoTranscribe) {
      try {
        window.showToast('Extracting audio track from video...', 'success');
        const audioBlob = await window.audioExtractor.extractAudio(pendingVideoFile, (pct, msg) => {
          window.showToast(msg, 'success');
        });

        window.showToast(`Requesting transcription from ${provider}...`, 'success');
        generatedCaptions = await window.transcriptionService.transcribeAudio({
          audioBlob,
          language,
          provider,
          onProgress: (pct, msg) => window.showToast(msg, 'success')
        });

        window.showToast(`Transcription complete! Found ${generatedCaptions.length} caption segments.`);
      } catch (transcribeErr) {
        console.warn('Transcription error:', transcribeErr);
        window.showToast(transcribeErr.message, 'error');

        // Ask user if they wish to proceed with manual captions
        const proceed = confirm(`Automatic Transcription Notice:\n\n${transcribeErr.message}\n\nWould you like to continue to the editor with manual captions or SRT import?`);
        if (!proceed) {
          startBtn.disabled = false;
          startBtn.textContent = 'Start Project 🚀';
          return;
        }
      }
    }

    // Persist real project with video blob into IndexedDB & localStorage
    const project = await window.appStore.createProject({
      title,
      aspectRatio: selectedModalRatio,
      videoFile: pendingVideoFile,
      videoSrc: pendingVideoSrc,
      duration: pendingVideoDuration,
      language
    });

    if (generatedCaptions.length > 0) {
      project.captions = generatedCaptions;
      window.appStore.updateCurrentProject({ captions: generatedCaptions }, false);
    }

    uploadModal.classList.remove('active');
    startBtn.disabled = false;
    startBtn.textContent = 'Start Project 🚀';

    // Open real project in Editor
    await window.editorController.loadProject(project);
    switchView('editor');
    window.showToast(`Loaded "${project.title}" in Studio! ✨`);
  });

  // ==========================================
  // DASHBOARD DELEGATION & PROJECT ACTIONS
  // ==========================================
  function renderDashboardProjects() {
    window.dashboardController?.render();
  }

  document.getElementById('backToProjectsBtn')?.addEventListener('click', () => {
    window.switchView('dashboard');
    window.dashboardController?.render();
    window.cloudUI?.renderExportHistory();
  });

  document.getElementById('brandLogoBtn')?.addEventListener('click', () => {
    window.switchView('landing');
  });

  // Project title editing
  const titleInput = document.getElementById('projectTitleInput');
  titleInput?.addEventListener('blur', () => {
    const newTitle = titleInput.value.trim() || 'Untitled Project';
    window.appStore.updateCurrentProject({ title: newTitle });
  });

  // Add Caption at Playhead
  document.getElementById('toolbarAddCaptionBtn')?.addEventListener('click', () => {
    window.editorController.addCaptionAtCurrentTime();
  });

  // Import Subtitles (.SRT / .VTT)
  const srtInput = document.getElementById('subtitlesFileInput');
  document.getElementById('toolbarImportSubtitlesBtn')?.addEventListener('click', () => {
    srtInput?.click();
  });

  srtInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (readEvent) => {
      const content = readEvent.target.result;
      const imported = window.transcriptionService.parseSubtitleFile(content);

      if (imported.length === 0) {
        window.showToast('Could not find valid subtitle timings in this file.', 'error');
        return;
      }

      const project = window.appStore.currentProject;
      if (project) {
        project.captions = imported;
        window.appStore.updateCurrentProject({ captions: imported });
        window.editorController.loadProject(project);
        window.showToast(`Imported ${imported.length} captions from ${file.name}! ✨`);
      }
    };
    reader.readAsText(file);
    srtInput.value = '';
  });

  // Aspect ratio switcher (Reels, Social, Square, Wide, Original, Custom W×H) + Safe Zone Fit
  const applyRatioSelection = () => {
    const ratio = document.getElementById('toolbarAspectRatioSelect')?.value || '9:16';
    if (ratio === 'custom') {
      const w = Number(document.getElementById('customRatioWidthInput')?.value || 1080);
      const h = Number(document.getElementById('customRatioHeightInput')?.value || 1350);
      window.editorController.setAspectRatio('custom', { width: w, height: h });
    } else {
      window.editorController.setAspectRatio(ratio);
    }
  };
  document.getElementById('toolbarAspectRatioSelect')?.addEventListener('change', applyRatioSelection);
  document.getElementById('applyCustomRatioBtn')?.addEventListener('click', applyRatioSelection);
  ['customRatioWidthInput', 'customRatioHeightInput'].forEach(id => {
    document.getElementById(id)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyRatioSelection();
    });
  });
  document.getElementById('fitCaptionsSafeBtn')?.addEventListener('click', () => {
    window.editorController.fitCaptionsToAspectSafeArea({ silent: false });
  });

  // Script Mode Switcher (Original / Telugu / English / Tenglish)
  let isTranslatingScripts = false;
  document.querySelectorAll('.script-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.script-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const mode = btn.dataset.script;
      window.appStore.updateCurrentProject({ scriptMode: mode });
      window.editorController.renderCaptionOverlay();
      window.editorController.renderSidebarList();
      if (window.timelineController) window.timelineController.render();
      window.showToast(`Switched to ${mode.toUpperCase()} mode ✨`);

      const curProj = window.appStore.currentProject;
      if (isTranslatingScripts || !curProj || !curProj.captions || curProj.captions.length === 0 || !window.transcriptionService) return;

      let targetLang = null;
      if (mode === 'english' && curProj.captions.some(c => !c.textEnglish && (c.text || c.textTenglish))) {
        targetLang = 'english';
      } else if (mode === 'telugu' && curProj.captions.some(c => !c.textTelugu && !/[\u0C00-\u0C7F]/.test(c.text || '') && (c.text || c.textTenglish))) {
        targetLang = 'telugu';
      } else if (mode === 'tenglish' && curProj.captions.some(c => !c.textTenglish && !/[\u0C00-\u0C7F]/.test(c.text || '') && c.text)) {
        targetLang = 'tenglish';
      }

      if (targetLang) {
        isTranslatingScripts = true;
        const label = targetLang === 'telugu' ? 'Telugu (తెలుగు)' : targetLang === 'tenglish' ? 'Tenglish' : 'English';
        window.showToast(`Translating captions to ${label} with AI... 🌐`);
        try {
          const translations = await window.transcriptionService.translateCaptions(curProj.captions, targetLang);
          const map = new Map(translations.map(t => [t.id, t]));
          const updated = curProj.captions.map((c, idx) => {
            const tr = map.get(c.id) || translations[idx];
            if (!tr) return c;
            return {
              ...c,
              textEnglish: tr.textEnglish || c.textEnglish || '',
              textTelugu: tr.textTelugu || c.textTelugu || '',
              textTenglish: tr.textTenglish || c.textTenglish || ''
            };
          });
          window.appStore.updateCurrentProject({ captions: updated });
          window.editorController.renderCaptionOverlay();
          window.editorController.renderSidebarList();
          if (window.timelineController) window.timelineController.render();
          window.showToast(`${label} translation complete! ✨`);
        } catch (tErr) {
          console.warn('Auto translation warning:', tErr);
          window.showToast(`Translation failed: ${tErr.message}`, 'error');
        } finally {
          isTranslatingScripts = false;
        }
      }
    });
  });

  // Undo / Redo
  document.getElementById('undoBtn')?.addEventListener('click', () => {
    if (window.appStore.undo()) {
      window.editorController.loadProject(window.appStore.currentProject);
      window.showToast('Undone ↩');
    }
  });

  document.getElementById('redoBtn')?.addEventListener('click', () => {
    if (window.appStore.redo()) {
      window.editorController.loadProject(window.appStore.currentProject);
      window.showToast('Redone ↪');
    }
  });

  // Sidebar Tabs
  document.querySelectorAll('.sidebar-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!btn.dataset.tab) return;
      document.querySelectorAll('.sidebar-tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(btn.dataset.tab)?.classList.add('active');
      if (btn.dataset.tab === 'tabTemplates') {
        const disc = document.getElementById('builtInTemplatesDisclosure');
        if (disc) disc.open = true;
        renderSidebarTemplates(activeTemplateCategory);
      }
      const leftAside = document.querySelector('.editor-sidebar-left');
      if (leftAside) leftAside.scrollLeft = 0;
    });
  });

  // Sidebar Header Add Line
  document.getElementById('sidebarAddCaptionHeaderBtn')?.addEventListener('click', () => {
    window.editorController?.addCaptionAtCurrentTime();
  });

  // Transcript Quick Tools: Re-chunk Pacing (2-3 Words or 1 Word)
  function applyQuickRechunk(wordsPerChunk) {
    const project = window.appStore.currentProject;
    if (!project || !project.captions || project.captions.length === 0) {
      window.showToast('No captions to format', 'error');
      return;
    }
    const rechunked = window.transliterationEngine.rechunkCaptions(project.captions, wordsPerChunk);
    window.appStore.updateCurrentProject({ captions: rechunked });
    window.editorController.selectCaption(rechunked[0]?.id || null);
    window.editorController.renderCaptionOverlay();
    window.editorController.renderSidebarList();
    if (window.timelineController) window.timelineController.render();
    window.showToast(`Formatted into ${rechunked.length} ${wordsPerChunk === 1 ? '1-word viral' : '2-3 word Reels'} captions ⚡`);
  }

  document.getElementById('quickRechunk3Btn')?.addEventListener('click', () => applyQuickRechunk(3));
  document.getElementById('quickRechunk1Btn')?.addEventListener('click', () => applyQuickRechunk(1));

  // Transcript Quick Tools: Auto Emojis
  document.getElementById('quickAutoEmojiBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    if (!project || !project.captions || project.captions.length === 0) {
      window.showToast('No captions to add emojis to', 'error');
      return;
    }

    const emojiMap = [
      { regex: /\b(video|videos|reel|reels|camera|film|movie)\b/gi, emoji: '🎬' },
      { regex: /\b(fire|viral|trending|hot|popular)\b/gi, emoji: '🔥' },
      { regex: /\b(rocket|fast|grow|growth|boost|launch)\b/gi, emoji: '🚀' },
      { regex: /\b(money|free|paid|cash|rich|wealth|earn|business|profit|dabbulu)\b/gi, emoji: '💰' },
      { regex: /\b(idea|tips|secret|think|mind|creative)\b/gi, emoji: '💡' },
      { regex: /\b(super|pro|power|king|best|win|winner|hero|suluvu|keka)\b/gi, emoji: '⚡' },
      { regex: /\b(love|heart|like|follow)\b/gi, emoji: '❤️' },
      { regex: /\b(shock|wow|crazy|omg|unbelievable)\b/gi, emoji: '🤯' },
      { regex: /\b(goal|target|hit|focus)\b/gi, emoji: '🎯' },
      { regex: /\b(100%|perfect|guarantee)\b/gi, emoji: '💯' }
    ];

    let count = 0;
    project.captions.forEach(cap => {
      let text = cap.textTenglish || cap.text || '';
      emojiMap.forEach(m => {
        if (m.regex.test(text) && !text.includes(m.emoji)) {
          text = text.replace(m.regex, `$& ${m.emoji}`);
          count++;
        }
      });
      cap.textTenglish = text;
      if (cap.words && cap.words.length > 0) {
        const splitWords = text.split(/\s+/);
        const totalDur = cap.end - cap.start;
        const dur = totalDur / splitWords.length;
        cap.words = splitWords.map((w, i) => ({
          text: w,
          textTenglish: w,
          start: Number((cap.start + i * dur).toFixed(2)),
          end: Number((cap.start + (i + 1) * dur).toFixed(2))
        }));
      }
    });

    window.appStore.updateCurrentProject({ captions: project.captions });
    window.editorController.renderCaptionOverlay();
    window.editorController.renderSidebarList();
    if (window.timelineController) window.timelineController.render();
    window.showToast(`Auto-inserted viral emojis into captions! ✨ (${count} matched)`);
  });

  // Transcript Quick Tools: Search & Replace Toggle
  const searchReplacePanel = document.getElementById('searchReplacePanel');
  document.getElementById('toggleSearchReplaceBtn')?.addEventListener('click', () => {
    if (!searchReplacePanel) return;
    const isVisible = searchReplacePanel.style.display !== 'none';
    searchReplacePanel.style.display = isVisible ? 'none' : 'block';
    if (!isVisible) document.getElementById('findTextInput')?.focus();
  });

  document.getElementById('executeReplaceBtn')?.addEventListener('click', () => {
    const findStr = document.getElementById('findTextInput')?.value.trim();
    const replaceStr = document.getElementById('replaceTextInput')?.value.trim();
    if (!findStr) {
      window.showToast('Please enter text to find', 'error');
      return;
    }

    const project = window.appStore.currentProject;
    if (!project || !project.captions) return;

    let count = 0;
    project.captions.forEach(cap => {
      ['text', 'textTenglish'].forEach(prop => {
        if (cap[prop] && cap[prop].includes(findStr)) {
          cap[prop] = cap[prop].replaceAll(findStr, replaceStr);
          count++;
        }
      });
      if (cap.words) {
        cap.words.forEach(w => {
          if (w.text && w.text.includes(findStr)) w.text = w.text.replaceAll(findStr, replaceStr);
          if (w.textTenglish && w.textTenglish.includes(findStr)) w.textTenglish = w.textTenglish.replaceAll(findStr, replaceStr);
        });
      }
    });

    window.appStore.updateCurrentProject({ captions: project.captions });
    window.editorController.renderCaptionOverlay();
    window.editorController.renderSidebarList();
    if (window.timelineController) window.timelineController.render();
    window.showToast(`Replaced ${count} occurrence(s) of "${findStr}"! ✨`);
  });

  // Independent Text Overlay Presets (`project.textLayers`)
  document.getElementById('quickAddHeadlineBtn')?.addEventListener('click', () => {
    window.editorController?.addTextLayer({
      trackId: 'T1',
      presetKind: 'headline',
      text: 'HEADLINE TEXT',
      fontSize: 46,
      fontWeight: '900',
      y: 26,
      color: '#ffffff',
      strokeWidth: 2,
      strokeColor: '#000000',
      shadowBlur: 10,
      animation: 'pop',
      duration: 2.5
    });
  });

  document.getElementById('quickAddSubtitleBtn')?.addEventListener('click', () => {
    window.editorController?.addTextLayer({
      trackId: 'T1',
      presetKind: 'subtitle',
      text: 'Subtitle context line',
      fontSize: 28,
      fontWeight: '700',
      y: 78,
      color: '#f1f5f9',
      strokeWidth: 0,
      hasBubble: true,
      bubbleColor: '#000000',
      bubbleOpacity: 0.78,
      duration: 2.8
    });
  });

  document.getElementById('quickAddBurstBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    const textTracks = (project?.captionTracks || []).filter(t => t.kind === 'text');
    const burstTrack = textTracks[1]?.id || textTracks[0]?.id || 'T2';
    window.editorController?.addTextLayer({
      trackId: burstTrack,
      presetKind: 'burst',
      text: 'BANG! 💥',
      fontSize: 42,
      fontWeight: '900',
      y: 50,
      color: '#ffe600',
      strokeWidth: 3,
      strokeColor: '#000000',
      animation: 'ovpsr',
      exitAnimation: 'blurfade',
      duration: 1.5
    });
  });

  // Captions tab hero auto-generate button
  document.getElementById('captionsTabAutoGenerateBtn')?.addEventListener('click', () => {
    document.querySelector('[data-tab="tabAutoCaptions"]')?.click();
  });

  // Media Tab Actions
  const mediaReplaceBtn = document.getElementById('mediaReplaceVideoBtn');
  const mediaReplaceInput = document.getElementById('mediaReplaceFileInput');
  mediaReplaceBtn?.addEventListener('click', () => mediaReplaceInput?.click());
  mediaReplaceInput?.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const project = window.appStore.currentProject;
    if (!project) return;

    const newUrl = URL.createObjectURL(file);
    try {
      const updated = await window.appStore.replaceProjectMedia(file, newUrl);
      window.editorController?.loadProject(updated || project);
    } catch (err) {
      window.showToast(`Failed to persist video locally: ${err.message}`, 'error');
      return;
    }

    const nameEl = document.getElementById('mediaFileName');
    const metaEl = document.getElementById('mediaFileMeta');
    if (nameEl) nameEl.textContent = file.name;
    if (metaEl) metaEl.textContent = `Size: ${(file.size / (1024 * 1024)).toFixed(1)} MB | Format: ${file.type || 'video'}`;
    window.showToast(`Replaced video source with ${file.name}`);
  });

  document.getElementById('mediaImportSrtBtn')?.addEventListener('click', () => {
    document.getElementById('subtitlesFileInput')?.click();
  });

  // Inspector Tabs
  document.querySelectorAll('.inspector-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.inspector-tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.inspector-tab-group').forEach(g => g.style.display = 'none');

      btn.classList.add('active');
      const targetGroup = document.getElementById(btn.dataset.inspectorTab);
      if (targetGroup) targetGroup.style.display = 'block';
    });
  });

  // ==========================================
  // PREMIUM CREATOR TEMPLATES & CUSTOM IMPORT
  // ==========================================
  const sidebarTemplateGrid = document.getElementById('sidebarTemplateGrid');
  let activeTemplateCategory = 'All';

  function applyKineticDualLayerToProject(project, options = {}) {
    if (!project || !window.KineticDualLayer) return false;
    const zones = window.editorController?.personFgCanvas
      ? window.KineticDualLayer.analyzeMaskProtectedZones(window.editorController.personFgCanvas)
      : [];
    const existingWords = Array.isArray(project.alignedWords) && project.alignedWords.length > 0
      ? project.alignedWords
      : (project.captions || []).flatMap((c) => {
          if (Array.isArray(c.words) && c.words.length > 0) return c.words;
          const toks = String(c.text || '').trim().split(/\s+/).filter(Boolean);
          const dur = Math.max(0.2, (c.end || 2.5) - (c.start || 0));
          const step = dur / Math.max(1, toks.length);
          return toks.map((tok, i) => ({
            text: tok,
            start: Number(((c.start || 0) + i * step).toFixed(3)),
            end: Number(((c.start || 0) + (i + 1) * step).toFixed(3)),
            timing_source: 'caption_segment'
          }));
        });

    const built = window.KineticDualLayer.buildKineticDualLayerTimeline(existingWords, { protectedZones: zones, ...options });
    const nonKineticTextLayers = (project.textLayers || []).filter(t => !t.kineticRole && t.templateId !== 'KINETIC_DUAL_LAYER_REFERENCE_V1');

    // Label logical tracks for the 3-layer hierarchy
    if (Array.isArray(project.captionTracks)) {
      project.captionTracks.forEach(tr => {
        if (tr.id === 'C1') tr.name = 'C1 Supporting Speech';
        if (tr.id === 'T1') tr.name = 'T1 Kinetic Emphasis';
        if (tr.id === 'T2') tr.name = 'T2 Special Callouts';
      });
    }

    project.activeStylePresetId = 'KINETIC_DUAL_LAYER_REFERENCE_V1';
    project.personMaskEnabled = true;
    project.alignedWords = existingWords;
    project.captions = built.captions;
    project.textLayers = [...nonKineticTextLayers, ...built.emphasisOverlays].sort((a, b) => a.start - b.start);
    if (window.editorController && typeof window.editorController.setPersonMask === 'function') {
      window.editorController.setPersonMask(true, true);
    }
    return built;
  }
  window.applyKineticDualLayerToProject = applyKineticDualLayerToProject;

  function applyTemplateStyleToProject(tpl, mode = 'auto') {
    const project = window.appStore.currentProject;
    if (!project || !tpl) return;

    if (tpl.id === 'KINETIC_DUAL_LAYER_REFERENCE_V1' && mode !== 'selected') {
      project.activeStylePresetId = 'KINETIC_DUAL_LAYER_REFERENCE_V1';
      project.personMaskEnabled = true;
      window.editorController?.setPersonMask?.(true, true);
      if (!project.captions || project.captions.length === 0) {
        window.appStore.updateCurrentProject({
          activeStylePresetId: 'KINETIC_DUAL_LAYER_REFERENCE_V1',
          personMaskEnabled: true
        });
        renderSidebarTemplates(activeTemplateCategory);
        window.showToast('Armed "Kinetic Dual-Layer — Reference Match" for this project ✨');
        return;
      }
      const built = applyKineticDualLayerToProject(project);
      window.appStore.updateCurrentProject({
        activeStylePresetId: project.activeStylePresetId,
        personMaskEnabled: true,
        alignedWords: project.alignedWords,
        captions: project.captions,
        textLayers: project.textLayers,
        captionTracks: project.captionTracks
      });
      window.editorController.renderedLayerSignature = null;
      window.editorController.renderCaptionOverlay();
      window.editorController.syncInspectorValues();
      window.editorController.renderSidebarList();
      window.editorController.renderTextLayersList();
      window.timelineController?.render?.();
      renderSidebarTemplates(activeTemplateCategory);
      window.showToast(`Applied Kinetic Dual-Layer (${built.captions.length} supporting + ${built.emphasisOverlays.length} emphasis/callouts) ✨`);
      return;
    }

    const applyToItemPreservingText = (targetItem) => {
      const preservedText = targetItem.text;
      const preservedTelugu = targetItem.textTelugu;
      const preservedEnglish = targetItem.textEnglish;
      const preservedTenglish = targetItem.textTenglish;
      const preservedWords = targetItem.words;
      const preservedStart = targetItem.start;
      const preservedEnd = targetItem.end;
      const preservedTrack = targetItem.trackId;

      // Clear optional behind-text FX before applying new template so previous effects never bleed over
      targetItem.has3D = false;
      targetItem.threeDDepth = 0;
      targetItem.threeDColor = null;
      targetItem.chromaticSplit = false;
      targetItem.chromaticLeftColor = null;
      targetItem.chromaticRightColor = null;
      targetItem.chromaticOffset = 0;
      targetItem.glassBlur = 0;
      targetItem.glassBorder = null;
      targetItem.hasGlow = false;
      targetItem.glowColor = null;
      targetItem.glowBlur = 0;
      targetItem.hasBubble = false;
      targetItem.textGradient = null;

      Object.assign(targetItem, tpl.style);
      targetItem.templateId = tpl.id;
      targetItem.text = preservedText;
      if (preservedTelugu !== undefined) targetItem.textTelugu = preservedTelugu;
      if (preservedEnglish !== undefined) targetItem.textEnglish = preservedEnglish;
      if (preservedTenglish !== undefined) targetItem.textTenglish = preservedTenglish;
      if (preservedWords !== undefined) targetItem.words = preservedWords;
      targetItem.start = preservedStart;
      targetItem.end = preservedEnd;
      targetItem.trackId = preservedTrack;
    };

    const sel = window.editorController?.getSelectedItem?.();
    if ((mode === 'selected' || mode === 'auto') && sel) {
      applyToItemPreservingText(sel.item);
      window.appStore.updateCurrentProject({ [sel.listKey]: project[sel.listKey] });
      window.editorController.renderedLayerSignature = null;
      window.editorController.renderCaptionOverlay();
      window.editorController.syncInspectorValues();
      renderSidebarTemplates(activeTemplateCategory);
      window.showToast(`Applied "${tpl.name}" to selected item! ✨`);
      return;
    }

    if (!project.captions || project.captions.length === 0) {
      window.showToast('Add or select a caption first to apply template styles', 'info');
      return;
    }

    project.captions.forEach(c => applyToItemPreservingText(c));
    window.appStore.updateCurrentProject({ captions: project.captions });
    window.editorController.renderedLayerSignature = null;
    window.editorController.renderCaptionOverlay();
    window.editorController.syncInspectorValues();
    window.editorController.renderSidebarList();
    renderSidebarTemplates(activeTemplateCategory);
    window.showToast(`Applied "${tpl.name}" to all captions! ✨`);
  }

  function renderCleanDefaultCard() {
    const slot = document.getElementById('sidebarCleanDefaultSlot');
    const cleanTpl = window.templateManager?.getCleanDefaultTemplate?.();
    if (!slot || !cleanTpl) return;

    slot.innerHTML = `
      <div class="studio-template-card" style="border-color: rgba(56, 189, 248, 0.35); background: rgba(56, 189, 248, 0.06);">
        <div class="studio-template-header">
          <span class="studio-template-name">✨ ${cleanTpl.name}</span>
          <span class="studio-template-badge" style="background: rgba(56,189,248,0.2); color: #7dd3fc;">Default</span>
        </div>
        <div class="studio-template-preview-canvas" style="min-height: 54px;">
          <span style="font-family: 'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif; font-size: 16px; font-weight: 800; color: #ffffff; -webkit-text-stroke: 1.5px #000; text-shadow: 0 2px 8px rgba(0,0,0,0.85);">
            Crisp Caption <span style="color:#ffe600;">తెలుగు</span>
          </span>
        </div>
        <div class="studio-template-desc">${cleanTpl.desc}</div>
        <button class="studio-template-apply-btn" type="button" id="applyCleanDefaultBtn">⚡ Apply Clean Default</button>
      </div>
    `;
    slot.querySelector('#applyCleanDefaultBtn')?.addEventListener('click', () => {
      applyTemplateStyleToProject(cleanTpl, 'all');
    });
  }

  function renderSidebarTemplates(categoryFilter = activeTemplateCategory) {
    renderCleanDefaultCard();
    if (!sidebarTemplateGrid) return;
    activeTemplateCategory = categoryFilter;

    const templates = window.templateManager.getTemplatesByCategory(categoryFilter);
    const totalCount = templates.length;
    const badge = document.getElementById('templateCountBadge');
    if (badge) badge.textContent = `${totalCount} styles`;

    const selItem = window.editorController?.getSelectedItem?.()?.item || null;
    const activeTplId = selItem?.templateId || null;

    sidebarTemplateGrid.innerHTML = '';

    if (templates.length === 0) {
      sidebarTemplateGrid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 24px 12px; color: var(--text-muted); font-size: 0.8rem;">
          <p style="margin-bottom: 8px;">No templates found in this category.</p>
          <button class="btn btn-secondary btn-sm" id="emptyImportTplBtn" style="font-size: 0.75rem;">📥 Import Templates</button>
        </div>
      `;
      document.getElementById('emptyImportTplBtn')?.addEventListener('click', () => {
        document.getElementById('importTemplatesModal')?.classList.add('active');
      });
      return;
    }

    templates.forEach(tpl => {
      const card = document.createElement('div');
      const isActiveTpl = activeTplId && tpl.id === activeTplId;
      const isPortraitDepth = !!tpl.isKineticDualLayer;
      card.className = `studio-template-card ${isActiveTpl ? 'selected' : ''} ${isPortraitDepth ? 'is-portrait-card' : ''}`;

      const s = tpl.style || {};
      const isCustom = tpl.category === 'Custom';
      const font = s.fontFamily || "'Plus Jakarta Sans', sans-serif";
      const weight = s.fontWeight || '800';
      const color = s.color || '#ffffff';
      const highlight = s.highlightColor || '#ffe600';
      const transform = s.textTransform || 'none';
      const strokeW = s.strokeWidth || 0;
      const strokeC = s.strokeColor || '#000000';
      const strokeStyle = strokeW > 0 ? `-webkit-text-stroke: ${Math.min(strokeW, 2.5)}px ${strokeC};` : '';
      const shadowBlur = s.shadowBlur || 0;
      const shadowC = s.shadowColor || 'rgba(0,0,0,0.8)';
      const shadowStyle = shadowBlur > 0 ? `text-shadow: 0 2px ${Math.min(shadowBlur, 14)}px ${shadowC};` : '';
      const bubbleBg = s.hasBubble ? (s.bubbleColor || 'rgba(11, 15, 25, 0.88)') : 'transparent';
      const bubbleRad = s.hasBubble ? (s.bubbleRadius || 8) : 0;
      const bubblePad = s.hasBubble ? '4px 10px' : '0';
      const hasGrad = !!s.textGradient;
      const gradStyle = hasGrad ? `background: ${s.textGradient}; -webkit-background-clip: text; -webkit-text-fill-color: transparent;` : '';
      const shineClass = s.shineEffect === 'jitter' ? 'caption-jitter-shine' : (s.shineEffect === 'static' ? 'caption-static-shine' : '');

      let previewHtml = '';
      if (tpl.previewHtml) {
        previewHtml = tpl.previewHtml;
      } else if (tpl.id === 'gana_editorial_italic') {
        previewHtml = `
          <div style="display:flex; flex-direction:column; align-items:center; line-height:1.1;">
            <span style="font-family:'Inter',sans-serif; font-size:11px; font-weight:500; color:#f3ede2; letter-spacing:0.04em;">you are not</span>
            <span style="font-family:'Instrument Serif',serif; font-style:italic; font-size:26px; font-weight:400; color:#ffffff; line-height:0.95; letter-spacing:-0.02em; text-shadow:0 4px 18px rgba(0,0,0,0.5);">late</span>
          </div>
        `;
      } else if (tpl.id === 'gana_cinematic_kinetic') {
        previewHtml = `
          <div style="display:flex; flex-direction:column; align-items:center; line-height:1.02;">
            <span style="font-family:'Poppins',sans-serif; font-size:11px; font-weight:800; color:#f3ede2; text-transform:lowercase;">you are not</span>
            <span style="font-family:'Poppins',sans-serif; font-size:22px; font-weight:900; color:#ffffff; text-transform:lowercase; letter-spacing:-0.05em; text-shadow:0 2px 14px rgba(0,0,0,0.5);">late</span>
          </div>
        `;
      } else if (tpl.id === 'gana_mask_rise') {
        previewHtml = `
          <div style="display:flex; flex-direction:column; align-items:flex-start; gap:4px; padding:0 8px;">
            <span style="font-family:'JetBrains Mono',monospace; font-size:9px; font-weight:500; color:rgba(255,255,255,0.85); background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.22); border-radius:9999px; padding:2px 6px; display:inline-flex; align-items:center; gap:4px;">
              <span style="width:5px; height:5px; border-radius:50%; background:#6366f1; box-shadow:0 0 6px #6366f1;"></span>
              01 · HIGHLIGHT
            </span>
            <span style="font-family:'Inter',sans-serif; font-size:14px; font-weight:800; color:#ffffff; letter-spacing:-0.05em;">
              STOPPING <span style="background:linear-gradient(90deg,#6366f1,#22d3ee); -webkit-background-clip:text; -webkit-text-fill-color:transparent; border-bottom:2px solid #6366f1;">YOU</span>
            </span>
          </div>
        `;
      } else if (tpl.id === 'gana_command_bar') {
        previewHtml = `
          <div style="background:rgba(16,18,26,0.85); border:1px solid rgba(255,255,255,0.15); border-radius:10px; padding:6px 10px; box-shadow:0 4px 14px rgba(0,0,0,0.4); width:85%; margin:0 auto;">
            <div style="display:flex; justify-content:space-between; font-family:'JetBrains Mono',monospace; font-size:8px; color:rgba(255,255,255,0.5); margin-bottom:4px;">
              <span>⌘ K</span><span>captions</span>
            </div>
            <div style="font-family:'Inter',sans-serif; font-size:12px; font-weight:600; color:#fff; display:flex; align-items:center; gap:4px;">
              <span>the</span>
              <span style="background:rgba(99,102,241,0.25); border:1px solid rgba(99,102,241,0.6); padding:1px 5px; border-radius:4px; color:#fff; font-size:11px;">secret</span>
              <span style="width:2px; height:12px; background:#6366f1; display:inline-block; animation:cmdCaretBlink 1s infinite;"></span>
            </div>
          </div>
        `;
      } else if (tpl.id === 'gana_metric_counter') {
        previewHtml = `
          <div style="display:flex; flex-direction:column; align-items:center; gap:3px;">
            <span style="font-family:'JetBrains Mono',monospace; font-size:8px; font-weight:500; color:rgba(255,255,255,0.65); letter-spacing:0.08em;">GROWTH METRIC</span>
            <div style="display:flex; align-items:baseline; gap:2px;">
              <span style="font-family:'Inter',sans-serif; font-size:22px; font-weight:800; color:#fff; line-height:1;">+120%</span>
            </div>
            <svg width="60" height="12" viewBox="0 0 100 30" style="overflow:visible;">
              <path d="M0 26 C12 24 18 20 28 21 S44 12 56 13 S76 6 100 3" fill="none" stroke="#10b981" stroke-width="4" stroke-linecap="round"/>
              <circle cx="100" cy="3" r="4" fill="#a3e635"/>
            </svg>
          </div>
        `;
      } else if (tpl.id === 'gana_hormozi_bold') {
        previewHtml = `
          <div style="background: rgba(0,0,0,0.85); border-radius: 8px; padding: 4px 10px; display: inline-block;">
            <span style="font-family:'Poppins',sans-serif; font-size:15px; font-weight:900; color:#ffffff; text-transform:uppercase; letter-spacing:0.02em;">
              MAKE IT <span style="background:#ffe600; color:#000000; padding:1px 6px; border-radius:4px; box-shadow:0 0 10px rgba(255,230,0,0.5);">VIRAL</span>
            </span>
          </div>
        `;
      } else {
        previewHtml = `
          <div style="background: ${bubbleBg}; border-radius: ${bubbleRad}px; padding: ${bubblePad}; display: inline-block;">
            <span class="${shineClass}" style="font-family: ${font}; font-size: 15px; font-weight: ${weight}; color: ${color}; text-transform: ${transform}; ${strokeStyle} ${shadowStyle} ${gradStyle}">
              Ee video <span style="${hasGrad ? '' : `color: ${highlight}; text-shadow: 0 0 10px ${highlight};`}">VIRAL</span>
            </span>
          </div>
        `;
      }

      card.innerHTML = `
        ${isActiveTpl ? '<span class="studio-template-selected-check" title="Currently Selected Style">✓</span>' : ''}
        <div class="studio-template-header">
          <span class="studio-template-name">${tpl.name}</span>
          <div style="display: flex; align-items: center; gap: 3px;">
            <span class="studio-template-badge ${isCustom ? 'custom-badge' : ''}">${tpl.browserCategory || tpl.category}</span>
            ${isCustom ? `
              <button class="btn btn-ghost btn-icon btn-sm edit-custom-tpl-btn" data-tpl-id="${tpl.id}" title="Edit Custom Template" style="padding: 1px 4px; font-size: 0.7rem;">✎</button>
              <button class="btn btn-ghost btn-icon btn-sm dup-custom-tpl-btn" data-tpl-id="${tpl.id}" title="Duplicate Custom Template" style="padding: 1px 4px; font-size: 0.7rem;">⧉</button>
              <button class="btn btn-ghost btn-icon btn-sm rename-custom-tpl-btn" data-tpl-id="${tpl.id}" title="Rename Custom Template" style="padding: 1px 4px; font-size: 0.65rem;">Aa</button>
              <button class="btn btn-ghost btn-icon btn-sm delete-custom-tpl-btn" data-tpl-id="${tpl.id}" title="Delete Custom Template" style="padding: 1px 4px; font-size: 0.7rem; color: #ef4444;">✕</button>
            ` : ''}
          </div>
        </div>

        <div class="studio-template-preview-canvas ${isPortraitDepth ? 'is-portrait-depth' : ''}">
          ${previewHtml}
        </div>

        <div class="studio-template-desc">${tpl.desc || 'High-retention creator caption aesthetic'}</div>

        <div class="studio-template-tags">
          <span class="caption-tag-pill" style="border-color: rgba(95,227,238,0.3); color: var(--accent-cyan);">🎬 ${s.animation || 'none'}</span>
          <span class="caption-tag-pill">✏️ ${strokeW ? strokeW + 'px' : 'no stroke'}</span>
          <span class="caption-tag-pill">🌫️ ${shadowBlur ? shadowBlur + 'px' : 'no shadow'}</span>
        </div>

        <button class="studio-template-apply-btn" type="button">
          <span>⚡ Apply to Video</span>
        </button>
      `;

      // Apply template on card click
      card.addEventListener('click', (e) => {
        if (e.target.closest('.delete-custom-tpl-btn, .edit-custom-tpl-btn, .dup-custom-tpl-btn, .rename-custom-tpl-btn')) return;
        applyTemplateStyleToProject(tpl, 'auto');
      });

      // Custom template CRUD actions (Edit / Duplicate / Rename / Delete)
      if (isCustom) {
        card.querySelector('.edit-custom-tpl-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          openCustomTemplateEditor(tpl);
        });

        card.querySelector('.dup-custom-tpl-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const copy = window.templateManager.duplicateCustomTemplate(tpl.id);
          if (copy) {
            renderSidebarTemplates(activeTemplateCategory);
            window.showToast(`Duplicated "${tpl.name}" as "${copy.name}" ⧉`);
          }
        });

        card.querySelector('.rename-custom-tpl-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const nextName = prompt('Rename custom template:', tpl.name);
          if (nextName && nextName.trim()) {
            window.templateManager.renameCustomTemplate(tpl.id, nextName.trim());
            renderSidebarTemplates(activeTemplateCategory);
            window.showToast(`Renamed template to "${nextName.trim()}"`);
          }
        });

        card.querySelector('.delete-custom-tpl-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          window.templateManager.deleteCustomTemplate(tpl.id);
          renderSidebarTemplates(activeTemplateCategory);
          window.showToast('Template deleted');
        });
      }

      sidebarTemplateGrid.appendChild(card);
    });
  }

  // Template Case Cycle Button (`abc` -> `ABC` -> `lowercase`) — applies independently to selected item when present
  const caseToggleBtn = document.getElementById('templatesCaseToggleBtn');
  caseToggleBtn?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    if (!project) return;
    const order = ['none', 'uppercase', 'lowercase'];
    const labels = { none: 'Abc', uppercase: 'ABC', lowercase: 'abc' };
    const sel = window.editorController?.getSelectedItem?.();
    const targetItem = sel?.item || project.captions?.[0];
    if (!targetItem) {
      window.showToast('Add a caption or text overlay first', 'info');
      return;
    }
    const sample = targetItem.textTransform || 'none';
    const nextCase = order[(order.indexOf(sample) + 1) % order.length];
    caseToggleBtn.textContent = labels[nextCase];
    if (sel) {
      sel.item.textTransform = nextCase;
      window.appStore.updateCurrentProject({ [sel.listKey]: project[sel.listKey] });
    } else {
      (project.captions || []).forEach(c => { c.textTransform = nextCase; });
      window.appStore.updateCurrentProject({ captions: project.captions || [] });
    }
    window.editorController?.renderCaptionOverlay();
    window.editorController?.syncInspectorValues();
    window.showToast(`${sel ? 'Selected' : 'Caption'} case: ${labels[nextCase]}`);
  });

  // Template Filter Pills Listener
  document.querySelectorAll('.template-pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.template-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderSidebarTemplates(btn.dataset.filter);
    });
  });

  // Save Selected Caption as Reusable Template
  document.getElementById('saveActiveAsTemplateBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    const selectedId = window.editorController?.selectedCaptionId;
    if (!project || !selectedId) {
      window.showToast('Please select a caption in the preview or transcript first!', 'error');
      return;
    }

    const cap = project.captions.find(c => c.id === selectedId);
    if (!cap) return;

    const name = prompt('Enter a name for your custom template:', `Custom Style #${window.templateManager.customTemplates.length + 1}`);
    if (!name || !name.trim()) return;

    const newTpl = {
      name: name.trim(),
      category: 'Custom',
      desc: `Custom creator style with ${cap.fontFamily ? cap.fontFamily.split(',')[0].replace(/'/g, '') : 'custom'} font & ${cap.animation || 'motion'}`,
      style: {
        fontFamily: cap.fontFamily || "'Plus Jakarta Sans', sans-serif",
        fontSize: cap.fontSize || 32,
        fontWeight: cap.fontWeight || '800',
        color: cap.color || '#ffffff',
        highlightColor: cap.highlightColor || '#ffe600',
        strokeWidth: cap.strokeWidth || 0,
        strokeColor: cap.strokeColor || '#000000',
        shadowBlur: cap.shadowBlur || 0,
        shadowColor: cap.shadowColor || 'rgba(0,0,0,0.8)',
        shadowX: cap.shadowX || 0,
        shadowY: cap.shadowY !== undefined ? cap.shadowY : 2,
        hasBubble: Boolean(cap.hasBubble),
        bubbleColor: cap.bubbleColor || 'rgba(11, 15, 25, 0.88)',
        bubbleRadius: cap.bubbleRadius || 12,
        bubblePadX: cap.bubblePadX || 16,
        bubblePadY: cap.bubblePadY || 8,
        animation: cap.animation || 'pop',
        exitAnimation: cap.exitAnimation || 'blurfade',
        textTransform: cap.textTransform || 'none',
        letterSpacing: cap.letterSpacing || '0em',
        lineHeight: cap.lineHeight || 1.2
      }
    };

    window.templateManager.addCustomTemplate(newTpl);

    // Switch to Custom tab
    document.querySelectorAll('.template-pill-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.filter === 'Custom');
    });
    renderSidebarTemplates('Custom');
    window.showToast(`Saved "${newTpl.name}" to Custom Templates! ⭐`);
  });

  // Modal 4: Import / Paste Templates
  const importTplModal = document.getElementById('importTemplatesModal');
  document.getElementById('openImportTemplatesModalBtn')?.addEventListener('click', () => {
    importTplModal?.classList.add('active');
  });

  document.getElementById('closeImportTemplatesModalBtn')?.addEventListener('click', () => {
    importTplModal?.classList.remove('active');
  });

  document.getElementById('closeImportTemplatesBtn')?.addEventListener('click', () => {
    importTplModal?.classList.remove('active');
  });

  document.getElementById('submitImportTemplatesBtn')?.addEventListener('click', () => {
    const raw = document.getElementById('importTemplatesInput')?.value.trim();
    if (!raw) {
      window.showToast('Please paste your template JSON array or object', 'error');
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      if (list.length === 0) {
        window.showToast('No valid template items found in pasted data', 'error');
        return;
      }

      window.templateManager.addCustomTemplates(list);
      importTplModal?.classList.remove('active');
      document.getElementById('importTemplatesInput').value = '';

      // Activate Custom filter
      document.querySelectorAll('.template-pill-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === 'Custom');
      });
      renderSidebarTemplates('Custom');
      window.showToast(`Successfully imported ${list.length} custom template(s)! ✨`);
    } catch (err) {
      window.showToast(`Invalid JSON format: ${err.message}`, 'error');
    }
  });

  // Initial render of templates
  renderSidebarTemplates('All');

  // ==========================================
  // MODAL 5: EXPANDED VISUAL CUSTOM TEMPLATE BUILDER
  // ==========================================
  const customTplModal = document.getElementById('customTemplateModal');

  const getCustomTplConfig = () => {
    const editingId = document.getElementById('customTplEditingIdInput')?.value.trim() || null;
    const name = document.getElementById('customTplNameInput')?.value.trim() || `Creator Style #${window.templateManager.customTemplates.length + 1}`;
    const fontFamily = document.getElementById('customTplFontSelect')?.value || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif";
    const fontSize = Math.max(16, Math.min(84, parseInt(document.getElementById('customTplSizeInput')?.value || '32', 10)));
    const fontWeight = document.getElementById('customTplWeightSelect')?.value || '800';
    const fontStyle = document.getElementById('customTplItalicCheck')?.checked ? 'italic' : 'normal';
    const textTransform = document.getElementById('customTplCaseSelect')?.value || 'none';
    const textAlign = document.getElementById('customTplAlignSelect')?.value || 'center';
    const lsRaw = parseFloat(document.getElementById('customTplLetterSpacingInput')?.value || '0');
    const letterSpacing = Number.isFinite(lsRaw) ? `${lsRaw}em` : '0em';
    const lineHeight = Math.max(0.8, Math.min(2.5, parseFloat(document.getElementById('customTplLineHeightInput')?.value || '1.2')));

    const color = document.getElementById('customTplColorInput')?.value || '#ffffff';
    const highlightColor = document.getElementById('customTplHighlightInput')?.value || '#ffe600';
    const secondaryColor = document.getElementById('customTplSecondaryColorInput')?.value || '#cbd5e1';
    const highlightStyle = document.getElementById('customTplHighlightStyleSelect')?.value || 'color';

    const hasOutline = document.getElementById('customTplOutlineCheck')?.checked !== false;
    const strokeColor = document.getElementById('customTplStrokeColorInput')?.value || '#000000';
    const strokeWidth = hasOutline ? Math.max(0, Math.min(10, parseFloat(document.getElementById('customTplStrokeInput')?.value || '3'))) : 0;

    const hasBubble = Boolean(document.getElementById('customTplBubbleCheck')?.checked);
    const bubbleColor = document.getElementById('customTplBubbleColorInput')?.value || '#0b0f19';
    const bubbleOpacity = Math.max(0.1, Math.min(1, parseInt(document.getElementById('customTplBubbleOpacityInput')?.value || '85', 10) / 100));
    const bubbleRadius = Math.max(0, Math.min(30, parseInt(document.getElementById('customTplBubbleRadiusInput')?.value || '10', 10)));
    const bubblePadX = Math.max(4, Math.min(40, parseInt(document.getElementById('customTplBubblePadXInput')?.value || '16', 10)));
    const bubblePadY = Math.max(2, Math.min(24, parseInt(document.getElementById('customTplBubblePadYInput')?.value || '8', 10)));

    const hasShadow = document.getElementById('customTplShadowCheck')?.checked !== false;
    const shadowColor = document.getElementById('customTplShadowColorInput')?.value || '#000000';
    const shadowBlur = hasShadow ? Math.max(0, Math.min(40, parseInt(document.getElementById('customTplShadowBlurInput')?.value || '10', 10))) : 0;
    const shadowX = parseInt(document.getElementById('customTplShadowXInput')?.value || '0', 10) || 0;
    const shadowY = parseInt(document.getElementById('customTplShadowYInput')?.value || '2', 10) || 0;

    const animation = document.getElementById('customTplAnimSelect')?.value || 'none';
    const exitAnimation = document.getElementById('customTplExitSelect')?.value || 'none';
    const animSpeed = Math.max(0.4, Math.min(2.0, parseFloat(document.getElementById('customTplAnimSpeedInput')?.value || '1.0')));
    const x = Math.max(5, Math.min(95, parseInt(document.getElementById('customTplPosXInput')?.value || '50', 10)));
    const y = Math.max(5, Math.min(95, parseInt(document.getElementById('customTplPosYInput')?.value || '80', 10)));
    const maxWidthPct = Math.max(30, Math.min(98, parseInt(document.getElementById('customTplMaxWidthInput')?.value || '86', 10)));

    return {
      editingId,
      name,
      category: 'Custom',
      desc: `${fontFamily.split(',')[0].replace(/'/g, '')} • ${animation} • ${highlightStyle}`,
      style: {
        templateId: editingId || null,
        fontFamily,
        fontSize,
        fontWeight,
        fontStyle,
        textTransform,
        textAlign,
        letterSpacing,
        lineHeight,
        color,
        highlightColor,
        secondaryColor,
        highlightStyle,
        hasOutline,
        strokeWidth,
        strokeColor,
        hasShadow,
        shadowBlur,
        shadowColor,
        shadowX,
        shadowY,
        hasBubble,
        bubbleColor: hasBubble ? bubbleColor : 'transparent',
        bubbleOpacity,
        bubbleRadius,
        bubblePadX,
        bubblePadY,
        animation,
        exitAnimation,
        animSpeed,
        x,
        y,
        maxWidthPct
      }
    };
  };

  function openCustomTemplateEditor(tpl = null) {
    const titleEl = document.getElementById('customTplModalTitle');
    const editIdEl = document.getElementById('customTplEditingIdInput');
    const s = tpl?.style || window.templateManager?.getCleanDefaultTemplate()?.style || {};

    if (editIdEl) editIdEl.value = tpl?.id || '';
    if (titleEl) titleEl.textContent = tpl ? `✏️ Edit Template: ${tpl.name}` : '✨ Create My Caption Template';

    const setInput = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined) el.value = val;
    };
    const setCheck = (id, checked) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(checked);
    };

    setInput('customTplNameInput', tpl ? tpl.name : `Custom Style #${window.templateManager.customTemplates.length + 1}`);
    setInput('customTplFontSelect', s.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif");
    setInput('customTplSizeInput', s.fontSize || 32);
    setInput('customTplWeightSelect', s.fontWeight || '800');
    setCheck('customTplItalicCheck', s.fontStyle === 'italic');
    setInput('customTplCaseSelect', s.textTransform || 'none');
    setInput('customTplAlignSelect', s.textAlign || 'center');
    setInput('customTplLetterSpacingInput', s.letterSpacing ? parseFloat(s.letterSpacing) : 0);
    setInput('customTplLineHeightInput', s.lineHeight || 1.2);
    setInput('customTplColorInput', s.color || '#ffffff');
    setInput('customTplHighlightInput', s.highlightColor || '#ffe600');
    setInput('customTplSecondaryColorInput', s.secondaryColor || '#cbd5e1');
    setInput('customTplHighlightStyleSelect', s.highlightStyle || 'color');
    setCheck('customTplOutlineCheck', s.hasOutline !== false && (s.strokeWidth ?? 3) > 0);
    setInput('customTplStrokeColorInput', s.strokeColor || '#000000');
    setInput('customTplStrokeInput', s.strokeWidth ?? 3);
    setCheck('customTplBubbleCheck', Boolean(s.hasBubble));
    setInput('customTplBubbleColorInput', (s.bubbleColor && s.bubbleColor.startsWith('#')) ? s.bubbleColor : '#0b0f19');
    setInput('customTplBubbleOpacityInput', Math.round((s.bubbleOpacity ?? 0.85) * 100));
    setInput('customTplBubbleRadiusInput', s.bubbleRadius ?? 10);
    setInput('customTplBubblePadXInput', s.bubblePadX ?? 16);
    setInput('customTplBubblePadYInput', s.bubblePadY ?? 8);
    setCheck('customTplShadowCheck', s.hasShadow !== false && (s.shadowBlur ?? 10) > 0);
    setInput('customTplShadowColorInput', (s.shadowColor && s.shadowColor.startsWith('#')) ? s.shadowColor : '#000000');
    setInput('customTplShadowBlurInput', s.shadowBlur ?? 10);
    setInput('customTplShadowXInput', s.shadowX ?? 0);
    setInput('customTplShadowYInput', s.shadowY ?? 2);
    setInput('customTplAnimSelect', s.animation || 'none');
    setInput('customTplExitSelect', s.exitAnimation || 'none');
    setInput('customTplAnimSpeedInput', s.animSpeed ?? 1.0);
    setInput('customTplPosXInput', s.x ?? 50);
    setInput('customTplPosYInput', s.y ?? 80);
    setInput('customTplMaxWidthInput', s.maxWidthPct ?? 86);

    refreshCustomTemplatePreview();
    customTplModal?.classList.add('active');
  }

  function refreshCustomTemplatePreview() {
    const preview = document.getElementById('customTplLivePreview');
    const kw = document.getElementById('customTplLivePreviewKw');
    if (!preview || !kw) return;
    const cfg = getCustomTplConfig().style;

    preview.style.fontFamily = cfg.fontFamily;
    preview.style.fontSize = `${Math.min(34, cfg.fontSize)}px`;
    preview.style.fontWeight = cfg.fontWeight;
    preview.style.fontStyle = cfg.fontStyle;
    preview.style.textAlign = cfg.textAlign;
    preview.style.letterSpacing = cfg.letterSpacing;
    preview.style.lineHeight = cfg.lineHeight;
    preview.style.color = cfg.color;
    preview.style.textTransform = cfg.textTransform;
    preview.style.maxWidth = `${cfg.maxWidthPct}%`;
    preview.style.webkitTextStroke = cfg.hasOutline && cfg.strokeWidth > 0 ? `${cfg.strokeWidth}px ${cfg.strokeColor}` : '0';
    preview.style.textShadow = cfg.hasShadow && cfg.shadowBlur > 0 ? `${cfg.shadowX}px ${cfg.shadowY}px ${cfg.shadowBlur}px ${cfg.shadowColor}` : 'none';

    if (cfg.hasBubble) {
      let bg = cfg.bubbleColor;
      if (bg.startsWith('#') && bg.length === 7) {
        const r = parseInt(bg.slice(1, 3), 16);
        const g = parseInt(bg.slice(3, 5), 16);
        const b = parseInt(bg.slice(5, 7), 16);
        bg = `rgba(${r},${g},${b},${cfg.bubbleOpacity})`;
      }
      preview.style.background = bg;
      preview.style.padding = `${cfg.bubblePadY}px ${cfg.bubblePadX}px`;
      preview.style.borderRadius = `${cfg.bubbleRadius}px`;
    } else {
      preview.style.background = 'transparent';
      preview.style.padding = '0';
      preview.style.borderRadius = '0';
    }

    if (cfg.highlightStyle === 'box') {
      kw.style.background = cfg.highlightColor;
      kw.style.color = '#05070d';
      kw.style.padding = '2px 8px';
      kw.style.borderRadius = '6px';
      kw.style.webkitTextStroke = '0';
      kw.style.textShadow = 'none';
    } else if (cfg.highlightStyle === 'glow') {
      kw.style.background = 'transparent';
      kw.style.color = cfg.highlightColor;
      kw.style.padding = '0';
      kw.style.textShadow = `0 0 16px ${cfg.highlightColor}`;
    } else {
      kw.style.background = 'transparent';
      kw.style.color = cfg.highlightColor;
      kw.style.padding = '0';
      kw.style.textShadow = 'none';
    }
  }

  document.getElementById('openCustomTemplateBuilderBtn')?.addEventListener('click', () => {
    openCustomTemplateEditor(null);
  });

  const handleGenerateTextTemplate = () => {
    const inp = document.getElementById('textToTemplatePromptInput');
    const prompt = (inp?.value || '').trim();
    if (!prompt) {
      window.showToast('Describe a caption style (e.g. "bold white gold highlight glow no stroke") ✨', 'info');
      inp?.focus();
      return;
    }
    if (!window.templateManager?.createCustomTemplateFromTextPrompt) return;
    const saved = window.templateManager.createCustomTemplateFromTextPrompt(prompt);
    const disclosure = document.getElementById('builtInTemplatesDisclosure');
    if (disclosure) disclosure.open = true;
    const sel = window.editorController?.getSelectedItem?.();
    applyTemplateStyleToProject(saved, sel?.itemType === 'caption' ? 'selected' : 'all');
    if (saved.style?.behindPerson) {
      window.editorController?.setPersonMask?.(true, true);
    }
    renderSidebarTemplates(activeTemplateCategory);
    window.editorController?.openRightPropertiesPanel?.(true);
    window.showToast(`Created & previewing "${saved.name}" — edit any property on the right! ✨`, 'success');
  };
  document.getElementById('generateTextTemplateBtn')?.addEventListener('click', handleGenerateTextTemplate);
  document.getElementById('textToTemplatePromptInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleGenerateTextTemplate();
    }
  });

  [
    'closeCustomTemplateModalBtn',
    'cancelCustomTemplateBtn'
  ].forEach(id => {
    document.getElementById(id)?.addEventListener('click', () => customTplModal?.classList.remove('active'));
  });

  [
    'customTplNameInput',
    'customTplFontSelect',
    'customTplSizeInput',
    'customTplWeightSelect',
    'customTplItalicCheck',
    'customTplCaseSelect',
    'customTplAlignSelect',
    'customTplLetterSpacingInput',
    'customTplLineHeightInput',
    'customTplColorInput',
    'customTplHighlightInput',
    'customTplSecondaryColorInput',
    'customTplHighlightStyleSelect',
    'customTplOutlineCheck',
    'customTplStrokeColorInput',
    'customTplStrokeInput',
    'customTplBubbleCheck',
    'customTplBubbleColorInput',
    'customTplBubbleOpacityInput',
    'customTplBubbleRadiusInput',
    'customTplBubblePadXInput',
    'customTplBubblePadYInput',
    'customTplShadowCheck',
    'customTplShadowColorInput',
    'customTplShadowBlurInput',
    'customTplShadowXInput',
    'customTplShadowYInput',
    'customTplAnimSelect',
    'customTplExitSelect',
    'customTplAnimSpeedInput',
    'customTplPosXInput',
    'customTplPosYInput',
    'customTplMaxWidthInput'
  ].forEach(id => {
    document.getElementById(id)?.addEventListener('input', refreshCustomTemplatePreview);
    document.getElementById(id)?.addEventListener('change', refreshCustomTemplatePreview);
  });

  function saveBuilderTemplate(applyMode = 'none') {
    const cfg = getCustomTplConfig();
    const editingId = cfg.editingId;
    delete cfg.editingId;

    const saved = editingId
      ? window.templateManager.updateCustomTemplate(editingId, cfg) || window.templateManager.addCustomTemplate(cfg)
      : window.templateManager.addCustomTemplate(cfg);

    customTplModal?.classList.remove('active');

    const disclosure = document.getElementById('builtInTemplatesDisclosure');
    if (disclosure) disclosure.open = true;

    document.querySelectorAll('.template-pill-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.filter === 'Custom');
    });
    renderSidebarTemplates('Custom');

    if (applyMode === 'selected') {
      applyTemplateStyleToProject(saved, 'selected');
    } else if (applyMode === 'all') {
      applyTemplateStyleToProject(saved, 'all');
    } else {
      window.showToast(`Saved "${saved.name}" to Custom Templates! ⭐`);
    }
  }

  document.getElementById('saveCustomTemplateOnlyBtn')?.addEventListener('click', () => saveBuilderTemplate('none'));
  document.getElementById('saveAndApplySelectedTemplateBtn')?.addEventListener('click', () => saveBuilderTemplate('selected'));
  document.getElementById('saveAndApplyCustomTemplateBtn')?.addEventListener('click', () => saveBuilderTemplate('all'));

  // ==========================================
  // REAL SETTINGS MODAL & API CONFIGURATION
  // ==========================================
  const settingsModal = document.getElementById('settingsModal');
  const elevenBadge = document.getElementById('elevenLabsStatusBadge');
  const sarvamBadge = document.getElementById('sarvamStatusBadge');

  // Update Video Source display in Auto Captions Tab
  function updateAutoCaptionSourceUI() {
    const project = window.appStore?.currentProject;
    const nameEl = document.getElementById('autoCaptionVideoName');
    const metaEl = document.getElementById('autoCaptionVideoMeta');
    const badge = document.getElementById('autoCaptionSourceBadge');
    if (!project) return;

    if (project.videoFile) {
      if (nameEl) nameEl.textContent = project.videoFileName || project.videoFile.name;
      if (metaEl) metaEl.textContent = `${(project.duration || 0).toFixed(1)}s • Video Audio Track`;
      if (badge) {
        badge.textContent = 'Video Audio Ready';
        badge.style.color = '#22c55e';
      }
    } else {
      if (nameEl) nameEl.textContent = project.title || 'Studio Audio Track';
      if (metaEl) metaEl.textContent = `${(project.duration || 12).toFixed(1)}s • Audio Ready`;
      if (badge) {
        badge.textContent = 'Ready';
        badge.style.color = '#22c55e';
      }
    }
  }

  // Auto Emoji Helper
  const VIRAL_EMOJI_RULES = [
    { regex: /\b(video|videos|reel|reels|camera|film|movie)\b/gi, emoji: '🎬' },
    { regex: /\b(fire|viral|trending|hot|popular)\b/gi, emoji: '🔥' },
    { regex: /\b(rocket|fast|grow|growth|boost|launch)\b/gi, emoji: '🚀' },
    { regex: /\b(money|free|paid|cash|rich|wealth|earn|business|profit|dabbulu)\b/gi, emoji: '💰' },
    { regex: /\b(idea|tips|secret|think|mind|creative)\b/gi, emoji: '💡' },
    { regex: /\b(super|pro|power|king|best|win|winner|hero|suluvu|keka)\b/gi, emoji: '⚡' },
    { regex: /\b(love|heart|like|follow)\b/gi, emoji: '❤️' },
    { regex: /\b(shock|wow|crazy|omg|unbelievable)\b/gi, emoji: '🤯' },
    { regex: /\b(goal|target|hit|focus)\b/gi, emoji: '🎯' },
    { regex: /\b(100%|perfect|guarantee)\b/gi, emoji: '💯' }
  ];

  function applyAutoEmojisToCaptions(captions) {
    if (!captions || !Array.isArray(captions)) return;
    captions.forEach(cap => {
      let text = cap.text || '';
      let matchedEmoji = null;
      VIRAL_EMOJI_RULES.forEach(m => {
        if (m.regex.test(text) && !text.includes(m.emoji)) {
          text = text.replace(m.regex, `$& ${m.emoji}`);
          matchedEmoji = m.emoji;
        }
      });
      cap.text = text;
      if (cap.textTenglish) {
        VIRAL_EMOJI_RULES.forEach(m => {
          if (m.regex.test(cap.textTenglish) && !cap.textTenglish.includes(m.emoji)) {
            cap.textTenglish = cap.textTenglish.replace(m.regex, `$& ${m.emoji}`);
          }
        });
      }
      // Preserve AI word timestamps! Append emoji to the matching word or last word without erasing timestamps
      if (matchedEmoji && cap.words && cap.words.length > 0) {
        const lastWord = cap.words[cap.words.length - 1];
        if (lastWord && !lastWord.text.includes(matchedEmoji)) {
          lastWord.text += ` ${matchedEmoji}`;
          if (lastWord.textTenglish) lastWord.textTenglish += ` ${matchedEmoji}`;
        }
      }
    });
  }

  // Top Header: ✨ Auto Captions Button
  document.getElementById('toolbarAutoCaptionsBtn')?.addEventListener('click', () => {
    document.querySelectorAll('.sidebar-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));
    const autoTabBtn = document.querySelector('[data-tab="tabAutoCaptions"]');
    const autoTabContent = document.getElementById('tabAutoCaptions');
    if (autoTabBtn) autoTabBtn.classList.add('active');
    if (autoTabContent) autoTabContent.classList.add('active');
    if (window.innerWidth <= 960) window.uiStateManager?.openMobilePanel('.editor-sidebar-left');
    updateAutoCaptionSourceUI();
    window.showToast('AI Auto Captions Generator Opened ✨');
  });

  // Top Header: 🎨 Templates Button
  document.getElementById('toolbarTemplatesBtn')?.addEventListener('click', () => {
    document.querySelectorAll('.sidebar-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));
    const tplTabBtn = document.querySelector('[data-tab="tabTemplates"]');
    const tplTabContent = document.getElementById('tabTemplates');
    if (tplTabBtn) tplTabBtn.classList.add('active');
    if (tplTabContent) tplTabContent.classList.add('active');
    if (window.innerWidth <= 960) window.uiStateManager?.openMobilePanel('.editor-sidebar-left');
    renderSidebarTemplates();
    window.showToast('Creator Templates Opened ✨');
  });

  // Quick Template Strip Chips (Above Timeline)
  document.querySelectorAll('.quick-tpl-chip[data-tpl-id]').forEach(chip => {
    chip.addEventListener('click', () => {
      const tplId = chip.dataset.tplId;
      const tpl = tplId === 'clean_default'
        ? (window.templateManager.getCleanDefaultTemplate?.() || window.templateManager.getTemplateById(tplId))
        : window.templateManager.getTemplateById(tplId);
      if (!tpl) return;

      document.querySelectorAll('.quick-tpl-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      applyTemplateStyleToProject(tpl, 'auto');
    });
  });

  document.getElementById('quickMoreTemplatesBtn')?.addEventListener('click', () => {
    document.querySelector('[data-tab="tabTemplates"]')?.click();
  });

  document.getElementById('testBurnIn5sBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    if (!project || !project.videoSrc) {
      window.showToast('Please upload or load a video first before testing burn-in!', 'error');
      return;
    }
    const exportModal = document.getElementById('exportModal');
    if (exportModal) exportModal.classList.add('active');
    window.videoExporter?.startTestBurnIn5s?.();
  });

  document.getElementById('quickBarBrowseAllBtn')?.addEventListener('click', () => {
    document.querySelector('[data-tab="tabTemplates"]')?.click();
  });

  // Auto Captions Tab: Template Card Selection
  document.querySelectorAll('.auto-tpl-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.auto-tpl-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
    });
  });

  // Auto Captions Tab: Pacing Selection
  document.querySelectorAll('.auto-pacing-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.auto-pacing-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Auto Captions Tab: Change Video button
  document.getElementById('autoCaptionChangeVideoBtn')?.addEventListener('click', () => {
    document.getElementById('mediaReplaceFileInput')?.click();
  });

  // Auto Captions Tab: Configure API Keys link
  document.getElementById('autoCaptionConfigureKeysLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    checkApiConfig();
    settingsModal.classList.add('active');
  });

  document.getElementById('headerAiStatusBtn')?.addEventListener('click', () => {
    checkApiConfig();
    settingsModal.classList.add('active');
  });

  // Test Connection Buttons in Settings
  document.getElementById('testGeminiConnectionBtn')?.addEventListener('click', async () => {
    const badge = document.getElementById('geminiStatusBadge');
    if (badge) badge.textContent = 'Testing...';
    try {
      const res = await fetch('/api/test-connection?provider=gemini');
      const data = await res.json();
      if (data.success) {
        if (badge) {
          badge.textContent = 'Active ✅';
          badge.className = 'badge badge-cyan';
        }
        window.showToast(data.message || 'Connected to Gemini 2.0 Flash! ✅', 'success');
      } else {
        if (badge) {
          badge.textContent = 'Failed ❌';
          badge.className = 'badge';
        }
        window.showToast(data.error || 'Connection failed.', 'error');
      }
    } catch (err) {
      window.showToast('Test request failed: ' + err.message, 'error');
    }
  });

  document.getElementById('testSarvamConnectionBtn')?.addEventListener('click', async () => {
    const badge = document.getElementById('sarvamStatusBadge');
    if (badge) badge.textContent = 'Testing...';
    try {
      const res = await fetch('/api/test-connection?provider=sarvam');
      const data = await res.json();
      if (data.success) {
        if (badge) {
          badge.textContent = 'Active ✅';
          badge.className = 'badge badge-cyan';
        }
        window.showToast(data.message || 'Connected to Sarvam AI! ✅', 'success');
      } else {
        if (badge) {
          badge.textContent = 'Failed ❌';
          badge.className = 'badge';
        }
        window.showToast(data.error || 'Connection failed.', 'error');
      }
    } catch (err) {
      window.showToast('Test request failed: ' + err.message, 'error');
    }
  });

  document.getElementById('testDeepgramConnectionBtn')?.addEventListener('click', async () => {
    const badge = document.getElementById('deepgramStatusBadge');
    if (badge) badge.textContent = 'Testing...';
    try {
      const res = await fetch('/api/test-connection?provider=deepgram');
      const data = await res.json();
      if (data.success) {
        if (badge) {
          badge.textContent = 'Active ✅';
          badge.className = 'badge badge-cyan';
        }
        window.showToast(data.message || 'Connected to Deepgram API! ✅', 'success');
      } else {
        if (badge) {
          badge.textContent = 'Failed ❌';
          badge.className = 'badge';
        }
        window.showToast(data.error || 'Deepgram connection failed.', 'error');
      }
    } catch (err) {
      window.showToast('Test request failed: ' + err.message, 'error');
    }
  });

  // ==========================================
  // GENERATE AUTO CAPTIONS WORKFLOW
  // ==========================================
  document.getElementById('generateAutoCaptionsBtn')?.addEventListener('click', async () => {
    const project = window.appStore.currentProject;
    if (!project) return;

    const lang = document.getElementById('autoCaptionLangSelect')?.value || 'telugu';
    const provider = document.getElementById('autoCaptionProviderSelect')?.value || 'gemini';
    const activeTplCard = document.querySelector('.auto-tpl-card.active');
    const tplId = activeTplCard ? activeTplCard.dataset.tplId : (project.activeStylePresetId || 'clean_default');
    const selectedTpl = window.templateManager.getTemplateById(tplId);
    const pacingMode = document.querySelector('.auto-pacing-btn.active')?.dataset.pacing || 'single';
    const autoEmoji = document.getElementById('autoCaptionEmojiCheck')?.checked;
    const hormoziHighlight = document.getElementById('autoCaptionHormoziCheck')?.checked;
    const rawScriptOrSrt = (document.getElementById('autoCaptionScriptInput')?.value || '').trim();

    const progressBox = document.getElementById('autoCaptionProgressBox');
    const progressTitle = document.getElementById('autoCaptionProgressTitle');
    const progressBar = document.getElementById('autoCaptionProgressBar');
    const progressStatus = document.getElementById('autoCaptionProgressStatus');
    const genBtn = document.getElementById('generateAutoCaptionsBtn');

    // If no video file is attached yet, prompt user
    const mediaSource = project.videoFile || project.videoBlob;
    if (!mediaSource && (!project.videoSrc || !project.videoSrc.startsWith('blob:'))) {
      window.showToast('Please upload a video file first to transcribe real audio!', 'warning');
      const pick = confirm('No video file loaded yet. Would you like to select a video file now to transcribe?');
      if (pick) {
        document.getElementById('videoFileInput')?.click();
      }
      return;
    }

    genBtn.disabled = true;
    if (progressBox) progressBox.style.display = 'block';

    const setProgress = (pct, title, msg) => {
      if (progressBar) progressBar.style.width = pct + '%';
      if (progressTitle) progressTitle.textContent = title;
      if (progressStatus) progressStatus.textContent = msg;
    };

    try {
      setProgress(20, '🎧 Step 1: Extracting Audio...', 'Preparing media audio track...');
      
      let audioBlob;
      if (mediaSource) {
        audioBlob = await window.audioExtractor.extractAudio(mediaSource, (p, m) => {
          setProgress(20 + Math.round(p * 0.2), '🎧 Step 1: Extracting Audio...', m);
        });
      } else if (project.videoSrc && project.videoSrc.startsWith('blob:')) {
        try {
          const blobResp = await fetch(project.videoSrc);
          const blobData = await blobResp.blob();
          audioBlob = await window.audioExtractor.extractAudio(blobData, (p, m) => {
            setProgress(20 + Math.round(p * 0.2), '🎧 Step 1: Extracting Audio...', m);
          });
        } catch (blobErr) {
          console.warn('Fetch videoSrc blob failed:', blobErr);
        }
      }

      if (!audioBlob) {
        throw new Error('No video file loaded. Please click "Upload Video" to select your video file first.');
      }

      const providerNames = {
        gemini: 'Google Gemini',
        deepgram: 'Deepgram Nova-3',
        sarvam: 'Sarvam AI',
        groq: 'Groq Whisper',
        elevenlabs: 'ElevenLabs Scribe'
      };
      const providerLabel = providerNames[provider] || provider;

      const cacheKey = window.KineticDualLayer
        ? window.KineticDualLayer.fingerprintMediaSource({
            name: project.videoFileName || project.title,
            size: project.videoFileSize || audioBlob.size,
            provider,
            language: lang
          })
        : null;

      let captions = (cacheKey && project.transcriptionCache?.[cacheKey])
        ? JSON.parse(JSON.stringify(project.transcriptionCache[cacheKey]))
        : null;

      if (!captions) {
        setProgress(50, `🤖 Step 2: Transcribing with ${providerLabel}...`, `Transcribing speech and generating word-level timings...`);
        captions = await window.transcriptionService.transcribeAudio({
          audioBlob,
          language: lang,
          provider,
          onProgress: (pct, msg) => setProgress(50 + Math.round(pct * 0.3), `🤖 Step 2: Transcribing...`, msg)
        });
        if (cacheKey) {
          project.transcriptionCache = { ...(project.transcriptionCache || {}), [cacheKey]: JSON.parse(JSON.stringify(captions)) };
        }
      } else {
        setProgress(75, '⚡ Using Cached Alignment...', 'Reusing cached word timestamps without redundant API calls...');
      }

      const rawAsrWords = captions.flatMap(c => (Array.isArray(c.words) && c.words.length > 0 ? c.words : [{
        text: c.text || '',
        start: c.start,
        end: c.end,
        confidence: 0.9,
        timing_source: c.timing_source || 'asr_segment'
      }]));

      setProgress(85, '🎨 Step 3: Building Kinetic Layers & Alignment...', 'Applying word timing, semantic emphasis & design preset...');

      // Support optional Script or SRT forced alignment when provided (modes C & D)
      let alignedWords = rawAsrWords;
      if (rawScriptOrSrt && window.KineticDualLayer) {
        const looksLikeSrt = /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(rawScriptOrSrt);
        if (looksLikeSrt) {
          const parsedCues = window.transcriptionService.parseSRT(rawScriptOrSrt);
          alignedWords = window.KineticDualLayer.verifySrtAgainstAudio(parsedCues, rawAsrWords);
        } else {
          alignedWords = window.KineticDualLayer.alignScriptToWordTimeline(rawScriptOrSrt, rawAsrWords, project.duration);
        }
      }

      if (tplId === 'KINETIC_DUAL_LAYER_REFERENCE_V1' && window.KineticDualLayer) {
        project.alignedWords = alignedWords;
        applyKineticDualLayerToProject(project);
        window.appStore.updateCurrentProject({
          captions: project.captions,
          textLayers: project.textLayers,
          captionTracks: project.captionTracks,
          alignedWords: project.alignedWords,
          transcriptionCache: project.transcriptionCache,
          activeStylePresetId: 'KINETIC_DUAL_LAYER_REFERENCE_V1'
        });
        window.editorController.loadProject(project);

        setProgress(100, '✨ Kinetic Dual-Layer Ready!', `Built ${project.captions.length} supporting + ${project.textLayers.length} kinetic emphasis/callout items!`);
        setTimeout(() => {
          if (progressBox) progressBox.style.display = 'none';
          genBtn.disabled = false;
          document.querySelector('[data-tab="tabCaptions"]')?.click();
          window.showToast(`✨ Kinetic Dual-Layer generated (${project.captions.length} supporting + ${project.textLayers.length} emphasis/callouts)!`);
        }, 700);
        return;
      }

      if (pacingMode === 'single' && window.transliterationEngine) {
        captions = window.transliterationEngine.rechunkCaptions(captions, 1);
      } else if (pacingMode === 'pair' && window.transliterationEngine) {
        captions = window.transliterationEngine.rechunkCaptions(captions, 3);
      }

      // Apply selected template style
      const tplStyle = selectedTpl ? selectedTpl.style : {};
      captions.forEach(c => {
        Object.assign(c, tplStyle);
        if (hormoziHighlight) c.highlightStyle = 'box';
        c.pacing = pacingMode;
      });

      // Apply Viral Auto Emojis if checked
      if (autoEmoji) {
        applyAutoEmojisToCaptions(captions);
      }

      // Update project captions
      project.captions = captions;
      project.alignedWords = alignedWords;
      window.appStore.updateCurrentProject({ captions, alignedWords, transcriptionCache: project.transcriptionCache });
      window.editorController.loadProject(project);

      setProgress(100, '✨ Complete!', `Generated ${captions.length} synchronized captions!`);
      setTimeout(() => {
        if (progressBox) progressBox.style.display = 'none';
        genBtn.disabled = false;
        // Switch to Captions Transcript tab to show the synchronized list
        document.querySelector('[data-tab="tabCaptions"]')?.click();
        window.showToast(`✨ Generated ${captions.length} synchronized captions with ${providerLabel}!`);
      }, 700);

    } catch (err) {
      console.error('Auto Caption Error:', err);
      if (progressBox) progressBox.style.display = 'none';
      genBtn.disabled = false;
      window.showToast(err.message || 'Auto transcription failed.', 'error');
      if (err.message && err.message.includes('API')) {
        checkApiConfig();
        settingsModal.classList.add('active');
      }
    }
  });

  async function checkApiConfig() {
    const cfg = await window.transcriptionService.checkConfig();
    const geminiBadge = document.getElementById('geminiStatusBadge');
    const deepgramBadge = document.getElementById('deepgramStatusBadge');
    const sarvamBadge = document.getElementById('sarvamStatusBadge');
    const groqBadge = document.getElementById('groqStatusBadge');
    const elevenBadge = document.getElementById('elevenLabsStatusBadge');
    const headerStatus = document.getElementById('headerAiStatusBtn');
    const autoCapStatus = document.getElementById('autoCaptionProviderStatus');

    if (geminiBadge) {
      geminiBadge.textContent = cfg.geminiConfigured ? 'Configured ✓' : 'Free Key Needed';
      geminiBadge.className = cfg.geminiConfigured ? 'badge badge-cyan' : 'badge';
    }
    if (deepgramBadge) {
      deepgramBadge.textContent = cfg.deepgramConfigured ? 'Configured ✓' : 'Key Needed';
      deepgramBadge.className = cfg.deepgramConfigured ? 'badge badge-cyan' : 'badge';
    }
    if (sarvamBadge) {
      sarvamBadge.textContent = cfg.sarvamConfigured ? 'Configured ✓' : 'Key Needed';
      sarvamBadge.className = cfg.sarvamConfigured ? 'badge badge-cyan' : 'badge';
    }
    if (groqBadge) {
      groqBadge.textContent = cfg.groqConfigured ? 'Configured ✓' : 'Free Key Needed';
      groqBadge.className = cfg.groqConfigured ? 'badge badge-cyan' : 'badge';
    }
    if (elevenBadge) {
      elevenBadge.textContent = cfg.elevenlabsConfigured ? 'Configured ✓' : 'Key Needed';
      elevenBadge.className = cfg.elevenlabsConfigured ? 'badge badge-cyan' : 'badge';
    }

    // Top Header AI Status Pill (Honest Backend Reachability & Key Status)
    if (headerStatus) {
      if (!cfg.backendReachable) {
        headerStatus.textContent = '🟡 Backend Offline';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill unconfigured';
      } else if (cfg.geminiConfigured && cfg.deepgramConfigured) {
        headerStatus.textContent = '🟢 AI: Gemini & Deepgram Ready';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill';
      } else if (cfg.geminiConfigured && cfg.sarvamConfigured) {
        headerStatus.textContent = '🟢 AI: Gemini & Sarvam Ready';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill';
      } else if (cfg.deepgramConfigured) {
        headerStatus.textContent = '🟢 AI: Deepgram Ready';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill';
      } else if (cfg.geminiConfigured) {
        headerStatus.textContent = '🟢 AI: Gemini Configured';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill';
      } else if (cfg.sarvamConfigured || cfg.groqConfigured || cfg.elevenlabsConfigured) {
        headerStatus.textContent = '🟢 AI: Provider Configured';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill';
      } else {
        headerStatus.textContent = '🟡 AI: Key Needed';
        headerStatus.className = 'btn btn-ghost btn-sm api-status-pill unconfigured';
      }
    }

    // Auto Captions Sidebar provider status
    if (autoCapStatus) {
      const configuredList = [
        cfg.geminiConfigured ? 'Gemini' : null,
        cfg.deepgramConfigured ? 'Deepgram' : null,
        cfg.sarvamConfigured ? 'Sarvam' : null,
        cfg.groqConfigured ? 'Groq' : null,
        cfg.elevenlabsConfigured ? 'ElevenLabs' : null
      ].filter(Boolean);
      if (!cfg.backendReachable) {
        autoCapStatus.innerHTML = '<span style="color: #eab308;">●</span> <span style="color: #eab308;">Backend Offline — Waiting for server / Cloud API</span>';
      } else if (configuredList.length > 0) {
        autoCapStatus.innerHTML = `<span style="color: #22c55e;">●</span> <span style="color: #22c55e;">Backend Reachable • ${configuredList.join(', ')} Ready</span>`;
      } else {
        autoCapStatus.innerHTML = '<span style="color: #eab308;">⚠️</span> <span style="color: #eab308;">Backend Reachable • Configure Provider Key</span>';
      }
    }
  }

  document.getElementById('navSettingsBtn')?.addEventListener('click', () => {
    checkApiConfig();
    settingsModal.classList.add('active');
  });

  document.getElementById('closeSettingsModalBtn')?.addEventListener('click', () => {
    settingsModal.classList.remove('active');
  });

  document.getElementById('closeSettingsBtn')?.addEventListener('click', () => {
    settingsModal.classList.remove('active');
  });

  document.getElementById('saveSettingsBtn')?.addEventListener('click', async () => {
    const geminiKey = document.getElementById('settingsGeminiKey')?.value.trim();
    const deepgramKey = document.getElementById('settingsDeepgramKey')?.value.trim();
    const sarvamKey = document.getElementById('settingsSarvamKey')?.value.trim();
    const groqKey = document.getElementById('settingsGroqKey')?.value.trim();
    const elevenKey = document.getElementById('settingsElevenLabsKey')?.value.trim();

    try {
      const res = await fetch('/api/save-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geminiApiKey: geminiKey || undefined,
          deepgramApiKey: deepgramKey || undefined,
          sarvamApiKey: sarvamKey || undefined,
          groqApiKey: groqKey || undefined,
          elevenlabsApiKey: elevenKey || undefined
        })
      });

      if (res.ok) {
        window.showToast('API credentials saved securely to .env.local! ✨');
        settingsModal.classList.remove('active');
        checkApiConfig();
      } else {
        const errData = await res.json().catch(() => ({}));
        window.showToast(errData.error || 'Failed to save settings to server.', 'error');
      }
    } catch (e) {
      window.showToast(`Error saving configuration: ${e.message}`, 'error');
    }
  });

  // Check initial config
  checkApiConfig();

  // ==========================================
  // DEFAULT DEMO SHOWCASE PROJECT INITIALIZATION
  // Boots directly into an active, interactive desktop studio
  // ==========================================
  async function initializeDefaultProject() {
    let activeProject = window.appStore.currentProject;

    if (!activeProject) {
      const allProjects = window.appStore.getAllProjects();
      const lastId = window.appStore.getLastActiveProjectId?.();
      const targetProj = (lastId ? allProjects.find(p => p.id === lastId) : null) || allProjects[0] || null;
      if (targetProj) {
        activeProject = targetProj;
        await window.appStore.setCurrentProject(activeProject);
      } else {
        // Build rich showcase project with synchronized Telugu & Tenglish word timestamps
        const defaultDemoProject = {
          id: 'proj_demo_creator',
          title: 'Gana Creator Masterclass Reel',
          aspectRatio: '9:16',
          videoSrc: null,
          videoFileName: 'studio_demo_canvas.mp4',
          duration: 12.0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          scriptMode: 'original',
          captions: [
            {
              id: 'cap_demo_1',
              start: 0.0,
              end: 2.8,
              text: 'ఈ వీడియో చూసిన తర్వాత',
              textTenglish: 'Ee video choosina tarvaatha',
              textEnglish: 'After watching this video',
              words: [
                { text: 'ఈ', textTenglish: 'Ee', start: 0.0, end: 0.6 },
                { text: 'వీడియో', textTenglish: 'video', start: 0.6, end: 1.2 },
                { text: 'చూసిన', textTenglish: 'choosina', start: 1.2, end: 2.0 },
                { text: 'తర్వాత', textTenglish: 'tarvaatha', start: 2.0, end: 2.8 }
              ],
              x: 50,
              y: 75,
              scale: 1.0,
              rotation: 0,
              opacity: 1,
              fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
              fontSize: 34,
              fontWeight: '900',
              textTransform: 'lowercase',
              letterSpacing: -0.04,
              lineHeight: 1.2,
              color: '#f4ead5',
              highlightColor: '#ffffff',
              strokeWidth: 0,
              strokeColor: 'transparent',
              shadowBlur: 14,
              shadowColor: 'rgba(0, 0, 0, 0.7)',
              shadowX: 0,
              shadowY: 3,
              animation: 'ovpsr',
              exitAnimation: 'blurfade',
              hasBubble: false,
              bubbleColor: 'transparent',
              bubbleRadius: 0
            },
            {
              id: 'cap_demo_2',
              start: 2.9,
              end: 5.7,
              text: 'మీరు ప్రో క్రియేటర్ అవుతారు',
              textTenglish: 'Meeru pro creator avuthaaru',
              textEnglish: 'You will become a pro creator',
              words: [
                { text: 'మీరు', textTenglish: 'Meeru', start: 2.9, end: 3.5 },
                { text: 'ప్రో', textTenglish: 'pro', start: 3.5, end: 4.2 },
                { text: 'క్రియేటర్', textTenglish: 'creator', start: 4.2, end: 5.0 },
                { text: 'అవుతారు', textTenglish: 'avuthaaru', start: 5.0, end: 5.7 }
              ],
              x: 50,
              y: 75,
              scale: 1.0,
              rotation: 0,
              opacity: 1,
              fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
              fontSize: 32,
              fontWeight: '900',
              textTransform: 'uppercase',
              letterSpacing: 0,
              lineHeight: 1.2,
              color: '#ffffff',
              highlightColor: '#ffe600',
              strokeWidth: 3,
              strokeColor: '#000000',
              shadowBlur: 16,
              shadowColor: 'rgba(0, 0, 0, 0.9)',
              shadowX: 0,
              shadowY: 4,
              animation: 'pop',
              exitAnimation: 'scaledown',
              hasBubble: true,
              bubbleColor: 'rgba(11, 15, 25, 0.88)',
              bubbleRadius: 14,
              bubblePadX: 16,
              bubblePadY: 8
            },
            {
              id: 'cap_demo_3',
              start: 5.8,
              end: 8.6,
              text: 'ప్రతి ఒక్క పదానికి పర్ఫెక్ట్ టైమింగ్',
              textTenglish: 'Prathi okka padaaniki perfect timing',
              textEnglish: 'Perfect timing for every single word',
              words: [
                { text: 'ప్రతి', textTenglish: 'Prathi', start: 5.8, end: 6.3 },
                { text: 'ఒక్క', textTenglish: 'okka', start: 6.3, end: 6.9 },
                { text: 'పదానికి', textTenglish: 'padaaniki', start: 6.9, end: 7.6 },
                { text: 'పర్ఫెక్ట్', textTenglish: 'perfect', start: 7.6, end: 8.1 },
                { text: 'టైమింగ్', textTenglish: 'timing', start: 8.1, end: 8.6 }
              ],
              x: 50,
              y: 75,
              scale: 1.0,
              rotation: 0,
              opacity: 1,
              fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
              fontSize: 33,
              fontWeight: '900',
              textTransform: 'lowercase',
              letterSpacing: -0.03,
              lineHeight: 1.2,
              color: '#f4ead5',
              highlightColor: '#5fe3ee',
              strokeWidth: 0,
              strokeColor: 'transparent',
              shadowBlur: 16,
              shadowColor: 'rgba(0, 0, 0, 0.7)',
              shadowX: 0,
              shadowY: 3,
              animation: 'ovps',
              exitAnimation: 'blurfade',
              hasBubble: false,
              bubbleColor: 'transparent',
              bubbleRadius: 0
            },
            {
              id: 'cap_demo_4',
              start: 8.7,
              end: 11.8,
              text: 'వైరల్ రీల్స్ ఇప్పుడు చాలా సులువు!',
              textTenglish: 'Viral reels ippudu chaalaa suluvu!',
              textEnglish: 'Viral reels are super easy now!',
              words: [
                { text: 'వైరల్', textTenglish: 'Viral', start: 8.7, end: 9.3 },
                { text: 'రీల్స్', textTenglish: 'reels', start: 9.3, end: 10.0 },
                { text: 'ఇప్పుడు', textTenglish: 'ippudu', start: 10.0, end: 10.6 },
                { text: 'చాలా', textTenglish: 'chaalaa', start: 10.6, end: 11.2 },
                { text: 'సులువు!', textTenglish: 'suluvu!', start: 11.2, end: 11.8 }
              ],
              x: 50,
              y: 75,
              scale: 1.0,
              rotation: 0,
              opacity: 1,
              fontFamily: "'Anton', sans-serif",
              fontSize: 36,
              fontWeight: '900',
              textTransform: 'uppercase',
              letterSpacing: 0.02,
              lineHeight: 1.2,
              color: '#ffffff',
              highlightColor: '#4ade80',
              strokeWidth: 2,
              strokeColor: '#000000',
              shadowBlur: 16,
              shadowColor: 'rgba(74, 222, 128, 0.4)',
              shadowX: 0,
              shadowY: 4,
              animation: 'bounce',
              exitAnimation: 'smooth',
              hasBubble: true,
              bubbleColor: 'rgba(0, 0, 0, 0.75)',
              bubbleRadius: 10,
              bubblePadX: 18,
              bubblePadY: 8
            }
          ]
        };
        window.appStore.projects.unshift(defaultDemoProject);
        window.appStore.saveToStorage();
        await window.appStore.setCurrentProject(defaultDemoProject);
        activeProject = defaultDemoProject;
      }
    }

    if (activeProject) {
      window.editorController.loadProject(activeProject);
      const nameEl = document.getElementById('mediaFileName');
      const metaEl = document.getElementById('mediaFileMeta');
      if (nameEl) nameEl.textContent = activeProject.videoFileName || 'Studio Virtual Canvas (1080x1920)';
      if (metaEl) metaEl.textContent = `Duration: ${(activeProject.duration || 12).toFixed(1)}s | Ratio: ${activeProject.aspectRatio || '9:16'}`;
    }
  }

  // ==========================================
  // CAPCUT MOBILE CONTROLLER & VIEW SWITCHER
  // ==========================================
  window.switchStudioViewMode = function(mode, isSilent = false) {
    const editorView = document.getElementById('viewEditor');
    const btnPc = document.getElementById('btnViewPc');
    const btnMobile = document.getElementById('btnViewMobile');
    const isMobile = mode === 'mobile';

    if (btnPc) btnPc.classList.toggle('active', !isMobile);
    if (btnMobile) btnMobile.classList.toggle('active', isMobile);

    if (editorView) {
      editorView.classList.toggle('mode-capcut-mobile', isMobile);
    }

    try {
      localStorage.setItem('gana_studio_view_mode', mode);
    } catch (e) {}

    if (isMobile) {
      window.renderCapcutMobileTemplates();
      if (!isSilent) window.showToast('📱 Switched to CapCut Mobile Preview Mode', 'info');
    } else {
      window.closeCapcutMobileDrawer();
      if (!isSilent) window.showToast('💻 Switched to PC Studio Mode', 'info');
    }

    // Refresh overlay and timeline positions
    if (window.timelineController) {
      setTimeout(() => window.timelineController.render(), 120);
    }
    if (window.editorController) {
      setTimeout(() => window.editorController.renderCaptionOverlay(), 120);
    }
  };

  window.toggleCapcutMobileDrawer = function() {
    const drawer = document.getElementById('capcutMobileDrawer');
    if (!drawer) return;
    const isOpen = drawer.classList.contains('active') || drawer.classList.contains('open');
    if (isOpen) {
      window.closeCapcutMobileDrawer();
    } else {
      window.uiStateManager?.closeMobilePanels();
      window.renderCapcutMobileTemplates();
      drawer.classList.add('active');
      drawer.classList.add('open');
      document.getElementById('mobileDrawerBackdrop')?.classList.add('active');
    }
  };

  window.closeCapcutMobileDrawer = function() {
    const drawer = document.getElementById('capcutMobileDrawer');
    if (drawer) {
      drawer.classList.remove('active');
      drawer.classList.remove('open');
    }
    const backdrop = document.getElementById('mobileDrawerBackdrop');
    if (backdrop && !document.querySelector('.mobile-panel-open')) {
      backdrop.classList.remove('active');
    }
  };

  document.getElementById('closeCapcutDrawerBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.closeCapcutMobileDrawer();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      window.closeCapcutMobileDrawer();
      window.uiStateManager?.closeMobilePanels();
    }
  });

  window.triggerVideoUpload = function() {
    const uploadModal = document.getElementById('uploadModal');
    if (uploadModal) {
      if (typeof resetUploadModal === 'function') resetUploadModal();
      uploadModal.classList.add('active');
    } else {
      document.getElementById('videoFileInput')?.click();
    }
  };

  window.renderCapcutMobileTemplates = function() {
    const grid = document.getElementById('capcutMobileTplGrid');
    if (!grid) return;

    const templates = window.templateManager ? window.templateManager.getAllTemplates() : [];
    grid.innerHTML = '';

    templates.forEach(tpl => {
      const card = document.createElement('div');
      card.className = 'capcut-mobile-tpl-card';
      card.dataset.tplId = tpl.id;

      let previewMini = '';
      if (tpl.id === 'gana_editorial_italic') {
        previewMini = `<span style="font-family:'Instrument Serif',serif; font-style:italic; font-size:16px; color:#ffffff;">Editorial Italic</span>`;
      } else if (tpl.id === 'gana_cinematic_kinetic') {
        previewMini = `<span style="font-family:'Poppins',sans-serif; font-size:13px; font-weight:900; color:#ffffff; text-transform:lowercase;">cinematic</span>`;
      } else if (tpl.id === 'gana_mask_rise') {
        previewMini = `<span style="font-family:'Inter',sans-serif; font-size:12px; font-weight:800; color:#fff; background:linear-gradient(90deg,#6366f1,#22d3ee); -webkit-background-clip:text; -webkit-text-fill-color:transparent;">Mask Rise</span>`;
      } else if (tpl.id === 'gana_command_bar') {
        previewMini = `<span style="font-family:'JetBrains Mono',monospace; font-size:11px; background:rgba(99,102,241,0.25); border:1px solid rgba(99,102,241,0.6); padding:2px 6px; border-radius:4px; color:#fff;">⌘ Command</span>`;
      } else if (tpl.id === 'gana_metric_counter') {
        previewMini = `<span style="font-family:'Inter',sans-serif; font-size:13px; font-weight:800; color:#a3e635;">+120% Metric</span>`;
      } else if (tpl.id === 'gana_hormozi_bold') {
        previewMini = `<span style="font-family:'Poppins',sans-serif; font-size:12px; font-weight:900; color:#fff; text-transform:uppercase;">VIRAL <span style="background:#ffe600; color:#000; padding:1px 4px; border-radius:3px;">POP</span></span>`;
      } else {
        previewMini = `<span style="font-size:12px; font-weight:700; color:#fff;">${tpl.name}</span>`;
      }

      card.innerHTML = `
        <div style="height: 42px; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.5); border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); padding: 4px;">
          ${previewMini}
        </div>
        <div style="font-size: 11px; font-weight: 700; color: #ffffff; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
          ${tpl.name}
        </div>
      `;

      card.addEventListener('click', () => {
        const project = window.appStore.currentProject;
        if (!project || !project.captions || project.captions.length === 0) {
          window.showToast('Please add captions or load video first', 'error');
          return;
        }

        if (window.editorController?.selectedCaptionId) {
          const cap = project.captions.find(c => c.id === window.editorController.selectedCaptionId);
          if (cap) {
            Object.assign(cap, tpl.style);
            window.appStore.updateCurrentProject({ captions: project.captions });
            window.editorController.renderCaptionOverlay();
            window.editorController.syncInspectorValues();
            window.showToast(`Applied "${tpl.name}"! ✨`);
          }
        } else {
          project.captions.forEach(c => Object.assign(c, tpl.style));
          window.appStore.updateCurrentProject({ captions: project.captions });
          window.editorController.renderCaptionOverlay();
          window.showToast(`Applied "${tpl.name}" to all captions! ✨`);
        }

        window.closeCapcutMobileDrawer();
      });

      grid.appendChild(card);
    });
  };

  window.splitActiveCaptionAtPlayhead = function() {
    if (window.editorController) {
      window.editorController.splitActiveCaptionAtPlayhead();
    }
  };

  window.deleteActiveCaption = function() {
    if (!window.editorController) return;
    const selectedId = window.editorController.selectedCaptionId;
    if (selectedId) {
      window.editorController.deleteCaption(selectedId);
      return;
    }
    const currentCap = window.editorController.getActiveCaptionAtCurrentTime();
    if (currentCap) {
      window.editorController.deleteCaption(currentCap.id);
      return;
    }
    window.showToast('Select a caption block on the timeline to delete', 'info');
  };

  window.openCapcutTextModal = function() {
    if (!window.editorController) return;
    const project = window.appStore.currentProject;
    if (!project) return;

    const selectedId = window.editorController.selectedCaptionId;
    if (selectedId) {
      const cap = project.captions.find(c => c.id === selectedId);
      if (cap) {
        const currentText = window.transliterationEngine ? window.transliterationEngine.getCaptionText(cap, project.scriptMode) : cap.text;
        const newText = prompt('Edit caption text:', currentText);
        if (newText !== null && newText.trim() !== '') {
          cap.text = newText.trim();
          if (project.scriptMode === 'tenglish') {
            cap.textTenglish = newText.trim();
          }
          window.appStore.updateCurrentProject({ captions: project.captions });
          window.editorController.renderCaptionOverlay();
          window.editorController.renderSidebarList();
          window.showToast('Caption text updated! ✍️');
        }
        return;
      }
    }

    // If no caption selected, add new caption block at current playhead
    window.editorController.addCaptionAtCurrentTime();
    window.showToast('Added caption block at playhead! 📝');
  };

  window.openAutoCaptionsSidebar = function() {
    document.querySelectorAll('.sidebar-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));
    const autoTabBtn = document.querySelector('[data-tab="tabAutoCaptions"]');
    const autoTabContent = document.getElementById('tabAutoCaptions');
    if (autoTabBtn) autoTabBtn.classList.add('active');
    if (autoTabContent) autoTabContent.classList.add('active');
    if (window.innerWidth <= 960) window.uiStateManager?.openMobilePanel('.editor-sidebar-left');
    updateAutoCaptionSourceUI();
    window.showToast('AI Auto-Captions tab opened ✨', 'info');
  };

  // Auto-initialize view mode based on screen size or user preference
  let initialMode = 'pc';
  try {
    const saved = localStorage.getItem('gana_studio_view_mode');
    if (saved) {
      initialMode = saved;
    } else if (window.innerWidth <= 868) {
      initialMode = 'mobile';
    }
  } catch (e) {}

  window.switchStudioViewMode(initialMode, true);

  window.addEventListener('resize', () => {
    try {
      if (!localStorage.getItem('gana_studio_view_mode')) {
        const mode = window.innerWidth <= 868 ? 'mobile' : 'pc';
        window.switchStudioViewMode(mode, true);
      }
    } catch (e) {}
  });

  await initializeDefaultProject();

  // Synchronize header template counter dynamically with true TemplateManager count
  const tplCountBadge = document.getElementById('headerTemplateCountBadge');
  if (tplCountBadge && window.templateManager) {
    tplCountBadge.textContent = String(window.templateManager.getAllTemplates().length);
  }

  // Initialize Landing, Auth UI, Dashboard & Responsive View Router
  if (window.cloudUI) {
    window.cloudUI.init();
  }

  const hash = (window.location.hash || '').toLowerCase();
  if (hash === '#studio' || hash === '#editor') {
    window.switchView('editor', { updateHash: false });
  } else if (hash === '#projects' || hash === '#dashboard') {
    window.switchView('dashboard', { updateHash: false });
    window.dashboardController?.render();
    window.cloudUI?.renderExportHistory();
  } else {
    window.switchView('landing', { updateHash: false });
  }
});
