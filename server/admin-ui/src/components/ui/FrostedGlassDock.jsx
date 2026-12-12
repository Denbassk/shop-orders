import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

export const DOCK_APPS = [
  { id: 'apps', label: 'Apps', subtitle: 'Launcher & Workspace Grid', accentColor: '#635bff', reflectionGlow: 'rgba(99, 91, 255, 0.55)' },
  { id: 'projects', label: 'Projects', subtitle: 'Code & Engineering Showcase', accentColor: '#22d3ee', reflectionGlow: 'rgba(22, 140, 190, 0.55)' },
  { id: 'about', label: 'About', subtitle: 'Profile & Biography', accentColor: '#c0268d', reflectionGlow: 'rgba(155, 32, 120, 0.55)' },
  { id: 'resume', label: 'Resume', subtitle: 'Curriculum Vitae', accentColor: '#2563eb', reflectionGlow: 'rgba(37, 99, 235, 0.55)' },
  { id: 'journal', label: 'Journal', subtitle: 'Essays & Writing', accentColor: '#d4a64a', reflectionGlow: 'rgba(26, 36, 74, 0.65)' },
  { id: 'notes', label: 'Notes', subtitle: 'Quick Sketch & Scratchpad', accentColor: '#f59e0b', reflectionGlow: 'rgba(235, 142, 32, 0.6)' },
  { id: 'settings', label: 'Settings', subtitle: 'Dock Physics & Glass Controls', accentColor: '#818cf8', reflectionGlow: 'rgba(96, 108, 160, 0.5)' },
  { id: 'contact', label: 'Contact', subtitle: 'Direct Message & Mail', accentColor: '#e15b72', reflectionGlow: 'rgba(182, 56, 86, 0.55)' },
];

export const DEFAULT_DOCK_SETTINGS = {
  magnification: 1.30,
  influenceRadius: 155,
  maxLift: 16,
  reflectionOpacity: 0.72,
  enableBounce: true,
};

export function clampNumber(value, min, max) {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampDockSettings(partial = {}) {
  return {
    magnification: clampNumber(partial.magnification ?? DEFAULT_DOCK_SETTINGS.magnification, 1.0, 1.55),
    influenceRadius: clampNumber(partial.influenceRadius ?? DEFAULT_DOCK_SETTINGS.influenceRadius, 90, 260),
    maxLift: clampNumber(partial.maxLift ?? DEFAULT_DOCK_SETTINGS.maxLift, 0, 28),
    reflectionOpacity: clampNumber(partial.reflectionOpacity ?? DEFAULT_DOCK_SETTINGS.reflectionOpacity, 0, 0.95),
    enableBounce: partial.enableBounce ?? DEFAULT_DOCK_SETTINGS.enableBounce,
  };
}

export function computeProximityIntensity(distance, influenceRadius) {
  if (influenceRadius <= 0) return 0;
  const s = Math.max(0, 1 - Math.abs(distance) / influenceRadius);
  return s * s * (3 - 2 * s);
}

export function writeDockIconTargets({
  count,
  baseSize,
  gap,
  pointerX,
  settings,
  outScales,
  outLifts,
  outZIndices,
}) {
  if (pointerX === null || settings.magnification <= 1.001) {
    for (let i = 0; i < count; i++) {
      outScales[i] = 1;
      outLifts[i] = 0;
      outZIndices[i] = 3;
    }
    return;
  }

  const step = baseSize + gap;
  const scaleDelta = settings.magnification - 1;

  for (let i = 0; i < count; i++) {
    const iconCenterX = i * step + baseSize / 2;
    const distance = pointerX - iconCenterX;
    const intensity = computeProximityIntensity(distance, settings.influenceRadius);
    outScales[i] = 1 + scaleDelta * intensity;
    outLifts[i] = -settings.maxLift * intensity;
    outZIndices[i] = 3 + Math.round(10 * intensity);
  }
}

export function stepSpring(value, velocity, target, dtSeconds, options = {}) {
  const stiffness = options.stiffness ?? 460;
  const damping = options.damping ?? 36;
  const valueThreshold = options.valueThreshold ?? 0.0005;
  const velocityThreshold = options.velocityThreshold ?? 0.001;

  const clampedDt = Math.min(0.032, Math.max(0.001, dtSeconds));
  const subDt = clampedDt * 0.5;

  let x = value;
  let v = velocity;

  for (let s = 0; s < 2; s++) {
    const force = (target - x) * stiffness;
    const accel = force - v * damping;
    v += accel * subDt;
    x += v * subDt;
  }

  if (Math.abs(target - x) < valueThreshold && Math.abs(v) < velocityThreshold) {
    return { value: target, velocity: 0, settled: true };
  }

  return { value: x, velocity: v, settled: false };
}

const SQUIRCLE_PATH =
  'M 31 6 H 89 C 105.5 6 114 14.5 114 31 V 89 C 114 105.5 105.5 114 89 114 H 31 C 14.5 114 6 105.5 6 89 V 31 C 6 14.5 14.5 6 31 6 Z';

function SquircleShell({ uid, topColor, midColor, bottomColor, rimColor = 'rgba(255,255,255,0.52)', children }) {
  return (
    <svg viewBox="0 0 120 120" className="w-full h-full select-none overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0.15" y2="1">
          <stop offset="0%" stopColor={topColor} />
          <stop offset="52%" stopColor={midColor} />
          <stop offset="100%" stopColor={bottomColor} />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rimColor} />
          <stop offset="28%" stopColor="rgba(255,255,255,0.16)" />
          <stop offset="75%" stopColor="rgba(255,255,255,0.03)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.28)" />
        </linearGradient>
        <clipPath id={`${uid}-clip`}>
          <path d={SQUIRCLE_PATH} />
        </clipPath>
      </defs>
      <path d={SQUIRCLE_PATH} transform="translate(0, 3.8)" fill="rgba(8, 10, 26, 0.24)" />
      <path d={SQUIRCLE_PATH} fill={`url(#${uid}-bg)`} />
      <g clipPath={`url(#${uid}-clip)`}>{children}</g>
      <path d={SQUIRCLE_PATH} fill="none" stroke={`url(#${uid}-rim)`} strokeWidth="2.1" />
    </svg>
  );
}

