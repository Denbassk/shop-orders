import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  ShieldCheck,
  Check,
  ArrowRight,
  Loader2,
  Sun,
  Moon,
  Lock,
  Volume2,
  VolumeX,
} from 'lucide-react';

const PIN_LENGTH = 4;

const ROW_OFFSETS = [
  { x: -102, y: 0 },
  { x: -34, y: 0 },
  { x: 34, y: 0 },
  { x: 102, y: 0 },
];

const ORBIT_OFFSETS = [
  { x: 0, y: -56 },
  { x: 56, y: 0 },
  { x: 0, y: 56 },
  { x: -56, y: 0 },
];

// Синтезатор мягких стеклянных звуков на Web Audio API (без внешних аудиофайлов)
let sharedAudioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playGlassTone(freq, { duration = 0.06, gain = 0.07, type = 'sine', delay = 0, endFreq = null } = {}) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.linearRampToValueAtTime(gain, now + 0.008);
    vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(vol);
    vol.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  } catch {
    // Игнорируем ограничения автовоспроизведения браузера
  }
}

function playDigitSound(stepIndex = 0) {
  const base = 520 + stepIndex * 60;
  playGlassTone(base, { duration: 0.055, gain: 0.065, type: 'sine', endFreq: base * 1.08 });
  playGlassTone(base * 2, { duration: 0.035, gain: 0.02, type: 'triangle' });
}

function playBackspaceSound() {
  playGlassTone(390, { duration: 0.045, gain: 0.045, type: 'sine', endFreq: 290 });
}

function playSuccessSound() {
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
  notes.forEach((freq, i) => {
    playGlassTone(freq, {
      duration: i === notes.length - 1 ? 0.38 : 0.22,
      gain: 0.075,
      type: 'sine',
      delay: i * 0.065,
    });
  });
}

function playErrorSound() {
  playGlassTone(200, { duration: 0.13, gain: 0.075, type: 'triangle', delay: 0, endFreq: 165 });
  playGlassTone(165, { duration: 0.18, gain: 0.08, type: 'triangle', delay: 0.12, endFreq: 130 });
}

function translateAuthError(rawError) {
  const msg = String(rawError || '').trim();
  if (!msg) return 'Неверный PIN-код';
  if (/забагато спроб|слишком много попыток/i.test(msg)) {
    return 'Слишком много попыток. Попробуйте через 15 минут.';
  }
  if (/невірний pin|неверный pin/i.test(msg)) {
    return 'Неверный PIN-код';
  }
  if (/pin ще не задано/i.test(msg)) {
    return 'PIN-код ещё не задан в настройках сервера.';
  }
  if (/сервер не налаштований/i.test(msg)) {
    return 'Сервер не настроен: не задан ADMIN_JWT_SECRET.';
  }
  return msg;
}

