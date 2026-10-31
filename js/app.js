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

  // Navigation & View Switching
  const views = {
    landing: document.getElementById('viewLanding'),
    dashboard: document.getElementById('viewDashboard'),
    editor: document.getElementById('viewEditor')
  };

  function switchView(viewName) {
    Object.keys(views).forEach(v => {
      if (views[v]) {
        views[v].classList.toggle('active', v === viewName);
      }
    });

    document.querySelectorAll('.nav-link').forEach(link => {
      link.classList.toggle('active', link.dataset.targetView === viewName);
    });

    if (viewName === 'dashboard') {
      renderDashboardProjects();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Bind view links
  document.querySelectorAll('[data-target-view]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      switchView(el.dataset.targetView);
    });
  });

  document.getElementById('brandLogoBtn')?.addEventListener('click', () => switchView('landing'));

  // Mobile menu toggle
  document.getElementById('mobileMenuToggle')?.addEventListener('click', () => {
    document.getElementById('navLinks')?.classList.toggle('mobile-open');
  });

  // FAQ Accordion
  document.querySelectorAll('.faq-question').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.parentElement.classList.toggle('active');
    });
  });

  // ==========================================
  // REAL VIDEO UPLOAD & PROJECT CREATION
  // ==========================================
  const uploadModal = document.getElementById('uploadModal');
  const openUploadBtns = [
    document.getElementById('navCreateBtn'),
    document.getElementById('heroCreateBtn'),
    document.getElementById('dashNewProjectBtn'),
    document.getElementById('ctaLaunchBtn')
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

  // Render Template Gallery in Sidebar
  const sidebarTemplateGrid = document.getElementById('sidebarTemplateGrid');
  if (sidebarTemplateGrid) {
    const templates = window.templateManager.getAllTemplates();
    sidebarTemplateGrid.innerHTML = '';
    templates.forEach(tpl => {
      const card = document.createElement('div');
      card.className = 'template-card';
      card.style.margin = '0 0 12px 0';
      card.innerHTML = `
        <div class="template-badge">${tpl.category}</div>
        <div class="template-preview-text" style="color:${tpl.style.color}; font-family:${tpl.style.fontFamily}; text-shadow:0 0 8px ${tpl.style.highlightColor}">${tpl.name}</div>
        <div style="font-size:0.75rem; color:var(--text-muted);">${tpl.desc}</div>
      `;

      card.addEventListener('click', () => {
        const project = window.appStore.currentProject;
        if (!project || !project.captions) return;

        if (window.editorController.selectedCaptionId) {
          const cap = project.captions.find(c => c.id === window.editorController.selectedCaptionId);
          if (cap) {
            Object.assign(cap, tpl.style);
            window.appStore.updateCurrentProject({ captions: project.captions });
            window.editorController.renderCaptionOverlay();
            window.editorController.syncInspectorValues();
            window.showToast(`Applied ${tpl.name} template!`);
          }
        } else {
          project.captions.forEach(c => Object.assign(c, tpl.style));
          window.appStore.updateCurrentProject({ captions: project.captions });
          window.editorController.renderCaptionOverlay();
          window.showToast(`Applied ${tpl.name} to all captions!`);
        }
      });

      sidebarTemplateGrid.appendChild(card);
    });
  }

  // Populate Landing Page Template Grid
  const landingTemplatesGrid = document.getElementById('landingTemplatesGrid');
  if (landingTemplatesGrid) {
    const templates = window.templateManager.getAllTemplates();
    landingTemplatesGrid.innerHTML = '';
    templates.forEach(tpl => {
      const card = document.createElement('div');
      card.className = 'template-card';
      card.innerHTML = `
        <div class="template-badge">${tpl.category}</div>
        <div class="template-preview-text" style="color:${tpl.style.color}; text-shadow:0 0 10px ${tpl.style.highlightColor}">${tpl.name}</div>
        <div style="font-size:0.8rem; color:var(--text-muted);">${tpl.desc}</div>
        <button class="btn btn-secondary btn-sm" style="margin-top:12px;">Create Project with Template</button>
      `;

      card.querySelector('button').addEventListener('click', () => {
        resetUploadModal();
        uploadModal.classList.add('active');
      });

      landingTemplatesGrid.appendChild(card);
    });
  }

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
});
