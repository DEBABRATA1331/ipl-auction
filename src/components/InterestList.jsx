import { useEffect, useMemo, useRef, useState } from 'react';
import { ROLES, TEAMS, flagFor, ROLE_ICON } from '../lib/constants';
import { activeTeams, groupPlayers, teamsOwnedBy } from '../lib/rules';
import { saveTeamInterest, setInterestLock, lockInterestAndStartAuction } from '../lib/actions';
import { useTeamInterest } from '../hooks/useRoom';
import { fmt } from '../lib/money';
import { Btn, Modal, Panel, TeamLogo, inputCls, run } from './ui';
import RoomHeader from './RoomHeader';

const BASE_FILTERS = [
  ['', 'All base prices'],
  ['200', '₹2 Cr'],
  ['100', '₹1 Cr'],
  ['75', '₹75 L'],
  ['30', '₹30 L'],
];

function GroupCheckbox({ checkedCount, totalCount, disabled, onChange }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current) return;
    ref.current.indeterminate = checkedCount > 0 && checkedCount < totalCount;
  }, [checkedCount, totalCount]);
  return (
    <input
      ref={ref}
      type="checkbox"
      disabled={disabled || totalCount === 0}
      checked={totalCount > 0 && checkedCount === totalCount}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 accent-[#f5c542] cursor-pointer"
    />
  );
}

