import { useEffect, useState } from 'react';
import { TEAMS } from '../lib/constants';
import { badgeDataUrl } from '../lib/badges';

export function TeamLogo({ id, size = 40, className = '' }) {
  const t = TEAMS[id];
  const src = badgeDataUrl(id);
  if (!t || !src) return null;
  return (
    <img
      src={src}
      alt={t.name}
      width={size}
      height={size}
      draggable={false}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-full shadow-lg select-none object-contain ${className}`}
    />
  );
}

export function TeamChip({ id, className = '' }) {
  const t = TEAMS[id];
  if (!t) return <span className="text-slate-400">—</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full pl-1 pr-2 py-0.5 text-xs font-bold ${className}`}
      style={{ background: t.primary, color: t.text }}>
      <TeamLogo id={id} size={16} className="!shadow-none" />
      {id}
    </span>
  );
}

const VARIANTS = {
  gold: 'bg-gradient-to-b from-[#ffe08a] via-[#f5c542] to-[#c99a2e] text-[#1a1404] hover:brightness-110 shadow-[0_4px_20px_rgba(245,197,66,0.25)]',
  ghost: 'bg-white/5 hover:bg-white/10 text-slate-100 border border-line',
  danger: 'bg-red-600/90 hover:bg-red-600 text-white',
  green: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  blue: 'bg-blue-600 hover:bg-blue-500 text-white',
};
export function Btn({ variant = 'gold', className = '', children, ...props }) {
  return (
    <button
      {...props}
      className={`rounded-xl px-4 py-2.5 font-semibold transition active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100 ${VARIANTS[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Panel({ title, right, children, className = '' }) {
  return (
    <section className={`panel p-4 ${className}`}>
      {(title || right) && (
        <div className="flex items-center justify-between mb-3 gap-2">
          {title && <h3 className="font-display uppercase tracking-wider text-gold text-sm">{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Modal({ open, onClose, title, children, wide }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade" onClick={onClose}>
      <div className={`panel w-full ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'} max-h-[90vh] overflow-y-auto scroll-thin rounded-b-none sm:rounded-2xl p-5 animate-slide`}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl uppercase tracking-wide gold-text">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-2xl leading-none px-2">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-wider text-slate-400 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-xl bg-ink/70 border border-line px-3 py-2.5 text-white placeholder:text-slate-500 focus:outline-none focus:border-gold';

/* ---------- Toasts ---------- */
export function toast(message, kind = 'error') {
  window.dispatchEvent(new CustomEvent('ipl-toast', { detail: { message, kind, id: Math.random() } }));
}
export function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const h = (e) => {
      setItems((x) => [...x, e.detail]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== e.detail.id)), 3200);
    };
    window.addEventListener('ipl-toast', h);
    return () => window.removeEventListener('ipl-toast', h);
  }, []);
  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 w-[92%] max-w-sm pointer-events-none">
      {items.map((i) => (
        <div key={i.id} className={`animate-slide rounded-xl px-4 py-3 text-sm font-medium shadow-xl ${
          i.kind === 'error' ? 'bg-red-600 text-white' : i.kind === 'info' ? 'bg-panel2 gold-border text-gold' : 'bg-emerald-600 text-white'
        }`}>
          {i.message}
        </div>
      ))}
    </div>
  );
}

// Wraps an async action: shows its error as a toast.
export async function run(fn, successMsg) {
  try {
    const r = await fn();
    if (successMsg) toast(successMsg, 'ok');
    return r;
  } catch (e) {
    console.error(e);
    const msg = String(e?.message || e);
    toast(/stored version|base version/i.test(msg) ? 'Room was busy — please tap again' : msg);
    return undefined;
  }
}
