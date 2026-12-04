import { useEffect, useMemo, useRef, useState } from 'react';
import { ROLES, flagFor, ROLE_ICON } from '../lib/constants';
import { groupPlayers, isEligibleInQueue, setKeyFor } from '../lib/rules';
import { queueBulkAction, reorderQueue, undoLastAdminAction } from '../lib/actions';
import { fmt } from '../lib/money';
import { Btn, Modal, Panel, inputCls, run } from './ui';

const BASE_FILTERS = [
  ['', 'All base prices'],
  ['200', '₹2 Cr'],
  ['100', '₹1 Cr'],
  ['75', '₹75 L'],
  ['30', '₹30 L'],
];

function GroupCheckbox({ checkedCount, totalCount, onChange }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current) return;
    ref.current.indeterminate = checkedCount > 0 && checkedCount < totalCount;
  }, [checkedCount, totalCount]);
  return (
    <input
      ref={ref}
      type="checkbox"
      disabled={totalCount === 0}
      checked={totalCount > 0 && checkedCount === totalCount}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 accent-[#f5c542] cursor-pointer"
    />
  );
}

export default function AuctionQueueModal({ open, onClose, room, players, code }) {
  const [tab, setTab] = useState('order');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [baseFilter, setBaseFilter] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [dragId, setDragId] = useState(null);
  const [busy, setBusy] = useState(false);

  const upcomingIds = useMemo(() => {
    const pos = room.pos ?? -1;
    return (room.queue || [])
      .slice(pos + 1)
      .filter((id) => isEligibleInQueue(room, id) && players[id]);
  }, [room.queue, room.pos, room.sales, room.removed, players]);

  // Prune selection when queue changes.
  useEffect(() => {
    const valid = new Set(upcomingIds);
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [upcomingIds]);

  const upcomingPlayers = useMemo(() => upcomingIds.map((id) => players[id]), [upcomingIds, players]);

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return upcomingPlayers
      .filter((p) => !roleFilter || p.role === roleFilter)
      .filter((p) => !baseFilter || p.basePrice === Number(baseFilter))
      .filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.country.toLowerCase().includes(ql) || (p.state || '').toLowerCase().includes(ql));
  }, [upcomingPlayers, roleFilter, baseFilter, q]);

  const groups = useMemo(() => {
    if (tab === 'order') return [];
    return groupPlayers(filtered, tab, room.settings);
  }, [filtered, tab, room.settings]);

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleMany = (ids, on) => {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  };

  const applyBulk = async (action) => {
    if (!selected.size) return;
    setBusy(true);
    const res = await run(() => queueBulkAction(code, [...selected], action));
    setBusy(false);
    if (res !== undefined) setSelected(new Set());
  };

  const moveItem = async (fromId, toIndex) => {
    const fromIndex = upcomingIds.indexOf(fromId);
    if (fromIndex < 0 || toIndex < 0 || toIndex >= upcomingIds.length || fromIndex === toIndex) return;
    const next = [...upcomingIds];
    const [item] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, item);
    setBusy(true);
    await run(() => reorderQueue(code, next));
    setBusy(false);
  };

  const hasFilters = Boolean(q.trim() || roleFilter || baseFilter);
  const lastUndo = room.adminUndo?.[room.adminUndo.length - 1];

  return (
    <Modal open={open} onClose={onClose} title={`Auction Queue (${upcomingIds.length} upcoming)`} wide>
      <div className="space-y-3">
        {/* Top bar: tabs + undo */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              ['order', 'Queue Order (Drag & Drop)'],
              ['set', 'By Set'],
              ['state', 'By State'],
              ['nation', 'By Nation'],
            ].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${tab === k ? 'bg-gold text-ink' : 'bg-ink/50 text-slate-300 hover:bg-white/10'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {lastUndo && (
            <Btn variant="ghost" className="!py-1.5 text-xs" disabled={busy} onClick={() => run(() => undoLastAdminAction(code))}>
              ↶ Undo: {lastUndo.label}
            </Btn>
          )}
        </div>

        {/* Filters + Quick select */}
        <div className="grid sm:grid-cols-[1fr_130px_130px] gap-2">
          <input className={`${inputCls} !py-2 text-sm`} placeholder="Search queue…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={`${inputCls} !py-2 text-xs`} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">All roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select className={`${inputCls} !py-2 text-xs`} value={baseFilter} onChange={(e) => setBaseFilter(e.target.value)}>
            {BASE_FILTERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            className="text-gold underline"
            onClick={() => toggleMany(filtered.filter((p) => (room.interestCounts?.[p.id] || 0) === 0).map((p) => p.id), true)}
          >
            Select 0-interest
          </button>
          <button className="text-slate-300 underline" onClick={() => toggleMany(filtered.map((p) => p.id), true)}>
            Select visible ({filtered.length})
          </button>
          {selected.size > 0 && (
            <button className="text-slate-400 underline" onClick={() => setSelected(new Set())}>
              Clear ({selected.size})
            </button>
          )}
          {tab === 'order' && hasFilters && (
            <span className="text-amber-300 ml-auto">Clear search/filters to drag & drop reorder</span>
          )}
        </div>

        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div className="panel gold-border p-2.5 flex flex-wrap items-center gap-2 sticky top-0 z-10">
            <span className="text-xs font-bold text-gold mr-1">{selected.size} selected:</span>
            <Btn variant="danger" className="!py-1.5 !px-3 text-xs" disabled={busy} onClick={() => applyBulk('unsold')}>
              Mark Unsold
            </Btn>
            <Btn variant="ghost" className="!py-1.5 !px-3 text-xs" disabled={busy} onClick={() => applyBulk('move_end')}>
              Skip / move to end
            </Btn>
            <Btn variant="green" className="!py-1.5 !px-3 text-xs" disabled={busy} onClick={() => applyBulk('bring_next')}>
              Bring next
            </Btn>
            <Btn variant="ghost" className="!py-1.5 !px-3 text-xs !text-red-300" disabled={busy}
              onClick={() => confirm(`Remove ${selected.size} player(s) from the auction completely?`) && applyBulk('remove')}>
              Remove from auction
            </Btn>
          </div>
        )}

        {/* List body */}
        <div className="max-h-[54vh] overflow-y-auto scroll-thin pr-1 space-y-2">
          {upcomingIds.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No upcoming players in the queue.</p>
          ) : tab === 'order' ? (
            <ul className="space-y-1.5">
              {filtered.map((p) => {
                const posIdx = upcomingIds.indexOf(p.id);
                const intCount = room.interestCounts?.[p.id] || 0;
                const checked = selected.has(p.id);
                return (
                  <li
                    key={p.id}
                    draggable={!hasFilters && !busy}
                    onDragStart={() => setDragId(p.id)}
                    onDragOver={(e) => { if (!hasFilters) e.preventDefault(); }}
                    onDrop={() => { if (!hasFilters && dragId && dragId !== p.id) moveItem(dragId, posIdx); setDragId(null); }}
                    className={`flex items-center gap-2 rounded-xl px-2.5 py-2 border transition ${
                      checked ? 'border-gold/60 bg-gold/10' : 'border-line/60 bg-ink/40'
                    } ${!hasFilters ? 'cursor-grab active:cursor-grabbing' : ''}`}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggle(p.id)} className="w-4 h-4 accent-[#f5c542] shrink-0" />
                    <span className="text-xs font-display text-slate-500 w-7 text-center">{posIdx + 1}</span>
                    {!hasFilters && <span className="text-slate-500 select-none" title="Drag to reorder">⋮⋮</span>}
                    <span className="text-lg shrink-0">{flagFor(p.country)}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {ROLE_ICON[p.role]} {p.role} · {setKeyFor(p, room.settings)}
                      </p>
                    </div>
                    <span className={`text-[10px] rounded px-1.5 py-0.5 shrink-0 ${intCount === 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-slate-200'}`}>
                      ♥ {intCount}
                    </span>
                    <span className="text-xs font-semibold text-gold shrink-0">{fmt(p.basePrice)}</span>
                    {!hasFilters && (
                      <div className="flex flex-col text-[10px] leading-none">
                        <button className="px-1 py-0.5 text-slate-400 hover:text-white" disabled={posIdx === 0 || busy} onClick={() => moveItem(p.id, posIdx - 1)}>▲</button>
                        <button className="px-1 py-0.5 text-slate-400 hover:text-white" disabled={posIdx === upcomingIds.length - 1 || busy} onClick={() => moveItem(p.id, posIdx + 1)}>▼</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : groups.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No upcoming players match your filters.</p>
          ) : (
            groups.map((g) => {
              const ids = g.items.map((p) => p.id);
              const checkedCount = ids.filter((id) => selected.has(id)).length;
              return (
                <Panel
                  key={g.key}
                  title={`${g.key} (${g.items.length})`}
                  right={
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                      <GroupCheckbox
                        checkedCount={checkedCount}
                        totalCount={ids.length}
                        onChange={(on) => toggleMany(ids, on)}
                      />
                      <span>Select all ({checkedCount}/{ids.length})</span>
                    </label>
                  }
                >
                  <ul className="grid sm:grid-cols-2 gap-1.5">
                    {g.items.map((p) => {
                      const intCount = room.interestCounts?.[p.id] || 0;
                      const checked = selected.has(p.id);
                      return (
                        <li key={p.id}>
                          <label className={`flex items-center gap-2 rounded-xl px-2.5 py-2 border cursor-pointer transition ${
                            checked ? 'border-gold/60 bg-gold/10' : 'border-line/60 bg-ink/40'
                          }`}>
                            <input type="checkbox" checked={checked} onChange={() => toggle(p.id)} className="w-4 h-4 accent-[#f5c542] shrink-0" />
                            <span className="text-lg shrink-0">{flagFor(p.country)}</span>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold truncate">{p.name}</p>
                              <p className="text-[11px] text-slate-400 truncate">{ROLE_ICON[p.role]} {p.role} · {p.state || p.category}</p>
                            </div>
                            <span className={`text-[10px] rounded px-1.5 py-0.5 shrink-0 ${intCount === 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-slate-200'}`}>
                              ♥ {intCount}
                            </span>
                            <span className="text-xs font-semibold text-gold shrink-0">{fmt(p.basePrice)}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </Panel>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
