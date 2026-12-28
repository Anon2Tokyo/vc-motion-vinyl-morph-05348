import './styles.css';

function createAlbumCoverSvg(prefix: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" role="img" aria-label="Midnight Telemetry Album Cover">
  <defs>
    <linearGradient id="${prefix}-bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0F172A"/>
      <stop offset="55%" stop-color="#1E293B"/>
      <stop offset="100%" stop-color="#312E81"/>
    </linearGradient>
    <radialGradient id="${prefix}-sunGlow" cx="50%" cy="46%" r="42%">
      <stop offset="0%" stop-color="#FDE68A" stop-opacity="0.95"/>
      <stop offset="48%" stop-color="#F59E0B" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#F59E0B" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${prefix}-waveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38BDF8"/>
      <stop offset="50%" stop-color="#818CF8"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect width="400" height="400" rx="28" fill="url(#${prefix}-bgGrad)"/>
  <circle cx="200" cy="184" r="136" fill="url(#${prefix}-sunGlow)"/>
  <g fill="none" stroke="#94A3B8" stroke-opacity="0.22" stroke-width="1.5">
    <circle cx="200" cy="184" r="64"/>
    <circle cx="200" cy="184" r="98"/>
    <circle cx="200" cy="184" r="132"/>
    <line x1="36" y1="184" x2="364" y2="184"/>
    <line x1="200" y1="28" x2="200" y2="340"/>
  </g>
  <circle cx="200" cy="184" r="52" fill="#0F172A" stroke="#F8FAFC" stroke-opacity="0.85" stroke-width="3"/>
  <circle cx="200" cy="184" r="16" fill="#F59E0B"/>
  <path d="M 48 296 Q 96 254, 144 296 T 240 296 T 352 296" fill="none" stroke="url(#${prefix}-waveGrad)" stroke-width="6" stroke-linecap="round"/>
  <path d="M 48 318 Q 96 286, 144 318 T 240 318 T 352 318" fill="none" stroke="#38BDF8" stroke-opacity="0.55" stroke-width="3" stroke-linecap="round"/>
  <text x="36" y="54" fill="#E2E8F0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" letter-spacing="3">NOCTURNE / 04</text>
  <text x="36" y="366" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="600" letter-spacing="1.5">MIDNIGHT TELEMETRY</text>
</svg>`;
}

const SPEC = {
  durationSec: 228,
  initialTimeSec: 72,
  morphDurationMs: 420,
  morphEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  staggerStepMs: 40,
  snapBackDurationMs: 360,
  snapBackEasing: 'cubic-bezier(0.18, 1.18, 0.32, 1)',
  dismissThresholdPx: 120,
  vinylTargetVel: 108,
  vinylDecelLambda: 4.2,
  vinylAccelLambda: 6.0,
  waveRestScale: 0.22,
};

// DOM References
const ambientCopy = document.getElementById('ambient-copy') as HTMLElement;
const miniPlayer = document.getElementById('mini-player') as HTMLDivElement;
const miniExpandBtn = document.getElementById('mini-expand-btn') as HTMLButtonElement;
const miniCover = document.getElementById('mini-cover') as HTMLSpanElement;
const miniTime = document.getElementById('mini-time') as HTMLSpanElement;
const miniPlayBtn = document.getElementById('mini-play-btn') as HTMLButtonElement;

const expandedBackdrop = document.getElementById('expanded-backdrop') as HTMLDivElement;
const expandedCard = document.getElementById('expanded-card') as HTMLElement;
const expandedCardSurface = document.getElementById('expanded-card-surface') as HTMLDivElement;
const expandedCardContent = document.getElementById('expanded-card-content') as HTMLDivElement;
const expandedCover = document.getElementById('expanded-cover') as HTMLDivElement;
const morphCoverGhost = document.getElementById('morph-cover-ghost') as HTMLDivElement;
const collapseBtn = document.getElementById('collapse-btn') as HTMLButtonElement;
const vinylWrap = document.getElementById('vinyl-wrap') as HTMLDivElement;
const vinylDisc = document.getElementById('vinyl-disc') as HTMLDivElement;
const expandedPlayBtn = document.getElementById('expanded-play-btn') as HTMLButtonElement;
const prevBtn = document.getElementById('prev-btn') as HTMLButtonElement;
const nextBtn = document.getElementById('next-btn') as HTMLButtonElement;

const scrubberTrack = document.getElementById('scrubber-track') as HTMLDivElement;
const scrubberFill = document.getElementById('scrubber-fill') as HTMLDivElement;
const scrubberThumb = document.getElementById('scrubber-thumb') as HTMLDivElement;
const timeElapsed = document.getElementById('time-elapsed') as HTMLSpanElement;
const timeRemaining = document.getElementById('time-remaining') as HTMLSpanElement;

const btnRate1x = document.getElementById('btn-rate-1x') as HTMLButtonElement;
const btnRate05x = document.getElementById('btn-rate-05x') as HTMLButtonElement;
const btnReducedMotion = document.getElementById('btn-reduced-motion') as HTMLButtonElement;

const staggerNodes = Array.from(
  expandedCard.querySelectorAll<HTMLElement>('[data-stagger]')
).sort((a, b) => Number(a.dataset.stagger) - Number(b.dataset.stagger));
const waveBars = Array.from(document.querySelectorAll<HTMLSpanElement>('.wave-bar'));

// Inject original SVG album cover into each slot with unique <defs> IDs
miniCover.innerHTML = createAlbumCoverSvg('mini');
expandedCover.innerHTML = createAlbumCoverSvg('exp');
morphCoverGhost.innerHTML = createAlbumCoverSvg('ghost');

// State
let isExpanded = false;
let isAnimating = false;
let isPlaying = false;
let playbackRate = 1.0;
const mediaReducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotionOverride: boolean | null = null;

let currentTimeSec = SPEC.initialTimeSec;
let vinylAngleDeg = 0;
let vinylAngularVel = 0;
let wavePhaseSec = 0;
const waveScales = waveBars.map(() => SPEC.waveRestScale);

// Cached scrubber geometry & last-rendered strings (zero per-frame DOM reads)
let cachedTrackWidth = 364;
let lastFormattedElapsed = '';
let lastFormattedRemaining = '';
let activeSnapAnim: Animation | null = null;
let suppressBackdropClick = false;
let rafId: number | null = null;
let lastFrameTs = performance.now();

const trackResizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    if (entry.contentRect.width > 0) {
      cachedTrackWidth = entry.contentRect.width;
      syncScrubberUI();
    }
  }
});
trackResizeObserver.observe(scrubberTrack);

function safeSetPointerCapture(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Ignore synthetic PointerEvents without active pointer capture
  }
}

function safeReleasePointerCapture(el: Element, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore synthetic PointerEvents
  }
}

function isReducedMotion(): boolean {
  return reducedMotionOverride !== null ? reducedMotionOverride : mediaReducedQuery.matches;
}

function syncWaveBarsToRest(): void {
  waveBars.forEach((bar, i) => {
    waveScales[i] = SPEC.waveRestScale;
    bar.style.transform = `scaleY(${SPEC.waveRestScale.toFixed(3)})`;
  });
}

function syncReducedMotionUI(): void {
  const active = isReducedMotion();
  document.documentElement.classList.toggle('reduced-motion', active);
  btnReducedMotion.classList.toggle('active', active);
  btnReducedMotion.setAttribute('aria-pressed', String(active));
  btnReducedMotion.textContent = `减弱动效: ${active ? '开' : '关'}`;
  if (active) {
    vinylAngularVel = 0;
    syncWaveBarsToRest();
  }
}

mediaReducedQuery.addEventListener('change', () => {
  if (reducedMotionOverride === null) {
    syncReducedMotionUI();
    if (isPlaying) ensureTickRunning();
  }
});

function formatTime(seconds: number): string {
  const clamped = Math.max(0, Math.min(SPEC.durationSec, Math.floor(seconds)));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function syncScrubberUI(): void {
  const clamped = Math.max(0, Math.min(SPEC.durationSec, currentTimeSec));
  const ratio = clamped / SPEC.durationSec;
  scrubberFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
  const thumbX = ratio * cachedTrackWidth;
  scrubberThumb.style.transform = `translateX(${thumbX.toFixed(2)}px)`;

  const elapsedSec = Math.floor(clamped);
  const remainingSec = Math.max(0, SPEC.durationSec - elapsedSec);
  const formattedElapsed = formatTime(elapsedSec);
  const formattedRemaining = `-${formatTime(remainingSec)}`;

  if (formattedElapsed !== lastFormattedElapsed) {
    lastFormattedElapsed = formattedElapsed;
    timeElapsed.textContent = formattedElapsed;
    miniTime.textContent = formattedElapsed;
    scrubberTrack.setAttribute('aria-valuenow', String(elapsedSec));
    scrubberTrack.setAttribute('aria-valuetext', `${formattedElapsed} / ${formatTime(SPEC.durationSec)}`);
  }
  if (formattedRemaining !== lastFormattedRemaining) {
    lastFormattedRemaining = formattedRemaining;
    timeRemaining.textContent = formattedRemaining;
  }
}

function syncPlayUI(): void {
  const label = isPlaying ? '暂停' : '播放';
  miniPlayBtn.classList.toggle('is-playing', isPlaying);
  expandedPlayBtn.classList.toggle('is-playing', isPlaying);
  miniPlayBtn.setAttribute('aria-label', label);
  expandedPlayBtn.setAttribute('aria-label', label);
  miniPlayBtn.setAttribute('aria-pressed', String(isPlaying));
  expandedPlayBtn.setAttribute('aria-pressed', String(isPlaying));
}

function togglePlay(): void {
  isPlaying = !isPlaying;
  syncPlayUI();
  ensureTickRunning();
}

function seekTo(nextSec: number): void {
  currentTimeSec = Math.max(0, Math.min(SPEC.durationSec, nextSec));
  syncScrubberUI();
}

// True Shared-Element FLIP Expand:
// - Top-level #morph-cover-ghost scales uniformly (1:1 aspect) without parent scaleY distortion
// - #expanded-card-surface absorbs non-uniform card shell scaling so buttons, text, and vinyl never squash
// - fill:'forwards' + immediate handoff on ghostAnim.finished eliminates any end-of-flight flash
async function expandPlayer(): Promise<void> {
  if (isExpanded || isAnimating) return;
  isAnimating = true;

  // FIRST: measure mini card & mini cover before layout switch
  const firstCardRect = miniPlayer.getBoundingClientRect();
  const firstCoverRect = miniCover.getBoundingClientRect();

  // Switch to expanded layout
  miniPlayer.classList.add('is-hidden');
  miniExpandBtn.setAttribute('aria-expanded', 'true');
  ambientCopy.classList.add('is-obscured');
  expandedBackdrop.classList.remove('hidden');
  expandedBackdrop.setAttribute('aria-hidden', 'false');
  isExpanded = true;

  // LAST: single batched layout read for expanded card, cover & scrubber width
  const lastCardRect = expandedCard.getBoundingClientRect();
  const lastCoverRect = expandedCover.getBoundingClientRect();
  const measuredTrackWidth = scrubberTrack.clientWidth;
  if (measuredTrackWidth > 0) {
    cachedTrackWidth = measuredTrackWidth;
  }
  syncScrubberUI();

  if (isReducedMotion()) {
    const anim = expandedCard.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 120,
      easing: 'ease-out',
    });
    await anim.finished.catch(() => undefined);
    collapseBtn.focus({ preventScroll: true });
    isAnimating = false;
    return;
  }

  // INVERT: compositor-only deltas
  const cardDx = firstCardRect.left + firstCardRect.width / 2 - (lastCardRect.left + lastCardRect.width / 2);
  const cardDy = firstCardRect.top + firstCardRect.height / 2 - (lastCardRect.top + lastCardRect.height / 2);
  const cardSx = firstCardRect.width / lastCardRect.width;
  const cardSy = firstCardRect.height / lastCardRect.height;

  const coverSx = firstCoverRect.width / lastCoverRect.width;
  const coverSy = firstCoverRect.height / lastCoverRect.height;
  const duration = Math.round(SPEC.morphDurationMs / playbackRate);

  // Sync ghost box dimensions with expanded cover (handles responsive sizes cleanly)
  morphCoverGhost.style.width = `${lastCoverRect.width}px`;
  morphCoverGhost.style.height = `${lastCoverRect.height}px`;
  expandedCover.classList.add('is-morph-hidden');
  morphCoverGhost.classList.remove('hidden');

  const backdropAnim = expandedBackdrop.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration,
    easing: SPEC.morphEasing,
  });

  // Card surface handles shell morph (opaque so ambient copy never bleeds through)
  const surfaceAnim = expandedCardSurface.animate(
    [
      { transform: `translate3d(${cardDx}px, ${cardDy}px, 0) scale(${cardSx}, ${cardSy})`, opacity: 1 },
      { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
    ],
    { duration, easing: SPEC.morphEasing }
  );

  // Card content translates smoothly along with shell (no scale!) so topbar & controls stay inside shell without squashing
  const contentAnim = expandedCardContent.animate(
    [
      { transform: `translate3d(0, ${Math.round(cardDy)}px, 0)` },
      { transform: 'translate3d(0, 0, 0)' },
    ],
    { duration, easing: SPEC.morphEasing }
  );

  // Independent top-level ghost cover scales uniformly without squashing
  const ghostAnim = morphCoverGhost.animate(
    [
      { transform: `translate3d(${firstCoverRect.left}px, ${firstCoverRect.top}px, 0) scale(${coverSx}, ${coverSy})` },
      { transform: `translate3d(${lastCoverRect.left}px, ${lastCoverRect.top}px, 0) scale(1, 1)` },
    ],
    { duration, easing: SPEC.morphEasing, fill: 'forwards' }
  );

  // Outer vinyl wrapper translates/fades while inner #vinyl-disc keeps spinning uninterrupted
  const vinylAnim = vinylWrap.animate(
    [
      { transform: 'translate3d(-44px, 0, 0) scale(0.84)', opacity: 0 },
      { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
    ],
    { duration: Math.round(duration * 1.05), easing: SPEC.morphEasing }
  );

  // Seamless handoff immediately when ghost lands (prevents snapping back to (0,0) while vinyl finishes)
  const handoffDone = ghostAnim.finished
    .catch(() => undefined)
    .then(() => {
      expandedCover.classList.remove('is-morph-hidden');
      morphCoverGhost.classList.add('hidden');
      ghostAnim.cancel();
    });

  // Base stagger offset (120ms) ensures card shell rises over topbar before children fade in; step remains strictly 40ms
  const staggerBaseDelayMs = 120;
  const staggerAnims = staggerNodes.map((node, idx) =>
    node.animate(
      [
        { transform: 'translate3d(0, 14px, 0)', opacity: 0 },
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      ],
      {
        duration: Math.round(260 / playbackRate),
        delay: Math.round((staggerBaseDelayMs + idx * SPEC.staggerStepMs) / playbackRate),
        easing: SPEC.morphEasing,
        fill: 'backwards',
      }
    )
  );

  const dragHandle = document.getElementById('drag-handle') as HTMLDivElement;
  const handleAnim = dragHandle.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: Math.round(220 / playbackRate),
    delay: Math.round(180 / playbackRate),
    easing: SPEC.morphEasing,
    fill: 'backwards',
  });

  await Promise.all([
    backdropAnim.finished.catch(() => undefined),
    surfaceAnim.finished.catch(() => undefined),
    contentAnim.finished.catch(() => undefined),
    vinylAnim.finished.catch(() => undefined),
    handleAnim.finished.catch(() => undefined),
    handoffDone,
    ...staggerAnims.map((a) => a.finished.catch(() => undefined)),
  ]);

  collapseBtn.focus({ preventScroll: true });
  isAnimating = false;
}

// Reverse True Shared-Element FLIP Collapse
async function collapsePlayer(fromDragOffsetY = 0): Promise<void> {
  if (!isExpanded || isAnimating) return;
  isAnimating = true;

  // Clean up any in-progress drag gesture (e.g. Escape pressed mid-drag) so pointermove never leaks transform
  if (dragPointerId !== null) {
    safeReleasePointerCapture(expandedCard, dragPointerId);
    if (fromDragOffsetY === 0 && dragOffsetY !== 0) {
      fromDragOffsetY = dragOffsetY;
    }
    dragPointerId = null;
    dragOffsetY = 0;
    dragBaseOffsetY = 0;
    didDragMove = false;
  }

  if (activeSnapAnim) {
    activeSnapAnim.cancel();
    activeSnapAnim = null;
  }

  // FIRST: measure current on-screen card & cover rects
  const firstCardRect = expandedCard.getBoundingClientRect();
  const firstCoverRect = expandedCover.getBoundingClientRect();

  // Temporarily reveal mini-player to measure exact target rects
  miniPlayer.classList.remove('is-hidden');
  const targetCardRect = miniPlayer.getBoundingClientRect();
  const targetCoverRect = miniCover.getBoundingClientRect();
  miniPlayer.classList.add('is-hidden');

  const cancelList: Animation[] = [];

  if (isReducedMotion()) {
    const anim = expandedCard.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 100,
      easing: 'ease-in',
      fill: 'forwards',
    });
    cancelList.push(anim);
    await anim.finished.catch(() => undefined);
  } else {
    // Explicit untransformed card center makes target delta crystal clear
    const baseCardCenterX = firstCardRect.left + firstCardRect.width / 2;
    const baseCardCenterY = firstCardRect.top + firstCardRect.height / 2 - fromDragOffsetY;
    const targetDx = targetCardRect.left + targetCardRect.width / 2 - baseCardCenterX;
    const targetDy = targetCardRect.top + targetCardRect.height / 2 - baseCardCenterY;
    const sx = targetCardRect.width / firstCardRect.width;
    const sy = targetCardRect.height / firstCardRect.height;

    const coverSx = targetCoverRect.width / firstCoverRect.width;
    const coverSy = targetCoverRect.height / firstCoverRect.height;
    const duration = Math.round(SPEC.morphDurationMs / playbackRate);

    // Clear inline drag transform on outer card and transfer offset cleanly into WAAPI keyframes
    expandedCard.style.transform = '';
    morphCoverGhost.style.width = `${firstCoverRect.width}px`;
    morphCoverGhost.style.height = `${firstCoverRect.height}px`;
    expandedCover.classList.add('is-morph-hidden');
    morphCoverGhost.classList.remove('hidden');

    // All collapse animations use fill:'forwards' and are canceled AFTER hiding to prevent any end-of-flight flash
    const surfaceAnim = expandedCardSurface.animate(
      [
        { transform: `translate3d(0, ${fromDragOffsetY}px, 0) scale(1, 1)`, opacity: 1 },
        { transform: `translate3d(${targetDx}px, ${targetDy}px, 0) scale(${sx}, ${sy})`, opacity: 0.2 },
      ],
      { duration, easing: SPEC.morphEasing, fill: 'forwards' }
    );
    const contentAnim = expandedCardContent.animate(
      [
        { transform: `translate3d(0, ${fromDragOffsetY}px, 0)`, opacity: 1 },
        { transform: `translate3d(0, ${fromDragOffsetY + 24}px, 0)`, opacity: 0 },
      ],
      { duration: Math.round(duration * 0.45), easing: 'ease-in', fill: 'forwards' }
    );
    const ghostAnim = morphCoverGhost.animate(
      [
        { transform: `translate3d(${firstCoverRect.left}px, ${firstCoverRect.top}px, 0) scale(1, 1)` },
        { transform: `translate3d(${targetCoverRect.left}px, ${targetCoverRect.top}px, 0) scale(${coverSx}, ${coverSy})` },
      ],
      { duration, easing: SPEC.morphEasing, fill: 'forwards' }
    );
    const vinylAnim = vinylWrap.animate(
      [
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        { transform: 'translate3d(-36px, 0, 0) scale(0.84)', opacity: 0 },
      ],
      { duration: Math.round(duration * 0.55), easing: SPEC.morphEasing, fill: 'forwards' }
    );
    const backdropAnim = expandedBackdrop.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration,
      easing: SPEC.morphEasing,
      fill: 'forwards',
    });

    cancelList.push(surfaceAnim, contentAnim, ghostAnim, vinylAnim, backdropAnim);
    await Promise.all(cancelList.map((a) => a.finished.catch(() => undefined)));
  }

  // Hide containers first, then release fill:'forwards' animations cleanly
  expandedCard.style.transform = '';
  expandedCover.classList.remove('is-morph-hidden');
  morphCoverGhost.classList.add('hidden');
  expandedBackdrop.classList.add('hidden');
  expandedBackdrop.setAttribute('aria-hidden', 'true');
  ambientCopy.classList.remove('is-obscured');
  miniPlayer.classList.remove('is-hidden');
  miniExpandBtn.setAttribute('aria-expanded', 'false');
  cancelList.forEach((a) => a.cancel());

  isExpanded = false;
  isAnimating = false;
  miniExpandBtn.focus({ preventScroll: true });
}

// Magnetic Scrubber Interaction (pointer + keyboard accessible)
let isScrubbing = false;

function seekFromClientX(clientX: number): void {
  const rect = scrubberTrack.getBoundingClientRect();
  if (rect.width > 0) {
    cachedTrackWidth = rect.width;
  }
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  seekTo(ratio * SPEC.durationSec);
}

scrubberTrack.addEventListener('pointerdown', (e: PointerEvent) => {
  if (e.button !== 0) return;
  e.stopPropagation();
  isScrubbing = true;
  scrubberTrack.classList.add('is-scrubbing');
  safeSetPointerCapture(scrubberTrack, e.pointerId);
  seekFromClientX(e.clientX);
});

scrubberTrack.addEventListener('pointermove', (e: PointerEvent) => {
  if (!isScrubbing) return;
  e.stopPropagation();
  seekFromClientX(e.clientX);
});

function endScrub(e: PointerEvent): void {
  if (!isScrubbing) return;
  e.stopPropagation();
  isScrubbing = false;
  scrubberTrack.classList.remove('is-scrubbing');
  safeReleasePointerCapture(scrubberTrack, e.pointerId);
  syncScrubberUI();
}

scrubberTrack.addEventListener('pointerup', endScrub);
scrubberTrack.addEventListener('pointercancel', endScrub);

scrubberTrack.addEventListener('keydown', (e: KeyboardEvent) => {
  const stepMap: Record<string, number> = {
    ArrowLeft: -5,
    ArrowDown: -5,
    ArrowRight: 5,
    ArrowUp: 5,
    PageDown: -15,
    PageUp: 15,
  };
  if (e.key in stepMap) {
    e.preventDefault();
    seekTo(currentTimeSec + stepMap[e.key]);
  } else if (e.key === 'Home') {
    e.preventDefault();
    seekTo(0);
  } else if (e.key === 'End') {
    e.preventDefault();
    seekTo(SPEC.durationSec);
  }
});

// Pull-down Gesture Dismiss with Spring Snap-Back & pointercancel Safety
let dragPointerId: number | null = null;
let dragStartY = 0;
let dragBaseOffsetY = 0;
let dragOffsetY = 0;
let didDragMove = false;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('button, #scrubber-track'));
}

expandedCard.addEventListener('pointerdown', (e: PointerEvent) => {
  if (e.button !== 0 || !isExpanded || isAnimating || isInteractiveTarget(e.target)) return;
  // Seamlessly resume from current mid-snap Y if user catches the card mid-bounce
  let currentY = 0;
  if (activeSnapAnim) {
    const computedTransform = getComputedStyle(expandedCard).transform;
    if (computedTransform && computedTransform !== 'none') {
      currentY = new DOMMatrix(computedTransform).m42;
    }
    activeSnapAnim.cancel();
    activeSnapAnim = null;
  }
  dragPointerId = e.pointerId;
  dragStartY = e.clientY;
  dragBaseOffsetY = currentY;
  dragOffsetY = currentY;
  didDragMove = Math.abs(currentY) > 1;
  if (Math.abs(currentY) > 0.5) {
    expandedCard.style.transform = `translate3d(0, ${currentY.toFixed(1)}px, 0)`;
  }
  safeSetPointerCapture(expandedCard, e.pointerId);
});

expandedCard.addEventListener('pointermove', (e: PointerEvent) => {
  if (dragPointerId !== e.pointerId) return;
  const rawDelta = dragBaseOffsetY + (e.clientY - dragStartY);
  if (Math.abs(e.clientY - dragStartY) > 2) {
    didDragMove = true;
  }
  if (rawDelta < 0) {
    dragOffsetY = Math.max(-18, rawDelta * 0.15);
  } else if (rawDelta <= SPEC.dismissThresholdPx) {
    dragOffsetY = rawDelta;
  } else {
    dragOffsetY = SPEC.dismissThresholdPx + (rawDelta - SPEC.dismissThresholdPx) * 0.45;
  }
  expandedCard.style.transform = `translate3d(0, ${dragOffsetY.toFixed(1)}px, 0)`;
});

function armBackdropClickSuppression(): void {
  suppressBackdropClick = true;
  setTimeout(() => {
    suppressBackdropClick = false;
  }, 80);
}

async function snapBackCard(): Promise<void> {
  const startY = dragOffsetY;
  dragOffsetY = 0;
  dragBaseOffsetY = 0;
  didDragMove = false;
  expandedCard.style.transform = '';
  if (isReducedMotion() || Math.abs(startY) < 1) return;
  const anim = expandedCard.animate(
    [
      { transform: `translate3d(0, ${startY}px, 0)` },
      { transform: 'translate3d(0, 0, 0)' },
    ],
    {
      duration: Math.round(SPEC.snapBackDurationMs / playbackRate),
      easing: SPEC.snapBackEasing,
    }
  );
  activeSnapAnim = anim;
  await anim.finished.catch(() => undefined);
  if (activeSnapAnim === anim) {
    activeSnapAnim = null;
  }
}

expandedCard.addEventListener('pointerup', (e: PointerEvent) => {
  if (dragPointerId !== e.pointerId) return;
  safeReleasePointerCapture(expandedCard, e.pointerId);
  dragPointerId = null;
  if (didDragMove) {
    armBackdropClickSuppression();
  }
  if (dragOffsetY >= SPEC.dismissThresholdPx) {
    const offset = dragOffsetY;
    dragOffsetY = 0;
    dragBaseOffsetY = 0;
    didDragMove = false;
    void collapsePlayer(offset);
  } else if (didDragMove && Math.abs(dragOffsetY) >= 2) {
    void snapBackCard();
  } else {
    dragOffsetY = 0;
    dragBaseOffsetY = 0;
    didDragMove = false;
    expandedCard.style.transform = '';
  }
});

expandedCard.addEventListener('pointercancel', (e: PointerEvent) => {
  if (dragPointerId !== e.pointerId) return;
  safeReleasePointerCapture(expandedCard, e.pointerId);
  dragPointerId = null;
  armBackdropClickSuppression();
  void snapBackCard();
});

// Event Bindings
miniExpandBtn.addEventListener('click', () => void expandPlayer());
miniPlayBtn.addEventListener('click', togglePlay);
expandedPlayBtn.addEventListener('click', togglePlay);
collapseBtn.addEventListener('click', () => void collapsePlayer(0));

expandedBackdrop.addEventListener('click', (e: MouseEvent) => {
  if (suppressBackdropClick) return;
  if (e.target === expandedBackdrop) {
    void collapsePlayer(0);
  }
});

// Dialog keyboard accessibility: Escape to close + Tab focus trap
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (!isExpanded || isAnimating) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    void collapsePlayer(0);
    return;
  }
  if (e.key === 'Tab') {
    const focusables = Array.from(
      expandedCard.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!expandedCard.contains(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

prevBtn.addEventListener('click', () => seekTo(currentTimeSec - 15));
nextBtn.addEventListener('click', () => seekTo(currentTimeSec + 15));

function setPlaybackRate(rate: number): void {
  playbackRate = rate;
  const is1x = rate === 1.0;
  btnRate1x.classList.toggle('active', is1x);
  btnRate05x.classList.toggle('active', !is1x);
  btnRate1x.setAttribute('aria-pressed', String(is1x));
  btnRate05x.setAttribute('aria-pressed', String(!is1x));
}

btnRate1x.addEventListener('click', () => setPlaybackRate(1.0));
btnRate05x.addEventListener('click', () => setPlaybackRate(0.5));

btnReducedMotion.addEventListener('click', () => {
  reducedMotionOverride = !isReducedMotion();
  syncReducedMotionUI();
  if (isPlaying) ensureTickRunning();
});

// On-Demand rAF Physics Loop: runs only while playing, coasting, or settling waveform (zero idle DOM writes)
function ensureTickRunning(): void {
  if (rafId !== null) return;
  lastFrameTs = performance.now();
  rafId = requestAnimationFrame(tick);
}

function tick(now: number): void {
  rafId = null;
  const rawDt = Math.min(0.05, Math.max(0, (now - lastFrameTs) / 1000));
  lastFrameTs = now;
  const simDt = rawDt * playbackRate;
  const reduced = isReducedMotion();

  if (isPlaying && !isScrubbing) {
    currentTimeSec += simDt;
    if (currentTimeSec >= SPEC.durationSec) {
      currentTimeSec = 0;
    }
    syncScrubberUI();
  }

  // Vinyl inertia physics (exponential ramp-up / deceleration, never snaps to 0deg)
  if (reduced) {
    vinylAngularVel = 0;
  } else if (isPlaying) {
    vinylAngularVel += (SPEC.vinylTargetVel - vinylAngularVel) * (1 - Math.exp(-SPEC.vinylAccelLambda * simDt));
  } else if (vinylAngularVel > 0) {
    vinylAngularVel *= Math.exp(-SPEC.vinylDecelLambda * simDt);
    if (vinylAngularVel < 0.05) vinylAngularVel = 0;
  }

  if (vinylAngularVel > 0) {
    vinylAngleDeg = (vinylAngleDeg + vinylAngularVel * simDt) % 360;
    vinylDisc.style.transform = `rotate(${vinylAngleDeg.toFixed(2)}deg)`;
  }

  // Waveform bars (transform: scaleY only, smooth exponential decay back to rest baseline on pause)
  let wavesActive = false;
  if (isPlaying && !reduced) {
    wavePhaseSec += simDt;
    wavesActive = true;
    const attackAlpha = Math.min(1, 1 - Math.exp(-18 * rawDt));
    waveBars.forEach((bar, i) => {
      const target = 0.28 + 0.72 * Math.abs(Math.sin(wavePhaseSec * (3.2 + i * 0.65) + i * 1.1));
      waveScales[i] += (target - waveScales[i]) * attackAlpha;
      bar.style.transform = `scaleY(${waveScales[i].toFixed(3)})`;
    });
  } else if (!reduced) {
    const decayAlpha = 1 - Math.exp(-10 * rawDt);
    waveBars.forEach((bar, i) => {
      if (Math.abs(waveScales[i] - SPEC.waveRestScale) > 0.002) {
        waveScales[i] += (SPEC.waveRestScale - waveScales[i]) * decayAlpha;
        if (Math.abs(waveScales[i] - SPEC.waveRestScale) <= 0.002) {
          waveScales[i] = SPEC.waveRestScale;
        } else {
          wavesActive = true;
        }
        bar.style.transform = `scaleY(${waveScales[i].toFixed(3)})`;
      }
    });
  }

  // Keep looping only while audio clock, vinyl inertia, or waveform decay needs updates
  if (isPlaying || vinylAngularVel > 0 || wavesActive) {
    rafId = requestAnimationFrame(tick);
  }
}

syncReducedMotionUI();
syncScrubberUI();
syncPlayUI();
syncWaveBarsToRest();
