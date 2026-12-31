const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..', '..');
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const privacyHtml = fs.readFileSync(path.join(rootDir, 'privacy.html'), 'utf8');
const adminHtml = fs.readFileSync(path.join(rootDir, 'admin.html'), 'utf8');
const studioHtml = fs.readFileSync(path.join(rootDir, 'studio-v2.html'), 'utf8');
const brandCss = fs.readFileSync(path.join(rootDir, 'css', 'gana-brand.css'), 'utf8');
const { DashboardController } = require(path.join(rootDir, 'js', 'dashboard.js'));

function createFakeElement(tag = 'div') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    style: {},
    dataset: {},
    value: '',
    textContent: '',
    _innerHTML: '',
    focused: false,
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      const evt = {
        target: el,
        currentTarget: el,
        defaultPrevented: false,
        stopPropagation() {},
        preventDefault() { this.defaultPrevented = true; },
        ...event
      };
      for (const fn of listeners.get(evt.type) || []) {
        fn(evt);
      }
    },
    focus() { el.focused = true; },
    closest(selector) {
      if (selector === '.project-kebab-wrap' && el._inKebabWrap) return el;
      return null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      if (el._queryMap && el._queryMap[sel]) return el._queryMap[sel];
      const matches = [];
      for (const child of children) {
        if (child._queryMap && child._queryMap[sel]) {
          matches.push(...child._queryMap[sel]);
        }
      }
      return matches;
    },
    get children() { return children; },
    set innerHTML(val) {
      el._innerHTML = val;
      if (val === '') children.length = 0;
    },
    get innerHTML() { return el._innerHTML; }
  };

  Object.defineProperty(el, 'className', {
    get() { return [...classes].join(' '); },
    set(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    }
  });

  return el;
}

function createFakeDomForDashboard() {
  const grid = createFakeElement('div');
  const countEl = createFakeElement('span');
  const banner = createFakeElement('div');
  const searchInput = createFakeElement('input');
  const docListeners = new Map();

  const doc = {
    createElement(tag) {
      const card = createFakeElement(tag);
      const thumb = createFakeElement('div');
      const title = createFakeElement('h3');
      const kebabBtn = createFakeElement('button');
      kebabBtn.setAttribute('aria-expanded', 'false');
      kebabBtn._inKebabWrap = true;
      const menuEl = createFakeElement('div');
      menuEl.style.display = 'none';
      const openBtn = createFakeElement('button');
      const renameBtn = createFakeElement('button');
      const dupBtn = createFakeElement('button');
      const deleteBtn = createFakeElement('button');

      card._queryMap = {
        '.open-proj-btn, .project-thumbnail, .project-title': [openBtn, thumb, title],
        '.proj-kebab-btn': [kebabBtn],
        '.project-card-menu': [menuEl],
        '.rename-proj-btn': [renameBtn],
        '.dup-proj-btn': [dupBtn],
        '.delete-proj-btn': [deleteBtn]
      };
      return card;
    },
    getElementById(id) {
      if (id === 'projectsGrid') return grid;
      if (id === 'dashboardProjectCount') return countEl;
      if (id === 'dashboardSyncBanner') return banner;
      if (id === 'dashboardSearchInput') return searchInput;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-dashboard-filter]') return [];
      return grid.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      docListeners.set(type, list.filter(f => f !== fn));
    },
    dispatchEvent(event) {
      const evt = {
        target: createFakeElement('body'),
        preventDefault() {},
        ...event
      };
      for (const fn of docListeners.get(evt.type) || []) {
        fn(evt);
      }
    }
  };

  return { doc, grid, countEl, searchInput };
}

