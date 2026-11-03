/**
 * Gana Caption Studio - Production Video Renderer & Exporter
 * Renders user's actual video frame-by-frame on HTML5 Canvas,
 * burns styled captions and optional watermark, synchronizes real original audio,
 * and encodes video via MediaRecorder into a real downloadable file.
 */

class VideoExporter {
  constructor() {
    this.modal = document.getElementById('exportModal');
    this.progressBar = document.getElementById('exportProgressBar');
    this.statusText = document.getElementById('exportStatusText');
    this.downloadBtn = document.getElementById('exportDownloadBtn');
    this.closeBtn = document.getElementById('closeExportModalBtn');
    this.cancelBtn = document.getElementById('cancelExportBtn');
    this.watermarkToggle = document.getElementById('exportWatermarkToggle');

    this.isExporting = false;
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.exportUrl = null;

    this.initEvents();
  }

  initEvents() {
    this.closeBtn?.addEventListener('click', () => {
      if (this.isExporting) {
        if (!confirm('Export is currently in progress. Cancel rendering?')) return;
        this.cancelExport();
      }
      this.modal.classList.remove('active');
    });

    this.cancelBtn?.addEventListener('click', () => {
      this.cancelExport();
    });

    document.getElementById('exportProjectBtn')?.addEventListener('click', () => {
      this.startExport();
    });
  }

