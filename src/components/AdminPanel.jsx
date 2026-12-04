import { useEffect, useMemo, useState } from 'react';
import {
  pauseAuction, resumeAuction, skipPlayer, undoLastBid, undoLastSale,
  advanceCurrentNow, nextPlayerNow, undoLastAdminAction,
  setTimerLength, updateSettings, manualAssign, startAccelerated, setTeamOwner, kickMember, endAuction,
} from '../lib/actions';
import { activeTeams, purchaseBlock, teamStats } from '../lib/rules';
import { fmt, parseMoney } from '../lib/money';
import { TEAMS } from '../lib/constants';
import { Btn, Field, Modal, TeamLogo, inputCls, run } from './ui';

export default function AdminPanel({ open, onClose, room, players, code, uid, onOpenQueue, onOpenInterest }) {
  const a = room.auction || {};
  const s = room.settings;
  const teams = activeTeams(room);
  const members = Object.entries(room.members || {}).sort((a1, a2) => a1[1].joinedAt - a2[1].joinedAt);

  const [timerDraft, setTimerDraft] = useState(s.timer);
  useEffect(() => { setTimerDraft(s.timer); }, [s.timer]);

  // Manual assign state
  const [assignQuery, setAssignQuery] = useState('');
  const [assignPid, setAssignPid] = useState('');
  const [assignTeam, setAssignTeam] = useState(teams[0] || '');
  const [assignPrice, setAssignPrice] = useState('1 Cr');

  useEffect(() => {
    if (!open) return;
    if (a.playerId && !room.sales?.[a.playerId]) setAssignPid(a.playerId);
    if (!teams.includes(assignTeam)) setAssignTeam(teams[0] || '');
  }, [open, a.playerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const availablePlayers = useMemo(() => {
    const ql = assignQuery.toLowerCase();
    return Object.values(players)
      .filter((p) => !room.sales?.[p.id])
      .filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.role.toLowerCase().includes(ql))
      .sort((a1, a2) => a1.name.localeCompare(a2.name));
  }, [players, room.sales, assignQuery]);

  const effectivePid = assignPid && !room.sales?.[assignPid] ? assignPid : availablePlayers[0]?.id || '';
  const selectedPlayer = players[effectivePid];
  const parsedPrice = parseMoney(assignPrice);
  const assignWarn = selectedPlayer && assignTeam && parsedPrice != null && parsedPrice >= 0
    ? purchaseBlock(teamStats(room, players, assignTeam), selectedPlayer, parsedPrice)
    : null;

  // Accelerated round state
  const unsoldPlayers = useMemo(() =>
    Object.keys(room.unsold || {}).map((id) => players[id]).filter(Boolean).sort((x, y) => y.basePrice - x.basePrice || x.name.localeCompare(y.name)),
  [room.unsold, players]);
  const [accelIds, setAccelIds] = useState([]);
  const [accelQ, setAccelQ] = useState('');
  useEffect(() => {
    const valid = new Set(unsoldPlayers.map((p) => p.id));
    setAccelIds((prev) => prev.filter((id) => valid.has(id)));
  }, [unsoldPlayers]);

  const filteredUnsold = useMemo(() => {
    const ql = accelQ.toLowerCase();
    return unsoldPlayers.filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.role.toLowerCase().includes(ql));
  }, [unsoldPlayers, accelQ]);

  const toggleAccel = (id) => setAccelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const canStartAccel = ['complete', 'bidding', 'paused'].includes(a.state);
  const lastSaleId = room.saleLog?.[room.saleLog.length - 1];
  const lastSalePlayer = lastSaleId ? players[lastSaleId] : null;
  const lastUndo = room.adminUndo?.[room.adminUndo.length - 1];
  const isBidding = a.state === 'bidding' || a.pausedFrom === 'bidding';
  const canPause = ['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match', 'sold', 'unsold'].includes(a.state);

  const toggleSetting = (key, value, label) =>
    run(() => updateSettings(code, { [key]: value }, `${label}: ${value ? 'ON' : 'OFF'}`));

  return (
    <Modal open={open} onClose={onClose} title="Admin Controls" wide>
      <div className="space-y-6">
        {/* 1. Live controls */}
        <section className="space-y-3">
          <h3 className="font-display uppercase tracking-wider text-gold text-sm">Live Auction Controls</h3>
          <div className="flex flex-wrap gap-2">
            {a.state === 'paused' ? (
              <Btn variant="green" disabled={!!a.customBid} onClick={() => run(() => resumeAuction(code), 'Auction resumed')}>▶ Resume</Btn>
            ) : (
              <Btn variant="ghost" disabled={!canPause} onClick={() => run(() => pauseAuction(code), 'Auction paused')}>⏸ Pause</Btn>
            )}
            <Btn variant="gold" disabled={!isBidding && a.state !== 'sold' && a.state !== 'unsold'}
              onClick={() => run(() => advanceCurrentNow(code, players))}>
              ⚡ Advance now
            </Btn>
            <Btn variant="danger" disabled={!['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match', 'sold', 'unsold'].includes(a.state === 'paused' ? a.pausedFrom : a.state) || a.bid != null}
              onClick={() => run(() => nextPlayerNow(code, players))}>
              ⏭ Next player
            </Btn>
            <Btn variant="danger" disabled={!['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match'].includes(a.state === 'paused' ? a.pausedFrom : a.state)}
              onClick={() => run(() => skipPlayer(code))}>
              Skip → Unsold
            </Btn>
            <Btn variant="ghost" disabled={!isBidding || !a.history?.length}
              onClick={() => run(() => undoLastBid(code))}>
              ↶ Undo last bid
            </Btn>
            <Btn variant="ghost" disabled={!lastSaleId}
              onClick={() => confirm(`Undo sale of ${lastSalePlayer?.name || lastSaleId} and refund purse?`) && run(() => undoLastSale(code))}>
              ↶ Undo last sale {lastSalePlayer ? `(${lastSalePlayer.name})` : ''}
            </Btn>
            {lastUndo && (
              <Btn variant="ghost" onClick={() => run(() => undoLastAdminAction(code))}>
                ↶ Undo admin ({lastUndo.label})
              </Btn>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {onOpenQueue && (
              <Btn variant="ghost" className="!py-2 text-sm" onClick={onOpenQueue}>📑 Open Auction Queue</Btn>
            )}
            {onOpenInterest && (
              <Btn variant="ghost" className="!py-2 text-sm" onClick={onOpenInterest}>⭐ Edit Team Wishlists</Btn>
            )}
          </div>

          <div className="bg-ink/40 rounded-xl p-3 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px]">
              <p className="text-xs uppercase tracking-wider text-slate-400">
                Bid timer length: <b className="text-gold">{timerDraft}s</b>
                {s.acceleratedMode && <span className="ml-2 text-amber-300">(Overridden by 10s Accelerated mode)</span>}
              </p>
              <input type="range" min={10} max={60} step={1} className="w-full mt-1" value={timerDraft}
                onChange={(e) => setTimerDraft(parseInt(e.target.value, 10))} />
            </div>
            <Btn variant="ghost" className="!py-2 text-sm" disabled={timerDraft === s.timer}
              onClick={() => run(() => setTimerLength(code, timerDraft), `Timer set to ${timerDraft}s (applies next bid)`)}>
              Apply timer
            </Btn>
          </div>
        </section>

        {/* 2. Speed & Custom Bid Settings */}
        <section className="space-y-2 border-t border-line pt-4">
          <h3 className="font-display uppercase tracking-wider text-gold text-sm">Speed & Custom Bid Options</h3>
          <div className="flex flex-wrap gap-2">
            <ToggleBtn label="Custom bids" on={s.customBidsEnabled !== false}
              onClick={() => toggleSetting('customBidsEnabled', s.customBidsEnabled === false, 'Custom bids')} />
            {s.customBidsEnabled !== false && (
              <ToggleBtn label="Require admin approval for custom bids" on={!s.customBidsAutoApprove}
                onClick={() => run(() => updateSettings(code, { customBidsAutoApprove: !s.customBidsAutoApprove }, `Custom bid approval: ${s.customBidsAutoApprove ? 'ON' : 'OFF'}`))} />
            )}
            <ToggleBtn label="Skip 0-interest players" on={s.skipZeroInterest !== false}
              onClick={() => toggleSetting('skipZeroInterest', s.skipZeroInterest === false, 'Skip 0-interest players')} />
            <ToggleBtn label="Auto-sell single interest at base" on={Boolean(s.autoSellSingleInterest)}
              onClick={() => toggleSetting('autoSellSingleInterest', !s.autoSellSingleInterest, 'Auto-sell single interest')} />
            <ToggleBtn label="Accelerated mode (10s timer)" on={Boolean(s.acceleratedMode)}
              onClick={() => toggleSetting('acceleratedMode', !s.acceleratedMode, 'Accelerated 10s mode')} />
          </div>
        </section>

        {/* 3. Manual assign */}
        <section className="space-y-3 border-t border-line pt-4">
          <h3 className="font-display uppercase tracking-wider text-gold text-sm">Manual Assign Player</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Filter players">
              <input className={inputCls} placeholder="Search unsold / available…" value={assignQuery} onChange={(e) => setAssignQuery(e.target.value)} />
            </Field>
            <Field label="Select player">
              <select className={inputCls} value={effectivePid} onChange={(e) => setAssignPid(e.target.value)}>
                {availablePlayers.slice(0, 150).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.role} · {fmt(p.basePrice)})</option>
                ))}
              </select>
            </Field>
            <Field label="Assign to team">
              <select className={inputCls} value={assignTeam} onChange={(e) => setAssignTeam(e.target.value)}>
                {teams.map((t) => <option key={t} value={t}>{t} — {TEAMS[t].name}</option>)}
              </select>
            </Field>
            <Field label="Price (e.g. 2 Cr, 75 L, 150)" hint={parsedPrice != null ? `Parsed: ${fmt(parsedPrice)}` : 'Invalid price'}>
              <input className={inputCls} value={assignPrice} onChange={(e) => setAssignPrice(e.target.value)} placeholder="1 Cr" />
            </Field>
          </div>
          {assignWarn && <p className="text-xs text-amber-300">⚠ Warning: {assignWarn}</p>}
          <Btn variant="blue" disabled={!selectedPlayer || !assignTeam || parsedPrice == null || parsedPrice < 0}
            onClick={() => run(() => manualAssign(code, selectedPlayer.id, assignTeam, parsedPrice))}>
            Assign {selectedPlayer?.name || 'player'} → {assignTeam} ({parsedPrice != null ? fmt(parsedPrice) : '—'})
          </Btn>
        </section>

        {/* 4. Accelerated round */}
        <section className="space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display uppercase tracking-wider text-gold text-sm">Accelerated Round ({unsoldPlayers.length} unsold)</h3>
            <div className="flex gap-2">
              <button className="text-xs text-gold underline" onClick={() => setAccelIds(unsoldPlayers.map((p) => p.id))}>Select all</button>
              <button className="text-xs text-slate-400 underline" onClick={() => setAccelIds([])}>Clear</button>
            </div>
          </div>
          {unsoldPlayers.length === 0 ? (
            <p className="text-xs text-slate-500">No players in the unsold pool right now.</p>
          ) : (
            <>
              <input className={`${inputCls} !py-2 text-sm`} placeholder="Search unsold pool…" value={accelQ} onChange={(e) => setAccelQ(e.target.value)} />
              <div className="max-h-44 overflow-y-auto scroll-thin grid sm:grid-cols-2 gap-1.5 pr-1">
                {filteredUnsold.map((p) => {
                  const checked = accelIds.includes(p.id);
                  return (
                    <label key={p.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs cursor-pointer border ${checked ? 'border-gold bg-gold/10' : 'border-line/60 bg-ink/40'}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleAccel(p.id)} className="accent-[#f5c542]" />
                      <span className="flex-1 truncate font-medium">{p.name}</span>
                      <span className="text-slate-400">{p.role}</span>
                      <span className="text-gold">{fmt(p.basePrice)}</span>
                    </label>
                  );
                })}
              </div>
              <Btn disabled={!canStartAccel || !accelIds.length}
                onClick={async () => { const ok = await run(() => startAccelerated(code, accelIds, players)); if (ok !== undefined) onClose(); }}>
                Queue Accelerated Round ({accelIds.length} players)
              </Btn>
              {!canStartAccel && <p className="text-[11px] text-slate-400">Available once the current lot / set finishes.</p>}
            </>
          )}
        </section>

        {/* 5. Franchise assignment & members */}
        <section className="space-y-3 border-t border-line pt-4">
          <h3 className="font-display uppercase tracking-wider text-gold text-sm">Franchises & Players</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            {teams.map((t) => (
              <div key={t} className="flex items-center gap-2 bg-ink/40 rounded-xl px-2.5 py-2">
                <TeamLogo id={t} size={28} />
                <span className="text-sm font-bold w-12">{t}</span>
                <select className={`${inputCls} !py-1.5 text-xs flex-1`} value={room.teams[t].owner || ''}
                  onChange={(e) => run(() => setTeamOwner(code, t, e.target.value || null), `Updated ${t} owner`)}>
                  <option value="">Unassigned</option>
                  {members.map(([mUid, m]) => (
                    <option key={mUid} value={mUid}>{m.name}{mUid === uid ? ' (admin)' : ''}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          {members.filter(([mUid]) => mUid !== uid).length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {members.filter(([mUid]) => mUid !== uid).map(([mUid, m]) => (
                <div key={mUid} className="flex items-center gap-2 bg-ink/40 rounded-lg px-2.5 py-1 text-xs">
                  <span>{m.name}</span>
                  <button className="text-red-400 hover:underline"
                    onClick={() => confirm(`Kick ${m.name} from the room?`) && run(() => kickMember(code, mUid))}>
                    Kick
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 6. End auction */}
        <section className="border-t border-line pt-4 flex justify-between items-center gap-3">
          <p className="text-xs text-slate-400">You can reopen the auction later from the summary screen.</p>
          <Btn variant="danger" onClick={async () => {
            if (!confirm('End the auction and open the final summary screen for everyone?')) return;
            await run(() => endAuction(code));
            onClose();
          }}>
            End Auction
          </Btn>
        </section>
      </div>
    </Modal>
  );
}

function ToggleBtn({ label, on, onClick }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${on ? 'border-gold text-gold bg-gold/10' : 'border-line text-slate-400'}`}>
      <span className={`w-7 h-3.5 rounded-full relative transition ${on ? 'bg-gold' : 'bg-slate-600'}`}>
        <span className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-ink transition-all ${on ? 'left-3.5' : 'left-0.5'}`} />
      </span>
      {label}
    </button>
  );
}
