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
          project.videoSrc = url;
          project.videoFileName = file.name;
          window.appStore.updateCurrentProject({ videoSrc: url, videoFileName: file.name });
          window.editorController.loadProject(project);
          window.showToast(`Loaded video: ${file.name} 🎬`);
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
    if (!file.type.startsWith('video/')) {
      window.showToast('Please select a valid video file (.mp4 or .webm)', 'error');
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

    // Read real video duration & dimensions
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.src = pendingVideoSrc;
    tempVideo.onloadedmetadata = () => {
      pendingVideoDuration = tempVideo.duration || 0;
      fileInfoBar.style.display = 'flex';
      fileInfoBar.innerHTML = `<span><strong>${file.name}</strong> (${(file.size / (1024 * 1024)).toFixed(1)} MB)</span> <span>${tempVideo.videoWidth}x${tempVideo.videoHeight} • ${pendingVideoDuration.toFixed(1)}s</span>`;
    };

    tempVideo.onerror = () => {
      window.showToast('Unable to read video metadata. File might be corrupted or unsupported.', 'error');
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
  // REAL DASHBOARD PROJECTS LIST
  // ==========================================
  function renderDashboardProjects() {
    const grid = document.getElementById('projectsGrid');
    if (!grid) return;

    const projects = window.appStore.getAllProjects();
    if (projects.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎬</div>
          <h3>No Projects Yet</h3>
          <p>Upload a video to create your first synchronized caption project.</p>
          <button class="btn btn-primary" id="emptyNewProjectBtn">+ Upload Video</button>
        </div>
      `;
      document.getElementById('emptyNewProjectBtn')?.addEventListener('click', () => {
        resetUploadModal();
        uploadModal.classList.add('active');
      });
      return;
    }

    grid.innerHTML = '';
    projects.forEach(p => {
      const card = document.createElement('div');
      card.className = 'project-card';
      
      const updatedDate = new Date(p.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const durationSec = p.duration ? `${Math.round(p.duration)}s` : 'Video';
      const capCount = p.captions ? p.captions.length : 0;

      card.innerHTML = `
        <div class="project-thumbnail" data-project-id="${p.id}">
          <div class="project-thumbnail-placeholder">
            <span style="font-size:2rem;">▶</span>
            <span>${durationSec}</span>
          </div>
          <span class="project-ratio-pill">${p.aspectRatio}</span>
        </div>
        <div class="project-details">
          <div class="project-name-row">
            <h3 class="project-title" title="${p.title}">${p.title}</h3>
            <span class="badge badge-cyan">${p.scriptMode}</span>
          </div>
          <div class="project-meta">
            <span>Edited ${updatedDate}</span> • <span>${capCount} captions</span>
          </div>
          <div class="project-card-actions">
            <button class="btn btn-primary btn-sm open-proj-btn" data-project-id="${p.id}">Open in Studio</button>
            <button class="btn btn-ghost btn-sm delete-proj-btn" data-project-id="${p.id}" title="Delete Project">🗑</button>
          </div>
        </div>
      `;

      card.querySelectorAll('.open-proj-btn, .project-thumbnail').forEach(el => {
        el.addEventListener('click', async () => {
          await window.appStore.setCurrentProject(p);
          window.editorController.loadProject(window.appStore.currentProject);
          switchView('editor');
        });
      });

      card.querySelector('.delete-proj-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm(`Delete project "${p.title}" permanently?`)) {
          await window.appStore.deleteProject(p.id);
          renderDashboardProjects();
          window.showToast('Project deleted');
        }
      });

      grid.appendChild(card);
    });
  }

  // ==========================================
  // REAL EDITOR CONTROLS & SUBTITLE IMPORT
  // ==========================================
  document.getElementById('backToProjectsBtn')?.addEventListener('click', () => switchView('dashboard'));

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

  // Aspect ratio switcher in editor toolbar
  document.getElementById('toolbarAspectRatioSelect')?.addEventListener('change', (e) => {
    window.editorController.setAspectRatio(e.target.value);
  });

  // Script Mode Switcher (Telugu / Tenglish / English)
  document.querySelectorAll('.script-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.script-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const mode = btn.dataset.script;
      window.appStore.updateCurrentProject({ scriptMode: mode });
      window.editorController.renderCaptionOverlay();
      window.editorController.renderSidebarList();
      if (window.timelineController) window.timelineController.render();
      window.showToast(`Switched to ${mode.toUpperCase()} mode ✨`);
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
      document.querySelectorAll('.sidebar-tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(btn.dataset.tab)?.classList.add('active');
    });
  });

  // Sidebar Header Add Line
  document.getElementById('sidebarAddCaptionHeaderBtn')?.addEventListener('click', () => {
    window.editorController?.addCaptionAtCurrentTime();
  });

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

  // Quick Text Presets
  document.getElementById('quickAddHeadlineBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    if (!project) return;
    const start = window.editorController ? window.editorController.currentTime : 0;
    const newCap = window.transcriptionService.createBlankCaption(start, 2.0);
    newCap.text = 'HEADLINE TEXT';
    newCap.textTenglish = 'HEADLINE TEXT';
    newCap.fontSize = 48;
    newCap.fontWeight = '900';
    newCap.y = 30;
    newCap.color = '#ffffff';
    newCap.strokeWidth = 2;
    newCap.strokeColor = '#000000';
    newCap.shadowBlur = 10;
    newCap.animation = 'pop';

    const updated = [...project.captions, newCap].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ captions: updated });
    window.editorController?.selectCaption(newCap.id);
    window.showToast('Added Headline Layer! ✨');
  });

  document.getElementById('quickAddSubtitleBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    if (!project) return;
    const start = window.editorController ? window.editorController.currentTime : 0;
    const newCap = window.transcriptionService.createBlankCaption(start, 2.5);
    newCap.text = 'Subtitle text goes here';
    newCap.textTenglish = 'Subtitle text goes here';
    newCap.fontSize = 28;
    newCap.fontWeight = '700';
    newCap.y = 78;
    newCap.color = '#f1f5f9';
    newCap.strokeWidth = 1;
    newCap.strokeColor = '#000000';
    newCap.hasBubble = true;
    newCap.bubbleColor = 'rgba(0,0,0,0.7)';

    const updated = [...project.captions, newCap].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ captions: updated });
    window.editorController?.selectCaption(newCap.id);
    window.showToast('Added Subtitle Layer! ✨');
  });

  document.getElementById('quickAddBurstBtn')?.addEventListener('click', () => {
    const project = window.appStore.currentProject;
    if (!project) return;
    const start = window.editorController ? window.editorController.currentTime : 0;
    const newCap = window.transcriptionService.createBlankCaption(start, 1.2);
    newCap.text = 'BANG! 💥';
    newCap.textTenglish = 'BANG! 💥';
    newCap.fontSize = 42;
    newCap.fontWeight = '900';
    newCap.y = 50;
    newCap.color = '#ffe600';
    newCap.highlightColor = '#ffe600';
    newCap.strokeWidth = 3;
    newCap.strokeColor = '#000000';
    newCap.animation = 'ovpsr';
    newCap.exitAnimation = 'blurfade';

    const updated = [...project.captions, newCap].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ captions: updated });
    window.editorController?.selectCaption(newCap.id);
    window.showToast('Added Kinetic Burst Word! 💥');
  });

  // Media Tab Actions
  const mediaReplaceBtn = document.getElementById('mediaReplaceVideoBtn');
  const mediaReplaceInput = document.getElementById('mediaReplaceFileInput');
  mediaReplaceBtn?.addEventListener('click', () => mediaReplaceInput?.click());
  mediaReplaceInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const project = window.appStore.currentProject;
    if (!project) return;

    const newUrl = URL.createObjectURL(file);
    project.videoSrc = newUrl;
    window.appStore.updateCurrentProject({ videoSrc: newUrl });
    window.editorController?.loadProject(project);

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

  function renderSidebarTemplates(categoryFilter = activeTemplateCategory) {
    if (!sidebarTemplateGrid) return;
    activeTemplateCategory = categoryFilter;

    const templates = window.templateManager.getTemplatesByCategory(categoryFilter);
    const totalCount = window.templateManager.getAllTemplates().length;
    const badge = document.getElementById('templateCountBadge');
    if (badge) badge.textContent = totalCount;

    sidebarTemplateGrid.innerHTML = '';

    if (templates.length === 0) {
      sidebarTemplateGrid.innerHTML = `
        <div style="text-align: center; padding: 24px 12px; color: var(--text-muted); font-size: 0.8rem;">
          <p style="margin-bottom: 8px;">No templates found in this category.</p>
          <button class="btn btn-secondary btn-sm" id="emptyImportTplBtn" style="font-size: 0.75rem;">📥 Import 6 Templates</button>
        </div>
      `;
      document.getElementById('emptyImportTplBtn')?.addEventListener('click', () => {
        document.getElementById('importTemplatesModal')?.classList.add('active');
      });
      return;
    }

    templates.forEach(tpl => {
      const card = document.createElement('div');
      card.className = 'studio-template-card';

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

      card.innerHTML = `
        <div class="studio-template-header">
          <span class="studio-template-name">${tpl.name}</span>
          <div style="display: flex; align-items: center; gap: 4px;">
            <span class="studio-template-badge ${isCustom ? 'custom-badge' : ''}">${tpl.category}</span>
            ${isCustom ? `<button class="btn btn-ghost btn-icon btn-sm delete-custom-tpl-btn" data-tpl-id="${tpl.id}" title="Delete Custom Template" style="padding: 1px 4px; font-size: 0.7rem; color: #ef4444;">✕</button>` : ''}
          </div>
        </div>

        <div class="studio-template-preview-canvas">
          <div style="background: ${bubbleBg}; border-radius: ${bubbleRad}px; padding: ${bubblePad}; display: inline-block;">
            <span style="font-family: ${font}; font-size: 15px; font-weight: ${weight}; color: ${color}; text-transform: ${transform}; ${strokeStyle} ${shadowStyle}">
              Ee video <span style="color: ${highlight}; text-shadow: 0 0 10px ${highlight};">VIRAL</span>
            </span>
          </div>
        </div>

        <div class="studio-template-desc">${tpl.desc || 'High-retention creator caption aesthetic'}</div>

        <div class="studio-template-tags">
          <span class="caption-tag-pill" style="border-color: rgba(95,227,238,0.3); color: var(--accent-cyan);">🎬 ${s.animation || 'pop'}</span>
          <span class="caption-tag-pill">✏️ ${strokeW ? strokeW + 'px' : 'no stroke'}</span>
          <span class="caption-tag-pill">🌫️ ${shadowBlur ? shadowBlur + 'px' : 'no shadow'}</span>
        </div>
      `;

      // Apply template on card click
      card.addEventListener('click', (e) => {
        if (e.target.closest('.delete-custom-tpl-btn')) return;

        const project = window.appStore.currentProject;
        if (!project || !project.captions) return;

        if (window.editorController.selectedCaptionId) {
          const cap = project.captions.find(c => c.id === window.editorController.selectedCaptionId);
          if (cap) {
            Object.assign(cap, tpl.style);
            window.appStore.updateCurrentProject({ captions: project.captions });
            window.editorController.renderCaptionOverlay();
            window.editorController.syncInspectorValues();
            window.showToast(`Applied "${tpl.name}" to selected caption! ✨`);
          }
        } else {
          project.captions.forEach(c => Object.assign(c, tpl.style));
          window.appStore.updateCurrentProject({ captions: project.captions });
          window.editorController.renderCaptionOverlay();
          window.showToast(`Applied "${tpl.name}" to all captions! ✨`);
        }
      });

      // Delete custom template handler
      if (isCustom) {
        card.querySelector('.delete-custom-tpl-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          if (confirm(`Remove template "${tpl.name}"?`)) {
            window.templateManager.deleteCustomTemplate(tpl.id);
            renderSidebarTemplates();
            window.showToast('Template deleted');
          }
        });
      }

      sidebarTemplateGrid.appendChild(card);
    });
  }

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
  // REAL SETTINGS MODAL & API CONFIGURATION
  // ==========================================
  const settingsModal = document.getElementById('settingsModal');
  const elevenBadge = document.getElementById('elevenLabsStatusBadge');
  const sarvamBadge = document.getElementById('sarvamStatusBadge');

  async function checkApiConfig() {
    const cfg = await window.transcriptionService.checkConfig();
    const geminiBadge = document.getElementById('geminiStatusBadge');
    const sarvamBadge = document.getElementById('sarvamStatusBadge');
    const groqBadge = document.getElementById('groqStatusBadge');
    const elevenBadge = document.getElementById('elevenLabsStatusBadge');

    if (geminiBadge) {
      geminiBadge.textContent = cfg.geminiConfigured ? 'Configured ✓' : 'Free Key Needed';
      geminiBadge.className = cfg.geminiConfigured ? 'badge badge-cyan' : 'badge';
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
    const sarvamKey = document.getElementById('settingsSarvamKey')?.value.trim();
    const groqKey = document.getElementById('settingsGroqKey')?.value.trim();
    const elevenKey = document.getElementById('settingsElevenLabsKey')?.value.trim();

    try {
      const res = await fetch('/api/save-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geminiApiKey: geminiKey || undefined,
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
        window.showToast('Failed to save settings to server.', 'error');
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

    if (!activeProject || !activeProject.captions || activeProject.captions.length === 0) {
      const allProjects = window.appStore.getAllProjects();
      if (allProjects.length > 0 && allProjects[0].captions && allProjects[0].captions.length > 0) {
        activeProject = allProjects[0];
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
          scriptMode: 'tenglish',
          captions: [
            {
              id: 'cap_demo_1',
              start: 0.0,
              end: 2.8,
              text: 'ఈ వీడియో చూసిన తర్వాత',
              textTenglish: 'Ee video choosina tarvaatha',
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
              opacity: 100,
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
              opacity: 100,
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
              opacity: 100,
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
              opacity: 100,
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

  await initializeDefaultProject();
});