export function InterestEditor({ room, players, uid, isAdmin, code, live = false, forceTeam = null, flushRef = null }) {
  const teams = activeTeams(room);
  const mine = teamsOwnedBy(room, uid).filter((t) => room.teams[t].active);
  const [adminPick, setAdminPick] = useState(forceTeam || mine[0] || teams[0] || '');
  useEffect(() => {
    if (forceTeam) setAdminPick(forceTeam);
    else if (!teams.includes(adminPick)) setAdminPick(mine[0] || teams[0] || '');
  }, [forceTeam, teams.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const targetTeam = isAdmin ? (forceTeam || adminPick) : (mine[0] || null);
  const { pids: savedPids, loading, error } = useTeamInterest(code, targetTeam);

  const [draft, setDraft] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState('set');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [baseFilter, setBaseFilter] = useState('');

  // Reset draft whenever loaded server data changes and user doesn't have unsaved edits (or switched team).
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

  const lockedByAdmin = !live && room.interestLocked && !isAdmin;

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
    if (lockedByAdmin || !editableSet.has(pid)) return;
    setDirty(true);
    setDraft((prev) => {
      const next = { ...prev };
      if (next[pid]) delete next[pid];
      else next[pid] = true;
      return next;
    });
  };

  const toggleGroup = (items, checked) => {
    if (lockedByAdmin) return;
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
      silent ? null : `Saved ${targetTeam} interest list (${tickedCount} players)`,
    );
    setSaving(false);
    if (res !== undefined) setDirty(false);
  };

  // Auto-save ticks after 500ms so selections are never lost when admin starts the auction.
  useEffect(() => {
    if (!dirty || !targetTeam || lockedByAdmin || loading) return;
    const t = setTimeout(() => { save(true); }, 500);
    return () => clearTimeout(t);
  }, [dirty, draft, targetTeam, lockedByAdmin, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = async () => {
      if (dirty && targetTeam && !lockedByAdmin) await save(true);
    };
  });

  if (!targetTeam) {
    return <Panel><p className="text-sm text-slate-400 text-center py-6">You are spectating without an active franchise.</p></Panel>;
  }

  const editingOther = isAdmin && !mine.includes(targetTeam);

  return (
    <div className="space-y-3">
      {/* Top team + counter + save bar */}
      <div className="panel p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <TeamLogo id={targetTeam} size={36} />
          <div>
            <p className="text-sm font-bold">
              {editingOther ? `Editing ${TEAMS[targetTeam]?.name}` : `You have ticked ${tickedCount} players`}
            </p>
            <p className="text-[11px] text-slate-400">
              {editingOther ? `${tickedCount} ticked · Admin edit mode` : 'Private to your team'}
              {dirty && <span className="ml-2 text-amber-300 font-semibold">• Unsaved changes</span>}
              {lockedByAdmin && <span className="ml-2 text-red-400 font-semibold">• Locked by admin</span>}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && teams.length > 0 && (
            <select
              className={`${inputCls} !py-1.5 !w-auto text-xs`}
              value={targetTeam}
              onChange={(e) => {
                if (dirty && !confirm('Discard unsaved edits for the current team?')) return;
                setDirty(false);
                setAdminPick(e.target.value);
              }}
            >
              {teams.map((t) => (
                <option key={t} value={t}>
                  {t} — {room.members?.[room.teams[t].owner]?.name || 'Unassigned'} ({room.interestSaved?.[t]?.count ?? 0} saved)
                </option>
              ))}
            </select>
          )}
          <Btn disabled={saving || lockedByAdmin || loading} onClick={() => save(false)} className="!py-2 text-sm">
            {saving ? 'Saving…' : dirty ? `Save list (${tickedCount})` : 'Saved ✓'}
          </Btn>
        </div>
      </div>

      {error && <p className="text-xs text-red-400 px-1">Could not load interest list: {error}</p>}

      {/* Tabs + Filters */}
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
        <div className="grid sm:grid-cols-[1fr_150px_150px] gap-2">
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

      {/* Grouped lists */}
      {loading ? (
        <div className="panel p-8 text-center text-sm text-slate-400">Loading interest list…</div>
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
                      disabled={lockedByAdmin}
                      onChange={(chk) => toggleGroup(g.items, chk)}
                    />
                    <span>Select all ({checkedInGroup}/{editableInGroup.length})</span>
                  </label>
                }
              >
                <ul className="grid sm:grid-cols-2 gap-1.5">
                  {g.items.map((p) => {
                    const isChecked = Boolean(draft[p.id]);
                    const canToggle = !lockedByAdmin && editableSet.has(p.id);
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
                              {isCurrent && ' · On block now'}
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
    </div>
  );
}

export function InterestPhase({ room, players, uid, isAdmin, code, onLeave }) {
  const teams = activeTeams(room);
  const [busy, setBusy] = useState(false);
  const flushRef = useRef(null);

  const startAuction = async () => {
    setBusy(true);
    if (flushRef.current) await flushRef.current();
    await run(() => lockInterestAndStartAuction(code, players));
    setBusy(false);
  };

  return (
    <div className="max-w-6xl mx-auto p-4 pb-28">
      <RoomHeader room={room} onLeave={onLeave} />

      <div className="panel p-3 mb-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-display uppercase tracking-widest text-gold">Interest List Phase</span>
          <span className="text-xs text-slate-400">
            {room.interestLocked ? '🔒 Locked by admin' : 'Tick players your franchise wants — changes auto-save'}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {teams.map((t) => {
            const saved = room.interestSaved?.[t];
            return (
              <div key={t} className="flex items-center gap-1.5 bg-ink/50 rounded-lg px-2 py-1 text-xs">
                <TeamLogo id={t} size={20} />
                <span className="font-bold">{t}:</span>
                <span className={saved ? 'text-emerald-400' : 'text-slate-500'}>
                  {saved ? `${saved.count} ticked` : 'Not saved'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <InterestEditor room={room} players={players} uid={uid} isAdmin={isAdmin} code={code} live={false} flushRef={flushRef} />

      {isAdmin && (
        <div className="fixed bottom-0 inset-x-0 p-3 bg-gradient-to-t from-ink via-ink/95 to-transparent">
          <div className="max-w-6xl mx-auto flex flex-wrap gap-2">
            <Btn variant="ghost" className="py-3.5" onClick={() => run(() => setInterestLock(code, !room.interestLocked))}>
              {room.interestLocked ? '🔓 Unlock lists' : '🔒 Lock lists'}
            </Btn>
            <Btn className="flex-1 py-3.5 text-lg font-display uppercase tracking-widest" disabled={busy} onClick={startAuction}>
              {busy ? 'Starting auction…' : 'Start Auction →'}
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}

export function InterestModal({ open, onClose, room, players, uid, isAdmin, code, forceTeam = null }) {
  return (
    <Modal open={open} onClose={onClose} title="Interest List (Upcoming Players)" wide>
      <InterestEditor room={room} players={players} uid={uid} isAdmin={isAdmin} code={code} live={true} forceTeam={forceTeam} />
    </Modal>
  );
}