export const DockIconGraphic = React.memo(function DockIconGraphic({ id }) {
  const uid = useId().replace(/:/g, '');
  const palette = {
    apps: ['#6660ff', '#4a40ef', '#2f22c2'],
    projects: ['#1978a8', '#0e4f7b', '#083051'],
    about: ['#a22382', '#74125c', '#48083b'],
    resume: ['#2b64de', '#1942aa', '#0e2670'],
    journal: ['#21294b', '#121731', '#080b19'],
    notes: ['#ffc254', '#ec9623', '#cc6f12'],
    settings: ['#6b75a8', '#4e5684', '#353b5f'],
    contact: ['#c45169', '#9b2f48', '#6e192f'],
  };
  const [top, mid, bot] = palette[id] || palette.apps;
  return (
    <SquircleShell uid={uid} topColor={top} midColor={mid} bottomColor={bot}>
      <circle cx="60" cy="60" r="24" fill="rgba(255,255,255,0.22)" />
    </SquircleShell>
  );
});

const StaticShelfReflections = React.memo(function StaticShelfReflections({
  items,
  baseSize,
  gap,
  unscaledRowWidth,
  reflectionStartTop,
  reflectionOpacity,
}) {
  return (
    <div
      className="absolute left-1/2 -translate-x-1/2 flex items-start pointer-events-none"
      style={{
        top: `${reflectionStartTop}px`,
        width: `${unscaledRowWidth}px`,
        gap: `${gap}px`,
        opacity: reflectionOpacity,
        filter: 'blur(1.2px) saturate(1.15)',
        transform: 'translateZ(0)',
        maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.45) 50%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.45) 50%, transparent 100%)',
      }}
    >
      {items.map((app) => (
        <div
          key={app.id}
          className="shrink-0"
          style={{
            width: `${baseSize}px`,
            height: `${baseSize}px`,
            transformOrigin: 'center top',
            transform: 'scale(1, -0.52)',
          }}
        >
          {app.icon ? (
            <div className="w-full h-full flex items-center justify-center rounded-[22%] bg-white/15 text-current overflow-hidden">
              {app.icon}
            </div>
          ) : (
            <DockIconGraphic id={app.id} />
          )}
        </div>
      ))}
    </div>
  );
});

