import { STRINGS, ALLERGENS, DIETS } from './i18n.js?v=4';

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem('dinewar:' + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('dinewar:' + key, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ *
 * State
 * ------------------------------------------------------------------ */
const params = new URLSearchParams(location.search);
const state = {
  lang: params.get('lang') === 'bm' ? 'bm' : store.get('lang', 'en'),
  menu: null,
  byId: new Map(),
  cat: 'all',
  query: '',
  prefs: store.get('prefs', { diet: [], avoid: [], hide: false }),
  favs: new Set(store.get('favs', [])),
  list: store.get('list', []),
  table: params.get('table') || store.get('table', ''),
  current: null, // { dish, sel, qty, note, editIndex }
};
if (params.get('table')) store.set('table', state.table);

/* ------------------------------------------------------------------ *
 * Text
 * ------------------------------------------------------------------ */
function t(key, vars) {
  let s = STRINGS[state.lang][key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
const L = (obj) => (obj && (obj[state.lang] ?? obj.en)) ?? '';
const money = (n) => `${state.menu?.restaurant.currency ?? 'RM'} ${n.toFixed(2)}`;
const joinList = (items) => {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ` ${t('and')} ` + items.at(-1);
};
const allergenName = (a) => t('allergen_' + a).toLowerCase();

function greeting() {
  const h = new Date().getHours();
  if (state.lang === 'bm') {
    if (h < 12) return t('greetMorning');
    if (h < 14) return t('greetAfternoon');
    if (h < 19) return t('greetEvening');
    return 'Selamat malam';
  }
  if (h < 12) return t('greetMorning');
  if (h < 18) return t('greetAfternoon');
  return t('greetEvening');
}

/* ------------------------------------------------------------------ *
 * Dish logic: options -> price, nutrition, allergens, diet
 * ------------------------------------------------------------------ */
function defaultSel(dish) {
  const sel = {};
  for (const g of dish.options || []) sel[g.id] = g.type === 'single' ? g.choices[0].id : [];
  return sel;
}

function chosen(dish, sel) {
  const out = [];
  for (const g of dish.options || []) {
    const v = sel[g.id];
    const ids = g.type === 'single' ? [v] : (v || []);
    for (const c of g.choices) if (ids.includes(c.id)) out.push({ group: g, choice: c });
  }
  return out;
}

function config(dish, sel) {
  const picks = chosen(dish, sel);
  let price = dish.price;
  const nutrition = { ...dish.nutrition };
  const allergens = new Set(dish.allergens);
  const diet = new Set(dish.diet);
  // single choices first (they swap ingredients), then add-ons
  const ordered = [...picks.filter((p) => p.group.type === 'single'), ...picks.filter((p) => p.group.type !== 'single')];
  for (const { choice: c } of ordered) {
    price += c.price || 0;
    for (const [k, v] of Object.entries(c.nutrition || {})) nutrition[k] = (nutrition[k] || 0) + v;
    (c.removeAllergens || []).forEach((a) => allergens.delete(a));
    (c.addAllergens || []).forEach((a) => allergens.add(a));
    (c.addDiet || []).forEach((d) => diet.add(d));
    (c.removeDiet || []).forEach((d) => diet.delete(d));
  }
  // Safety rules
  if (allergens.has('dairy') || allergens.has('egg')) diet.delete('vegan');
  if (diet.has('vegan')) diet.add('vegetarian');
  for (const k of Object.keys(nutrition)) nutrition[k] = Math.max(0, Math.round(nutrition[k]));
  return { price: Math.max(0, price), nutrition, allergens, diet };
}

/** What stops a configured dish from suiting the guest. */
function problems(cfg, prefs = state.prefs) {
  return {
    allergens: prefs.avoid.filter((a) => cfg.allergens.has(a)),
    diet: prefs.diet.filter((d) => !cfg.diet.has(d)),
  };
}
const problemCount = (p) => p.allergens.length + p.diet.length;

function issueText(p) {
  const parts = [];
  if (p.allergens.length) parts.push(t('notSuitable', { list: joinList(p.allergens.map(allergenName)) }));
  for (const d of p.diet) parts.push(t('notDiet', { diet: t('diet_' + d).toLowerCase() }));
  return parts.join(' · ');
}

const hasPrefs = () => state.prefs.diet.length + state.prefs.avoid.length > 0;

/** How well a dish fits the guest. Tries swapping single-choice options to make it fit. */
function fit(dish) {
  const base = defaultSel(dish);
  if (!hasPrefs()) return { kind: 'none', sel: base };
  if (!problemCount(problems(config(dish, base)))) return { kind: 'ok', sel: base };
  const singles = (dish.options || []).filter((g) => g.type === 'single');
  let best = null;
  const walk = (i, sel, changes) => {
    if (i === singles.length) {
      if (!problemCount(problems(config(dish, sel))) && (!best || changes < best.changes)) best = { sel: { ...sel }, changes };
      return;
    }
    const g = singles[i];
    for (const c of g.choices) {
      const prev = sel[g.id];
      sel[g.id] = c.id;
      walk(i + 1, sel, changes + (c.id === base[g.id] ? 0 : 1));
      sel[g.id] = prev;
    }
  };
  walk(0, { ...base }, 0);
  if (best) return { kind: 'adjust', sel: best.sel };
  return { kind: 'no', sel: base, issues: problems(config(dish, base)) };
}

function changedChoiceLabels(dish, sel) {
  const base = defaultSel(dish);
  return (dish.options || [])
    .filter((g) => g.type === 'single' && sel[g.id] !== base[g.id])
    .map((g) => L(g.choices.find((c) => c.id === sel[g.id]).label).toLowerCase());
}

/* ------------------------------------------------------------------ *
 * Icons (inline, stroke-based)
 * ------------------------------------------------------------------ */
const ICON = {
  cube: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>',
  heart: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  check: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  alert: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.5 20h19L12 4z"/><path d="M12 10v4.5M12 17.5h.01"/></svg>',
  swap: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  clock: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  flame: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.6-5.3 3.6-8.3.9 1.6 2 2.5 3 2.8-.2-2.5.7-4.6 2.4-6.3.2 3.7 4 5.7 4 11 0 4-2.7 7-6.5 7z"/></svg>',
  bowl: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z"/><path d="M9 20.5h6"/></svg>',
  minus: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>',
  plus: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>',
  trash: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>',
  pencil: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 1-4L16 5l3 3L8 19l-4 1z"/></svg>',
};

/* ------------------------------------------------------------------ *
 * Static text
 * ------------------------------------------------------------------ */
function applyStaticText() {
  document.documentElement.lang = state.lang === 'bm' ? 'ms' : 'en';
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  $$('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
  $('[data-i18n="greet"]').textContent = greeting();
  $$('.lang__btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)));
  if (state.menu) {
    const r = state.menu.restaurant;
    $('[data-brand-name]').textContent = r.name;
    $('[data-brand-tag]').textContent = L(r.tagline);
    $('[data-halal]').textContent = L(r.halalNote);
  }
  const pill = $('#tablePill');
  pill.hidden = !state.table;
  pill.textContent = `${t('table')} ${state.table}`;
}

/* ------------------------------------------------------------------ *
 * Menu list
 * ------------------------------------------------------------------ */
function renderTabs() {
  const cats = [{ id: 'all', label: t('all') }, ...state.menu.categories.map((c) => ({ id: c.id, label: L(c.name) }))];
  if (state.favs.size) cats.push({ id: 'saved', label: t('favourites') });
  if (!cats.some((c) => c.id === state.cat)) state.cat = 'all';
  $('#tabs').innerHTML = cats.map((c) => `
    <button type="button" class="tab" data-cat="${c.id}" aria-pressed="${c.id === state.cat}">${esc(c.label)}</button>`).join('');
}

function matchesQuery(dish) {
  const q = state.query.trim().toLowerCase();
  if (!q) return true;
  const hay = [L(dish.name), L(dish.short), ...(dish.ingredients[state.lang] || dish.ingredients.en)].join(' ').toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

function cardHTML(dish) {
  const f = fit(dish);
  const cfg = config(dish, f.sel);
  const tags = (dish.tags || []).map((tg) => `<span class="tag">${esc(t('tag_' + tg))}</span>`).join('');
  let fitHTML = '';
  if (f.kind === 'ok') fitHTML = `<span class="fit-badge fit-badge--ok">${ICON.check}${esc(t('suits'))}</span>`;
  else if (f.kind === 'adjust') fitHTML = `<span class="fit-badge fit-badge--adj">${ICON.swap}${esc(t('canAdjust'))}</span>`;
  else if (f.kind === 'no') {
    fitHTML = `<span class="fit-badge fit-badge--no">${ICON.alert}${esc(issueText(f.issues))}</span>`;
  }
  const diet = cfg.diet.has('vegan') ? t('diet_vegan') : cfg.diet.has('vegetarian') ? t('diet_vegetarian') : '';
  return `
  <article class="card${f.kind === 'no' ? ' card--dim' : ''}">
    <button type="button" class="card__hit" data-open="${dish.id}" aria-label="${esc(L(dish.name))}, ${esc(money(cfg.price))}"></button>
    <div class="card__media">
      <img src="${esc(dish.poster)}" alt="" loading="lazy" decoding="async" width="320" height="320">
      <span class="card__3d">${ICON.cube}${esc(t('view3d'))} · ${esc(t('viewAr'))}</span>
      ${state.favs.has(dish.id) ? `<span class="card__fav" aria-hidden="true">${ICON.heart}</span>` : ''}
    </div>
    <div class="card__body">
      <div class="card__tags">${tags}</div>
      <h3 class="card__name">${esc(L(dish.name))}</h3>
      <p class="card__short">${esc(L(dish.short))}</p>
      <p class="card__meta">
        <span>${cfg.nutrition.kcal} ${esc(t('kcal'))}</span>
        ${diet ? `<span>${esc(diet)}</span>` : ''}
      </p>
      ${fitHTML}
      <p class="card__price">${esc(money(cfg.price))}</p>
    </div>
  </article>`;
}

function renderMenu() {
  const menu = $('#menu');
  const dishes = state.menu.dishes.filter((d) => {
    if (state.cat === 'saved' && !state.favs.has(d.id)) return false;
    if (state.cat !== 'all' && state.cat !== 'saved' && d.category !== state.cat) return false;
    if (!matchesQuery(d)) return false;
    if (state.prefs.hide && hasPrefs() && fit(d).kind === 'no') return false;
    return true;
  });

  if (!dishes.length) {
    menu.innerHTML = `<div class="empty"><p>${esc(t('noResults'))}</p>${hasPrefs() ? `<button type="button" class="btn btn--ghost" data-reset-prefs>${esc(t('resetFilters'))}</button>` : ''}</div>`;
    return;
  }

  const groups = state.cat === 'all'
    ? state.menu.categories.map((c) => ({ c, items: dishes.filter((d) => d.category === c.id) })).filter((g) => g.items.length)
    : [{ c: null, items: dishes }];

  menu.innerHTML = groups.map(({ c, items }) => `
    <section class="menu__group">
      ${c ? `<h2 class="menu__heading">${esc(L(c.name))}</h2>` : ''}
      <div class="grid">${items.map(cardHTML).join('')}</div>
    </section>`).join('');
}

function renderPrefSummary() {
  const el = $('#prefSummary');
  const count = state.prefs.diet.length + state.prefs.avoid.length;
  const badge = $('#prefCount');
  badge.hidden = !count;
  badge.textContent = count;
  if (!count) { el.hidden = true; return; }
  const parts = [
    ...state.prefs.diet.map((d) => t('diet_' + d).toLowerCase()),
    ...state.prefs.avoid.map((a) => (state.lang === 'bm' ? 'tanpa ' : 'no ') + allergenName(a)),
  ];
  el.textContent = t('prefSummary', { list: parts.join(', ') });
  el.hidden = false;
}

function renderAll() {
  applyStaticText();
  renderTabs();
  renderPrefSummary();
  renderMenu();
  renderListBar();
}

/* ------------------------------------------------------------------ *
 * Overlays: open/close, focus, scroll lock
 * ------------------------------------------------------------------ */
const stack = [];
function openLayer(el, { scrim = true } = {}) {
  const prevFocus = document.activeElement;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-open'));
  stack.push({ el, prevFocus, scrim });
  if (scrim) { $('#scrim').hidden = false; requestAnimationFrame(() => $('#scrim').classList.add('is-open')); }
  document.body.classList.add('locked');
  const focusable = el.querySelector('[data-autofocus]') || el.querySelector('button, [href], input, textarea, [tabindex]:not([tabindex="-1"])');
  focusable?.focus({ preventScroll: true });
}

function closeLayer(el) {
  const i = stack.findIndex((s) => s.el === el);
  if (i === -1) return;
  const [{ prevFocus }] = stack.splice(i, 1);
  el.classList.remove('is-open');
  const done = () => { if (!el.classList.contains('is-open')) el.hidden = true; };
  reducedMotion ? done() : setTimeout(done, 260);
  if (!stack.some((s) => s.scrim)) {
    $('#scrim').classList.remove('is-open');
    setTimeout(() => { if (!stack.some((s) => s.scrim)) $('#scrim').hidden = true; }, 260);
  }
  if (!stack.length) document.body.classList.remove('locked');
  prevFocus?.focus?.({ preventScroll: true });
}

const topLayer = () => stack.at(-1)?.el;

/* ------------------------------------------------------------------ *
 * Toast
 * ------------------------------------------------------------------ */
let toastTimer;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button" class="toast__btn">${esc(action.label)}</button>` : ''}`;
  if (action) $('.toast__btn', el).onclick = () => { action.run(); el.classList.remove('is-open'); };
  el.classList.add('is-open');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-open'), action ? 5000 : 2800);
}

/* ------------------------------------------------------------------ *
 * 3D viewer
 * ------------------------------------------------------------------ */
let mvReady;
function loadModelViewer() {
  mvReady ??= import('../vendor/model-viewer.min.js').then(() => customElements.whenDefined('model-viewer'));
  return mvReady;
}

let viewer;
function getViewer() {
  if (viewer) return viewer;
  viewer = document.createElement('model-viewer');
  const attrs = {
    'camera-controls': '',
    'touch-action': 'pan-y',
    'auto-rotate': '',
    'auto-rotate-delay': '1200',
    'rotation-per-second': '16deg',
    'interaction-prompt': 'none',
    'shadow-intensity': '1',
    'shadow-softness': '0.85',
    exposure: '1.05',
    'tone-mapping': 'neutral',
    'environment-image': 'neutral',
    'camera-orbit': '25deg 62deg auto',
    'max-camera-orbit': 'auto 88deg auto',
    'min-field-of-view': '18deg',
    ar: '',
    'ar-modes': 'webxr scene-viewer quick-look',
    'ar-scale': 'fixed',
    'ar-placement': 'floor',
    'xr-environment': '',
    loading: 'eager',
  };
  for (const [k, v] of Object.entries(attrs)) viewer.setAttribute(k, v);
  // Hide the built-in AR button; we use our own, larger call to action.
  viewer.innerHTML = `<span slot="ar-button" hidden></span><div slot="progress-bar" class="mv-progress"><span></span></div>
    <div class="arx" id="arx">
      <div class="arx__card">
        <div class="arx__head">
          <button type="button" class="arx__nav" data-arx="prev" aria-label="Previous dish"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button>
          <div class="arx__title"><p class="arx__name" id="arxName"></p><p class="arx__meta" id="arxMeta"></p></div>
          <button type="button" class="arx__nav" data-arx="next" aria-label="Next dish"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
        </div>
        <div class="arx__tabs" role="tablist">
          <button type="button" class="arx__tab" data-arx-tab="nutrition" aria-selected="false"></button>
          <button type="button" class="arx__tab" data-arx-tab="allergens" aria-selected="false"></button>
        </div>
        <div class="arx__panel" id="arxPanel" hidden></div>
        <button type="button" class="arx__add" data-arx="add"><span id="arxAddLabel"></span><span id="arxAddPrice"></span></button>
      </div>
    </div>`;
  const arx = $('#arx', viewer);
  // Taps on the panel must not place or move the dish in AR.
  arx.addEventListener('beforexrselect', (e) => e.preventDefault());
  arx.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !state.current) return;
    if (b.dataset.arxTab) {
      arxTab = arxTab === b.dataset.arxTab ? null : b.dataset.arxTab;
      renderAROverlay();
    } else if (b.dataset.arx === 'add') {
      addCurrentToList({ close: false });
      b.classList.add('is-done');
      setTimeout(() => b.classList.remove('is-done'), 1400);
    } else if (b.dataset.arx === 'prev' || b.dataset.arx === 'next') {
      const ids = state.menu.dishes.map((d) => d.id);
      const i = ids.indexOf(state.current.dish.id);
      const next = ids[(i + (b.dataset.arx === 'next' ? 1 : ids.length - 1)) % ids.length];
      history.replaceState(null, '', `#/dish/${next}`);
      openDish(next);
    }
  });
  viewer.addEventListener('quick-look-button-tapped', () => {
    if (state.current) addCurrentToList({ close: false });
  });

  viewer.addEventListener('progress', (e) => {
    const p = e.detail.totalProgress;
    const bar = $('.mv-progress', viewer);
    bar.style.setProperty('--p', p);
    bar.classList.toggle('is-done', p >= 1);
  });
  viewer.addEventListener('load', () => {
    updateSizeChip();
    $('#arBtn').classList.remove('is-waiting');
  });
  viewer.addEventListener('camera-change', (e) => {
    if (e.detail.source === 'user-interaction') $('#stageHint').classList.add('is-hidden');
  });
  viewer.addEventListener('ar-status', (e) => {
    if (e.detail.status === 'session-started') toast(t('arTip'));
    if (e.detail.status === 'failed') toast(t('arFailed'));
  });
  $('#viewerSlot').append(viewer);
  return viewer;
}

function updateSizeChip() {
  const chip = $('#sizeChip');
  try {
    const d = viewer.getDimensions();
    const cm = (m) => Math.round(m * 100);
    const w = cm(d.x), depth = cm(d.z), h = cm(d.y);
    chip.textContent = `${t('trueSize')} · ${w} × ${depth} × ${h} cm`;
    chip.hidden = false;
  } catch { chip.hidden = true; }
}

const isTouchDevice = () => matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Builds the Quick Look banner for the dish as the guest has configured it. */
function quickLookHash() {
  const c = state.current;
  const cfg = currentConfig();
  const n = cfg.nutrition;
  const contains = ALLERGENS.filter((a) => cfg.allergens.has(a));
  const issues = problems(cfg);
  const data = {
    lang: state.lang,
    n: L(c.dish.name),
    p: money(cfg.price),
    m: [`${n.kcal}|kcal`, `${n.protein} g|${t('protein')}`, `${n.carbs} g|${t('carbsShort')}`, `${n.fat} g|${t('fat')}`].join('~'),
    cl: t('contains') + ':',
    a: contains.map((a) => t('allergen_' + a).toLowerCase()).join(','),
    h: issues.allergens.map((a) => t('allergen_' + a).toLowerCase()).join(','),
    af: t('noneListed'),
    cta: t('arAddShort'),
  };
  if (hasPrefs()) {
    const changed = changedChoiceLabels(c.dish, c.sel);
    if (problemCount(issues)) {
      data.fit = 'no';
      data.ft = issues.diet.length && !issues.allergens.length ? issueText(issues) : t('notForYou');
    } else if (changed.length) { data.fit = 'adj'; data.ft = t('adjustedShort'); }
    else { data.fit = 'ok'; data.ft = t('suits'); }
  }
  // Quick Look splits the banner link at every "&", so all details travel
  // as one URL-safe base64 value.
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  const packed = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const banner = new URL('ar-banner.html', location.href);
  banner.search = `?d=${packed}`;
  banner.hash = '';
  return `#custom=${encodeURIComponent(banner.toString())}&customHeight=large`;
}

async function startAR() {
  // Call activateAR() straight from the tap when we can: iOS only opens
  // Quick Look from a direct user gesture.
  if (viewer && viewer.canActivateAR) {
    if (isIOS() && state.current) {
      // Apple's documented route: a hosted .usdz with the banner in its URL fragment.
      const d = state.current.dish;
      if (d.iosModel) viewer.setAttribute('ios-src', d.iosModel + quickLookHash());
      else viewer.setAttribute('src', d.model + quickLookHash());
    }
    toast(t('arStarting'));
    viewer.activateAR();
    return;
  }
  await loadModelViewer();
  const mv = getViewer();
  if (mv.canActivateAR) {
    toast(t('arStarting'));
    mv.activateAR();
    return;
  }
  if (isTouchDevice() && !mv.loaded) {
    // Model still loading on a phone: try again once it is ready.
    $('#arBtn').classList.add('is-waiting');
    mv.addEventListener('load', () => { if (mv.canActivateAR) mv.activateAR(); else showQR(); }, { once: true });
    return;
  }
  showQR();
}

async function showQR() {
  const { default: qrcode } = await import('../vendor/qrcode.mjs');
  const qr = qrcode(0, 'M');
  qr.addData(location.href);
  qr.make();
  $('#qrBox').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  openLayer($('#qrSheet'));
}

/* ------------------------------------------------------------------ *
 * Dish detail
 * ------------------------------------------------------------------ */
async function openDish(id, { sel, qty = 1, note = '', editIndex = null } = {}) {
  const dish = state.byId.get(id);
  if (!dish) return;
  const f = fit(dish);
  state.current = { dish, sel: sel ? structuredClone(sel) : f.sel, qty, note, editIndex, fitKind: f.kind };

  const sheet = $('#dishSheet');
  $('#dishCat').textContent = L(state.menu.categories.find((c) => c.id === dish.category)?.name);
  $('#dishName').textContent = L(dish.name);
  $('#dishStory').textContent = L(dish.story);
  $('#noteInput').value = note;
  $('#stageHint').classList.remove('is-hidden');
  $('#sizeChip').hidden = true;
  $('#favBtn').setAttribute('aria-pressed', String(state.favs.has(id)));
  $('#arBtn').classList.remove('is-waiting');
  $$('.seg__btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === 'details')));
  renderOptions();
  renderPairs();
  updateDish();
  $('#dishBody').scrollTop = 0;
  sheet.scrollTop = 0;

  if (sheet.hidden) openLayer(sheet, { scrim: false });

  await loadModelViewer();
  const mv = getViewer();
  mv.setAttribute('alt', `${L(dish.name)}, 3D`);
  mv.setAttribute('poster', dish.poster);
  if (dish.iosModel) mv.setAttribute('ios-src', dish.iosModel); else mv.removeAttribute('ios-src');
  if ((mv.getAttribute('src') || '').split('#')[0] !== dish.model) {
    $('.mv-progress', mv)?.classList.remove('is-done');
    mv.setAttribute('src', dish.model);
  } else {
    updateSizeChip();
  }
  renderAROverlay();
  mv.cameraOrbit = '25deg 62deg auto';
  mv.resetTurntableRotation?.();
  mv.jumpCameraToGoal?.();
}

function currentConfig() {
  const c = state.current;
  return config(c.dish, c.sel);
}

function updateDish() {
  const c = state.current;
  const cfg = currentConfig();
  $('#dishPrice').textContent = money(cfg.price);
  $('#qty').textContent = c.qty;
  $('#addPrice').textContent = money(cfg.price * c.qty);
  $('#addBtn span:first-child').textContent = c.editIndex === null ? t('addToList') : t('update');
  $('#qtyMinus').disabled = c.qty <= 1;

  // Quick facts
  $('#facts').innerHTML = `
    <div class="fact">${ICON.flame}<dt>${esc(t('energy'))}</dt><dd>${cfg.nutrition.kcal} ${esc(t('kcal'))}</dd></div>
    <div class="fact">${ICON.clock}<dt>${esc(t('prep'))}</dt><dd>${c.dish.prepMinutes} ${esc(t('min'))}</dd></div>
    <div class="fact">${ICON.bowl}<dt>${esc(t('portion'))}</dt><dd>${esc(L(c.dish.portion))}</dd></div>`;

  // Fit note
  const note = $('#fitNote');
  if (!hasPrefs()) note.hidden = true;
  else {
    const issues = problems(cfg);
    note.hidden = false;
    if (problemCount(issues)) {
      const txt = issueText(issues);
      note.className = 'fit fit--no';
      note.innerHTML = `${ICON.alert}<span>${esc(t('fitNo', { list: txt.charAt(0).toLowerCase() + txt.slice(1) }))}</span>`;
    } else {
      const changed = changedChoiceLabels(c.dish, c.sel);
      note.className = 'fit fit--ok';
      note.innerHTML = changed.length
        ? `${ICON.swap}<span>${esc(t('fitAdjusted', { list: joinList(changed) }))}</span>`
        : `${ICON.check}<span>${esc(t('fitOk'))}</span>`;
    }
  }
  renderPanel();
  renderAROverlay();
  // reflect option state
  $$('#optionGroups [data-group]').forEach((input) => {
    const g = input.dataset.group;
    const v = c.sel[g];
    input.checked = Array.isArray(v) ? v.includes(input.value) : v === input.value;
  });
}

let arxTab = null;
function renderAROverlay() {
  if (!viewer || !state.current) return;
  const c = state.current;
  const cfg = currentConfig();
  const n = cfg.nutrition;
  const issues = problems(cfg);
  $('#arxName', viewer).textContent = L(c.dish.name);
  let fitTxt = '';
  if (hasPrefs()) fitTxt = problemCount(issues) ? issueText(issues) : t('suits');
  $('#arxMeta', viewer).innerHTML = `${esc(money(cfg.price))} · ${n.kcal} kcal${fitTxt ? ` · <span class="${problemCount(issues) ? 'is-warn' : 'is-ok'}">${esc(fitTxt)}</span>` : ''}`;
  $$('[data-arx-tab]', viewer).forEach((b) => {
    b.textContent = t(b.dataset.arxTab === 'nutrition' ? 'tabNutrition' : 'tabAllergens');
    b.setAttribute('aria-selected', String(b.dataset.arxTab === arxTab));
  });
  const panel = $('#arxPanel', viewer);
  panel.hidden = !arxTab;
  if (arxTab === 'nutrition') {
    panel.innerHTML = `<div class="arx__macros">${[
      [`${n.kcal}`, 'kcal'], [`${n.protein} g`, t('protein')], [`${n.carbs} g`, t('carbsShort')],
      [`${n.fat} g`, t('fat')], [`${n.sugar} g`, t('sugarShort')], [`${n.sodium} mg`, t('sodium')],
    ].map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>`;
  } else if (arxTab === 'allergens') {
    const avoid = new Set(state.prefs.avoid);
    const has = ALLERGENS.filter((a) => cfg.allergens.has(a));
    panel.innerHTML = `<ul class="chips">${has.length
      ? has.map((a) => `<li class="chip chip--warn${avoid.has(a) ? ' chip--hit' : ''}">${avoid.has(a) ? ICON.alert : ''}${esc(t('allergen_' + a))}</li>`).join('')
      : `<li class="chip chip--ok">${ICON.check}${esc(t('noneListed'))}</li>`}</ul>`;
  }
  $('#arxAddLabel', viewer).textContent = t('addToList');
  $('#arxAddPrice', viewer).textContent = money(cfg.price * c.qty);
}

function renderPanel() {
  const c = state.current;
  const cfg = currentConfig();
  const tab = $('.seg__btn[aria-selected="true"]').dataset.tab;
  const panel = $('#panel');
  if (tab === 'details') {
    const ing = c.dish.ingredients[state.lang] || c.dish.ingredients.en;
    const picks = chosen(c.dish, c.sel)
      .filter(({ group, choice }) => group.type !== 'single' || choice.id !== group.choices[0].id)
      .map(({ choice }) => L(choice.label));
    panel.innerHTML = `
      <h4 class="h4">${esc(t('ingredients'))}</h4>
      <ul class="chips">${ing.map((i) => `<li class="chip">${esc(i)}</li>`).join('')}</ul>
      ${picks.length ? `<h4 class="h4">${esc(t('yourChoices'))}</h4>
      <ul class="chips">${picks.map((p) => `<li class="chip chip--choice">${ICON.check}${esc(p)}</li>`).join('')}</ul>` : ''}
      <h4 class="h4">${esc(t('sourcing'))}</h4>
      <p class="muted">${esc(L(c.dish.sourcing))}</p>`;
  } else if (tab === 'nutrition') {
    const n = cfg.nutrition;
    const rows = [
      ['energy', `${n.kcal} kcal`, n.kcal / 2000],
      ['protein', `${n.protein} g`, n.protein / 50],
      ['carbs', `${n.carbs} g`, n.carbs / 260],
      ['sugar', `${n.sugar} g`, n.sugar / 90, true],
      ['fat', `${n.fat} g`, n.fat / 70],
      ['sodium', `${n.sodium} mg`, n.sodium / 2000],
    ];
    panel.innerHTML = `
      <table class="nutri">
        <tbody>${rows.map(([k, v, r, sub]) => `
          <tr class="${sub ? 'is-sub' : ''}">
            <th scope="row">${esc(t(k))}</th>
            <td><span class="nutri__bar" style="--r:${Math.min(1, r).toFixed(3)}"></span></td>
            <td class="nutri__v">${v}</td>
          </tr>`).join('')}
        </tbody>
      </table>
      <p class="muted small">${esc(t('perServing'))}</p>`;
  } else {
    const has = ALLERGENS.filter((a) => cfg.allergens.has(a));
    const free = ALLERGENS.filter((a) => !cfg.allergens.has(a));
    const avoid = new Set(state.prefs.avoid);
    panel.innerHTML = `
      <h4 class="h4">${esc(t('contains'))}</h4>
      <ul class="chips">${has.length ? has.map((a) => `<li class="chip chip--warn${avoid.has(a) ? ' chip--hit' : ''}">${avoid.has(a) ? ICON.alert : ''}${esc(t('allergen_' + a))}</li>`).join('') : `<li class="chip">${esc(t('noneListed'))}</li>`}</ul>
      <h4 class="h4">${esc(t('freeFrom'))}</h4>
      <ul class="chips">${free.map((a) => `<li class="chip chip--ok">${ICON.check}${esc(t('allergen_' + a))}</li>`).join('')}</ul>
      <p class="muted small">${esc(t('allergenUpdate'))} ${esc(t('allergyNote'))}</p>`;
  }
}

function renderOptions() {
  const { dish } = state.current;
  const wrap = $('#optionGroups');
  if (!dish.options?.length) { $('#custom .h3').hidden = true; wrap.innerHTML = ''; return; }
  $('#custom .h3').hidden = false;
  wrap.innerHTML = dish.options.map((g) => {
    const type = g.type === 'single' ? 'radio' : 'checkbox';
    return `
    <fieldset class="opt" data-type="${g.type}">
      <legend class="opt__label">${esc(L(g.label))}</legend>
      <div class="opt__choices opt__choices--${g.type}">
        ${g.choices.map((c) => {
          const p = c.price ? `${c.price > 0 ? '+' : '−'}${money(Math.abs(c.price))}` : '';
          const allergenAdds = (c.addAllergens || []).map((a) => t('allergen_' + a)).join(', ');
          return `
          <label class="choice">
            <input type="${type}" name="opt-${g.id}" value="${c.id}" data-group="${g.id}">
            <span class="choice__box">
              <span class="choice__text">${esc(L(c.label))}${allergenAdds ? `<small>${esc(t('contains'))}: ${esc(allergenAdds)}</small>` : ''}</span>
              ${p ? `<span class="choice__price">${esc(p)}</span>` : ''}
            </span>
          </label>`;
        }).join('')}
      </div>
    </fieldset>`;
  }).join('');
}

function renderPairs() {
  const { dish } = state.current;
  const items = (dish.pairs || []).map((id) => state.byId.get(id)).filter(Boolean);
  $('#pairs').hidden = !items.length;
  $('#pairsRow').innerHTML = items.map((d) => `
    <button type="button" class="pair" data-open="${d.id}">
      <img src="${esc(d.poster)}" alt="" loading="lazy" width="120" height="120">
      <span class="pair__name">${esc(L(d.name))}</span>
      <span class="pair__price">${esc(money(d.price))}</span>
    </button>`).join('');
}

let pushedDish = false;
function closeDish() {
  if (pushedDish && location.hash.startsWith('#/dish/')) {
    pushedDish = false;
    history.back(); // popstate -> route() closes the sheet
    return;
  }
  closeLayer($('#dishSheet'));
  state.current = null;
  if (location.hash.startsWith('#/dish/')) history.replaceState(null, '', location.pathname + location.search);
}

/* ------------------------------------------------------------------ *
 * Table list
 * ------------------------------------------------------------------ */
function addCurrentToList({ close }) {
  const c = state.current;
  const item = { dishId: c.dish.id, sel: structuredClone(c.sel), qty: c.qty, note: c.note.trim() };
  const wasEdit = c.editIndex !== null;
  if (wasEdit) state.list[c.editIndex] = item;
  else {
    const same = state.list.findIndex((i) => i.dishId === item.dishId && JSON.stringify(i.sel) === JSON.stringify(item.sel) && i.note === item.note);
    if (same > -1) state.list[same].qty += item.qty; else state.list.push(item);
  }
  saveList();
  if (close) closeDish();
  if (wasEdit) { renderList(); toast(t('updated')); } else toast(t('added'));
  if (wasEdit && !close) c.editIndex = null;
}

function saveList() { store.set('list', state.list); renderListBar(); }

function lineInfo(item) {
  const dish = state.byId.get(item.dishId);
  if (!dish) return null;
  const cfg = config(dish, item.sel);
  const labels = chosen(dish, item.sel)
    .filter(({ group, choice }) => group.type !== 'single' || choice.id !== group.choices[0].id)
    .map(({ choice }) => L(choice.label));
  return { dish, cfg, labels };
}

function renderListBar() {
  const bar = $('#listbar');
  const count = state.list.reduce((n, i) => n + i.qty, 0);
  bar.hidden = !count;
  document.body.classList.toggle('has-listbar', count > 0);
  $('#listCount').textContent = count;
  const total = state.list.reduce((s, i) => s + (lineInfo(i)?.cfg.price ?? 0) * i.qty, 0);
  $('#listTotal').textContent = money(total);
}

function renderList() {
  const ul = $('#listItems');
  if (!state.list.length) {
    ul.innerHTML = `<li class="list__empty">${esc(t('listEmpty'))}</li>`;
    $('#listTotals').innerHTML = '';
    $('.list__actions').hidden = true;
    return;
  }
  $('.list__actions').hidden = false;
  let total = 0; let kcal = 0;
  ul.innerHTML = state.list.map((item, i) => {
    const info = lineInfo(item);
    if (!info) return '';
    total += info.cfg.price * item.qty;
    kcal += info.cfg.nutrition.kcal * item.qty;
    return `
    <li class="line">
      <img src="${esc(info.dish.poster)}" alt="" width="64" height="64">
      <div class="line__main">
        <p class="line__name">${esc(L(info.dish.name))}</p>
        ${info.labels.length ? `<p class="line__opts">${esc(info.labels.join(' · '))}</p>` : ''}
        ${item.note ? `<p class="line__opts">“${esc(item.note)}”</p>` : ''}
        <div class="line__row">
          <div class="stepper stepper--sm" role="group" aria-label="${esc(t('quantity'))}">
            <button type="button" class="stepper__btn" data-line-dec="${i}" aria-label="${esc(t('less'))}">${ICON.minus}</button>
            <output>${item.qty}</output>
            <button type="button" class="stepper__btn" data-line-inc="${i}" aria-label="${esc(t('more'))}">${ICON.plus}</button>
          </div>
          <button type="button" class="icon-btn" data-line-edit="${i}" aria-label="${esc(t('edit'))}">${ICON.pencil}</button>
          <button type="button" class="icon-btn" data-line-del="${i}" aria-label="${esc(t('remove'))}">${ICON.trash}</button>
        </div>
      </div>
      <p class="line__price">${esc(money(info.cfg.price * item.qty))}</p>
    </li>`;
  }).join('');
  $('#listTotals').innerHTML = `
    <div><span>${esc(t('totalKcal'))}</span><span>${kcal} kcal</span></div>
    <div class="is-total"><span>${esc(t('subtotal'))}</span><span>${esc(money(total))}</span></div>`;
}

function listAsText() {
  const lines = state.list.map((item) => {
    const info = lineInfo(item);
    return `${item.qty} × ${L(info.dish.name)}${info.labels.length ? ` (${info.labels.join(', ')})` : ''}${item.note ? ` – ${item.note}` : ''}`;
  });
  const total = state.list.reduce((s, i) => s + lineInfo(i).cfg.price * i.qty, 0);
  return [t('shareText', { name: state.menu.restaurant.name }) + (state.table ? ` · ${t('table')} ${state.table}` : ''), '', ...lines, '', `${t('subtotal')}: ${money(total)}`].join('\n');
}

function openStaff() {
  $('#staffTitle').textContent = state.table ? `${t('table')} ${state.table}` : state.menu.restaurant.name;
  $('#staffList').innerHTML = state.list.map((item) => {
    const info = lineInfo(item);
    return `<li><strong>${item.qty} ×</strong> ${esc(L(info.dish.name))}${info.labels.length ? `<small>${esc(info.labels.join(' · '))}</small>` : ''}${item.note ? `<small>“${esc(item.note)}”</small>` : ''}</li>`;
  }).join('');
  const total = state.list.reduce((s, i) => s + lineInfo(i).cfg.price * i.qty, 0);
  $('#staffTotal').textContent = `${t('subtotal')} ${money(total)}`;
  openLayer($('#staffView'), { scrim: false });
}

async function shareOrCopy(data) {
  try {
    if (navigator.share) { await navigator.share(data); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try {
    await navigator.clipboard.writeText(data.url ? `${data.text ? data.text + '\n' : ''}${data.url}` : data.text);
    toast(t('linkCopied'));
  } catch { /* nothing else to do */ }
}

/* ------------------------------------------------------------------ *
 * Preferences sheet
 * ------------------------------------------------------------------ */
let draftPrefs;
function openPrefs() {
  draftPrefs = structuredClone(state.prefs);
  const toggle = (kind, id, label) => `
    <label class="toggle">
      <input type="checkbox" data-kind="${kind}" value="${id}" ${draftPrefs[kind].includes(id) ? 'checked' : ''}>
      <span>${esc(label)}</span>
    </label>`;
  $('#dietToggles').innerHTML = DIETS.map((d) => toggle('diet', d, t('diet_' + d))).join('');
  $('#avoidToggles').innerHTML = ALLERGENS.map((a) => toggle('avoid', a, t('allergen_' + a))).join('');
  $('#hideNonMatch').checked = draftPrefs.hide;
  openLayer($('#prefSheet'));
}

/* ------------------------------------------------------------------ *
 * Onboarding
 * ------------------------------------------------------------------ */
const OB_ART = [
  '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="30" y="8" width="60" height="76" rx="8"/><path d="M40 24h28M40 34h18M40 50h28M40 60h18"/><circle cx="76" cy="29" r="5"/><circle cx="76" cy="55" r="5"/></svg>',
  '<svg viewBox="0 0 120 90" aria-hidden="true"><path d="M60 16 34 30v30l26 14 26-14V30L60 16z"/><path d="M34 30l26 14 26-14M60 44v30"/><path d="M18 58c6 10 20 18 42 18s36-8 42-18" stroke-dasharray="3 5"/><path d="M96 54l6 4-7 3"/></svg>',
  '<svg viewBox="0 0 120 90" aria-hidden="true"><path d="M10 72h100"/><ellipse cx="60" cy="66" rx="24" ry="6"/><path d="M44 64c0-8 7-13 16-13s16 5 16 13"/><rect x="74" y="6" width="26" height="44" rx="5" transform="rotate(12 87 28)"/><path d="M80 52 70 60" stroke-dasharray="2 4"/></svg>',
];
let obStep = 0;
function renderOnboard() {
  const steps = [['ob1Title', 'ob1Body'], ['ob2Title', 'ob2Body'], ['ob3Title', 'ob3Body']];
  $('#obSteps').innerHTML = steps.map(([ti, b], i) => `
    <li class="ob" ${i === obStep ? '' : 'hidden'}>
      <div class="ob__art">${OB_ART[i]}</div>
      <p class="ob__count">${i + 1} / 3</p>
      <h2 class="ob__title" ${i === obStep ? 'id="obTitle"' : ''}>${esc(t(ti))}</h2>
      <p class="ob__body">${esc(t(b))}</p>
    </li>`).join('');
  $('#obDots').innerHTML = steps.map((_, i) => `<span class="${i === obStep ? 'is-on' : ''}"></span>`).join('');
  $('#obNext').textContent = obStep === 2 ? t('start') : t('next');
}
function openOnboard() { obStep = 0; renderOnboard(); openLayer($('#onboard'), { scrim: false }); }
function closeOnboard() { store.set('onboarded', true); closeLayer($('#onboard')); }

/* ------------------------------------------------------------------ *
 * Routing (hash keeps the phone back button working)
 * ------------------------------------------------------------------ */
function route() {
  const m = location.hash.match(/^#\/dish\/([\w-]+)/);
  if (m && state.byId.has(m[1])) {
    if (state.current?.dish.id !== m[1]) openDish(m[1]);
  } else if (state.current || !$('#dishSheet').hidden) {
    pushedDish = false;
    closeLayer($('#dishSheet'));
    state.current = null;
  }
}

function goDish(id) {
  if (location.hash === `#/dish/${id}`) return;
  if (state.current) history.replaceState(null, '', `#/dish/${id}`);
  else { history.pushState(null, '', `#/dish/${id}`); pushedDish = true; }
  route();
}

/* ------------------------------------------------------------------ *
 * Events
 * ------------------------------------------------------------------ */
function bind() {
  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) { goDish(open.dataset.open); return; }
    if (e.target.closest('[data-reset-prefs]')) {
      state.prefs = { diet: [], avoid: [], hide: false };
      store.set('prefs', state.prefs);
      renderAll();
    }
  });

  $$('.lang__btn').forEach((b) => b.addEventListener('click', () => {
    state.lang = b.dataset.lang;
    store.set('lang', state.lang);
    renderAll();
    if (state.current) { const c = state.current; openDish(c.dish.id, c); }
    if (!$('#listSheet').hidden) renderList();
    if (!$('#onboard').hidden) renderOnboard();
  }));

  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    state.cat = b.dataset.cat;
    renderTabs();
    renderMenu();
    $('#menu').scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  });

  let qTimer;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.query = e.target.value; renderMenu(); }, 120);
  });

  $('#howBtn').addEventListener('click', openOnboard);
  $('#obSkip').addEventListener('click', closeOnboard);
  $('#obNext').addEventListener('click', () => {
    if (obStep === 2) closeOnboard(); else { obStep += 1; renderOnboard(); $('#obNext').focus(); }
  });

  // Dish sheet
  $('#dishClose').addEventListener('click', closeDish);
  $('#arBtn').addEventListener('click', startAR);
  $('#favBtn').addEventListener('click', () => {
    const id = state.current.dish.id;
    if (state.favs.has(id)) { state.favs.delete(id); toast(t('unsaved')); } else { state.favs.add(id); toast(t('saved')); }
    store.set('favs', [...state.favs]);
    $('#favBtn').setAttribute('aria-pressed', String(state.favs.has(id)));
    renderTabs();
    renderMenu();
  });
  $('#shareBtn').addEventListener('click', () => {
    const d = state.current.dish;
    const url = new URL(location.href);
    url.hash = `#/dish/${d.id}`;
    shareOrCopy({ title: L(d.name), text: `${L(d.name)} · ${state.menu.restaurant.name}`, url: url.toString() });
  });
  $('#seg').addEventListener('click', (e) => {
    const b = e.target.closest('.seg__btn');
    if (!b) return;
    $$('.seg__btn').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderPanel();
  });
  $('#optionGroups').addEventListener('change', (e) => {
    const input = e.target.closest('[data-group]');
    if (!input) return;
    const c = state.current;
    const g = c.dish.options.find((o) => o.id === input.dataset.group);
    if (g.type === 'single') c.sel[g.id] = input.value;
    else {
      const set = new Set(c.sel[g.id]);
      input.checked ? set.add(input.value) : set.delete(input.value);
      c.sel[g.id] = [...set];
    }
    updateDish();
  });
  $('#noteInput').addEventListener('input', (e) => { if (state.current) state.current.note = e.target.value; });
  $('#qtyMinus').addEventListener('click', () => { state.current.qty = Math.max(1, state.current.qty - 1); updateDish(); });
  $('#qtyPlus').addEventListener('click', () => { state.current.qty = Math.min(20, state.current.qty + 1); updateDish(); });
  $('#addBtn').addEventListener('click', () => addCurrentToList({ close: true }));

  // Preferences
  $('#prefBtn').addEventListener('click', openPrefs);
  $('#prefSheet').addEventListener('change', (e) => {
    const input = e.target;
    if (input.id === 'hideNonMatch') { draftPrefs.hide = input.checked; return; }
    const kind = input.dataset.kind;
    if (!kind) return;
    const set = new Set(draftPrefs[kind]);
    input.checked ? set.add(input.value) : set.delete(input.value);
    draftPrefs[kind] = [...set];
    if (kind === 'diet' && input.value === 'vegan' && input.checked) {
      // vegan already covers vegetarian
      draftPrefs.diet = draftPrefs.diet.filter((d) => d !== 'vegetarian');
      const veg = $('#dietToggles input[value="vegetarian"]'); if (veg) veg.checked = false;
    }
    if (kind === 'diet' && input.value === 'vegetarian' && input.checked) {
      draftPrefs.diet = draftPrefs.diet.filter((d) => d !== 'vegan');
      const vg = $('#dietToggles input[value="vegan"]'); if (vg) vg.checked = false;
    }
  });
  $('#prefClear').addEventListener('click', () => {
    draftPrefs = { diet: [], avoid: [], hide: false };
    $$('#prefSheet input').forEach((i) => { i.checked = false; });
  });
  $('#prefApply').addEventListener('click', () => {
    state.prefs = draftPrefs;
    store.set('prefs', state.prefs);
    closeLayer($('#prefSheet'));
    renderAll();
  });

  // Table list
  $('#listOpen').addEventListener('click', () => { renderList(); openLayer($('#listSheet')); });
  $('#listClose').addEventListener('click', () => closeLayer($('#listSheet')));
  $('#listItems').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { lineInc, lineDec, lineDel, lineEdit } = b.dataset;
    if (lineInc !== undefined) state.list[+lineInc].qty = Math.min(20, state.list[+lineInc].qty + 1);
    if (lineDec !== undefined) {
      const item = state.list[+lineDec];
      if (item.qty > 1) item.qty -= 1;
    }
    if (lineDel !== undefined) {
      const idx = +lineDel;
      const [removed] = state.list.splice(idx, 1);
      toast(t('removed'), { label: t('undo'), run: () => { state.list.splice(idx, 0, removed); saveList(); renderList(); } });
    }
    if (lineEdit !== undefined) {
      const item = state.list[+lineEdit];
      closeLayer($('#listSheet'));
      history.pushState(null, '', `#/dish/${item.dishId}`);
      pushedDish = true;
      openDish(item.dishId, { sel: item.sel, qty: item.qty, note: item.note, editIndex: +lineEdit });
      return;
    }
    saveList();
    renderList();
    if (!state.list.length) setTimeout(() => closeLayer($('#listSheet')), 400);
  });
  $('#listShare').addEventListener('click', () => shareOrCopy({ title: state.menu.restaurant.name, text: listAsText() }));
  $('#staffBtn').addEventListener('click', openStaff);
  $('#staffClose').addEventListener('click', () => closeLayer($('#staffView')));
  $('#qrClose').addEventListener('click', () => closeLayer($('#qrSheet')));

  $('#scrim').addEventListener('click', () => {
    const top = [...stack].reverse().find((s) => s.scrim);
    if (top) closeLayer(top.el);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const top = topLayer();
    if (!top) return;
    if (top.id === 'dishSheet') closeDish();
    else if (top.id === 'onboard') closeOnboard();
    else closeLayer(top);
  });

  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);

  // Shadow under the toolbar once it sticks
  const sentinel = document.createElement('div');
  $('#toolbar').before(sentinel);
  new IntersectionObserver(([en]) => $('#toolbar').classList.toggle('is-stuck', !en.isIntersecting)).observe(sentinel);
}

/* ------------------------------------------------------------------ *
 * Start
 * ------------------------------------------------------------------ */
async function init() {
  applyStaticText();
  try {
    const res = await fetch('assets/data/menu.json', { cache: 'no-cache' });
    state.menu = await res.json();
  } catch {
    $('#menu').innerHTML = '<div class="empty"><p>Menu could not be loaded. Please refresh.</p></div>';
    return;
  }
  state.menu.dishes.forEach((d) => state.byId.set(d.id, d));
  state.list = state.list.filter((i) => state.byId.has(i.dishId));
  bind();
  renderAll();
  route();
  if (!store.get('onboarded', false) && !location.hash) openOnboard();
  // Warm up the 3D viewer while the guest is browsing.
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
  idle(() => loadModelViewer());
}

init();

// Test hook for checking the AR banner outside of iOS: open with ?debug
if (params.has('debug')) window.dinewar = { quickLookHash, state };
