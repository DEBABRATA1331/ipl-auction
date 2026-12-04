import { useEffect, useRef, useState } from 'react';
import { updateSettings, setPlayers } from '../lib/actions';
import { parsePlayerFile, builtInPlayers } from '../lib/players';
import { fullPoolPlayers } from '../lib/fullPool';
import { defaultSetOrder, effectiveSetOrder } from '../lib/rules';
import { fmt } from '../lib/money';
import { Btn, Field, Panel, inputCls, run, toast } from './ui';

// Local draft + debounced write, so sliders/inputs feel instant without spamming Firestore.
function useDraft(value, commit, delay = 450) {
  const [draft, setDraft] = useState(value);
  const timer = useRef();
  useEffect(() => setDraft(value), [value]);
  const set = (v) => {
    setDraft(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(v), delay);
  };
  return [draft, set];
}

export default function AdminSettings({ room, players, code }) {
  const s = room.settings;
  const save = (patch) => run(() => updateSettings(code, patch));
  const [purseCr, setPurseCr] = useDraft(s.purse / 100, (v) => v > 0 && save({ purse: Math.round(v * 100) }));
  const [timer, setTimer] = useDraft(s.timer, (v) => save({ timer: v }));
  const [costs, setCosts] = useDraft(s.retentionCosts, (v) => save({ retentionCosts: v }), 700);
  const order = effectiveSetOrder(s);
  const fileRef = useRef();
  const [preview, setPreview] = useState(null);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const map = parsePlayerFile(await f.text(), f.name.toLowerCase());
      if (!Object.keys(map).length) throw new Error('No players found in file');
      setPreview({ map, name: f.name });
    } catch (err) {
      toast(`Could not read file: ${err.message}`);
    }
    e.target.value = '';
  };

  const move = (i, d) => {
    const next = [...order];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    save({ setOrder: next });
  };

  const playerList = Object.values(players);

  return (
    <Panel title="Admin settings">
      <div className="space-y-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Purse per team (₹ Cr)" hint={`= ${fmt(Math.round((purseCr || 0) * 100))}`}>
            <input type="number" min={10} step={1} className={inputCls} value={purseCr} onChange={(e) => setPurseCr(parseFloat(e.target.value))} />
          </Field>
          <Field label={`Bid timer: ${timer}s`} hint="Resets to full time on every new bid">
            <input type="range" min={10} max={60} step={1} className="w-full mt-3" value={timer} onChange={(e) => setTimer(parseInt(e.target.value, 10))} />
          </Field>
        </div>

        <Field label="Mode">
          <div className="grid grid-cols-2 gap-2">
            {[['mega', 'Mega auction with retentions'], ['fresh', 'Fresh auction (no retentions)']].map(([k, label]) => (
              <button key={k} onClick={() => save({ mode: k })}
                className={`rounded-xl px-3 py-3 text-sm font-semibold border transition ${s.mode === k ? 'border-gold bg-gold/15 text-gold' : 'border-line text-slate-300'}`}>
                {label}
              </button>
            ))}
          </div>
        </Field>

        {s.mode === 'mega' && (
          <div className="bg-ink/40 rounded-xl p-3">
            <p className="text-xs uppercase tracking-wider text-slate-400 mb-2">Retention costs (₹ Cr)</p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {costs.capped.map((c, i) => (
                <Field key={i} label={`Capped ${i + 1}`}>
                  <input type="number" step={0.5} className={`${inputCls} !px-2 !py-1.5`} value={c / 100}
                    onChange={(e) => { const n = [...costs.capped]; n[i] = Math.round(parseFloat(e.target.value || 0) * 100); setCosts({ ...costs, capped: n }); }} />
                </Field>
              ))}
              <Field label="Uncapped">
                <input type="number" step={0.5} className={`${inputCls} !px-2 !py-1.5`} value={costs.uncapped / 100}
                  onChange={(e) => setCosts({ ...costs, uncapped: Math.round(parseFloat(e.target.value || 0) * 100) })} />
              </Field>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Up to 6 retentions (max 5 capped, 2 uncapped). RTM cards = 6 − retained.</p>
          </div>
        )}

        <div>
          <p className="text-xs uppercase tracking-wider text-slate-400 mb-2">Player list</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm bg-ink/50 rounded-lg px-3 py-2">
              <b className="text-gold">{playerList.length}</b> players · {s.playerSource === 'builtin' ? 'built-in sample' : s.playerSource}
            </span>
            <Btn variant="ghost" className="!py-2 text-sm" onClick={() => fileRef.current.click()}>Upload CSV / JSON</Btn>
            {s.playerSource !== '2026-27 Pool (385)' && (
              <Btn variant="ghost" className="!py-2 text-sm" onClick={() => run(() => setPlayers(code, fullPoolPlayers(), '2026-27 Pool (385)'), 'Loaded 385-player 2026-27 pool')}>
                Use 2026-27 Pool (385)
              </Btn>
            )}
            {s.playerSource !== 'builtin' && (
              <Btn variant="ghost" className="!py-2 text-sm" onClick={() => run(() => setPlayers(code, builtInPlayers(), 'builtin'), '20-player sample restored')}>Use 20-player sample</Btn>
            )}
            <a href="/players_template.csv" download className="text-sm text-gold underline">CSV template</a>
            <a href="/players_pool_2026.csv" download className="text-sm text-gold underline">385-player CSV</a>
            <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={onFile} />
          </div>
        </div>

        <div>
          <p className="text-xs uppercase tracking-wider text-slate-400 mb-2">Set order</p>
          <div className="flex flex-wrap gap-2 mb-3">
            <select className={`${inputCls} !w-auto !py-2`} value={s.setMode}
              onChange={(e) => save({ setMode: e.target.value, setOrder: defaultSetOrder(e.target.value) })}>
              <option value="role">Sets by role (capped → uncapped)</option>
              <option value="category">Sets by category</option>
            </select>
            <Toggle label="Marquee set first" on={s.marqueeFirst} onChange={(v) => save({ marqueeFirst: v })} />
            <Toggle label="Shuffle inside each set" on={s.shuffle} onChange={(v) => save({ shuffle: v })} />
          </div>
          <ol className="grid sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto scroll-thin pr-1">
            {order.filter((k) => s.marqueeFirst || k !== 'Marquee').map((k) => {
              const i = order.indexOf(k);
              return (
                <li key={k} className="flex items-center gap-2 bg-ink/40 rounded-lg px-2 py-1.5 text-sm">
                  <span className="text-gold font-display w-6 text-center">{i + 1}</span>
                  <span className="flex-1">{k}</span>
                  <button className="px-2 text-slate-400 hover:text-white" onClick={() => move(i, -1)}>▲</button>
                  <button className="px-2 text-slate-400 hover:text-white" onClick={() => move(i, 1)}>▼</button>
                </li>
              );
            })}
          </ol>
        </div>

        <div>
          <p className="text-xs uppercase tracking-wider text-slate-400 mb-2">Custom Bids & Speed Options</p>
          <div className="flex flex-wrap gap-2">
            <Toggle label="Custom bids" on={s.customBidsEnabled !== false} onChange={(v) => save({ customBidsEnabled: v })} />
            {s.customBidsEnabled !== false && (
              <Toggle label="Require admin approval for custom bids" on={!s.customBidsAutoApprove} onChange={(v) => save({ customBidsAutoApprove: !v })} />
            )}
            <Toggle label="Skip 0-interest players (if half teams wishlist 10+)" on={s.skipZeroInterest !== false} onChange={(v) => save({ skipZeroInterest: v })} />
            <Toggle label="Auto-sell at base (1 interested, no bids)" on={Boolean(s.autoSellSingleInterest)} onChange={(v) => save({ autoSellSingleInterest: v })} />
            <Toggle label="Accelerated mode (10s timer)" on={Boolean(s.acceleratedMode)} onChange={(v) => save({ acceleratedMode: v })} />
          </div>
        </div>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-4" onClick={() => setPreview(null)}>
          <div className="panel p-5 max-w-2xl w-full max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-xl gold-text mb-1">Import {Object.keys(preview.map).length} players?</h3>
            <p className="text-xs text-slate-400 mb-3">From {preview.name}. Missing base prices were filled in using IPL rules.</p>
            <div className="overflow-auto scroll-thin flex-1 text-xs">
              <table className="w-full">
                <thead className="text-slate-400 text-left sticky top-0 bg-panel"><tr><th>Name</th><th>Country</th><th>Role</th><th>Category</th><th>Tier</th><th>Base</th><th>Prev</th></tr></thead>
                <tbody>
                  {Object.values(preview.map).slice(0, 200).map((p) => (
                    <tr key={p.id} className="border-t border-line/50"><td className="py-1">{p.name}</td><td>{p.country}</td><td>{p.role}</td><td>{p.category}</td><td>{p.tier}</td><td>{fmt(p.basePrice)}</td><td>{p.previousTeam}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2 mt-4 justify-end">
              <Btn variant="ghost" onClick={() => setPreview(null)}>Cancel</Btn>
              <Btn onClick={async () => { await run(() => setPlayers(code, preview.map, preview.name), 'Player list imported'); setPreview(null); }}>Import</Btn>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Toggle({ label, on, onChange }) {
  return (
    <button onClick={() => onChange(!on)} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${on ? 'border-gold text-gold' : 'border-line text-slate-400'}`}>
      <span className={`w-8 h-4 rounded-full relative transition ${on ? 'bg-gold' : 'bg-slate-600'}`}>
        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-ink transition-all ${on ? 'left-4' : 'left-0.5'}`} />
      </span>
      {label}
    </button>
  );
}
