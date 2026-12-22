import { SURVEY_CONFIG } from './config.js';
import { renderQrSvg } from './qr.js';

const STORAGE_DRAFT_KEY = `survey_draft_${SURVEY_CONFIG.surveyId}`;
const STORAGE_DONE_KEY = `survey_done_${SURVEY_CONFIG.surveyId}`;

const variantById = new Map(SURVEY_CONFIG.variants.map((v) => [v.id, v]));
const imageCache = new Map();

function randomUUID() {
  if (crypto && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function serializeQ2Answer(chips, customText) {
  const cleanChips = Array.isArray(chips) ? chips.filter(Boolean) : [];
  const custom = String(customText ?? '').trim();
  const parts = [];
  if (cleanChips.length > 0) {
    parts.push(cleanChips.join('; '));
  }
  if (custom) {
    parts.push(`свой: ${custom}`);
  }
  return parts.join(' | ');
}

function preloadImage(src) {
  if (imageCache.has(src)) return imageCache.get(src);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    const done = () => resolve(img);
    if (typeof img.decode === 'function') {
      img.decode().then(done).catch(() => {
        if (img.complete) done();
        else {
          img.onload = done;
          img.onerror = done;
        }
      });
    } else {
      img.onload = done;
      img.onerror = done;
    }
  });
  imageCache.set(src, promise);
  return promise;
}

function getQueryParams() {
  return new URLSearchParams(window.location.search);
}

function buildCleanShareUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete('reset');
  url.searchParams.delete('desktop');
  url.searchParams.delete('slot');
  return url.toString();
}

function loadInitialState() {
  const params = getQueryParams();

  if (params.get('reset') === '1') {
    try {
      localStorage.removeItem(STORAGE_DONE_KEY);
      sessionStorage.removeItem(STORAGE_DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
  }

  let alreadyDone = false;
  try {
    alreadyDone = localStorage.getItem(STORAGE_DONE_KEY) === '1';
  } catch {
    alreadyDone = false;
  }

  const forceDesktop = params.get('desktop') === '1';
  const isWide = window.innerWidth > SURVEY_CONFIG.desktopMinWidth;

  if (alreadyDone) {
    return {
      step: 'already_done',
      sessionId: randomUUID(),
      desktopBypassed: forceDesktop || !isWide,
      deviceType: isWide ? 'desktop_fallback' : 'mobile',
      slotIndex: null,
      displayOrder: null,
      cohort: '',
      q2ElapsedMs: 0,
      q2ChipOrder: shuffleArray(SURVEY_CONFIG.q2EmotionChips),
      q2Chips: [],
      q2CustomText: '',
      q2Answer: '',
      browseIndex: 0,
      viewedIds: [],
      q3Top2: [],
      q4Bottom1: '',
      q5SimilarPair: [],
      q5Comment: '',
      demoSubmitted: false,
    };
  }

  try {
    const raw = sessionStorage.getItem(STORAGE_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.sessionId) {
        // Never re-run the 6-second reveal on reload
        if (parsed.step === 'q2_reveal') {
          parsed.step = 'q2_ask';
        }
        if (!Array.isArray(parsed.q2ChipOrder) || parsed.q2ChipOrder.length !== SURVEY_CONFIG.q2EmotionChips.length) {
          parsed.q2ChipOrder = shuffleArray(SURVEY_CONFIG.q2EmotionChips);
        }
        if (!Array.isArray(parsed.q2Chips)) parsed.q2Chips = [];
        if (typeof parsed.q2CustomText !== 'string') parsed.q2CustomText = '';
        if (forceDesktop) {
          parsed.desktopBypassed = true;
          parsed.deviceType = 'desktop_fallback';
        }
        return parsed;
      }
    }
  } catch {
    // ignore corrupt draft
  }

  const slotParam = params.get('slot');
  let forcedSlot = null;
  if (slotParam !== null && /^\d+$/.test(slotParam)) {
    const num = Number(slotParam);
    if (num >= 0 && num < SURVEY_CONFIG.latinSquareOrders.length) {
      forcedSlot = num;
    }
  }

  return {
    step: 'intro',
    sessionId: randomUUID(),
    desktopBypassed: forceDesktop || !isWide,
    deviceType: isWide ? 'desktop_fallback' : 'mobile',
    slotIndex: forcedSlot,
    displayOrder:
      forcedSlot !== null
        ? [...SURVEY_CONFIG.latinSquareOrders[forcedSlot]]
        : null,
    cohort: '',
    q2ElapsedMs: 0,
    q2ChipOrder: shuffleArray(SURVEY_CONFIG.q2EmotionChips),
    q2Chips: [],
    q2CustomText: '',
    q2Answer: '',
    browseIndex: 0,
    viewedIds: [],
    q3Top2: [],
    q4Bottom1: '',
    q5SimilarPair: [],
    q5Comment: '',
    demoSubmitted: false,
  };
}

const state = loadInitialState();

// Ephemeral UI state (not persisted)
const ui = {
  copied: false,
  startingQ2: false,
  q2LimitNotice: false,
  q3LimitNotice: false,
  q5LimitNotice: false,
  submitting: false,
  submitError: '',
  modal: null, // { variantId, displayNum, mode: 'q3' | 'q4' | 'q5' | 'view' }
  revealRafId: null,
  revealStartedAt: 0,
};

function saveDraft() {
  try {
    sessionStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(state));
  } catch {
    // ignore private mode storage errors
  }
}

