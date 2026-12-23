/**
 * Creator-only local font and animation asset library for Studio V2.
 * Assets stay in this browser profile; font/animation definitions are also
 * copied into the selected caption when applied so edits remain portable.
 */
(function initGanaCreatorAssets(globalScope) {
  const DB_NAME = 'GanaCreatorAssets';
  const DB_VERSION = 1;
  const STORE = 'assets';
  let dbPromise = null;
  const fontFaces = new Map();
  const animations = new Map();

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!globalScope.indexedDB) return reject(new Error('Browser local asset storage is unavailable.'));
      const req = globalScope.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Could not open local asset storage.'));
    });
    return dbPromise;
  }

  async function transact(mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      try { result = action(store); } catch (err) { reject(err); return; }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('Local asset storage transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('Local asset storage transaction was cancelled.'));
    });
  }

  async function putAsset(asset) {
    const record = {
      ...asset,
      updatedAt: new Date().toISOString()
    };
    await transact('readwrite', store => store.put(record));
    return record;
  }

  async function listAssets(kind) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result || []).filter(x => !kind || x.kind === kind));
      req.onerror = () => reject(req.error || new Error('Could not list creator assets.'));
    });
  }

  async function deleteAsset(id) {
    return transact('readwrite', store => store.delete(id));
  }

  async function loadFontAsset(asset) {
    if (!asset || asset.kind !== 'font' || !asset.blob) throw new Error('A valid uploaded font is required.');
    const family = asset.family || asset.name.replace(/\\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'Gana Uploaded Font';
    if (!fontFaces.has(asset.id)) {
      const face = new FontFace(family, await asset.blob.arrayBuffer());
      await face.load();
      document.fonts.add(face);
      fontFaces.set(asset.id, face);
    }
    return { id: asset.id, name: asset.name || family, family, css: "'" + family.replace(/'/g, '') + "', sans-serif" };
  }

  function validateAnimation(input) {
    const a = input || {};
    if (!a || typeof a !== 'object' || typeof a.name !== 'string' || !a.name.trim()) {
      throw new Error('Animation JSON needs a name.');
    }
    const durationMs = Number(a.durationMs || 500);
    if (!Number.isFinite(durationMs) || durationMs < 80 || durationMs > 10000) {
      throw new Error('Animation duration must be between 80 and 10000 milliseconds.');
    }
    if (!Array.isArray(a.keyframes) || a.keyframes.length < 2 || a.keyframes.length > 30) {
      throw new Error('Animation JSON needs 2–30 keyframes.');
    }
    const keyframes = a.keyframes.map((frame, index) => {
      const offset = Number(frame.offset ?? (index / (a.keyframes.length - 1)));
      if (!Number.isFinite(offset) || offset < 0 || offset > 1) throw new Error('Each keyframe offset must be between 0 and 1.');
      const clean = { offset };
      if (frame.opacity !== undefined) clean.opacity = Math.max(0, Math.min(1, Number(frame.opacity)));
      if (frame.transform !== undefined) clean.transform = String(frame.transform).slice(0, 180);
      if (frame.filter !== undefined) clean.filter = String(frame.filter).slice(0, 100);
      if (frame.easing !== undefined) clean.easing = String(frame.easing).slice(0, 60);
      return clean;
    }).sort((x, y) => x.offset - y.offset);
    return {
      name: a.name.trim().slice(0, 50),
      durationMs,
      easing: String(a.easing || 'ease-out').slice(0, 60),
      keyframes
    };
  }

  async function saveUploadedFont(file) {
    if (!file || !/\\.(ttf|otf|woff2?|)$/i.test(file.name) || file.size > 15 * 1024 * 1024 || file.size < 16) {
      throw new Error('Choose a valid TTF, OTF, WOFF or WOFF2 font under 15 MB.');
    }
    const id = 'font_' + (globalScope.crypto?.randomUUID?.() || Date.now());
    const record = await putAsset({ id, kind: 'font', name: file.name, family: file.name.replace(/\\.[^.]+$/, ''), mimeType: file.type || 'font/woff2', blob: file });
    return await loadFontAsset(record);
  }

  async function saveUploadedAnimation(file) {
    if (!file || file.size > 64 * 1024 || file.size < 2 || !/\\.json$/i.test(file.name)) {
      throw new Error('Choose an animation JSON file under 64 KB.');
    }
    let parsed;
    try { parsed = JSON.parse(await file.text()); } catch (_) { throw new Error('The animation file is not valid JSON.'); }
    const animation = validateAnimation(parsed);
    const id = 'anim_' + (globalScope.crypto?.randomUUID?.() || Date.now());
    await putAsset({ id, kind: 'animation', name: animation.name, animation });
    animations.set(id, animation);
    return { id, ...animation };
  }

  async function restoreAssets() {
    const all = await listAssets();
    for (const asset of all) {
      if (asset.kind === 'font') {
        try { await loadFontAsset(asset); } catch (err) { console.warn('Uploaded font could not be loaded:', err); }
      } else if (asset.kind === 'animation' && asset.animation) {
        try { animations.set(asset.id, validateAnimation(asset.animation)); } catch (_) {}
      }
    }
    return {
      fonts: all.filter(x => x.kind === 'font').map(x => ({ id: x.id, name: x.name, family: x.family, css: "'" + x.family + "', sans-serif" })),
      animations: all.filter(x => x.kind === 'animation').map(x => ({ id: x.id, ...x.animation }))
    };
  }

  function getAnimation(id) { return animations.get(id) || null; }
  function registerAnimation(animation) {
    const normalized = validateAnimation(animation);
    return normalized;
  }

  globalScope.GanaCreatorAssets = {
    listAssets, deleteAsset, loadFontAsset, saveUploadedFont, saveUploadedAnimation,
    restoreAssets, getAnimation, registerAnimation, validateAnimation
  };
})(typeof window !== 'undefined' ? window : globalThis);
