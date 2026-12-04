import { useMemo, useState } from 'react';
import { TEAMS } from '../lib/constants';
import { retainPlayer, releaseRetention, startInterestPhase, startAuctionPhase } from '../lib/actions';
import { activeTeams, teamStats, teamsOwnedBy } from '../lib/rules';
import { isCapped } from '../lib/players';
import { fmt } from '../lib/money';
import { Btn, Panel, TeamLogo, TeamChip, inputCls, run } from './ui';
import RoomHeader from './RoomHeader';
import { PlayerLine } from './PlayerBits';

export default function Retention({ room, players, uid, isAdmin, code, onLeave }) {
  const teams = activeTeams(room);
  const mine = teamsOwnedBy(room, uid);
  const editable = isAdmin ? teams : mine;
  const [team, setTeam] = useState(mine[0] || teams[0]);
  const [showAll, setShowAll] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const canEdit = editable.includes(team);

  const stats = teamStats(room, players, team);
  const retained = stats.squad.filter((p) => p.type === 'retained').sort((a, b) => a.at - b.at);
  const capped = retained.filter(isCapped).length;
  const costs = room.settings.retentionCosts;
  const nextCappedCost = costs.capped[capped];

  const pool = useMemo(() => Object.values(players)
    .filter((p) => (showAll ? true : p.previousTeam === team))
    .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name)), [players, showAll, team, q]);

  const lockToInterest = async () => {
    if (!confirm('Lock all retentions and open the Interest List phase?')) return;
    setBusy(true);
    await run(() => startInterestPhase(code));
    setBusy(false);
  };

  const lockToAuction = async () => {
    if (!confirm('Lock all retentions and skip straight to the auction?')) return;
    setBusy(true);
    await run(() => startAuctionPhase(code, players));
    setBusy(false);
  };

  return (
    <div className="max-w-6xl mx-auto p-4 pb-28">
      <RoomHeader room={room} onLeave={onLeave} />
      <div className="panel p-3 mb-4 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-display uppercase tracking-widest text-gold">Retention phase</span>
        <span className="text-slate-400">Max 6 · 5 capped · 2 uncapped · Costs: {costs.capped.map((c) => fmt(c)).join(' / ')} · Uncapped {fmt(costs.uncapped)}</span>
      </div>

      <div className="flex gap-2 overflow-x-auto scroll-thin pb-2 mb-4">
        {teams.map((t) => {
          const st = teamStats(room, players, t);
          return (
            <button key={t} onClick={() => setTeam(t)}
              className={`shrink-0 flex items-center gap-2 rounded-xl px-3 py-2 border-2 transition ${team === t ? 'border-gold bg-gold/10' : 'border-line bg-panel'}`}>
              <TeamLogo id={t} size={30} />
              <div className="text-left">
                <p className="text-xs font-bold">{t}{mine.includes(t) && ' ★'}</p>
                <p className="text-[10px] text-slate-400">{st.retained} kept · {fmt(st.purseLeft)}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-[380px_1fr] gap-4">
        <Panel title={`${TEAMS[team]?.name} — retained`}>
          <div className="grid grid-cols-3 gap-2 mb-3 text-center">
            <Stat label="Purse left" value={fmt(stats.purseLeft)} />
            <Stat label="Capped" value={`${capped}/5`} />
            <Stat label="RTM cards" value={stats.rtmTotal} />
          </div>
          {retained.length === 0 && <p className="text-sm text-slate-500 py-6 text-center">No players retained yet.</p>}
          <ul className="space-y-2">
            {retained.map((p) => (
              <li key={p.id} className="flex items-center gap-2 bg-ink/40 rounded-xl px-3 py-2">
                <PlayerLine p={p} />
                <span className="font-semibold text-gold text-sm">{fmt(p.price)}</span>
                {canEdit && <button className="text-red-400 text-xs ml-1" onClick={() => run(() => releaseRetention(code, players, uid, team, p.id))}>✕</button>}
              </li>
            ))}
          </ul>
          {!canEdit && <p className="text-xs text-slate-500 mt-3">View only — this isn't your franchise.</p>}
        </Panel>

        <Panel title="Player pool" right={
          <div className="flex gap-2 items-center">
            <button className={`text-xs px-2 py-1 rounded-lg ${!showAll ? 'bg-gold text-ink' : 'text-slate-400'}`} onClick={() => setShowAll(false)}>Ex-{team}</button>
            <button className={`text-xs px-2 py-1 rounded-lg ${showAll ? 'bg-gold text-ink' : 'text-slate-400'}`} onClick={() => setShowAll(true)}>All</button>
          </div>
        }>
          <input className={`${inputCls} mb-3`} placeholder="Search players…" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="space-y-1.5 max-h-[55vh] overflow-y-auto scroll-thin pr-1">
            {pool.length === 0 && <p className="text-sm text-slate-500 py-6 text-center">No players{showAll ? '' : ` with previous team ${team}`}. Try “All”.</p>}
            {pool.map((p) => {
              const sale = room.sales?.[p.id];
              const cost = isCapped(p) ? nextCappedCost : costs.uncapped;
              return (
                <li key={p.id} className="flex items-center gap-2 bg-ink/30 rounded-xl px-3 py-2">
                  <PlayerLine p={p} />
                  {sale ? <TeamChip id={sale.team} /> : canEdit && (
                    <Btn className="!px-3 !py-1.5 text-xs whitespace-nowrap" disabled={cost == null}
                      onClick={() => run(() => retainPlayer(code, players, uid, team, p.id))}>
                      Retain {cost != null ? fmt(cost) : ''}
                    </Btn>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {isAdmin && (
        <div className="fixed bottom-0 inset-x-0 p-3 bg-gradient-to-t from-ink via-ink/95 to-transparent">
          <div className="max-w-6xl mx-auto flex flex-wrap gap-2">
            <Btn className="flex-1 py-4 text-lg font-display uppercase tracking-widest" disabled={busy} onClick={lockToInterest}>
              Lock retentions & open Interest Lists →
            </Btn>
            <Btn variant="ghost" className="py-4 text-xs sm:text-sm" disabled={busy} onClick={lockToAuction}>
              Skip to auction
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}

export function Stat({ label, value, warn }) {
  return (
    <div className="bg-ink/50 rounded-xl px-2 py-2">
      <p className="text-[9px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`font-display text-lg ${warn ? 'text-red-400' : 'text-white'}`}>{value}</p>
    </div>
  );
}
