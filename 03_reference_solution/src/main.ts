import './styles.css';

interface MotionTelemetry {
  topicId: string;
  isExpanded: boolean;
  isPlaying: boolean;
  playbackRate: number;
  reducedMotionActive: boolean;
  currentTimeSec: number;
  durationSec: number;
  vinylAngleDeg: number;
  vinylAngularVel: number;
  lastMorphDurationMs: number | null;
  lastStaggerDelaysMs: number[];
  animatedProperties: string[];
  layoutThrashCount: number;
  dismissCount: number;
  snapBackCount: number;
  pointerCancelCount: number;
}

declare global {
  interface Window {
    __MOTION_TELEMETRY__: MotionTelemetry;
  }
}

const ALBUM_COVER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" role="img" aria-label="Midnight Telemetry Album Cover">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0F172A"/>
      <stop offset="55%" stop-color="#1E293B"/>
      <stop offset="100%" stop-color="#312E81"/>
    </linearGradient>
    <radialGradient id="sunGlow" cx="50%" cy="46%" r="42%">
      <stop offset="0%" stop-color="#FDE68A" stop-opacity="0.95"/>
      <stop offset="48%" stop-color="#F59E0B" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#F59E0B" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="waveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38BDF8"/>
      <stop offset="50%" stop-color="#818CF8"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect width="400" height="400" rx="28" fill="url(#bgGrad)"/>
  <circle cx="200" cy="184" r="136" fill="url(#sunGlow)"/>
  <g fill="none" stroke="#94A3B8" stroke-opacity="0.22" stroke-width="1.5">
    <circle cx="200" cy="184" r="64"/>
    <circle cx="200" cy="184" r="98"/>
    <circle cx="200" cy="184" r="132"/>
    <line x1="36" y1="184" x2="364" y2="184"/>
    <line x1="200" y1="28" x2="200" y2="340"/>
  </g>
  <circle cx="200" cy="184" r="52" fill="#0F172A" stroke="#F8FAFC" stroke-opacity="0.85" stroke-width="3"/>
  <circle cx="200" cy="184" r="16" fill="#F59E0B"/>
  <path d="M 48 296 Q 96 254, 144 296 T 240 296 T 352 296" fill="none" stroke="url(#waveGrad)" stroke-width="6" stroke-linecap="round"/>
  <path d="M 48 318 Q 96 286, 144 318 T 240 318 T 352 318" fill="none" stroke="#38BDF8" stroke-opacity="0.55" stroke-width="3" stroke-linecap="round"/>
  <text x="36" y="54" fill="#E2E8F0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" letter-spacing="3">NOCTURNE / 04</text>
  <text x="36" y="366" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="600" letter-spacing="1.5">MIDNIGHT TELEMETRY</text>