function computeDockLayoutMetrics(viewportWidth) {
  if (viewportWidth >= 900) return { baseSize: 54, gap: 10 };
  if (viewportWidth >= 640) return { baseSize: 48, gap: 8 };
  const available = Math.max(260, viewportWidth - 36);
  const computedSize = Math.floor(available / 9.2);
  return {
    baseSize: Math.max(34, Math.min(46, computedSize)),
    gap: Math.max(4, Math.floor(computedSize * 0.14)),
  };
}

export function GlassDock({
  items = DOCK_APPS,
  settings,
  activeAppId = null,
  runningApps,
  onSelectApp,
  className = '',
  showTooltips = true,
  showReflections = true,
}) {
  const resolvedSettings = useMemo(() => clampDockSettings(settings ?? {}), [settings]);
  const appCount = items.length;
  const rowRef = useRef(null);
  const slotRefs = useRef([]);
  const buttonRefs = useRef([]);
  const visualRefs = useRef([]);
  const animRafRef = useRef(0);
  const bounceRafRef = useRef(0);
  const bounceTimerRef = useRef(null);

  const rowRectRef = useRef(null);
  const reduceMotionRef = useRef(false);
  const pendingClientXRef = useRef(null);
  const pointerActiveRef = useRef(false);

  const currentScalesRef = useRef([]);
  const scaleVelsRef = useRef([]);
  const targetScalesRef = useRef([]);
  const currentLiftsRef = useRef([]);
  const liftVelsRef = useRef([]);
  const targetLiftsRef = useRef([]);
  const targetZIndicesRef = useRef([]);
  const lastZIndicesRef = useRef([]);
  const lastFrameTimeRef = useRef(0);

  if (currentScalesRef.current.length !== appCount) {
    currentScalesRef.current = new Array(appCount).fill(1);
    scaleVelsRef.current = new Array(appCount).fill(0);
    targetScalesRef.current = new Array(appCount).fill(1);
    currentLiftsRef.current = new Array(appCount).fill(0);
    liftVelsRef.current = new Array(appCount).fill(0);
    targetLiftsRef.current = new Array(appCount).fill(0);
    targetZIndicesRef.current = new Array(appCount).fill(3);
    lastZIndicesRef.current = new Array(appCount).fill(3);
  }

  const [{ baseSize, gap }, setDockMetrics] = useState(() =>
    computeDockLayoutMetrics(typeof window !== 'undefined' ? window.innerWidth : 1440)
  );

  const measureRowRect = useCallback(() => {
    const rowEl = rowRef.current;
    if (!rowEl) return null;
    const rect = rowEl.getBoundingClientRect();
    rowRectRef.current = { left: rect.left, width: rect.width };
    return rowRectRef.current;
  }, []);

  useEffect(() => {
    const handleResize = () => {
      rowRectRef.current = null;
      const next = computeDockLayoutMetrics(window.innerWidth);
      setDockMetrics((prev) => (prev.baseSize === next.baseSize && prev.gap === next.gap ? prev : next));
    };
    window.addEventListener('resize', handleResize);
    const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (mq) reduceMotionRef.current = mq.matches;
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const unscaledRowWidth = appCount * baseSize + Math.max(0, appCount - 1) * gap;

  const effectiveSettings = useMemo(() => {
    const ratio = baseSize / 84;
    return {
      ...resolvedSettings,
      influenceRadius: resolvedSettings.influenceRadius * Math.max(0.55, ratio),
      maxLift: resolvedSettings.maxLift * Math.max(0.5, ratio),
    };
  }, [resolvedSettings, baseSize]);

  const geometryRef = useRef({ baseSize, gap, effectiveSettings, appCount });
  geometryRef.current = { baseSize, gap, effectiveSettings, appCount };

  const applyTargets = useCallback((relativePointerX) => {
    const { baseSize: bSize, gap: g, effectiveSettings: cfg, appCount: count } = geometryRef.current;
    writeDockIconTargets({
      count,
      baseSize: bSize,
      gap: g,
      pointerX: relativePointerX,
      settings: cfg,
      outScales: targetScalesRef.current,
      outLifts: targetLiftsRef.current,
      outZIndices: targetZIndicesRef.current,
    });

    for (let i = 0; i < count; i++) {
      const nextZ = targetZIndicesRef.current[i];
      if (lastZIndicesRef.current[i] !== nextZ) {
        lastZIndicesRef.current[i] = nextZ;
        const slot = slotRefs.current[i];
        if (slot) slot.style.zIndex = String(nextZ);
      }
    }
  }, []);

  const stepAnimation = useCallback(
    (now) => {
      if (pointerActiveRef.current && pendingClientXRef.current !== null) {
        const rect = rowRectRef.current ?? measureRowRect();
        if (rect) applyTargets(pendingClientXRef.current - rect.left);
        pendingClientXRef.current = null;
      }

      const prevTime = lastFrameTimeRef.current || now - 16.667;
      const dt = (now - prevTime) / 1000;
      lastFrameTimeRef.current = now;

      let needsNextFrame = false;
      const { appCount: count } = geometryRef.current;

      for (let i = 0; i < count; i++) {
        const scaleStep = stepSpring(
          currentScalesRef.current[i],
          scaleVelsRef.current[i],
          targetScalesRef.current[i],
          dt,
          { stiffness: 460, damping: 36, valueThreshold: 0.0005, velocityThreshold: 0.002 }
        );
        const liftStep = stepSpring(
          currentLiftsRef.current[i],
          liftVelsRef.current[i],
          targetLiftsRef.current[i],
          dt,
          { stiffness: 460, damping: 36, valueThreshold: 0.02, velocityThreshold: 0.08 }
        );

        currentScalesRef.current[i] = scaleStep.value;
        scaleVelsRef.current[i] = scaleStep.velocity;
        currentLiftsRef.current[i] = liftStep.value;
        liftVelsRef.current[i] = liftStep.velocity;

        if (!scaleStep.settled || !liftStep.settled) needsNextFrame = true;

        const visualEl = visualRefs.current[i];
        if (visualEl) {
          visualEl.style.transform = `translate3d(0, ${liftStep.value.toFixed(2)}px, 0) scale(${scaleStep.value.toFixed(4)})`;
        }
      }

      if (needsNextFrame) {
        animRafRef.current = requestAnimationFrame(stepAnimation);
      } else {
        animRafRef.current = 0;
        lastFrameTimeRef.current = 0;
      }
    },
    [applyTargets, measureRowRect]
  );

  const ensureAnimationLoop = useCallback(() => {
    if (!animRafRef.current) {
      lastFrameTimeRef.current = 0;
      animRafRef.current = requestAnimationFrame(stepAnimation);
    }
  }, [stepAnimation]);

  const resetDock = useCallback(() => {
    pointerActiveRef.current = false;
    pendingClientXRef.current = null;
    applyTargets(null);
    ensureAnimationLoop();
  }, [applyTargets, ensureAnimationLoop]);

  useEffect(() => {
    window.addEventListener('blur', resetDock);
    return () => {
      window.removeEventListener('blur', resetDock);
      if (animRafRef.current) cancelAnimationFrame(animRafRef.current);
      if (bounceRafRef.current) cancelAnimationFrame(bounceRafRef.current);
      if (bounceTimerRef.current) window.clearTimeout(bounceTimerRef.current);
    };
  }, [resetDock]);

  const handlePointerEnter = useCallback(
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      measureRowRect();
      pointerActiveRef.current = true;
      pendingClientXRef.current = e.clientX;
      ensureAnimationLoop();
    },
    [measureRowRect, ensureAnimationLoop]
  );

  const handlePointerMove = useCallback(
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      pointerActiveRef.current = true;
      pendingClientXRef.current = e.clientX;
      ensureAnimationLoop();
    },
    [ensureAnimationLoop]
  );

  const handleIconClick = useCallback(
    (app, index) => {
      if (resolvedSettings.enableBounce && !reduceMotionRef.current) {
        if (bounceRafRef.current) cancelAnimationFrame(bounceRafRef.current);
        if (bounceTimerRef.current) window.clearTimeout(bounceTimerRef.current);
        for (let i = 0; i < geometryRef.current.appCount; i++) {
          buttonRefs.current[i]?.classList.remove('animate-dock-bounce');
        }
        bounceRafRef.current = requestAnimationFrame(() => {
          bounceRafRef.current = 0;
          const btn = buttonRefs.current[index];
          if (btn) {
            btn.classList.add('animate-dock-bounce');
            bounceTimerRef.current = window.setTimeout(() => {
              btn.classList.remove('animate-dock-bounce');
              bounceTimerRef.current = null;
            }, 580);
          }
        });
      }
      app.onClick?.();
      onSelectApp?.(app.id);
    },
    [resolvedSettings.enableBounce, onSelectApp]
  );

  const shelfPadX = Math.round(baseSize * 0.36);
  const shelfTotalWidth = unscaledRowWidth + shelfPadX * 2;
  const shelfHeight = Math.round(baseSize * 0.58);
  const shelfThickness = Math.round(baseSize * 0.29);
  const shelfFrontDeck = Math.round(baseSize * 0.17);
  const shelfRadius = Math.round(shelfHeight * 0.48);
  const iconsBottomOffset = shelfThickness + shelfFrontDeck;
  const reflectionStartTop = shelfHeight - shelfFrontDeck;

  return (
    <nav
      aria-label="Навигация пульта"
      className={`relative flex flex-col items-center justify-center select-none ${className}`}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetDock}
    >
      <div
        className="relative flex flex-col items-center"
        style={{
          paddingTop: `${Math.round(baseSize * 0.55)}px`,
          paddingBottom: `${iconsBottomOffset + 4}px`,
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 -translate-x-1/2"
          style={{
            width: `${shelfTotalWidth}px`,
            height: `${shelfHeight + shelfThickness}px`,
            bottom: '4px',
            transform: 'translateZ(0)',
          }}
        >
          <div
            className="gd-dock-shelf-slab absolute inset-x-0 bottom-0 overflow-hidden"
            style={{
              height: `${shelfHeight + shelfThickness}px`,
              borderRadius: `${shelfRadius}px`,
            }}
          >
            {showReflections && resolvedSettings.reflectionOpacity > 0 && (
              <StaticShelfReflections
                items={items}
                baseSize={baseSize}
                gap={gap}
                unscaledRowWidth={unscaledRowWidth}
                reflectionStartTop={reflectionStartTop}
                reflectionOpacity={resolvedSettings.reflectionOpacity}
              />
            )}
          </div>
          <div
            className="gd-dock-shelf-rim absolute inset-x-0 top-0"
            style={{
              height: `${shelfHeight}px`,
              borderRadius: `${shelfRadius}px`,
            }}
          />
        </div>

        <div
          ref={rowRef}
          className="relative z-10 flex items-end"
          style={{ width: `${unscaledRowWidth}px`, gap: `${gap}px` }}
        >
          {items.map((app, index) => {
            const isActive = activeAppId === app.id;
            const isRunning = runningApps ? runningApps.has(app.id) : isActive;

            return (
              <div
                key={app.id}
                ref={(el) => { slotRefs.current[index] = el; }}
                data-active={isActive ? 'true' : 'false'}
                className="dock-item dock-slot relative shrink-0 flex flex-col items-center"
                style={{ width: `${baseSize}px`, height: `${baseSize}px`, zIndex: 3 }}
              >
                {showTooltips && (
                  <div
                    role="tooltip"
                    className="dock-tooltip pointer-events-none absolute left-1/2 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold tracking-wide shadow-lg"
                    style={{
                      bottom: `${Math.round(baseSize * Math.max(1.22, resolvedSettings.magnification) + 14)}px`,
                      background: 'var(--gd-ink)',
                      color: 'var(--gd-bg)',
                    }}
                  >
                    {app.label}
                  </div>
                )}

                <button
                  ref={(el) => { buttonRefs.current[index] = el; }}
                  type="button"
                  aria-label={app.label}
                  aria-pressed={isActive}
                  onClick={() => handleIconClick(app, index)}
                  className="dock-icon-btn relative w-full h-full rounded-[22%] focus:outline-none cursor-pointer"
                >
                  <span
                    ref={(el) => { visualRefs.current[index] = el; }}
                    className="dock-icon-visual relative block w-full h-full"
                  >
                    {app.icon ? (
                      <div
                        className={`gd-dock-tile w-full h-full flex items-center justify-center rounded-[22%] ${
                          isActive ? 'gd-dock-tile-active' : ''
                        }`}
                      >
                        {app.icon}
                      </div>
                    ) : (
                      <DockIconGraphic id={app.id} />
                    )}
                  </span>
                </button>

                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full transition-all duration-200 ${
                    isRunning ? 'opacity-100 scale-100' : 'opacity-0 scale-50'
                  }`}
                  style={{
                    bottom: `-${Math.round(baseSize * 0.12)}px`,
                    width: isActive ? '6px' : '4.5px',
                    height: isActive ? '6px' : '4.5px',
                    backgroundColor: isActive ? 'var(--gd-accent)' : 'var(--gd-muted)',
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

export default GlassDock;