export default function PinLoginGate({
  theme = 'dark',
  onToggleTheme,
  logoLight,
  logoDark,
  onSubmitPin,
  onComplete,
}) {
  const [digits, setDigits] = useState(() => Array(PIN_LENGTH).fill(''));
  const [activeIndex, setActiveIndex] = useState(0);
  // 'idle' | 'orbit' | 'collapse' | 'success' | 'error'
  const [phase, setPhase] = useState('idle');
  const [errorText, setErrorText] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem('pult_pin_sound') !== '0';
    } catch {
      return true;
    }
  });

  const inputRefs = useRef([]);
  const submittingRef = useRef(false);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pult_pin_sound', next ? '1' : '0');
      } catch {
        // ignore
      }
      if (next) {
        playDigitSound(2);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (phase === 'idle') {
      inputRefs.current[activeIndex]?.focus();
    }
  }, [activeIndex, phase]);

  const runVerification = async (pinCode) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setErrorText('');
    setPhase('orbit');

    const minOrbit = new Promise((r) => setTimeout(r, 2700));
    const authPromise = onSubmitPin
      ? onSubmitPin(pinCode)
      : Promise.resolve({ ok: true });

    const [result] = await Promise.all([authPromise, minOrbit]);

    if (result && result.ok) {
      setPhase('collapse');
      setTimeout(() => {
        if (soundEnabled) playSuccessSound();
        setPhase('success');
        setTimeout(() => {
          submittingRef.current = false;
          onComplete?.();
        }, 2000);
      }, 300);
    } else {
      if (soundEnabled) playErrorSound();
      setPhase('error');
      setErrorText(translateAuthError(result && result.error));
      setTimeout(() => {
        setDigits(Array(PIN_LENGTH).fill(''));
        setActiveIndex(0);
        submittingRef.current = false;
        setPhase('idle');
      }, 550);
    }
  };

  const handleDigitChange = (idx, raw) => {
    if (phase !== 'idle') return;
    const clean = String(raw || '').replace(/\D/g, '');
    if (!clean) return;

    const currentDigit = digits[idx];

    if (clean.length >= PIN_LENGTH && !currentDigit) {
      const next = clean.slice(0, PIN_LENGTH).split('');
      if (soundEnabled) playDigitSound(PIN_LENGTH - 1);
      setDigits(next);
      setActiveIndex(PIN_LENGTH - 1);
      runVerification(next.join(''));
      return;
    }

    const newChar =
      currentDigit && clean.length === 2 && clean.startsWith(currentDigit)
        ? clean[1]
        : clean.slice(-1);

    if (soundEnabled) playDigitSound(idx);

    const next = [...digits];
    next[idx] = newChar;
    setDigits(next);

    if (idx < PIN_LENGTH - 1) {
      setActiveIndex(idx + 1);
    } else if (next.every(Boolean)) {
      runVerification(next.join(''));
    }
  };

  const handleKeyDown = (idx, e) => {
    if (phase !== 'idle') return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = [...digits];
      if (next[idx]) {
        if (soundEnabled) playBackspaceSound();
        next[idx] = '';
        setDigits(next);
      } else if (idx > 0) {
        if (soundEnabled) playBackspaceSound();
        next[idx - 1] = '';
        setDigits(next);
        setActiveIndex(idx - 1);
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      setActiveIndex(idx - 1);
    } else if (e.key === 'ArrowRight' && idx < PIN_LENGTH - 1) {
      setActiveIndex(idx + 1);
    } else if (e.key === 'Enter' && digits.every(Boolean)) {
      e.preventDefault();
      runVerification(digits.join(''));
    }
  };

  const isBusy = phase === 'orbit' || phase === 'collapse';
  const isReady = digits.every(Boolean);

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-4 select-none"
      style={{ background: 'var(--gd-bg)' }}
    >
      <div className="gd-pin-glass-card relative w-full max-w-[410px] rounded-[24px] px-7 py-8">
        {/* Логотип + верхняя стеклянная капсула Ключ -> Щит */}
        <div className="flex flex-col items-center text-center">
          {(logoLight || logoDark) && (
            <div className="gd-logo-glass mb-4 inline-flex items-center justify-center px-4 py-2.5 rounded-[18px]">
              {logoLight && (
                <img
                  src={logoLight}
                  alt="Фемели Маркет"
                  className="h-11 w-auto object-contain block dark:hidden drop-shadow-[0_2px_6px_rgba(42,33,27,0.14)]"
                />
              )}
              {logoDark && (
                <img
                  src={logoDark}
                  alt="Фемели Маркет"
                  className="h-11 w-auto object-contain hidden dark:block drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)]"
                />
              )}
            </div>
          )}

          <div
            className="gd-pin-glass-badge mb-4 flex h-13 w-13 p-3 items-center justify-center rounded-[17px]"
            style={
              phase === 'success'
                ? {
                    background: 'rgb(var(--gd-ok-rgb) / 26%)',
                    borderColor: 'var(--gd-ok)',
                    color: 'var(--gd-ok)',
                  }
                : {
                    color: 'var(--gd-accent)',
                  }
            }
          >
            {phase === 'success' ? (
              <ShieldCheck className="w-6 h-6 scale-110 transition-transform duration-300" />
            ) : (
              <KeyRound className="w-6 h-6" />
            )}
          </div>

          <h1
            className="text-xl font-extrabold tracking-tight transition-colors duration-300"
            style={{
              color: phase === 'success' ? 'var(--gd-ok)' : 'var(--gd-ink)',
            }}
          >
            {phase === 'success' ? 'Привет, Денис!' : 'Пульт управления'}
          </h1>
          <p className="mt-1.5 text-xs text-gd-muted leading-relaxed">
            {phase === 'success'
              ? 'Доступ подтверждён. Открываем сводку смены…'
              : 'Введите 4-значный PIN-код администратора для входа'}
          </p>
        </div>

        {/* Сцена анимации 4 стеклянных ячеек PIN */}
        <div
          className={`relative my-5 flex h-[162px] items-center justify-center ${
            phase === 'error' ? 'gd-pin-shake' : ''
          }`}
        >
          {phase === 'success' && (
            <div
              className="gd-pin-pulse pointer-events-none absolute h-16 w-16 rounded-[17px] border-2"
              style={{
                borderColor: 'var(--gd-ok)',
                background: 'rgb(var(--gd-ok-rgb) / 22%)',
              }}
            />
          )}

          <div
            className={`relative flex items-center justify-center ${
              phase === 'orbit' ? 'gd-pin-orbit' : ''
            }`}
          >
            {digits.map((digit, idx) => {
              let offset = ROW_OFFSETS[idx];
              if (phase === 'orbit') offset = ORBIT_OFFSETS[idx];
              if (phase === 'collapse' || phase === 'success') {
                offset = { x: 0, y: 0 };
              }

              const isFocused = phase === 'idle' && activeIndex === idx;
              const isPrimaryMergedTile = idx === 0;

              const stateClass =
                phase === 'success'
                  ? 'gd-pin-tile-ok'
                  : phase === 'error'
                  ? 'gd-pin-tile-err'
                  : phase === 'idle'
                  ? `gd-pin-tile-idle ${isFocused ? 'gd-pin-tile-focus' : ''}`
                  : phase === 'orbit'
                  ? 'gd-pin-tile-orbit'
                  : '';

              return (
                <div
                  key={idx}
                  style={{
                    transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
                  }}
                  className={`absolute transition-all duration-300 ease-out ${
                    isPrimaryMergedTile ? 'z-20' : 'z-10'
                  } ${
                    phase === 'success' && !isPrimaryMergedTile
                      ? 'opacity-0 scale-75 pointer-events-none'
                      : 'opacity-100'
                  }`}
                >
                  <div
                    onClick={() => {
                      if (phase === 'idle') {
                        setActiveIndex(idx);
                        inputRefs.current[idx]?.focus();
                      }
                    }}
                    className={`gd-pin-glass-tile ${stateClass} relative flex h-14 w-14 cursor-pointer items-center justify-center rounded-[17px]`}
                  >
                    <input
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      name={`pin-cell-${idx}`}
                      maxLength={PIN_LENGTH}
                      value={digit}
                      disabled={phase !== 'idle'}
                      onFocus={() => setActiveIndex(idx)}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(idx, e)}
                      aria-label={`Цифра PIN ${idx + 1}`}
                      className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                    />

                    {phase === 'success' ? (
                      <Check
                        className="w-7 h-7"
                        strokeWidth={2.7}
                        style={{ color: 'var(--gd-ok)' }}
                      />
                    ) : phase === 'orbit' || phase === 'collapse' ? (
                      <Lock
                        className="w-5 h-5"
                        style={{ color: 'var(--gd-accent)' }}
                      />
                    ) : digit ? (
                      <span
                        className="text-xl font-extrabold tabular-nums"
                        style={{ color: 'var(--gd-ink)' }}
                      >
                        {digit}
                      </span>
                    ) : isFocused ? (
                      <span
                        className="h-5 w-[2px] animate-pulse rounded-full"
                        style={{ background: 'var(--gd-accent)' }}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Сообщение об ошибке */}
        <div className="min-h-[22px] mb-4 flex items-center justify-center text-center">
          {errorText && (
            <span className="text-xs font-bold text-gd-danger">{errorText}</span>
          )}
        </div>

        {/* Кнопка входа */}
        <button
          type="button"
          disabled={isBusy || phase === 'success' || !isReady}
          onClick={() => isReady && runVerification(digits.join(''))}
          style={
            phase === 'success'
              ? {
                  background: 'var(--gd-ok)',
                  color: '#ffffff',
                  boxShadow: '0 8px 24px rgb(var(--gd-ok-rgb) / 35%)',
                }
              : undefined
          }
          className="btn-primary w-full py-3.5 text-sm shadow-[10px_14px_34px_rgb(var(--gd-dark-shadow)/26%)] active:scale-[0.97] transition-all duration-300"
        >
          {phase === 'success' ? (
            <>
              <ShieldCheck className="w-4 h-4" />
              <span>Вход выполнен</span>
            </>
          ) : isBusy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Проверяю PIN…</span>
            </>
          ) : (
            <>
              <span>Войти в пульт</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>

        {/* Нижняя панель: переключатель темы и кнопка отключения звука */}
        <div className="mt-5 flex items-center justify-center gap-2 flex-wrap">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              className="gd-pin-pill px-3.5 py-1 rounded-full text-xs text-gd-muted hover:text-gd-ink inline-flex items-center gap-1.5"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
              <span>{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleSound}
            title={soundEnabled ? 'Отключить звуки входа' : 'Включить звуки входа'}
            className="gd-pin-pill px-3.5 py-1 rounded-full text-xs text-gd-muted hover:text-gd-ink inline-flex items-center gap-1.5"
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>{soundEnabled ? 'Звук' : 'Без звука'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}