// Fetch balanced Latin-square slot from Google Apps Script (with fast fallback)
let slotPromise = null;
function ensureSlotPromise() {
  if (state.displayOrder && state.slotIndex !== null) {
    preloadImage(variantById.get(state.displayOrder[0]).src);
    return Promise.resolve(state.slotIndex);
  }
  if (slotPromise) return slotPromise;

  const ordersCount = SURVEY_CONFIG.latinSquareOrders.length;

  const assignSlot = (idx) => {
    const safeIdx = ((idx % ordersCount) + ordersCount) % ordersCount;
    state.slotIndex = safeIdx;
    state.displayOrder = [...SURVEY_CONFIG.latinSquareOrders[safeIdx]];
    saveDraft();
    preloadImage(variantById.get(state.displayOrder[0]).src);
    return safeIdx;
  };

  if (!SURVEY_CONFIG.appsScriptUrl) {
    const rand = Math.floor(Math.random() * ordersCount);
    slotPromise = Promise.resolve(assignSlot(rand));
    return slotPromise;
  }

  slotPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const url = new URL(SURVEY_CONFIG.appsScriptUrl);
      url.searchParams.set('action', 'next_slot');
      url.searchParams.set('surveyId', SURVEY_CONFIG.surveyId);
      const res = await fetch(url.toString(), {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Bad slot response');
      const data = await res.json();
      if (typeof data.slot === 'number' && Number.isFinite(data.slot)) {
        return assignSlot(data.slot);
      }
      throw new Error('Missing slot number');
    } catch {
      const rand = Math.floor(Math.random() * ordersCount);
      return assignSlot(rand);
    } finally {
      clearTimeout(timer);
    }
  })();

  return slotPromise;
}

function preloadRemainingVariants() {
  if (!state.displayOrder) return;
  for (let i = 1; i < state.displayOrder.length; i++) {
    const v = variantById.get(state.displayOrder[i]);
    if (v) preloadImage(v.src);
  }
}

