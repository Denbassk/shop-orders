import React, { useEffect, useState } from 'react';
import { confirmAction } from './Confirm';
import { Clock, Truck, RotateCcw, Save, Wallet } from 'lucide-react';
import { apiCall } from '../api';

export default function DeadlineView({ initialDir = 'bread', todayData, onRefresh, toast }) {
  const dirs = todayData?.dirs || [];
  const [dir, setDir] = useState(initialDir || 'bread');

  useEffect(() => {
    if (initialDir) setDir(initialDir);
  }, [initialDir]);

  const current = dirs.find((d) => d.key === dir) || dirs[0];
  const todayIso = todayData?.day || new Date().toISOString().slice(0, 10);

  // Deadline form
  const [dlTime, setDlTime] = useState('');
  const [dlFrom, setDlFrom] = useState(todayIso);
  const [dlTo, setDlTo] = useState(todayIso);
  const [savingDl, setSavingDl] = useState(false);

  // Delivery lead form
  const [leadDays, setLeadDays] = useState('1');
  const [leadFrom, setLeadFrom] = useState(todayIso);
  const [leadTo, setLeadTo] = useState('');
  const [savingLead, setSavingLead] = useState(false);

  // Minimum order form (грн в ценах поставщика; продавец видит × markup)
  const [minVal, setMinVal] = useState(0);
  const [minFrom, setMinFrom] = useState(todayIso);
  const [minTo, setMinTo] = useState('');
  const [savingMin, setSavingMin] = useState(false);

  useEffect(() => {
    if (!current) return;
    setDlTime(current.deadlineOverride?.deadline || current.baseDeadline || current.deadline || '14:00');
    setDlFrom(current.deadlineOverride?.from || todayIso);
    setDlTo(current.deadlineOverride?.to || todayIso);

    setLeadDays(String(current.leadOverride?.days || 1));
    setLeadFrom(current.leadOverride?.from || todayIso);
    setLeadTo(current.leadOverride?.to || '');

    setMinVal(Number(current.minOrderOverride?.value ?? current.minOrderBase ?? current.minOrder ?? 0));
    setMinFrom(current.minOrderOverride?.from || todayIso);
    setMinTo(current.minOrderOverride?.to || '');
  }, [dir, current?.key, todayIso]);

  const markup = Number(current?.markup || 1);
  const minBase = Number(current?.minOrderBase || 0);
  const sliderMax = Math.max(1000, Math.ceil((minBase * 2) / 100) * 100);
  const presets = [...new Set([0, 200, 250, 300, 350, 400, 500, minBase])]
    .filter((v) => v <= sliderMax)
    .sort((a, b) => a - b);
  const fmtUah = (v) => `${Math.round(v * 100) / 100} грн`;

  const handleSaveMin = async (e) => {
    e.preventDefault();
    const what = minVal === 0
      ? 'без минимального заказа'
      : `минимальный заказ ${fmtUah(minVal)}` + (markup !== 1 ? ` (продавцы увидят ${fmtUah(minVal * markup)})` : '');
    if (!(await confirmAction({
      title: `Изменить минимальный заказ «${current.title}»?`,
      text: `С ${minFrom}${minTo ? ` по ${minTo}` : ' без даты окончания'}: ${what}. В справочнике ${fmtUah(minBase)}.`,
      ok: 'Применить',
    }))) return;
    setSavingMin(true);
    try {
      const res = await apiCall('setMinOrder', { dir, value: minVal, from: minFrom, to: minTo || '' });
      toast(`Минимальный заказ «${res.title}»: ${fmtUah(res.value)}`, 'ok');
      await onRefresh();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setSavingMin(false);
    }
  };

  const handleRevertMin = async () => {
    if (!(await confirmAction({ title: 'Вернуть минимальный заказ из справочника?', text: `Снова будет ${fmtUah(minBase)}.`, ok: 'Вернуть' }))) return;
    setSavingMin(true);
    try {
      const res = await apiCall('revertMinOrder', { dir });
      toast(res.reverted ? `Минимальный заказ: ${fmtUah(res.base)} (как в справочнике)` : 'Временный минимальный заказ не был задан', 'ok');
      await onRefresh();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setSavingMin(false);
    }
  };

  const handleSaveDeadline = async (e) => {
    e.preventDefault();
    setSavingDl(true);
    try {
      const res = await apiCall('setDeadline', {
        dir,
        deadline: dlTime,
        from: dlFrom,
        to: dlTo || dlFrom,
      });
      toast(`Дедлайн «${res.title}» изменён на ${res.deadline}`, 'ok');
      await onRefresh();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setSavingDl(false);
    }
  };

  const handleRevertDeadline = async () => {
    if (!(await confirmAction({ title: 'Вернуть базовый дедлайн?', text: 'Временный дедлайн будет снят для этого направления.', ok: 'Вернуть' }))) return;
    setSavingDl(true);
    try {
      const res = await apiCall('revertDeadline', { dir });
      toast(
        res.reverted
          ? `Возвращён базовый дедлайн: ${res.base || '—'}`
          : 'Временный дедлайн не был задан',
        'ok'
      );
      await onRefresh();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setSavingDl(false);
    }
  };

  const handleSaveLead = async (e) => {
    e.preventDefault();
    setSavingLead(true);
    try {
      const res = await apiCall('setLead', {
        dir,
        days: Number(leadDays),
        from: leadFrom,
        to: leadTo || '',
      });
      toast(`Срок доставки «${res.title}»: через ${res.days} дн.`, 'ok');
      await onRefresh();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setSavingLead(false);
    }
  };

  const handleRevertLead = async () => {
    if (!(await confirmAction({ title: 'Снять временный срок доставки?', text: 'Вернётся обычный срок доставки этого направления.', ok: 'Снять' }))) return;
    setSavingLead(true);
    try {
      const res = await apiCall('revertLead', { dir });
      toast(
        res.reverted ? 'Временный срок доставки снят' : 'Срок доставки не был задан',
        'ok'
      );
      await onRefresh();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setSavingLead(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gd-ink">
            Условия приёма
          </h2>
          <p className="text-xs text-gd-muted">
            Временный дедлайн, дата доставки для продавцов и минимальный заказ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {dirs.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => setDir(d.key)}
              className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all ${
                dir === d.key
                  ? 'bg-gd-accent text-gd-on-accent'
                  : 'glass-panel text-gd-muted hover:border-gd-accent/50'
              }`}
            >
              {d.title}
            </button>
          ))}
        </div>
      </div>

      {current && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card 1: Temporary Deadline */}
          <form onSubmit={handleSaveDeadline} className="rounded-2xl p-5 glass-panel space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-gd-accent/12 text-gd-accent">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gd-ink">
                    Временный дедлайн приёма
                  </h3>
                  <p className="text-xs text-gd-muted">
                    Базовый в справочнике: <b>{current.baseDeadline || '—'}</b>
                  </p>
                </div>
              </div>

              {current.deadlineOverride && (
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-gd-warn/15 text-gd-warn">
                  Активен: {current.deadlineOverride.deadline}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">
                  Время (ЧЧ:ММ)
                </label>
                <input
                  type="time"
                  required
                  value={dlTime}
                  onChange={(e) => setDlTime(e.target.value)}
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">
                  С даты
                </label>
                <input
                  type="date"
                  required
                  value={dlFrom}
                  onChange={(e) => {
                    setDlFrom(e.target.value);
                    if (dlTo < e.target.value) setDlTo(e.target.value);
                  }}
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">
                  По дату (включ.)
                </label>
                <input
                  type="date"
                  required
                  min={dlFrom}
                  value={dlTo}
                  onChange={(e) => setDlTo(e.target.value)}
                  className="input-field"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gd-line">
              {current.deadlineOverride ? (
                <button
                  type="button"
                  disabled={savingDl}
                  onClick={handleRevertDeadline}
                  className="btn-secondary text-xs"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Вернуть базовый ({current.baseDeadline})</span>
                </button>
              ) : (
                <span className="text-xs text-gd-muted">Сейчас действует базовый дедлайн</span>
              )}

              <button type="submit" disabled={savingDl} className="btn-primary text-xs">
                <Save className="w-4 h-4" />
                <span>Сохранить дедлайн</span>
              </button>
            </div>
          </form>

          {/* Card 2: Delivery Lead Override */}
          <form onSubmit={handleSaveLead} className="rounded-2xl p-5 glass-panel space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-gd-accent/12 text-gd-accent">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gd-ink">
                    Срок доставки для продавцов
                  </h3>
                  <p className="text-xs text-gd-muted">
                    Показывает продавцу плашку «Доставка: вт 24.11»
                  </p>
                </div>
              </div>

              {current.leadOverride && (
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-gd-accent/12 text-gd-accent">
                  Через {current.leadOverride.days} дн.
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">
                  Через сколько дней
                </label>
                <select
                  value={leadDays}
                  onChange={(e) => setLeadDays(e.target.value)}
                  className="input-field"
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1 день (на завтра)' : `${n} дн.`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">
                  С даты
                </label>
                <input
                  type="date"
                  required
                  value={leadFrom}
                  onChange={(e) => setLeadFrom(e.target.value)}
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">
                  По дату (пусто = бессрочно)
                </label>
                <input
                  type="date"
                  min={leadFrom}
                  value={leadTo}
                  onChange={(e) => setLeadTo(e.target.value)}
                  className="input-field"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gd-line">
              {current.leadOverride ? (
                <button
                  type="button"
                  disabled={savingLead}
                  onClick={handleRevertLead}
                  className="btn-secondary text-xs"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Убрать дату доставки</span>
                </button>
              ) : (
                <span className="text-xs text-gd-muted">Дата доставки сейчас не выводится</span>
              )}

              <button type="submit" disabled={savingLead} className="btn-primary text-xs">
                <Save className="w-4 h-4" />
                <span>Сохранить срок</span>
              </button>
            </div>
          </form>

          {/* Card 3: Minimum order */}
          <form onSubmit={handleSaveMin} className="rounded-2xl p-5 glass-panel space-y-4 lg:col-span-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-gd-accent/12 text-gd-accent">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gd-ink">Минимальный заказ</h3>
                  <p className="text-xs text-gd-muted">
                    В справочнике: <b>{fmtUah(minBase)}</b>
                    {markup !== 1 && <> · цены поставщика, продавцы видят ×{markup}</>}
                  </p>
                </div>
              </div>
              {current.minOrderOverride && (
                <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${current.minOrderOverride.active ? 'bg-gd-warn/15 text-gd-warn' : 'bg-gd-accent/12 text-gd-accent'}`}>
                  {current.minOrderOverride.active ? 'Сейчас' : `С ${current.minOrderOverride.from}`}: {fmtUah(current.minOrderOverride.value)}
                </span>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className="text-3xl font-extrabold tabular-nums text-gd-ink">
                    {minVal === 0 ? 'Без минимума' : fmtUah(minVal)}
                  </div>
                  {markup !== 1 && minVal > 0 && (
                    <div className="text-xs text-gd-muted">продавцы увидят {fmtUah(minVal * markup)}</div>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  step={10}
                  value={minVal}
                  onChange={(e) => setMinVal(Math.max(0, Number(e.target.value) || 0))}
                  className="input-field w-28 text-right"
                  aria-label="Сумма минимального заказа, грн"
                />
              </div>
              <input
                type="range"
                min={0}
                max={sliderMax}
                step={10}
                value={Math.min(minVal, sliderMax)}
                onChange={(e) => setMinVal(Number(e.target.value))}
                className="gd-range w-full cursor-pointer"
                aria-label="Минимальный заказ, ползунок"
              />
              <div className="flex flex-wrap gap-1.5">
                {presets.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setMinVal(v)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all ${
                      minVal === v ? 'bg-gd-accent text-gd-on-accent' : 'glass-panel text-gd-muted hover:border-gd-accent/50'
                    }`}
                  >
                    {v === 0 ? 'Без минимума' : v === minBase ? `${v} (справочник)` : v}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">С даты</label>
                <input type="date" required min={todayIso} value={minFrom} onChange={(e) => setMinFrom(e.target.value)} className="input-field" />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-gd-muted">По дату (пусто = бессрочно)</label>
                <input type="date" min={minFrom} value={minTo} onChange={(e) => setMinTo(e.target.value)} className="input-field" />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gd-line">
              {current.minOrderOverride ? (
                <button type="button" disabled={savingMin} onClick={handleRevertMin} className="btn-secondary text-xs">
                  <RotateCcw className="w-4 h-4" />
                  <span>Вернуть из справочника ({fmtUah(minBase)})</span>
                </button>
              ) : (
                <span className="text-xs text-gd-muted">Сейчас действует минимум из справочника</span>
              )}
              <button type="submit" disabled={savingMin} className="btn-primary text-xs">
                <Save className="w-4 h-4" />
                <span>Применить минимум</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
