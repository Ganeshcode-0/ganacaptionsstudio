(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GanaLoader = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GIF_SRC = 'assets/gana-loading.gif';
  const STATIC_SRC = 'assets/gana-logo.png?v=20261231b';
  const MODES = Object.freeze(['fullscreen', 'overlay', 'panel']);
  const SIZE_MAP = Object.freeze({
    sm: 28,
    md: 40,
    lg: 64,
    xl: 80
  });

  const STYLE_ID = 'gana-loader-styles';
  const FULLSCREEN_ID = 'ganaLoaderFullscreen';
  const OVERLAY_ID = 'ganaLoaderOverlay';

  function prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_) {
      return false;
    }
  }

  function resolveSize(size) {
    if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
      return Math.round(size);
    }
    return SIZE_MAP[size] || SIZE_MAP.lg;
  }

  function resolveAssetSrc() {
    return prefersReducedMotion() ? STATIC_SRC : GIF_SRC;
  }

  function normalizePercent(percent) {
    if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
    return Math.max(0, Math.min(100, Math.round(percent)));
  }

  function ensureStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.gana-loader-backdrop{position:fixed;inset:0;z-index:9450;display:flex;align-items:center;justify-content:center;padding:16px;}',
      '.gana-loader-backdrop--fullscreen{background:rgba(255,255,255,0.96);backdrop-filter:blur(6px);}',
      '.gana-loader-backdrop--overlay{background:rgba(15,23,42,0.58);backdrop-filter:blur(4px);}',
      '.gana-loader-backdrop.hidden{display:none!important;}',
      '.gana-loader-card{background:#FFFFFF;border:1px solid rgba(249,115,22,0.32);box-shadow:0 20px 50px rgba(15,23,42,0.16);border-radius:18px;padding:20px 24px;max-width:320px;width:100%;display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;color:#0F172A;font-family:Inter,system-ui,-apple-system,sans-serif;}',
      '.gana-loader-frame{background:#FFFFFF;border-radius:14px;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;}',
      '.gana-loader-img{display:block;width:100%;height:100%;object-fit:contain;background:#FFFFFF;}',
      '.gana-loader-msg{font-size:14px;font-weight:700;line-height:1.35;color:#0F172A;margin:0;}',
      '.gana-loader-detail{font-size:12px;font-weight:500;line-height:1.4;color:#475569;margin:0;}',
      '.gana-loader-pct{font-size:11px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#EA580C;}',
      '.gana-loader-bar-track{width:100%;height:6px;border-radius:999px;background:#E2E8F0;overflow:hidden;}',
      '.gana-loader-bar-fill{height:100%;border-radius:999px;background:#F97316;transition:width 150ms ease;}',
      '.gana-loader-panel{display:flex;align-items:center;gap:12px;background:#FFFFFF;border:1px solid rgba(249,115,22,0.28);border-radius:14px;padding:10px 14px;color:#0F172A;font-family:Inter,system-ui,-apple-system,sans-serif;box-shadow:0 6px 20px rgba(15,23,42,0.06);}',
      '.gana-loader-panel.hidden{display:none!important;}',
      '.gana-loader-panel-body{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px;}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  function resolveContainer(target) {
    if (typeof document === 'undefined') return null;
    if (!target) return null;
    if (typeof target === 'string') return document.querySelector(target);
    return target;
  }

  function createFrameElement(size, alt) {
    const px = resolveSize(size);
    const frame = document.createElement('span');
    frame.className = 'gana-loader-frame';
    frame.style.width = px + 'px';
    frame.style.height = px + 'px';

    const img = document.createElement('img');
    img.className = 'gana-loader-img';
    img.src = resolveAssetSrc();
    img.alt = typeof alt === 'string' ? alt : 'Loading Gana Studio';
    img.decoding = 'async';
    img.onerror = function () {
      this.onerror = null;
      this.src = STATIC_SRC;
    };
    frame.appendChild(img);
    return frame;
  }

  function applyContent(el, opts) {
    const msgEl = el.querySelector('[data-gana-loader-msg]');
    const detailEl = el.querySelector('[data-gana-loader-detail]');
    const pctEl = el.querySelector('[data-gana-loader-pct]');
    const barTrackEl = el.querySelector('[data-gana-loader-bar-track]');
    const barFillEl = el.querySelector('[data-gana-loader-bar-fill]');

    if (msgEl && typeof opts.message === 'string') {
      msgEl.textContent = opts.message;
    }
    if (detailEl) {
      if (typeof opts.detail === 'string' && opts.detail.trim()) {
        detailEl.textContent = opts.detail;
        detailEl.classList.remove('hidden');
      } else if (opts.detail === '' || opts.detail === null) {
        detailEl.textContent = '';
        detailEl.classList.add('hidden');
      }
    }

    const pct = normalizePercent(opts.percent);
    if (pctEl && barTrackEl && barFillEl) {
      if (pct !== null) {
        pctEl.textContent = pct + '%';
        pctEl.classList.remove('hidden');
        barTrackEl.classList.remove('hidden');
        barFillEl.style.width = pct + '%';
      } else if (opts.percent === null || opts.percent === undefined) {
        pctEl.classList.add('hidden');
        barTrackEl.classList.add('hidden');
      }
    }
  }

  function ensureBackdropElement(mode) {
    ensureStyles();
    const isFullscreen = mode === 'fullscreen';
    const id = isFullscreen ? FULLSCREEN_ID : OVERLAY_ID;
    let el = document.getElementById(id);
    if (el) return el;

    el = document.createElement('div');
    el.id = id;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.className = 'gana-loader-backdrop ' + (isFullscreen ? 'gana-loader-backdrop--fullscreen' : 'gana-loader-backdrop--overlay') + ' hidden';

    const card = document.createElement('div');
    card.className = 'gana-loader-card';
    card.appendChild(createFrameElement('lg', 'Loading Gana Studio'));

    const msg = document.createElement('p');
    msg.className = 'gana-loader-msg';
    msg.setAttribute('data-gana-loader-msg', '');
    msg.textContent = 'Loading Gana Studio…';
    card.appendChild(msg);

    const detail = document.createElement('p');
    detail.className = 'gana-loader-detail hidden';
    detail.setAttribute('data-gana-loader-detail', '');
    card.appendChild(detail);

    const pct = document.createElement('span');
    pct.className = 'gana-loader-pct hidden';
    pct.setAttribute('data-gana-loader-pct', '');
    card.appendChild(pct);

    const track = document.createElement('div');
    track.className = 'gana-loader-bar-track hidden';
    track.setAttribute('data-gana-loader-bar-track', '');
    const fill = document.createElement('div');
    fill.className = 'gana-loader-bar-fill';
    fill.setAttribute('data-gana-loader-bar-fill', '');
    fill.style.width = '0%';
    track.appendChild(fill);
    card.appendChild(track);

    el.appendChild(card);
    document.body.appendChild(el);
    return el;
  }

  function mountPanel(target, options) {
    const container = resolveContainer(target);
    if (!container) return null;
    ensureStyles();

    const opts = options || {};
    let panel = container.querySelector('[data-gana-loader-panel]');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'gana-loader-panel';
      panel.setAttribute('role', 'status');
      panel.setAttribute('aria-live', 'polite');
      panel.setAttribute('data-gana-loader-panel', '');
      panel.appendChild(createFrameElement(opts.size || 'md', opts.alt || 'Processing'));

      const body = document.createElement('div');
      body.className = 'gana-loader-panel-body';

      const msg = document.createElement('div');
      msg.className = 'gana-loader-msg';
      msg.setAttribute('data-gana-loader-msg', '');
      msg.textContent = opts.message || 'Processing…';
      body.appendChild(msg);

      const detail = document.createElement('div');
      detail.className = 'gana-loader-detail hidden';
      detail.setAttribute('data-gana-loader-detail', '');
      body.appendChild(detail);

      const track = document.createElement('div');
      track.className = 'gana-loader-bar-track hidden';
      track.setAttribute('data-gana-loader-bar-track', '');
      const fill = document.createElement('div');
      fill.className = 'gana-loader-bar-fill';
      fill.setAttribute('data-gana-loader-bar-fill', '');
      fill.style.width = '0%';
      track.appendChild(fill);
      body.appendChild(track);

      panel.appendChild(body);

      const pct = document.createElement('span');
      pct.className = 'gana-loader-pct hidden';
      pct.setAttribute('data-gana-loader-pct', '');
      panel.appendChild(pct);

      container.innerHTML = '';
      container.appendChild(panel);
    }

    panel.classList.remove('hidden');
    applyContent(panel, opts);
    return panel;
  }

  function show(options) {
    if (typeof document === 'undefined') return null;
    const opts = options || {};
    const mode = MODES.includes(opts.mode) ? opts.mode : 'overlay';

    if (mode === 'panel') {
      return mountPanel(opts.target, opts);
    }

    const el = ensureBackdropElement(mode);
    const frame = el.querySelector('.gana-loader-frame');
    if (frame && opts.size) {
      const px = resolveSize(opts.size);
      frame.style.width = px + 'px';
      frame.style.height = px + 'px';
    }
    const img = el.querySelector('.gana-loader-img');
    if (img) {
      const expectedSrc = resolveAssetSrc();
      if (img.getAttribute('src') !== expectedSrc) {
        img.src = expectedSrc;
      }
    }
    applyContent(el, opts);
    el.classList.remove('hidden');
    return el;
  }

  function update(options) {
    if (typeof document === 'undefined') return null;
    const opts = options || {};
    if (opts.target) {
      const container = resolveContainer(opts.target);
      const panel = container ? container.querySelector('[data-gana-loader-panel]') : null;
      if (panel) {
        applyContent(panel, opts);
        return panel;
      }
    }
    const active = document.getElementById(FULLSCREEN_ID) || document.getElementById(OVERLAY_ID);
    if (active) {
      applyContent(active, opts);
    }
    return active;
  }

  function hide(target) {
    if (typeof document === 'undefined') return;
    if (target) {
      const container = resolveContainer(target);
      const panel = container ? container.querySelector('[data-gana-loader-panel]') : null;
      if (panel) {
        panel.classList.add('hidden');
        return;
      }
      if (container) {
        container.classList.add('hidden');
        return;
      }
    }
    [FULLSCREEN_ID, OVERLAY_ID].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });
  }

  return {
    GIF_SRC: GIF_SRC,
    STATIC_SRC: STATIC_SRC,
    MODES: MODES,
    SIZE_MAP: SIZE_MAP,
    resolveSize: resolveSize,
    resolveAssetSrc: resolveAssetSrc,
    prefersReducedMotion: prefersReducedMotion,
    createFrameElement: createFrameElement,
    mountPanel: mountPanel,
    show: show,
    update: update,
    hide: hide
  };
}));