function getDisplayNum(variantId) {
  if (!state.displayOrder) return 1;
  return state.displayOrder.indexOf(variantId) + 1;
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function setStep(nextStep) {
  stopRevealTimer();
  state.step = nextStep;
  ui.q2LimitNotice = false;
  ui.q3LimitNotice = false;
  ui.q5LimitNotice = false;
  ui.submitError = '';
  saveDraft();
  render();
  scrollToTop();
}

function stopRevealTimer() {
  if (ui.revealRafId !== null) {
    cancelAnimationFrame(ui.revealRafId);
    ui.revealRafId = null;
  }
}

function startRevealTimer() {
  stopRevealTimer();
  const durationMs = SURVEY_CONFIG.firstImpressionSeconds * 1000;
  ui.revealStartedAt = performance.now();

  const tick = (now) => {
    const elapsed = now - ui.revealStartedAt;
    const remaining = Math.max(0, durationMs - elapsed);
    const ratio = remaining / durationMs;

    const fillEl = document.getElementById('reveal-progress-fill');
    if (fillEl) {
      fillEl.style.transform = `scaleX(${ratio})`;
    }
    const secEl = document.getElementById('reveal-seconds');
    if (secEl) {
      const secs = Math.max(1, Math.ceil(remaining / 1000));
      secEl.textContent = `${secs} ${SURVEY_CONFIG.copy.q2Reveal.secondsSuffix}`;
    }

    if (remaining <= 0) {
      finishReveal(durationMs);
      return;
    }
    ui.revealRafId = requestAnimationFrame(tick);
  };

  ui.revealRafId = requestAnimationFrame(tick);
}

function finishReveal(overrideElapsedMs) {
  stopRevealTimer();
  const elapsed =
    typeof overrideElapsedMs === 'number'
      ? Math.round(overrideElapsedMs)
      : Math.round(performance.now() - ui.revealStartedAt);
  state.q2ElapsedMs = Math.max(0, elapsed);
  preloadRemainingVariants();
  setStep('q2_ask');
}

function markViewed(variantId) {
  if (!state.viewedIds.includes(variantId)) {
    state.viewedIds.push(variantId);
    saveDraft();
  }
}

function allSevenViewed() {
  return (
    state.displayOrder &&
    state.viewedIds.length >= state.displayOrder.length
  );
}

function findNextUnviewedIndex() {
  if (!state.displayOrder) return 0;
  for (let i = state.browseIndex + 1; i < state.displayOrder.length; i++) {
    if (!state.viewedIds.includes(state.displayOrder[i])) return i;
  }
  for (let i = 0; i < state.browseIndex; i++) {
    if (!state.viewedIds.includes(state.displayOrder[i])) return i;
  }
  return -1;
}

function isQ2Valid() {
  return state.q2Chips.length >= 1 || state.q2CustomText.trim().length >= 2;
}

function toggleQ2Chip(label) {
  const idx = state.q2Chips.indexOf(label);
  if (idx >= 0) {
    state.q2Chips.splice(idx, 1);
    ui.q2LimitNotice = false;
  } else if (state.q2Chips.length < 2) {
    state.q2Chips.push(label);
    ui.q2LimitNotice = false;
  } else {
    ui.q2LimitNotice = true;
  }
  state.q2Answer = serializeQ2Answer(state.q2Chips, state.q2CustomText);
  saveDraft();
}

function toggleQ3(variantId) {
  const idx = state.q3Top2.indexOf(variantId);
  if (idx >= 0) {
    state.q3Top2.splice(idx, 1);
    ui.q3LimitNotice = false;
  } else if (state.q3Top2.length < 2) {
    state.q3Top2.push(variantId);
    ui.q3LimitNotice = false;
    // Keep Q4 consistent if user changed Q3 after visiting Q4
    if (state.q4Bottom1 === variantId) {
      state.q4Bottom1 = '';
    }
  } else {
    ui.q3LimitNotice = true;
  }
  saveDraft();
}

function toggleQ4(variantId) {
  if (state.q3Top2.includes(variantId)) return;
  state.q4Bottom1 = state.q4Bottom1 === variantId ? '' : variantId;
  saveDraft();
}

function toggleQ5Similar(variantId) {
  const idx = state.q5SimilarPair.indexOf(variantId);
  if (idx >= 0) {
    state.q5SimilarPair.splice(idx, 1);
    ui.q5LimitNotice = false;
  } else if (state.q5SimilarPair.length < 2) {
    state.q5SimilarPair.push(variantId);
    ui.q5LimitNotice = false;
  } else {
    ui.q5LimitNotice = true;
  }
  saveDraft();
}

async function submitSurvey() {
  if (ui.submitting) return;
  if (state.q5SimilarPair.length === 1) return;

  ui.submitting = true;
  ui.submitError = '';
  render();

  const cohortObj = SURVEY_CONFIG.cohorts.find((c) => c.id === state.cohort);
  const payload = {
    surveyId: SURVEY_CONFIG.surveyId,
    sessionId: state.sessionId,
    submittedAtIso: new Date().toISOString(),
    deviceType: state.deviceType,
    viewportWidth: window.innerWidth,
    slotIndex: state.slotIndex,
    cohortId: state.cohort,
    cohortLabel: cohortObj ? cohortObj.label : state.cohort,
    displayOrder: state.displayOrder,
    firstScreenId: state.displayOrder[0],
    q2ElapsedMs: state.q2ElapsedMs,
    q2Answer: serializeQ2Answer(state.q2Chips, state.q2CustomText) || state.q2Answer.trim(),
    q3Top2: [...state.q3Top2],
    q3Top2DisplayNums: state.q3Top2.map(getDisplayNum),
    q4Bottom1: state.q4Bottom1,
    q4Bottom1DisplayNum: getDisplayNum(state.q4Bottom1),
    q5SimilarPair: [...state.q5SimilarPair],
    q5SimilarPairDisplayNums: state.q5SimilarPair.map(getDisplayNum),
    q5Comment: state.q5Comment.trim(),
  };

  try {
    if (!SURVEY_CONFIG.appsScriptUrl) {
      // Local preview / dry-run mode
      console.info('[Survey dry-run payload]', payload);
      await new Promise((r) => setTimeout(r, 350));
      state.demoSubmitted = true;
    } else {
      const res = await fetch(SURVEY_CONFIG.appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json().catch(() => ({ ok: true }));
      if (data && data.ok === false) {
        throw new Error(data.error || 'Server rejected payload');
      }
      state.demoSubmitted = false;
    }

    try {
      localStorage.setItem(STORAGE_DONE_KEY, '1');
      sessionStorage.removeItem(STORAGE_DRAFT_KEY);
    } catch {
      // ignore
    }

    ui.submitting = false;
    state.step = 'thanks';
    render();
    scrollToTop();
  } catch (err) {
    console.error('[Survey submit error]', err);
    ui.submitting = false;
    ui.submitError = SURVEY_CONFIG.copy.q5.submitError;
    render();
  }
}

/* ---------------- Rendering ---------------- */

function renderProgressDots(activeStepIndex) {
  // 5 logical steps: 1=Intro/Q1, 2=Q2, 3=Browse, 4=Q3/Q4, 5=Q5
  let html = '<div class="progress-dots" aria-hidden="true">';
  for (let i = 1; i <= 5; i++) {
    const cls = i <= activeStepIndex ? 'progress-dot active' : 'progress-dot';
    html += `<span class="${cls}"></span>`;
  }
  html += '</div>';
  return html;
}

function renderDesktopGate() {
  const { desktop } = SURVEY_CONFIG.copy;
  const shareUrl = buildCleanShareUrl();
  let qrMarkup = '';
  try {
    qrMarkup = renderQrSvg(shareUrl, { sizePx: 210, quietZone: 4 });
  } catch {
    qrMarkup = `<p style="font-size:12px;word-break:break-all;margin:0;">${escapeHtml(shareUrl)}</p>`;
  }

  return `
    <main class="desktop-gate">
      <section class="desktop-card">
        <span class="badge">${escapeHtml(desktop.badge)}</span>
        <h1>${escapeHtml(desktop.title)}</h1>
        <p>${escapeHtml(desktop.body)}</p>
        <div class="qr-box">${qrMarkup}</div>
        <div class="desktop-actions">
          <button type="button" class="btn btn-secondary" id="btn-copy-url">
            ${escapeHtml(ui.copied ? desktop.copiedButton : desktop.copyButton)}
          </button>
          <button type="button" class="link-subtle" id="btn-desktop-bypass">
            ${escapeHtml(desktop.fallbackLink)}
          </button>
        </div>
      </section>
    </main>
  `;
}

function renderIntroStep() {
  const { intro } = SURVEY_CONFIG.copy;
  const canStart = Boolean(state.cohort) && !ui.startingQ2;

  const optionsHtml = SURVEY_CONFIG.cohorts
    .map((c) => {
      const selected = state.cohort === c.id;
      return `
        <button
          type="button"
          class="radio-card ${selected ? 'selected' : ''}"
          data-cohort="${escapeHtml(c.id)}"
          role="radio"
          aria-checked="${selected}"
        >
          <span class="radio-circle" aria-hidden="true"></span>
          <span class="radio-text">${escapeHtml(c.label)}</span>
        </button>
      `;
    })
    .join('');

  return `
    <main class="step-page">
      <div class="step-meta">
        <span class="step-label">Шаг 1 из 5</span>
        ${renderProgressDots(1)}
      </div>
      <div class="lead-box">${escapeHtml(intro.lead)}</div>
      <h1 class="step-title">${escapeHtml(intro.q1Title)}</h1>
      <div class="radio-list" role="radiogroup" aria-label="${escapeHtml(intro.q1Title)}">
        ${optionsHtml}
      </div>
      <div style="margin-top:auto;">
        <button type="button" class="btn btn-primary" id="btn-start-survey" ${canStart ? '' : 'disabled'}>
          ${escapeHtml(ui.startingQ2 ? intro.loadingButton : intro.startButton)}
        </button>
      </div>
    </main>
  `;
}

function renderQ2ReadyStep() {
  const { q2Ready } = SURVEY_CONFIG.copy;
  return `
    <main class="step-page">
      <div class="step-meta">
        <span class="step-label">${escapeHtml(q2Ready.stepLabel)}</span>
        ${renderProgressDots(2)}
      </div>
      <div style="margin-top: 24px;">
        <h1 class="step-title">${escapeHtml(q2Ready.title)}</h1>
        <p class="step-hint" style="font-size: 15px; line-height: 1.55;">
          ${escapeHtml(q2Ready.body)}
        </p>
      </div>
      <div style="margin-top: auto;">
        <button type="button" class="btn btn-primary" id="btn-show-first" ${ui.startingQ2 ? 'disabled' : ''}>
          ${escapeHtml(ui.startingQ2 ? SURVEY_CONFIG.copy.intro.loadingButton : q2Ready.showButton)}
        </button>
      </div>
    </main>
  `;
}

function renderQ2RevealStep() {
  const { q2Reveal } = SURVEY_CONFIG.copy;
  const firstId = state.displayOrder[0];
  const variant = variantById.get(firstId);

  return `
    <div class="reveal-shell">
      <header class="reveal-topbar">
        <div class="reveal-topbar-row">
          <div class="reveal-timer-pill">
            <span class="reveal-timer-dot" aria-hidden="true"></span>
            <span id="reveal-seconds">${SURVEY_CONFIG.firstImpressionSeconds} ${escapeHtml(q2Reveal.secondsSuffix)}</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-skip-reveal">
            ${escapeHtml(q2Reveal.skipButton)}
          </button>
        </div>
        <div class="reveal-progress-track">
          <div class="reveal-progress-fill" id="reveal-progress-fill"></div>
        </div>
      </header>
      <div class="fullbleed-canvas">
        <img
          class="fullbleed-img"
          src="${escapeHtml(variant.src)}"
          alt="Экран магазина"
        />
      </div>
    </div>
  `;
}

function renderQ2AskStep() {
  const { q2Ask } = SURVEY_CONFIG.copy;
  const valid = isQ2Valid();
  const chipsHtml = state.q2ChipOrder
    .map((label) => {
      const selected = state.q2Chips.includes(label);
      return `
        <button
          type="button"
          class="emotion-chip ${selected ? 'selected' : ''}"
          data-q2-chip="${escapeHtml(label)}"
          aria-pressed="${selected}"
        >${escapeHtml(label)}</button>
      `;
    })
    .join('');

  return `
    <main class="step-page">
      <div class="step-meta">
        <span class="step-label">${escapeHtml(q2Ask.stepLabel)}</span>
        ${renderProgressDots(2)}
      </div>
      <h1 class="step-title">${escapeHtml(q2Ask.title)}</h1>
      <p class="step-hint">${escapeHtml(q2Ask.hint)}</p>
      <div class="emotion-chips" role="group" aria-label="${escapeHtml(q2Ask.title)}">
        ${chipsHtml}
      </div>
      ${
        ui.q2LimitNotice
          ? `<div class="notice-banner warn" role="status" aria-live="polite">${escapeHtml(q2Ask.limitNotice)}</div>`
          : ''
      }
      <input
        id="input-q2-custom"
        type="text"
        class="text-input"
        maxlength="120"
        autocomplete="off"
        placeholder="${escapeHtml(q2Ask.placeholder)}"
        value="${escapeHtml(state.q2CustomText)}"
      />
      <div style="margin-top: auto; padding-top: 24px;">
        <button type="button" class="btn btn-primary" id="btn-q2-next" ${valid ? '' : 'disabled'}>
          ${escapeHtml(q2Ask.nextButton)}
        </button>
      </div>
    </main>
  `;
}

function renderBrowseStep() {
  const { browse } = SURVEY_CONFIG.copy;
  const total = state.displayOrder.length;
  const currentId = state.displayOrder[state.browseIndex];
  const variant = variantById.get(currentId);
  markViewed(currentId);

  const viewedCount = state.viewedIds.length;
  const doneAll = allSevenViewed();
  const remaining = Math.max(0, total - viewedCount);

  const tabsHtml = state.displayOrder
    .map((id, idx) => {
      const isActive = idx === state.browseIndex;
      const isVisited = state.viewedIds.includes(id);
      const cls = [
        'variant-tab',
        isActive ? 'active' : '',
        isVisited ? 'visited' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button
          type="button"
          class="${cls}"
          data-browse-idx="${idx}"
          aria-label="Вариант ${idx + 1}"
          aria-current="${isActive ? 'true' : 'false'}"
        >${idx + 1}</button>
      `;
    })
    .join('');

  const centerCtaLabel = doneAll
    ? browse.proceedButton
    : `${browse.nextScreenButton} (${browse.remainingPrefix} ${remaining})`;

  return `
    <div class="browse-shell">
      <header class="browse-header">
        <div class="step-meta">
          <span class="step-label">${escapeHtml(browse.stepLabel)}</span>
          ${renderProgressDots(3)}
        </div>
        <div class="browse-header-top">
          <h1 class="browse-title">${escapeHtml(browse.title)}</h1>
          <span class="browse-counter ${doneAll ? 'complete' : ''}">
            ${escapeHtml(browse.viewedPrefix)} ${viewedCount} ${escapeHtml(browse.viewedOf)} ${total}
          </span>
        </div>
        <div class="variant-tabs" role="tablist" aria-label="Экраны 1–7">
          ${tabsHtml}
        </div>
      </header>

      <div class="browse-canvas-wrap">
        <div class="fullbleed-canvas">
          <img
            class="fullbleed-img"
            src="${escapeHtml(variant.src)}"
            alt="Вариант ${state.browseIndex + 1}"
          />
        </div>
      </div>

      <footer class="sticky-footer">
        <div class="footer-row">
          <button
            type="button"
            class="btn btn-secondary footer-icon-btn"
            id="btn-browse-prev"
            aria-label="${escapeHtml(browse.prevButton)}"
            ${state.browseIndex === 0 ? 'disabled' : ''}
          >←</button>
          <button
            type="button"
            class="btn btn-primary"
            id="btn-browse-cta"
          >${escapeHtml(centerCtaLabel)}</button>
          <button
            type="button"
            class="btn btn-secondary footer-icon-btn"
            id="btn-browse-next"
            aria-label="${escapeHtml(browse.nextScreenButton)}"
            ${state.browseIndex === total - 1 ? 'disabled' : ''}
          >→</button>
        </div>
      </footer>
    </div>
  `;
}

function renderVariantCards(mode) {
  const { q3, q4 } = SURVEY_CONFIG.copy;
  const compact = mode === 'q5';

  const cardsHtml = state.displayOrder
    .map((id, idx) => {
      const displayNum = idx + 1;
      const variant = variantById.get(id);
      const isTop = state.q3Top2.includes(id);
      const isWeak = state.q4Bottom1 === id;
      const isSim = state.q5SimilarPair.includes(id);

      let selected = false;
      let disabledTop = false;
      let labelMain = compact ? `№ ${displayNum}` : `Вариант ${displayNum}`;
      let statusHtml = '';

      if (mode === 'q3') {
        selected = isTop;
        if (selected) {
          statusHtml = '<span class="card-status-tag top-selected">Выбран ✓</span>';
        }
      } else if (mode === 'q4') {
        selected = isWeak;
        disabledTop = isTop;
        if (selected) {
          statusHtml = '<span class="card-status-tag weak-selected">Слабый ✓</span>';
        } else if (disabledTop) {
          statusHtml = `<span class="card-status-tag muted-top">${escapeHtml(q4.topBadge)}</span>`;
        }
      } else if (mode === 'q5') {
        selected = isSim;
        if (selected) {
          statusHtml = '<span class="card-status-tag sim-selected">Пара ✓</span>';
        }
      }

      const cardClasses = [
        'variant-card',
        `mode-${mode}`,
        selected ? 'selected' : '',
        disabledTop ? 'disabled-top' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const zoomBtnContent = compact
        ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`
        : escapeHtml(q3.zoomLabel);

      return `
        <div class="${cardClasses}">
          <button
            type="button"
            class="variant-thumb-btn"
            data-pick-mode="${mode}"
            data-variant-id="${escapeHtml(id)}"
            ${disabledTop ? 'disabled' : ''}
            aria-label="Выбрать вариант ${displayNum}"
            aria-pressed="${selected}"
          >
            <div class="variant-thumb-wrap">
              <img
                class="variant-thumb"
                src="${escapeHtml(variant.src)}"
                alt="Вариант ${displayNum}"
                loading="lazy"
              />
            </div>
          </button>
          <div class="card-footer-strip">
            <button
              type="button"
              class="card-select-btn"
              data-pick-mode="${mode}"
              data-variant-id="${escapeHtml(id)}"
              ${disabledTop ? 'disabled' : ''}
              aria-pressed="${selected}"
            >
              <span class="card-label-main">${escapeHtml(labelMain)}</span>
              ${statusHtml}
            </button>
            <button
              type="button"
              class="card-zoom-btn"
              data-zoom-id="${escapeHtml(id)}"
              data-zoom-mode="${mode}"
              aria-label="${escapeHtml(q3.zoomLabel)} вариант ${displayNum}"
            >${zoomBtnContent}</button>
          </div>
        </div>
      `;
    })
    .join('');

  return `<div class="variant-grid ${compact ? 'compact' : ''}">${cardsHtml}</div>`;
}

function renderQ3Step() {
  const { q3 } = SURVEY_CONFIG.copy;
  const count = state.q3Top2.length;
  const canNext = count === 2;

  return `
    <main class="step-page has-sticky-footer">
      <div class="step-meta">
        <span class="step-label">${escapeHtml(q3.stepLabel)}</span>
        ${renderProgressDots(4)}
      </div>
      <h1 class="step-title">${escapeHtml(q3.title)}</h1>
      <p class="step-hint">${escapeHtml(q3.hint)}</p>
      ${renderVariantCards('q3')}
    </main>
    <footer class="sticky-footer">
      ${
        ui.q3LimitNotice
          ? `<div class="footer-notice" role="status" aria-live="polite">${escapeHtml(q3.limitNotice)}</div>`
          : `<div class="footer-status">${escapeHtml(q3.counterPrefix)} ${count} ${escapeHtml(q3.counterOf)}</div>`
      }
      <div class="footer-row">
        <button type="button" class="btn btn-secondary" id="btn-q3-back">
          ← ${escapeHtml(q3.backButton)}
        </button>
        <button type="button" class="btn btn-primary" id="btn-q3-next" ${canNext ? '' : 'disabled'}>
          ${escapeHtml(q3.nextButton)}
        </button>
      </div>
    </footer>
  `;
}

function renderQ4Step() {
  const { q4 } = SURVEY_CONFIG.copy;
  const canNext = Boolean(state.q4Bottom1);

  return `
    <main class="step-page has-sticky-footer">
      <div class="step-meta">
        <span class="step-label">${escapeHtml(q4.stepLabel)}</span>
        ${renderProgressDots(4)}
      </div>
      <h1 class="step-title">${escapeHtml(q4.title)}</h1>
      <p class="step-hint">${escapeHtml(q4.hint)}</p>
      ${renderVariantCards('q4')}
    </main>
    <footer class="sticky-footer">
      <div class="footer-row">
        <button type="button" class="btn btn-secondary" id="btn-q4-back">
          ← ${escapeHtml(q4.backButton)}
        </button>
        <button type="button" class="btn btn-primary" id="btn-q4-next" ${canNext ? '' : 'disabled'}>
          ${escapeHtml(q4.nextButton)}
        </button>
      </div>
    </footer>
  `;
}

function renderQ5Step() {
  const { q5 } = SURVEY_CONFIG.copy;
  const halfPair = state.q5SimilarPair.length === 1;
  const canSubmit = !halfPair && !ui.submitting;

  const topChips = state.q3Top2
    .map((id) => {
      const v = variantById.get(id);
      const num = getDisplayNum(id);
      return `
        <button type="button" class="recap-chip top" data-zoom-id="${escapeHtml(id)}" data-zoom-mode="view">
          <img src="${escapeHtml(v.src)}" alt="Вариант ${num}" />
          <span>№ ${num}</span>
        </button>
      `;
    })
    .join('');

  const weakVar = variantById.get(state.q4Bottom1);
  const weakNum = getDisplayNum(state.q4Bottom1);
  const weakChip = weakVar
    ? `
      <button type="button" class="recap-chip weak" data-zoom-id="${escapeHtml(weakVar.id)}" data-zoom-mode="view">
        <img src="${escapeHtml(weakVar.src)}" alt="Вариант ${weakNum}" />
        <span>№ ${weakNum}</span>
      </button>
    `
    : '';

  let footerNoticeHtml = '';
  if (ui.q5LimitNotice) {
    footerNoticeHtml = `<div class="footer-notice" role="status" aria-live="polite">${escapeHtml(q5.limitNotice)}</div>`;
  } else if (halfPair) {
    footerNoticeHtml = `<div class="footer-notice" role="status" aria-live="polite">${escapeHtml(q5.similarHalfWarning)}</div>`;
  }

  return `
    <main class="step-page has-sticky-footer">
      <div class="step-meta">
        <span class="step-label">${escapeHtml(q5.stepLabel)}</span>
        ${renderProgressDots(5)}
      </div>

      <section class="q5-section">
        <div class="section-heading-row">
          <h1>${escapeHtml(q5.similarTitle)}</h1>
          <span class="optional-tag">${escapeHtml(q5.optionalBadge)}</span>
        </div>
        <p class="step-hint" style="margin-bottom: 12px;">${escapeHtml(q5.similarHint)}</p>
        ${renderVariantCards('q5')}
      </section>

      <section class="q5-section">
        <div class="section-heading-row">
          <h2>${escapeHtml(q5.commentTitle)}</h2>
          <span class="optional-tag">${escapeHtml(q5.optionalBadge)}</span>
        </div>
        <div class="recap-bar">
          <div class="recap-group">
            <div class="recap-label">${escapeHtml(q5.summaryTopLabel)}</div>
            <div class="recap-chips">${topChips}</div>
          </div>
          <div class="recap-group" style="flex: 0.7;">
            <div class="recap-label">${escapeHtml(q5.summaryWeakLabel)}</div>
            <div class="recap-chips">${weakChip}</div>
          </div>
        </div>
        <textarea
          id="input-q5-comment"
          class="text-area"
          rows="4"
          maxlength="800"
          placeholder="${escapeHtml(q5.commentPlaceholder)}"
        >${escapeHtml(state.q5Comment)}</textarea>
      </section>

      ${
        ui.submitError
          ? `<div class="notice-banner danger">${escapeHtml(ui.submitError)}</div>`
          : ''
      }
    </main>

    <footer class="sticky-footer">
      ${footerNoticeHtml}
      <div class="footer-row">
        <button type="button" class="btn btn-secondary" id="btn-q5-back" ${ui.submitting ? 'disabled' : ''}>
          ← ${escapeHtml(q5.backButton)}
        </button>
        <button type="button" class="btn btn-primary" id="btn-submit" ${canSubmit ? '' : 'disabled'}>
          ${escapeHtml(ui.submitting ? q5.submittingButton : q5.submitButton)}
        </button>
      </div>
    </footer>
  `;
}

function renderThanksStep(already) {
  const { thanks } = SURVEY_CONFIG.copy;
  return `
    <main class="thanks-wrap">
      <div class="thanks-icon" aria-hidden="true">✓</div>
      <h1>${escapeHtml(already ? thanks.alreadySubmittedTitle : thanks.title)}</h1>
      <p>${escapeHtml(already ? thanks.alreadySubmittedBody : thanks.body)}</p>
      ${
        state.demoSubmitted
          ? `<div class="demo-box">${escapeHtml(thanks.demoNotice)}</div>`
          : ''
      }
    </main>
  `;
}

function renderModal() {
  if (!ui.modal) return '';
  const { variantId, displayNum, mode } = ui.modal;
  const variant = variantById.get(variantId);
  const { modal } = SURVEY_CONFIG.copy;

  let actionBtnHtml = '';
  if (mode === 'q3') {
    const selected = state.q3Top2.includes(variantId);
    const full = !selected && state.q3Top2.length >= 2;
    actionBtnHtml = `
      <button
        type="button"
        class="btn ${selected ? 'btn-secondary' : 'btn-primary'}"
        style="width:100%;"
        id="btn-modal-toggle"
        ${full ? 'disabled' : ''}
      >${escapeHtml(selected ? modal.unselectTop : modal.selectTop)}</button>
    `;
  } else if (mode === 'q4' && !state.q3Top2.includes(variantId)) {
    const selected = state.q4Bottom1 === variantId;
    actionBtnHtml = `
      <button
        type="button"
        class="btn ${selected ? 'btn-secondary' : 'btn-primary'}"
        style="width:100%;"
        id="btn-modal-toggle"
      >${escapeHtml(selected ? modal.unselectWeak : modal.selectWeak)}</button>
    `;
  } else if (mode === 'q5') {
    const selected = state.q5SimilarPair.includes(variantId);
    const full = !selected && state.q5SimilarPair.length >= 2;
    actionBtnHtml = `
      <button
        type="button"
        class="btn ${selected ? 'btn-secondary' : 'btn-primary'}"
        style="width:100%;"
        id="btn-modal-toggle"
        ${full ? 'disabled' : ''}
      >${escapeHtml(selected ? modal.unselectSimilar : modal.selectSimilar)}</button>
    `;
  }

  return `
    <div class="modal-backdrop" id="modal-backdrop" role="dialog" aria-modal="true" aria-label="${escapeHtml(modal.titlePrefix)} ${displayNum}">
      <div class="modal-sheet">
        <header class="modal-header">
          <h2 class="modal-title">${escapeHtml(modal.titlePrefix)} ${displayNum}</h2>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-modal-close">
            ${escapeHtml(modal.closeLabel)}
          </button>
        </header>
        <div class="modal-scroll">
          <div class="fullbleed-canvas">
            <img class="fullbleed-img" src="${escapeHtml(variant.src)}" alt="Вариант ${displayNum}" />
          </div>
        </div>
        ${actionBtnHtml ? `<div class="modal-footer">${actionBtnHtml}</div>` : ''}
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  document.title = SURVEY_CONFIG.copy.pageTitle;

  const isWide = window.innerWidth > SURVEY_CONFIG.desktopMinWidth;
  if (isWide && !state.desktopBypassed && state.step !== 'already_done') {
    root.innerHTML = renderDesktopGate();
    bindEvents();
    return;
  }

  let bodyHtml = '';
  switch (state.step) {
    case 'intro':
      bodyHtml = renderIntroStep();
      break;
    case 'q2_ready':
      bodyHtml = renderQ2ReadyStep();
      break;
    case 'q2_reveal':
      bodyHtml = renderQ2RevealStep();
      break;
    case 'q2_ask':
      bodyHtml = renderQ2AskStep();
      break;
    case 'browse':
      bodyHtml = renderBrowseStep();
      break;
    case 'q3':
      bodyHtml = renderQ3Step();
      break;
    case 'q4':
      bodyHtml = renderQ4Step();
      break;
    case 'q5':
      bodyHtml = renderQ5Step();
      break;
    case 'thanks':
      bodyHtml = renderThanksStep(false);
      break;
    case 'already_done':
      bodyHtml = renderThanksStep(true);
      break;
    default:
      bodyHtml = renderIntroStep();
  }

  const shellClass =
    isWide && state.desktopBypassed ? 'app-shell desktop-frame' : 'app-shell';
  root.innerHTML = `<div class="${shellClass}">${bodyHtml}</div>${renderModal()}`;
  bindEvents();
}

function bindEvents() {
  // Desktop Gate
  const copyBtn = document.getElementById('btn-copy-url');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const shareUrl = buildCleanShareUrl();
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        const tmp = document.createElement('input');
        tmp.value = shareUrl;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
      }
      ui.copied = true;
      render();
      setTimeout(() => {
        ui.copied = false;
        if (!state.desktopBypassed) render();
      }, 2200);
    });
  }

  const bypassBtn = document.getElementById('btn-desktop-bypass');
  if (bypassBtn) {
    bypassBtn.addEventListener('click', () => {
      state.desktopBypassed = true;
      state.deviceType = 'desktop_fallback';
      saveDraft();
      ensureSlotPromise();
      render();
    });
  }

  // Step 1: Intro + Q1
  document.querySelectorAll('[data-cohort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cohort = btn.dataset.cohort;
      saveDraft();
      render();
    });
  });

  const startBtn = document.getElementById('btn-start-survey');
  if (startBtn) {
    startBtn.addEventListener('click', async () => {
      if (!state.cohort || ui.startingQ2) return;
      ui.startingQ2 = true;
      render();
      await ensureSlotPromise();
      const firstSrc = variantById.get(state.displayOrder[0]).src;
      await preloadImage(firstSrc);
      ui.startingQ2 = false;
      setStep('q2_ready');
    });
  }

  // Step 2a: Q2 Ready
  const showFirstBtn = document.getElementById('btn-show-first');
  if (showFirstBtn) {
    showFirstBtn.addEventListener('click', async () => {
      if (ui.startingQ2) return;
      ui.startingQ2 = true;
      render();
      await ensureSlotPromise();
      const firstSrc = variantById.get(state.displayOrder[0]).src;
      await preloadImage(firstSrc);
      ui.startingQ2 = false;
      setStep('q2_reveal');
      startRevealTimer();
    });
  }

  // Step 2b: Q2 Reveal
  const skipRevealBtn = document.getElementById('btn-skip-reveal');
  if (skipRevealBtn) {
    skipRevealBtn.addEventListener('click', () => finishReveal());
  }

  // Step 2c: Q2 Ask (chips + optional custom text)
  document.querySelectorAll('[data-q2-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleQ2Chip(btn.dataset.q2Chip);
      render();
    });
  });

  const q2CustomInput = document.getElementById('input-q2-custom');
  if (q2CustomInput) {
    q2CustomInput.addEventListener('input', (e) => {
      state.q2CustomText = e.target.value;
      state.q2Answer = serializeQ2Answer(state.q2Chips, state.q2CustomText);
      saveDraft();
      const nextBtn = document.getElementById('btn-q2-next');
      if (nextBtn) {
        nextBtn.disabled = !isQ2Valid();
      }
    });
    q2CustomInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && isQ2Valid()) {
        state.browseIndex = 0;
        setStep('browse');
      }
    });
  }

  const q2NextBtn = document.getElementById('btn-q2-next');
  if (q2NextBtn) {
    q2NextBtn.addEventListener('click', () => {
      if (!isQ2Valid()) return;
      state.browseIndex = 0;
      setStep('browse');
    });
  }

  // Step 3: Browse
  document.querySelectorAll('[data-browse-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.browseIdx);
      state.browseIndex = idx;
      saveDraft();
      render();
      scrollToTop();
    });
  });

  const browsePrev = document.getElementById('btn-browse-prev');
  if (browsePrev) {
    browsePrev.addEventListener('click', () => {
      if (state.browseIndex > 0) {
        state.browseIndex -= 1;
        saveDraft();
        render();
        scrollToTop();
      }
    });
  }

  const browseNext = document.getElementById('btn-browse-next');
  if (browseNext) {
    browseNext.addEventListener('click', () => {
      if (state.browseIndex < state.displayOrder.length - 1) {
        state.browseIndex += 1;
        saveDraft();
        render();
        scrollToTop();
      }
    });
  }

  const browseCta = document.getElementById('btn-browse-cta');
  if (browseCta) {
    browseCta.addEventListener('click', () => {
      if (allSevenViewed()) {
        setStep('q3');
      } else {
        const nextIdx = findNextUnviewedIndex();
        if (nextIdx >= 0) {
          state.browseIndex = nextIdx;
          saveDraft();
          render();
          scrollToTop();
        }
      }
    });
  }

  // Variant picking (Q3, Q4, Q5)
  document.querySelectorAll('[data-pick-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.pickMode;
      const id = btn.dataset.variantId;
      if (mode === 'q3') toggleQ3(id);
      else if (mode === 'q4') toggleQ4(id);
      else if (mode === 'q5') toggleQ5Similar(id);
      render();
    });
  });

  // Zoom triggers
  document.querySelectorAll('[data-zoom-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.zoomId;
      const mode = btn.dataset.zoomMode || 'view';
      ui.modal = {
        variantId: id,
        displayNum: getDisplayNum(id),
        mode,
      };
      document.body.style.overflow = 'hidden';
      render();
    });
  });

  // Q3 navigation
  const q3Back = document.getElementById('btn-q3-back');
  if (q3Back) q3Back.addEventListener('click', () => setStep('browse'));
  const q3Next = document.getElementById('btn-q3-next');
  if (q3Next) {
    q3Next.addEventListener('click', () => {
      if (state.q3Top2.length === 2) setStep('q4');
    });
  }

  // Q4 navigation
  const q4Back = document.getElementById('btn-q4-back');
  if (q4Back) q4Back.addEventListener('click', () => setStep('q3'));
  const q4Next = document.getElementById('btn-q4-next');
  if (q4Next) {
    q4Next.addEventListener('click', () => {
      if (state.q4Bottom1) setStep('q5');
    });
  }

  // Q5 comment + navigation
  const q5Comment = document.getElementById('input-q5-comment');
  if (q5Comment) {
    q5Comment.addEventListener('input', (e) => {
      state.q5Comment = e.target.value;
      saveDraft();
    });
  }

  const q5Back = document.getElementById('btn-q5-back');
  if (q5Back) q5Back.addEventListener('click', () => setStep('q4'));

  const submitBtn = document.getElementById('btn-submit');
  if (submitBtn) submitBtn.addEventListener('click', submitSurvey);

  // Modal controls
  const closeModal = () => {
    ui.modal = null;
    document.body.style.overflow = '';
    render();
  };

  const modalClose = document.getElementById('btn-modal-close');
  if (modalClose) modalClose.addEventListener('click', closeModal);

  const modalBackdrop = document.getElementById('modal-backdrop');
  if (modalBackdrop) {
    modalBackdrop.addEventListener('click', (e) => {
      if (e.target === modalBackdrop) closeModal();
    });
  }

  const modalToggle = document.getElementById('btn-modal-toggle');
  if (modalToggle && ui.modal) {
    modalToggle.addEventListener('click', () => {
      const { variantId, mode } = ui.modal;
      if (mode === 'q3') toggleQ3(variantId);
      else if (mode === 'q4') toggleQ4(variantId);
      else if (mode === 'q5') toggleQ5Similar(variantId);
      closeModal();
    });
  }
}

// Kick off slot resolution early when on mobile (or already bypassed)
if (state.desktopBypassed && state.step !== 'already_done') {
  ensureSlotPromise();
}
if (state.step === 'q2_ask' || state.step === 'browse') {
  preloadRemainingVariants();
}

render();
