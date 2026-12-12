import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, ShieldCheck, Check, ArrowRight, Loader2, Sun, Moon, Lock } from 'lucide-react';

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

function translateAuthError(rawError) {
  const msg = String(rawError || '').trim();
  if (!msg) return 'Неверный PIN-код';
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
  const inputRefs = useRef([]);
  const submittingRef = useRef(false);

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

    const minOrbit = new Promise((r) => setTimeout(r, 1350));
    const authPromise = onSubmitPin
      ? onSubmitPin(pinCode)
      : Promise.resolve({ ok: true });

    const [result] = await Promise.all([authPromise, minOrbit]);

    if (result && result.ok) {
      setPhase('collapse');
      setTimeout(() => {
        setPhase('success');
        setTimeout(() => {
          submittingRef.current = false;
          onComplete?.();
        }, 1150);
      }, 300);
    } else {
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
      setDigits(next);
      setActiveIndex(PIN_LENGTH - 1);
      runVerification(next.join(''));
      return;
    }

    const newChar =
      currentDigit && clean.length === 2 && clean.startsWith(currentDigit)
        ? clean[1]
        : clean.slice(-1);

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
        next[idx] = '';
        setDigits(next);
      } else if (idx > 0) {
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
            <div className="mb-3.5">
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

        {/* Переключатель темы K4 */}
        {onToggleTheme && (
          <div className="mt-5 flex justify-center">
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
          </div>
        )}
      </div>
    </div>
  );
}