</svg>`;

const SPEC = {
  durationSec: 228,
  morphDurationMs: 420,
  morphEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  staggerStepMs: 40,
  snapBackDurationMs: 360,
  snapBackEasing: 'cubic-bezier(0.18, 1.18, 0.32, 1)',
  dismissThresholdPx: 120,
  vinylTargetVel: 108,
  vinylDecelLambda: 4.2,
  vinylAccelLambda: 6.0,
};

// DOM References
const miniPlayer = document.getElementById('mini-player') as HTMLDivElement;
const miniCover = document.getElementById('mini-cover') as HTMLDivElement;
const miniTime = document.getElementById('mini-time') as HTMLSpanElement;
const miniPlayBtn = document.getElementById('mini-play-btn') as HTMLButtonElement;

const expandedBackdrop = document.getElementById('expanded-backdrop') as HTMLDivElement;
const expandedCard = document.getElementById('expanded-card') as HTMLElement;
const expandedCover = document.getElementById('expanded-cover') as HTMLDivElement;
const collapseBtn = document.getElementById('collapse-btn') as HTMLButtonElement;
const vinylDisc = document.getElementById('vinyl-disc') as HTMLDivElement;
const expandedPlayBtn = document.getElementById('expanded-play-btn') as HTMLButtonElement;
const prevBtn = document.getElementById('prev-btn') as HTMLButtonElement;
const nextBtn = document.getElementById('next-btn') as HTMLButtonElement;

const scrubberTrack = document.getElementById('scrubber-track') as HTMLDivElement;
const scrubberFill = document.getElementById('scrubber-fill') as HTMLDivElement;
const scrubberThumb = document.getElementById('scrubber-thumb') as HTMLDivElement;
const timeElapsed = document.getElementById('time-elapsed') as HTMLSpanElement;

const btnRate1x = document.getElementById('btn-rate-1x') as HTMLButtonElement;
const btnRate05x = document.getElementById('btn-rate-05x') as HTMLButtonElement;
const btnReducedMotion = document.getElementById('btn-reduced-motion') as HTMLButtonElement;

const staggerNodes = Array.from(
  expandedCard.querySelectorAll<HTMLElement>('[data-stagger]')
).sort((a, b) => Number(a.dataset.stagger) - Number(b.dataset.stagger));
const waveBars = Array.from(document.querySelectorAll<HTMLSpanElement>('.wave-bar'));

// Inject original SVG album cover into both shared slots
miniCover.innerHTML = ALBUM_COVER_SVG;
expandedCover.innerHTML = ALBUM_COVER_SVG;

// State
let isExpanded = false;
let isAnimating = false;
let isPlaying = false;
let playbackRate = 1.0;
const mediaReducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let manualReducedMotion = false;

let currentTimeSec = 72; // 01:12
let vinylAngleDeg = 0;
let vinylAngularVel = 0;

// Telemetry exposed for automated Playwright rubric verification
const telemetry: MotionTelemetry = {
  topicId: 'vc_ref_motion_vinyl_morph_v1',
  isExpanded,
  isPlaying,
  playbackRate,
  reducedMotionActive: mediaReducedQuery.matches,
  currentTimeSec,
  durationSec: SPEC.durationSec,
  vinylAngleDeg,
  vinylAngularVel,
  lastMorphDurationMs: null,
  lastStaggerDelaysMs: [],
  animatedProperties: [],
  layoutThrashCount: 0,
  dismissCount: 0,
  snapBackCount: 0,
  pointerCancelCount: 0,
};
window.__MOTION_TELEMETRY__ = telemetry;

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
  return manualReducedMotion || mediaReducedQuery.matches;
}

function recordAnimatedProps(keyframes: Keyframe[]): void {
  const propSet = new Set<string>(telemetry.animatedProperties);
  for (const frame of keyframes) {
    for (const key of Object.keys(frame)) {
      if (key !== 'offset' && key !== 'easing' && key !== 'composite') {
        propSet.add(key);
        if (key !== 'transform' && key !== 'opacity') {
          telemetry.layoutThrashCount += 1;
        }
      }
    }
  }
  telemetry.animatedProperties = Array.from(propSet);
}

function formatTime(seconds: number): string {
  const clamped = Math.max(0, Math.min(SPEC.durationSec, Math.floor(seconds)));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function syncScrubberUI(isActive = false): void {
  const ratio = Math.max(0, Math.min(1, currentTimeSec / SPEC.durationSec));
  scrubberFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
  const trackWidth = scrubberTrack.clientWidth || 364;
  const thumbX = ratio * trackWidth;
  const scale = isActive ? 1.28 : 0.95;
  scrubberThumb.style.transform = `translateX(${thumbX.toFixed(2)}px) scale(${scale})`;
  const formatted = formatTime(currentTimeSec);
  timeElapsed.textContent = formatted;
  miniTime.textContent = formatted;
  scrubberTrack.setAttribute('aria-valuenow', String(Math.round(currentTimeSec)));
  telemetry.currentTimeSec = Number(currentTimeSec.toFixed(2));
}

function syncPlayUI(): void {
  miniPlayBtn.classList.toggle('is-playing', isPlaying);
  expandedPlayBtn.classList.toggle('is-playing', isPlaying);
  telemetry.isPlaying = isPlaying;
}

function togglePlay(): void {
  isPlaying = !isPlaying;
  syncPlayUI();
}

// FLIP Shared-Element Expand
async function expandPlayer(): Promise<void> {
  if (isExpanded || isAnimating) return;
  isAnimating = true;

  // FIRST: measure mini card & mini cover before layout switch
  const firstCardRect = miniPlayer.getBoundingClientRect();
  const firstCoverRect = miniCover.getBoundingClientRect();

  // Switch to expanded layout
  miniPlayer.classList.add('is-hidden');
  miniPlayer.setAttribute('aria-expanded', 'true');
  expandedBackdrop.classList.remove('hidden');
  expandedBackdrop.setAttribute('aria-hidden', 'false');
  isExpanded = true;
  telemetry.isExpanded = true;
  syncScrubberUI(false);

  // LAST: measure expanded card & expanded cover
  const lastCardRect = expandedCard.getBoundingClientRect();
  const lastCoverRect = expandedCover.getBoundingClientRect();

  const reduced = isReducedMotion();
  telemetry.reducedMotionActive = reduced;

  if (reduced) {
    const kf: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
    recordAnimatedProps(kf);
    const anim = expandedCard.animate(kf, { duration: 120, easing: 'ease-out' });
    telemetry.lastMorphDurationMs = 120;
    telemetry.lastStaggerDelaysMs = staggerNodes.map(() => 0);
    await anim.finished.catch(() => undefined);
    isAnimating = false;
    return;
  }

  // INVERT: compute transform-only deltas (Zero Layout Thrash)
  const cardDx = firstCardRect.left + firstCardRect.width / 2 - (lastCardRect.left + lastCardRect.width / 2);
  const cardDy = firstCardRect.top + firstCardRect.height / 2 - (lastCardRect.top + lastCardRect.height / 2);
  const cardSx = firstCardRect.width / lastCardRect.width;
  const cardSy = firstCardRect.height / lastCardRect.height;

  const coverDx = firstCoverRect.left + firstCoverRect.width / 2 - (lastCoverRect.left + lastCoverRect.width / 2);
  const coverDy = firstCoverRect.top + firstCoverRect.height / 2 - (lastCoverRect.top + lastCoverRect.height / 2);
  const coverSx = firstCoverRect.width / lastCoverRect.width;
  const coverSy = firstCoverRect.height / lastCoverRect.height;

  const duration = Math.round(SPEC.morphDurationMs / playbackRate);
  telemetry.lastMorphDurationMs = duration;

  const backdropKf: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
  const cardKf: Keyframe[] = [
    { transform: `translate3d(${cardDx}px, ${cardDy}px, 0) scale(${cardSx}, ${cardSy})`, opacity: 0.9 },
    { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
  ];
  const coverKf: Keyframe[] = [
    { transform: `translate3d(${coverDx - 28}px, ${coverDy}px, 0) scale(${coverSx}, ${coverSy})` },
    { transform: 'translate3d(-28px, 0, 0) scale(1, 1)' },
  ];
  const vinylKf: Keyframe[] = [
    { transform: `translate3d(-44px, 0, 0) scale(0.84) rotate(${vinylAngleDeg}deg)`, opacity: 0 },
    { transform: `translate3d(0, 0, 0) scale(1) rotate(${vinylAngleDeg}deg)`, opacity: 1 },
  ];

  recordAnimatedProps([...backdropKf, ...cardKf, ...coverKf, ...vinylKf]);

  const anims: Animation[] = [
    expandedBackdrop.animate(backdropKf, { duration, easing: SPEC.morphEasing }),
    expandedCard.animate(cardKf, { duration, easing: SPEC.morphEasing }),
    expandedCover.animate(coverKf, { duration, easing: SPEC.morphEasing }),
    vinylDisc.animate(vinylKf, { duration: Math.round(duration * 1.05), easing: SPEC.morphEasing }),
  ];

  const delays: number[] = [];
  staggerNodes.forEach((node, idx) => {
    const delay = Math.round((idx * SPEC.staggerStepMs) / playbackRate);
    delays.push(delay);
    const childKf: Keyframe[] = [
      { transform: 'translate3d(0, 14px, 0)', opacity: 0 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 },
    ];
    recordAnimatedProps(childKf);
    anims.push(
      node.animate(childKf, {
        duration: Math.round(280 / playbackRate),
        delay,
        easing: SPEC.morphEasing,
        fill: 'backwards',
      })
    );
  });
  telemetry.lastStaggerDelaysMs = delays;

  await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
  isAnimating = false;
}

// Reverse FLIP Collapse
async function collapsePlayer(fromDragOffsetY = 0): Promise<void> {
  if (!isExpanded || isAnimating) return;
  isAnimating = true;

  const firstCardRect = expandedCard.getBoundingClientRect();
  const firstCoverRect = expandedCover.getBoundingClientRect();

  // Temporarily measure target mini positions
  miniPlayer.classList.remove('is-hidden');
  const targetCardRect = miniPlayer.getBoundingClientRect();
  const targetCoverRect = miniCover.getBoundingClientRect();
  miniPlayer.classList.add('is-hidden');

  const reduced = isReducedMotion();
  telemetry.reducedMotionActive = reduced;

  if (reduced) {
    const kf: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];
    recordAnimatedProps(kf);
    const anim = expandedCard.animate(kf, { duration: 100, easing: 'ease-in' });
    telemetry.lastMorphDurationMs = 100;
    await anim.finished.catch(() => undefined);
  } else {
    const dx = targetCardRect.left + targetCardRect.width / 2 - (firstCardRect.left + firstCardRect.width / 2);
    const dy = targetCardRect.top + targetCardRect.height / 2 - (firstCardRect.top + firstCardRect.height / 2);
    const sx = targetCardRect.width / firstCardRect.width;
    const sy = targetCardRect.height / firstCardRect.height;

    const coverDx = targetCoverRect.left + targetCoverRect.width / 2 - (firstCoverRect.left + firstCoverRect.width / 2);
    const coverDy = targetCoverRect.top + targetCoverRect.height / 2 - (firstCoverRect.top + firstCoverRect.height / 2);
    const coverSx = targetCoverRect.width / firstCoverRect.width;
    const coverSy = targetCoverRect.height / firstCoverRect.height;

    const duration = Math.round(SPEC.morphDurationMs / playbackRate);
    telemetry.lastMorphDurationMs = duration;

    const cardKf: Keyframe[] = [
      { transform: `translate3d(0, ${fromDragOffsetY}px, 0) scale(1, 1)`, opacity: 1 },
      { transform: `translate3d(${dx}px, ${dy + fromDragOffsetY}px, 0) scale(${sx}, ${sy})`, opacity: 0.2 },
    ];
    const coverKf: Keyframe[] = [
      { transform: 'translate3d(-28px, 0, 0) scale(1, 1)' },
      { transform: `translate3d(${coverDx - 28}px, ${coverDy}px, 0) scale(${coverSx}, ${coverSy})` },
    ];
    const backdropKf: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];
    recordAnimatedProps([...cardKf, ...coverKf, ...backdropKf]);

    const anims = [
      expandedCard.animate(cardKf, { duration, easing: SPEC.morphEasing }),
      expandedCover.animate(coverKf, { duration, easing: SPEC.morphEasing }),
      expandedBackdrop.animate(backdropKf, { duration, easing: SPEC.morphEasing }),
    ];
    await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
  }

  expandedCard.style.transform = '';
  expandedBackdrop.classList.add('hidden');
  expandedBackdrop.setAttribute('aria-hidden', 'true');
  miniPlayer.classList.remove('is-hidden');
  miniPlayer.setAttribute('aria-expanded', 'false');
  isExpanded = false;
  telemetry.isExpanded = false;
  isAnimating = false;
}

// Magnetic Scrubber Interaction
let isScrubbing = false;

function seekFromClientX(clientX: number): void {
  const rect = scrubberTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  currentTimeSec = ratio * SPEC.durationSec;
  syncScrubberUI(isScrubbing);
}

scrubberTrack.addEventListener('pointerdown', (e: PointerEvent) => {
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
  syncScrubberUI(false);
}

scrubberTrack.addEventListener('pointerup', endScrub);
scrubberTrack.addEventListener('pointercancel', endScrub);

// Pull-down Gesture Dismiss with Spring Snap-Back & pointercancel Safety
let dragPointerId: number | null = null;
let dragStartY = 0;
let dragOffsetY = 0;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('button, #scrubber-track'));
}

expandedCard.addEventListener('pointerdown', (e: PointerEvent) => {
  if (!isExpanded || isAnimating || isInteractiveTarget(e.target)) return;
  dragPointerId = e.pointerId;
  dragStartY = e.clientY;
  dragOffsetY = 0;
  safeSetPointerCapture(expandedCard, e.pointerId);
});

expandedCard.addEventListener('pointermove', (e: PointerEvent) => {
  if (dragPointerId !== e.pointerId) return;
  const rawDelta = Math.max(0, e.clientY - dragStartY);
  // Rubber-band damping beyond threshold
  dragOffsetY =
    rawDelta <= SPEC.dismissThresholdPx
      ? rawDelta
      : SPEC.dismissThresholdPx + (rawDelta - SPEC.dismissThresholdPx) * 0.45;
  expandedCard.style.transform = `translate3d(0, ${dragOffsetY.toFixed(1)}px, 0)`;
});

async function snapBackCard(): Promise<void> {
  const startY = dragOffsetY;
  dragOffsetY = 0;
  expandedCard.style.transform = '';
  telemetry.snapBackCount += 1;
  if (isReducedMotion() || startY < 1) return;
  const kf: Keyframe[] = [
    { transform: `translate3d(0, ${startY}px, 0)` },
    { transform: 'translate3d(0, 0, 0)' },
  ];
  recordAnimatedProps(kf);
  await expandedCard
    .animate(kf, {
      duration: Math.round(SPEC.snapBackDurationMs / playbackRate),
      easing: SPEC.snapBackEasing,
    })
    .finished.catch(() => undefined);
}

expandedCard.addEventListener('pointerup', (e: PointerEvent) => {
  if (dragPointerId !== e.pointerId) return;
  safeReleasePointerCapture(expandedCard, e.pointerId);
  dragPointerId = null;
  if (dragOffsetY >= SPEC.dismissThresholdPx) {
    telemetry.dismissCount += 1;
    const offset = dragOffsetY;
    dragOffsetY = 0;
    void collapsePlayer(offset);
  } else {
    void snapBackCard();
  }
});

expandedCard.addEventListener('pointercancel', (e: PointerEvent) => {
  if (dragPointerId !== e.pointerId) return;
  safeReleasePointerCapture(expandedCard, e.pointerId);
  dragPointerId = null;
  telemetry.pointerCancelCount += 1;
  void snapBackCard();
});

// Event Bindings
miniPlayer.addEventListener('click', (e: MouseEvent) => {
  if ((e.target as HTMLElement).closest('#mini-play-btn')) return;
  void expandPlayer();
});

miniPlayer.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    void expandPlayer();
  }
});

miniPlayBtn.addEventListener('click', (e: MouseEvent) => {
  e.stopPropagation();
  togglePlay();
});

expandedPlayBtn.addEventListener('click', togglePlay);
collapseBtn.addEventListener('click', () => void collapsePlayer(0));

prevBtn.addEventListener('click', () => {
  currentTimeSec = Math.max(0, currentTimeSec - 15);
  syncScrubberUI(false);
});

nextBtn.addEventListener('click', () => {
  currentTimeSec = Math.min(SPEC.durationSec, currentTimeSec + 15);
  syncScrubberUI(false);
});

btnRate1x.addEventListener('click', () => {
  playbackRate = 1.0;
  telemetry.playbackRate = 1.0;
  btnRate1x.classList.add('active');
  btnRate05x.classList.remove('active');
});

btnRate05x.addEventListener('click', () => {
  playbackRate = 0.5;
  telemetry.playbackRate = 0.5;
  btnRate05x.classList.add('active');
  btnRate1x.classList.remove('active');
});

btnReducedMotion.addEventListener('click', () => {
  manualReducedMotion = !manualReducedMotion;
  const active = isReducedMotion();
  telemetry.reducedMotionActive = active;
  btnReducedMotion.classList.toggle('active', active);
  btnReducedMotion.setAttribute('aria-pressed', String(active));
  btnReducedMotion.textContent = `减弱动效: ${active ? '开' : '关'}`;
});

// Main rAF Physics Loop: Vinyl Inertia + Waveform + Clock
let lastFrameTs = performance.now();

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrameTs) / 1000));
  lastFrameTs = now;

  if (isPlaying && !isScrubbing) {
    currentTimeSec += dt;
    if (currentTimeSec >= SPEC.durationSec) {
      currentTimeSec = 0;
    }
    syncScrubberUI(false);
  }

  // Vinyl inertia physics (exponential ramp-up / deceleration, never snaps to 0deg)
  if (isReducedMotion()) {
    vinylAngularVel = 0;
  } else if (isPlaying) {
    vinylAngularVel += (SPEC.vinylTargetVel - vinylAngularVel) * (1 - Math.exp(-SPEC.vinylAccelLambda * dt));
  } else {
    vinylAngularVel *= Math.exp(-SPEC.vinylDecelLambda * dt);
    if (vinylAngularVel < 0.05) vinylAngularVel = 0;
  }

  if (vinylAngularVel > 0) {
    vinylAngleDeg = (vinylAngleDeg + vinylAngularVel * dt * playbackRate) % 360;
    vinylDisc.style.transform = `rotate(${vinylAngleDeg.toFixed(2)}deg)`;
  }

  telemetry.vinylAngleDeg = Number(vinylAngleDeg.toFixed(2));
  telemetry.vinylAngularVel = Number(vinylAngularVel.toFixed(2));

  // Waveform bars (transform: scaleY only)
  const tSec = now / 1000;
  waveBars.forEach((bar, i) => {
    const scaleY =
      isPlaying && !isReducedMotion()
        ? 0.28 + 0.72 * Math.abs(Math.sin(tSec * (3.2 + i * 0.65) + i * 1.1))
        : 0.22;
    bar.style.transform = `scaleY(${scaleY.toFixed(3)})`;
  });

  requestAnimationFrame(tick);
}

syncScrubberUI(false);
syncPlayUI();
requestAnimationFrame(tick);
