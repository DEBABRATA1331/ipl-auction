import { useEffect, useMemo, useRef, useState } from 'react';
import { ROLES, TEAMS, WISHLIST_MIN_PICKS, flagFor, ROLE_ICON } from '../lib/constants';
import { activeTeams, groupPlayers, teamsOwnedBy } from '../lib/rules';
import { saveTeamInterest } from '../lib/actions';
import { useTeamInterest } from '../hooks/useRoom';
import { fmt } from '../lib/money';
import { Btn, Panel, TeamLogo, inputCls, run } from './ui';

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

export default function WishlistDrawer({ open, onClose, room, players, uid, isAdmin, code, live = false, forceTeam = null }) {
  const teams = activeTeams(room);
  const claimed = Object.keys(room.teams || {}).filter((t) => room.teams[t]?.owner);
  const selectableTeams = teams.length ? teams : claimed;
  const mine = teamsOwnedBy(room, uid).filter((t) => (teams.length ? room.teams[t]?.active : Boolean(room.teams[t]?.owner)));

  const [adminPick, setAdminPick] = useState(forceTeam || mine[0] || selectableTeams[0] || '');
  useEffect(() => {
    if (forceTeam) setAdminPick(forceTeam);
    else if (!selectableTeams.includes(adminPick)) setAdminPick(mine[0] || selectableTeams[0] || '');
  }, [forceTeam, selectableTeams.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const targetTeam = isAdmin ? (forceTeam || adminPick) : (mine[0] || null);
  const { pids: savedPids, loading, error } = useTeamInterest(code, open ? targetTeam : null);

  const [draft, setDraft] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState('set');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [baseFilter, setBaseFilter] = useState('');

  const prevTeam = useRef(targetTeam);
  useEffect(() => {
    if (prevTeam.current !== targetTeam) {
      prevTeam.current = targetTeam;
      setDraft(savedPids);
      setDirty(false);
      return;
    }
    if (!dirty) setDraft(savedPids);
  }, [savedPids, targetTeam, dirty]);

  const editableSet = useMemo(() => {
    const set = new Set();
    if (!live) {
      Object.keys(players).forEach((pid) => {
        if (!room.sales?.[pid] && !room.removed?.[pid]) set.add(pid);
      });
      return set;
    }
    const qIds = room.queue || [];
    const pos = room.pos ?? -1;
    const currentPid = room.auction?.playerId;
    for (const pid of qIds.slice(pos + 1)) {
      if (!room.sales?.[pid] && !room.removed?.[pid] && pid !== currentPid) set.add(pid);
    }
    for (const pid of Object.keys(room.unsold || {})) {
      if (!room.sales?.[pid] && !room.removed?.[pid] && pid !== currentPid) set.add(pid);
    }
    return set;
  }, [live, players, room.sales, room.removed, room.queue, room.pos, room.auction?.playerId, room.unsold]);

  const filteredPlayers = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return Object.values(players)
      .filter((p) => !room.sales?.[p.id] && !room.removed?.[p.id])
      .filter((p) => !roleFilter || p.role === roleFilter)
      .filter((p) => !baseFilter || p.basePrice === Number(baseFilter))
      .filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.country.toLowerCase().includes(ql) || (p.state || '').toLowerCase().includes(ql))
      .sort((a, b) => b.basePrice - a.basePrice || a.name.localeCompare(b.name));
  }, [players, room.sales, room.removed, roleFilter, baseFilter, q]);

  const groups = useMemo(() => groupPlayers(filteredPlayers, mode, room.settings), [filteredPlayers, mode, room.settings]);
  const tickedCount = useMemo(() => Object.values(draft).filter(Boolean).length, [draft]);

  const toggleOne = (pid) => {
    if (!editableSet.has(pid)) return;
    setDirty(true);
    setDraft((prev) => {
      const next = { ...prev };
      if (next[pid]) delete next[pid];
      else next[pid] = true;
      return next;
    });
  };

  const toggleGroup = (items, checked) => {
    setDirty(true);
    setDraft((prev) => {
      const next = { ...prev };
      for (const p of items) {
        if (!editableSet.has(p.id)) continue;
        if (checked) next[p.id] = true;
        else delete next[p.id];
      }
      return next;
    });
  };

  const save = async (silent = false) => {
    if (!targetTeam) return;
    setSaving(true);
    const res = await run(
      () => saveTeamInterest(code, targetTeam, draft, uid),
      silent ? null : `Saved ${targetTeam} wishlist (${tickedCount} players)`,
    );
    setSaving(false);
    if (res !== undefined) setDirty(false);
  };

  useEffect(() => {
    if (!open || !dirty || !targetTeam || loading) return;
    const t = setTimeout(() => { save(true); }, 1500);
    return () => clearTimeout(t);
  }, [open, dirty, draft, targetTeam, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClose = () => {
    if (dirty && targetTeam && !loading) save(true);
    onClose();
  };

  if (!open) return null;

  const editingOther = isAdmin && !mine.includes(targetTeam);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end animate-fade" onClick={handleClose}>
      <aside
        className="w-full max-w-2xl h-full bg-ink border-l border-line flex flex-col shadow-2xl animate-slide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-line flex items-center justify-between gap-2 bg-panel">
          <div>
            <h2 className="font-display text-xl uppercase tracking-wide gold-text">⭐ My Wishlist</h2>
            <p className="text-[11px] text-slate-400">
              Optional — auto-skip only activates if half the teams tick {WISHLIST_MIN_PICKS}+ players.
            </p>
          </div>
          <button onClick={handleClose} className="text-slate-400 hover:text-white text-2xl leading-none px-2">×</button>
        </div>

        <div className="flex-1 overflow-y-auto scroll-thin p-4 space-y-3">
          {!targetTeam ? (
            <Panel><p className="text-sm text-slate-400 text-center py-6">Pick a franchise first to create a wishlist.</p></Panel>
          ) : (
            <>
              <div className="panel p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <TeamLogo id={targetTeam} size={34} />
                  <div>
                    <p className="text-sm font-bold">
                      {editingOther ? `Editing ${TEAMS[targetTeam]?.name}` : `You have ticked ${tickedCount} players`}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {editingOther ? `${tickedCount} ticked · Admin edit` : 'Private to your team · Auto-saves'}
                      {dirty && <span className="ml-2 text-amber-300 font-semibold">• Saving…</span>}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin && selectableTeams.length > 0 && (
                    <select
                      className={`${inputCls} !py-1.5 !w-auto text-xs`}
                      value={targetTeam}
                      onChange={(e) => {
                        setDirty(false);
                        setAdminPick(e.target.value);
                      }}
                    >
                      {selectableTeams.map((t) => (
                        <option key={t} value={t}>
                          {t} ({room.interestSaved?.[t]?.count ?? 0} saved)
                        </option>
                      ))}
                    </select>
                  )}
                  <Btn disabled={saving || loading} onClick={() => save(false)} className="!py-1.5 text-xs">
                    {saving ? 'Saving…' : dirty ? `Save (${tickedCount})` : 'Saved ✓'}
                  </Btn>
                </div>
              </div>

              {error && <p className="text-xs text-red-400 px-1">Could not load wishlist: {error}</p>}

              <div className="panel p-3 space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['set', 'By Set'],
                    ['state', 'By State (Domestic)'],
                    ['nation', 'By Nation'],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setMode(k)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${mode === k ? 'bg-gold text-ink' : 'bg-ink/50 text-slate-300 hover:bg-white/10'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="grid sm:grid-cols-[1fr_130px_130px] gap-2">
                  <input className={`${inputCls} !py-2 text-sm`} placeholder="Search name, state, country…" value={q} onChange={(e) => setQ(e.target.value)} />
                  <select className={`${inputCls} !py-2 text-xs`} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                    <option value="">All roles</option>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <select className={`${inputCls} !py-2 text-xs`} value={baseFilter} onChange={(e) => setBaseFilter(e.target.value)}>
                    {BASE_FILTERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </div>
              </div>

              {loading ? (
                <div className="panel p-8 text-center text-sm text-slate-400">Loading wishlist…</div>
              ) : groups.length === 0 ? (
                <div className="panel p-8 text-center text-sm text-slate-500">No players match your filters.</div>
              ) : (
                <div className="space-y-3">
                  {groups.map((g) => {
                    const editableInGroup = g.items.filter((p) => editableSet.has(p.id));
                    const checkedInGroup = editableInGroup.filter((p) => draft[p.id]).length;
                    return (
                      <Panel
                        key={g.key}
                        title={`${g.key} (${g.items.length})`}
                        right={
                          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                            <GroupCheckbox
                              checkedCount={checkedInGroup}
                              totalCount={editableInGroup.length}
                              onChange={(chk) => toggleGroup(g.items, chk)}
                            />
                            <span>Select all ({checkedInGroup}/{editableInGroup.length})</span>
                          </label>
                        }
                      >
                        <ul className="grid sm:grid-cols-2 gap-1.5">
                          {g.items.map((p) => {
                            const isChecked = Boolean(draft[p.id]);
                            const canToggle = editableSet.has(p.id);
                            const totalInterested = room.interestCounts?.[p.id] || 0;
                            const isCurrent = room.auction?.playerId === p.id;
                            return (
                              <li key={p.id}>
                                <label className={`flex items-center gap-2 rounded-xl px-2.5 py-2 border transition ${
                                  !canToggle
                                    ? 'opacity-50 border-line/40 bg-ink/20 cursor-not-allowed'
                                    : isChecked
                                      ? 'border-gold/60 bg-gold/10 cursor-pointer'
                                      : 'border-line/60 bg-ink/40 hover:border-line cursor-pointer'
                                }`}>
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={!canToggle}
                                    onChange={() => toggleOne(p.id)}
                                    className="w-4 h-4 accent-[#f5c542] shrink-0"
                                  />
                                  <span className="text-lg shrink-0">{flagFor(p.country)}</span>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold truncate">{p.name}</p>
                                    <p className="text-[11px] text-slate-400 truncate">
                                      {ROLE_ICON[p.role]} {p.role} · {p.state || p.category}
                                      {isCurrent && ' · On block'}
                                    </p>
                                  </div>
                                  {(isAdmin || live) && (
                                    <span className="text-[10px] rounded bg-white/10 px-1.5 py-0.5 text-slate-300 shrink-0" title="Combined interested teams">
                                      ♥ {totalInterested}
                                    </span>
                                  )}
                                  <span className="text-xs font-semibold text-gold shrink-0">{fmt(p.basePrice)}</span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      </Panel>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