test('privacy.html exists, fixes index.html footer link, and preserves Gana brand identity', () => {
  assert.ok(indexHtml.includes('href="privacy.html"'), 'index.html must link to privacy.html');
  assert.ok(privacyHtml.includes('<title>Privacy Policy — Gana Captions Studio</title>'));
  assert.ok(privacyHtml.includes('#FFFFFF') && privacyHtml.includes('#EFF6FF') && privacyHtml.includes('#2563EB') && privacyHtml.includes('#0F172A'));
  assert.ok(privacyHtml.includes('paid-plan media is retained for up to 98 days'), 'privacy policy must disclose paid-plan retention');
  assert.ok(privacyHtml.includes('White, Blue &amp; Orange Privacy Center'), 'privacy footer must use the official Gana palette wording');
  assert.ok(privacyHtml.includes('ElevenLabs Scribe'), 'privacy page must identify the active customer speech provider');
  assert.doesNotMatch(adminHtml, /text-white|#00E5B8/, 'light Admin UI must use readable ink and Gana blue, not white-on-white or mint accents');
  assert.doesNotMatch(studioHtml, /#00E5B8|#00C2A8|#FF9F1C|#FFB454/, 'Studio must not contain legacy mint/amber brand accents');
  assert.doesNotMatch(brandCss, /#editorView/, 'shared brand CSS must not override the editor theme');
  assert.ok(studioHtml.includes('css/studio-v2-capcut.css') && fs.existsSync(path.join(rootDir, 'css', 'studio-v2-capcut.css')), 'Studio V2 must load its dedicated dark editor theme');
  assert.doesNotMatch(indexHtml, /#00E5B8/, 'landing page must not use legacy mint accent');
  assert.ok(privacyHtml.includes('href="index.html"'), 'privacy.html must link back to index.html');
  assert.ok(privacyHtml.includes('href="/studio-v2"'), 'privacy.html must link to /studio-v2');
  assert.ok(fs.existsSync(path.join(rootDir, 'assets', 'gana-logo.png')), 'favicon/logo asset must exist');
  const loadingGifPath = path.join(rootDir, 'assets', 'gana-loading.gif');
  assert.ok(fs.existsSync(loadingGifPath), 'approved assets/gana-loading.gif must exist');
  const gifHeader = fs.readFileSync(loadingGifPath).subarray(0, 4).toString('ascii');
  assert.equal(gifHeader, 'GIF8', 'assets/gana-loading.gif must be a valid GIF file');
  const dashboardSrc = fs.readFileSync(path.join(rootDir, 'js', 'dashboard.js'), 'utf8');
  assert.ok(dashboardSrc.includes('assets/gana-loading.gif'), 'js/dashboard.js must wire assets/gana-loading.gif for loading state');
  assert.doesNotMatch(privacyHtml, /Google Drive|Gana Cloud|Drive sync|drive\.file|BYOS|Bring Your Own Storage/i);
});

test('index.html has responsive navigation and footer links', () => {
  assert.ok(indexHtml.includes('aria-label="Primary navigation"'));
  assert.ok(indexHtml.includes('aria-label="Section navigation"'));
  assert.ok(indexHtml.includes('aria-label="Footer navigation"'));
  assert.ok(indexHtml.includes('href="#templatesRing"'));
  assert.ok(indexHtml.includes('href="#roughCut"'));
  assert.ok(indexHtml.includes('href="#nleIntegrations"'));
});

test('DashboardController dropdown dismisses on outside click and Escape, and runs project actions cleanly', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevPrompt = global.prompt;
  const prevConfirm = global.confirm;

  const { doc, grid, searchInput } = createFakeDomForDashboard();
  global.document = doc;
  global.window = { showToast() {}, switchView() {} };

  const projects = [
    { id: 'p1', title: 'Alpha Reel', duration: 30, captions: [{ text: 'hi' }], updatedAt: '2026-12-29T10:00:00Z' },
    { id: 'p2', title: 'Beta Short', duration: 15, captions: [], updatedAt: '2026-12-29T09:00:00Z' }
  ];
  const calls = { renamed: null, duplicated: null, deleted: null };
  const store = {
    getAllProjects: () => projects,
    async renameProject(id, name) { calls.renamed = { id, name }; },
    async duplicateProject(id) { calls.duplicated = id; return { id: 'p3', title: 'Alpha Reel (Copy)' }; },
    async deleteProject(id) { calls.deleted = id; },
    async setCurrentProject() {}
  };

  const controller = new DashboardController({ store });
  try {
    controller.initEvents();
    controller.render();

    assert.equal(grid.children.length, 2);
    const card1 = grid.children[0];
    const kebab1 = card1.querySelector('.proj-kebab-btn');
    const menu1 = card1.querySelector('.project-card-menu');

    // Open menu on card 1
    kebab1.dispatchEvent({ type: 'click' });
    assert.equal(menu1.style.display, 'flex');
    assert.equal(kebab1.getAttribute('aria-expanded'), 'true');

    // Escape closes menu and restores focus
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(menu1.style.display, 'none');
    assert.equal(kebab1.getAttribute('aria-expanded'), 'false');
    assert.equal(kebab1.focused, true);

    // Re-open and dismiss via outside click
    kebab1.dispatchEvent({ type: 'click' });
    assert.equal(menu1.style.display, 'flex');
    doc.dispatchEvent({ type: 'click' });
    assert.equal(menu1.style.display, 'none');
    assert.equal(kebab1.getAttribute('aria-expanded'), 'false');

    // Project actions: Rename, Duplicate, Delete
    global.prompt = () => 'Alpha Reel v2';
    await card1.querySelector('.rename-proj-btn').dispatchEvent({ type: 'click' });
    assert.deepEqual(calls.renamed, { id: 'p1', name: 'Alpha Reel v2' });

    await card1.querySelector('.dup-proj-btn').dispatchEvent({ type: 'click' });
    assert.equal(calls.duplicated, 'p1');

    global.confirm = () => true;
    await card1.querySelector('.delete-proj-btn').dispatchEvent({ type: 'click' });
    assert.equal(calls.deleted, 'p1');

    // Search Escape clears filter
    searchInput.value = 'Alpha';
    searchInput.dispatchEvent({ type: 'input' });
    assert.equal(grid.children.length, 1);
    searchInput.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(searchInput.value, '');
    assert.equal(grid.children.length, 2);
  } finally {
    controller.destroy();
    global.document = prevDoc;
    global.window = prevWin;
    global.prompt = prevPrompt;
    global.confirm = prevConfirm;
  }
});