  cancelExport() {
    this.isExporting = false;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try { this.mediaRecorder.stop(); } catch (e) {}
    }
    const video = document.getElementById('mainVideoPlayer');
    if (video) video.pause();
    if (this.statusText) this.statusText.textContent = 'Export cancelled.';
    if (this.modal) this.modal.classList.remove('active');
  }

  async startExport() {
    const project = window.appStore.currentProject;
    const video = document.getElementById('mainVideoPlayer');

    if (!project) {
      window.showToast('No active project to export', 'error');
      return;
    }

    const hasRealVideo = Boolean(video && video.src);

    this.modal.classList.add('active');
    this.downloadBtn.style.display = 'none';
    if (this.cancelBtn) this.cancelBtn.style.display = 'inline-flex';
    this.progressBar.style.width = '0%';
    this.statusText.textContent = hasRealVideo
      ? 'Initializing rendering pipeline and audio destination...'
      : 'Rendering animated studio canvas reel...';
    this.isExporting = true;
    this.recordedChunks = [];

    // Clean up any old download URL
    if (this.exportUrl) {
      URL.revokeObjectURL(this.exportUrl);
      this.exportUrl = null;
    }

    // Determine dimensions based on project aspect ratio
    let width = 720;
    let height = 1280; // 9:16 default
    if (project.aspectRatio === '16:9') {
      width = 1280;
      height = 720;
    } else if (project.aspectRatio === '1:1') {
      width = 1080;
      height = 1080;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });

    // Stream capture
    const canvasStream = canvas.captureStream(30);
    const combinedTracks = [...canvasStream.getVideoTracks()];

    // Capture original audio from video element if present
    if (hasRealVideo) {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const sourceNode = audioCtx.createMediaElementSource(video);
        const destNode = audioCtx.createMediaStreamDestination();
        sourceNode.connect(destNode);
        sourceNode.connect(audioCtx.destination);

        const audioTrack = destNode.stream.getAudioTracks()[0];
        if (audioTrack) {
          combinedTracks.push(audioTrack);
        }
      } catch (audioErr) {
        console.warn('Audio capture notice:', audioErr);
      }
    }

    const outputStream = new MediaStream(combinedTracks);

    // Pick best supported MIME type
    const mimeTypes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4'
    ];
    let selectedMime = 'video/webm';
    for (const m of mimeTypes) {
      if (MediaRecorder.isTypeSupported(m)) {
        selectedMime = m;
        break;
      }
    }

    try {
      this.mediaRecorder = new MediaRecorder(outputStream, {
        mimeType: selectedMime,
        videoBitsPerSecond: 6000000 // 6 Mbps high quality
      });
    } catch (e) {
      this.statusText.textContent = `MediaRecorder error: ${e.message}`;
      this.isExporting = false;
      return;
    }

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.recordedChunks.push(e.data);
      }
    };

    this.mediaRecorder.onstop = () => {
      if (!this.isExporting) return;
      this.isExporting = false;

      const blob = new Blob(this.recordedChunks, { type: selectedMime });
      this.exportUrl = URL.createObjectURL(blob);
      const sizeMB = (blob.size / (1024 * 1024)).toFixed(1);

      this.progressBar.style.width = '100%';
      this.statusText.textContent = `Export Finished! Video ready (${sizeMB} MB).`;
      this.downloadBtn.style.display = 'inline-flex';
      if (this.cancelBtn) this.cancelBtn.style.display = 'none';

      const fileExt = selectedMime.includes('mp4') ? 'mp4' : 'webm';
      this.downloadBtn.onclick = () => {
        const a = document.createElement('a');
        a.href = this.exportUrl;
        const cleanTitle = (project.title || 'captioned_video').replace(/[^a-zA-Z0-9_-]/g, '_');
        a.download = `${cleanTitle}.${fileExt}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.showToast('Downloaded finished captioned video! 🎉');
      };
    };

    // Check watermark preference
    const showWatermark = this.watermarkToggle ? this.watermarkToggle.checked : true;

    // Start Recording
    this.mediaRecorder.start(250);

    const totalDuration = hasRealVideo ? (video.duration || project.duration || 12) : (project.duration || 12);
    const startExportTime = performance.now();

    if (hasRealVideo) {
      video.currentTime = 0;
      try {
        await video.play();
      } catch (playErr) {
        this.statusText.textContent = `Playback error: ${playErr.message}`;
        this.cancelExport();
        return;
      }
    }

    // Frame render loop
    const renderFrame = () => {
      if (!this.isExporting) return;

      const curTime = hasRealVideo
        ? video.currentTime
        : (performance.now() - startExportTime) / 1000;

      // 1. Draw video frame (or sleek studio backdrop)
      this.drawVideoToCanvas(ctx, video, width, height);

      // 2. Find active caption at current time
      const activeCaption = project.captions.find(c => curTime >= c.start && curTime <= c.end);
      if (activeCaption) {
        this.renderCaptionToCanvas(ctx, activeCaption, curTime, project.scriptMode, width, height);
      }

      // 3. Optional Watermark
      if (showWatermark) {
        this.renderWatermark(ctx, width, height);
      }

      // Update progress
      const percent = Math.min(99, Math.round((curTime / totalDuration) * 100));
      this.progressBar.style.width = `${percent}%`;
      this.statusText.textContent = `Rendering frame at ${curTime.toFixed(1)}s / ${totalDuration.toFixed(1)}s (${percent}%)...`;

      const shouldContinue = hasRealVideo
        ? (!video.ended && curTime < totalDuration && this.isExporting)
        : (curTime < totalDuration && this.isExporting);

      if (shouldContinue) {
        requestAnimationFrame(renderFrame);
      } else {
        if (hasRealVideo) video.pause();
        setTimeout(() => {
          if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
            this.mediaRecorder.stop();
          }
        }, 300);
      }
    };

    requestAnimationFrame(renderFrame);
  }

  drawVideoToCanvas(ctx, video, canvasWidth, canvasHeight) {
    if (!video || !video.src) {
      const grad = ctx.createRadialGradient(canvasWidth / 2, canvasHeight * 0.35, 10, canvasWidth / 2, canvasHeight * 0.35, canvasHeight);
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(0.65, '#0d1117');
      grad.addColorStop(1, '#05070d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      return;
    }

    const vWidth = video.videoWidth || canvasWidth;
    const vHeight = video.videoHeight || canvasHeight;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const canvasRatio = canvasWidth / canvasHeight;
    const videoRatio = vWidth / vHeight;

    let dWidth = canvasWidth;
    let dHeight = canvasHeight;
    let dx = 0;
    let dy = 0;

    if (videoRatio > canvasRatio) {
      dHeight = canvasHeight;
      dWidth = dHeight * videoRatio;
      dx = (canvasWidth - dWidth) / 2;
    } else {
      dWidth = canvasWidth;
      dHeight = dWidth / videoRatio;
      dy = (canvasHeight - dHeight) / 2;
    }

    ctx.drawImage(video, dx, dy, dWidth, dHeight);
  }

  renderCaptionToCanvas(ctx, caption, curTime, scriptMode, canvasWidth, canvasHeight) {
    let displayText = caption.text || '';
    if (scriptMode === 'tenglish') {
      displayText = caption.textTenglish || (window.transliterationEngine ? window.transliterationEngine.toTenglish(caption.text) : caption.text);
    } else if (scriptMode === 'english') {
      displayText = caption.text;
    }

    if (!displayText.trim()) return;

    if (caption.textTransform === 'uppercase') {
      displayText = displayText.toUpperCase();
    } else if (caption.textTransform === 'lowercase') {
      displayText = displayText.toLowerCase();
    }

    // Scale font relative to standard 720p width
    const scaleFactor = canvasWidth / 720;
    const fontSize = Math.round((caption.fontSize || 28) * scaleFactor);
    const fontWeight = caption.fontWeight || '800';
    const fontFamily = caption.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif";

    ctx.save();
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (caption.letterSpacing && 'letterSpacing' in ctx) {
      ctx.letterSpacing = caption.letterSpacing;
    }

    // Position coordinates
    const posX = (caption.x !== undefined ? caption.x / 100 : 0.5) * canvasWidth;
    const posY = (caption.y !== undefined ? caption.y / 100 : 0.8) * canvasHeight;

    // Kinetic Entrance & Exit motion calculations
    let animOffsetY = 0;
    let animRotation = (caption.rotation || 0) * (Math.PI / 180);
    let animScale = (caption.scale || 1.0);
    let animAlpha = 1.0;

    const entDur = 0.45;
    const timeSinceStart = curTime - caption.start;
    if (timeSinceStart >= 0 && timeSinceStart < entDur && caption.animation) {
      const p = Math.max(0, Math.min(1, timeSinceStart / entDur));
      const easeOutCubic = 1 - Math.pow(1 - p, 3);
      const easeOvershoot = 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);

      if (caption.animation === 'ovpsr') {
        animOffsetY = (1 - easeOutCubic) * 55 * scaleFactor;
        animRotation += (1 - easeOutCubic) * -10 * (Math.PI / 180);
        animScale *= (0.85 + (0.15 * easeOvershoot));
        animAlpha = Math.min(1, p * 2.2);
      } else if (caption.animation === 'ovps') {
        animOffsetY = (1 - easeOutCubic) * 55 * scaleFactor;
        animScale *= (0.85 + (0.15 * easeOvershoot));
        animAlpha = Math.min(1, p * 2.2);
      } else if (caption.animation === 'posrot') {
        animOffsetY = (1 - easeOutCubic) * 35 * scaleFactor;
        animRotation += (1 - easeOutCubic) * -8 * (Math.PI / 180);
        animAlpha = Math.min(1, p * 2.0);
      } else if (caption.animation === 'posscale') {
        animOffsetY = (1 - easeOutCubic) * 40 * scaleFactor;
        animScale *= (0.90 + (0.10 * easeOutCubic));
        animAlpha = Math.min(1, p * 2.0);
      } else if (caption.animation === 'pop') {
        animScale *= (0.6 + (0.4 * easeOvershoot));
        animAlpha = Math.min(1, p * 2.5);
      } else if (caption.animation === 'fade') {
        animAlpha = easeOutCubic;
      }
    }

    // Exit Transition
    const exitDur = 0.30;
    const timeUntilEnd = caption.end - curTime;
    if (timeUntilEnd >= 0 && timeUntilEnd < exitDur && caption.exitAnimation) {
      const pExit = Math.max(0, Math.min(1, timeUntilEnd / exitDur));
      animAlpha *= pExit;
      if (caption.exitAnimation === 'blurfade' && 'filter' in ctx) {
        const blurPx = ((1 - pExit) * 14 * scaleFactor).toFixed(1);
        ctx.filter = `blur(${blurPx}px)`;
      } else if (caption.exitAnimation === 'scaledown') {
        animScale *= (0.7 + (0.3 * pExit));
      } else if (caption.exitAnimation === 'pos') {
        animOffsetY -= (1 - pExit) * 40 * scaleFactor;
      }
    }

    ctx.globalAlpha = animAlpha;
    ctx.translate(posX, posY + animOffsetY);
    if (animRotation !== 0) ctx.rotate(animRotation);
    if (animScale !== 1.0) ctx.scale(animScale, animScale);
    ctx.translate(-posX, -posY);

    // Word wrapping
    const maxTextWidth = canvasWidth * 0.85;
    const words = displayText.split(' ');
    const lines = [];
    let currentLine = words[0] || '';

    for (let i = 1; i < words.length; i++) {
      const testLine = currentLine + ' ' + words[i];
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxTextWidth) {
        lines.push(currentLine);
        currentLine = words[i];
      } else {
        currentLine = testLine;
      }
    }
    lines.push(currentLine);

    const lineHeight = fontSize * 1.35;
    const totalBlockHeight = lines.length * lineHeight;
    const startY = posY - (totalBlockHeight / 2) + (lineHeight / 2);

    // Draw background bubble if enabled
    if (caption.hasBubble && caption.bubbleColor && caption.bubbleColor !== 'transparent') {
      let maxLineWidth = 0;
      lines.forEach(l => {
        const w = ctx.measureText(l).width;
        if (w > maxLineWidth) maxLineWidth = w;
      });

      const padX = 20 * scaleFactor;
      const padY = 12 * scaleFactor;
      const bWidth = maxLineWidth + (padX * 2);
      const bHeight = totalBlockHeight + (padY * 2);
      const bX = posX - (bWidth / 2);
      const bY = posY - (bHeight / 2);
      const bRadius = (caption.bubbleRadius || 12) * scaleFactor;

      ctx.fillStyle = caption.bubbleColor;
      this.drawRoundedRect(ctx, bX, bY, bWidth, bHeight, bRadius);
      ctx.fill();
    }

    // Render Text Lines
    let wordIdxCounter = 0;
    const hasWordTiming = caption.words && caption.words.length > 0 && 
      (caption.animation === 'karaoke' || caption.animation === 'pop' || caption.animation === 'bounce');

    lines.forEach((line, lineIdx) => {
      const lineY = startY + (lineIdx * lineHeight);

      // Shadow
      if (caption.shadowBlur > 0) {
        ctx.shadowColor = caption.shadowColor || 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = caption.shadowBlur * scaleFactor;
        ctx.shadowOffsetX = (caption.shadowX || 0) * scaleFactor;
        ctx.shadowOffsetY = (caption.shadowY !== undefined ? caption.shadowY : 2) * scaleFactor;
      } else {
        ctx.shadowColor = 'transparent';
      }

      if (hasWordTiming) {
        const lineWords = line.split(' ');
        const spaceWidth = ctx.measureText(' ').width;
        let totalLineWidth = 0;
        const wordWidths = lineWords.map(w => {
          const wWidth = ctx.measureText(w).width;
          totalLineWidth += wWidth;
          return wWidth;
        });
        totalLineWidth += Math.max(0, lineWords.length - 1) * spaceWidth;

        let curX = posX - (totalLineWidth / 2);
        const prevAlign = ctx.textAlign;
        ctx.textAlign = 'left';

        lineWords.forEach((word, wIdx) => {
          const wordObj = caption.words[wordIdxCounter];
          wordIdxCounter++;

          const isWordActive = wordObj && curTime >= wordObj.start && curTime <= wordObj.end;

          // Box Marker Highlight behind active word
          if (isWordActive && caption.highlightStyle === 'box') {
            const wWidth = wordWidths[wIdx];
            ctx.save();
            ctx.fillStyle = caption.highlightColor || '#ffe600';
            this.drawRoundedRect(ctx, curX - 4 * scaleFactor, lineY - fontSize * 0.55, wWidth + 8 * scaleFactor, fontSize * 1.1, 4 * scaleFactor);
            ctx.fill();
            ctx.restore();
          }

          // Stroke
          if (caption.strokeWidth > 0 && caption.strokeColor && caption.strokeColor !== 'transparent') {
            ctx.strokeStyle = caption.strokeColor;
            ctx.lineWidth = caption.strokeWidth * scaleFactor * 2;
            ctx.lineJoin = 'round';
            ctx.strokeText(word, curX, lineY);
          }

          // Fill (highlight active word)
          if (isWordActive) {
            ctx.fillStyle = caption.highlightStyle === 'box' ? '#05070d' : (caption.highlightColor || '#ffe600');
          } else if (caption.textGradient) {
            const grad = ctx.createLinearGradient(0, lineY - fontSize * 0.8, 0, lineY + fontSize * 0.2);
            if (caption.textGradient.includes('1e40af')) {
              grad.addColorStop(0, '#ffffff');
              grad.addColorStop(0.55, '#38bdf8');
              grad.addColorStop(1, '#1e40af');
            } else {
              grad.addColorStop(0, '#ffffff');
              grad.addColorStop(0.45, '#f97316');
              grad.addColorStop(1, '#dc2626');
            }
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = caption.color || '#ffffff';
          }
          ctx.fillText(word, curX, lineY);

          curX += wordWidths[wIdx] + spaceWidth;
        });

        ctx.textAlign = prevAlign;
      } else {
        // 3D Comic Depth Underlay
        if (caption.has3D || caption.threeDExtrusion) {
          const depth = (caption.threeDDepth || 4) * scaleFactor;
          ctx.save();
          ctx.fillStyle = '#000000';
          for (let d = 1; d <= depth; d++) {
            ctx.fillText(line, posX + d, lineY + d);
          }
          ctx.restore();
        }

        // Full Line Rendering
        if (caption.strokeWidth > 0 && caption.strokeColor && caption.strokeColor !== 'transparent') {
          ctx.strokeStyle = caption.strokeColor;
          ctx.lineWidth = caption.strokeWidth * scaleFactor * 2;
          ctx.lineJoin = 'round';
          ctx.strokeText(line, posX, lineY);
        }

        if (caption.textGradient) {
          const grad = ctx.createLinearGradient(0, lineY - fontSize * 0.8, 0, lineY + fontSize * 0.2);
          if (caption.textGradient.includes('1e40af')) {
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.55, '#38bdf8');
            grad.addColorStop(1, '#1e40af');
          } else {
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.45, '#f97316');
            grad.addColorStop(1, '#dc2626');
          }
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = caption.color || '#ffffff';
        }
        ctx.fillText(line, posX, lineY);
      }
    });

    ctx.restore();
  }

  renderWatermark(ctx, canvasWidth, canvasHeight) {
    ctx.save();
    const scaleFactor = canvasWidth / 720;
    const padding = 18 * scaleFactor;
    const text = 'Gana Studio ✨';
    const fontSize = Math.round(13 * scaleFactor);

    ctx.font = `700 ${fontSize}px 'Plus Jakarta Sans', sans-serif`;
    const textWidth = ctx.measureText(text).width;
    const boxWidth = textWidth + 24 * scaleFactor;
    const boxHeight = 26 * scaleFactor;

    const x = canvasWidth - boxWidth - padding;
    const y = padding;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    this.drawRoundedRect(ctx, x, y, boxWidth, boxHeight, 13 * scaleFactor);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + boxWidth / 2, y + boxHeight / 2);
    ctx.restore();
  }

  drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

window.VideoExporter = VideoExporter;
