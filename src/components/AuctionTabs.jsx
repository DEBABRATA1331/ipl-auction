import { useMemo, useState } from 'react';
import { TEAMS, SQUAD_MIN, SQUAD_MAX, OVERSEAS_MAX } from '../lib/constants';
import { activeTeams, teamStats, setKeyFor, isEligibleInQueue, shouldAutoSkipZeroInterest } from '../lib/rules';
import { fmt } from '../lib/money';
import { TeamLogo, TeamChip, inputCls } from './ui';
import { PlayerLine, SquadGroups, TYPE_TAG } from './PlayerBits';

const TABS = [
  ['bids', 'Live Bids'],
  ['teams', 'Teams'],
  ['mine', 'My Squad'],
  ['upcoming', 'Upcoming'],
  ['sold', 'Sold'],
  ['unsold', 'Unsold'],
];

export default function AuctionTabs({ room, players, myTeam, myWishlist = {} }) {
  const [tab, setTab] = useState('bids');
  const [expandedTeam, setExpandedTeam] = useState(null);
  const [q, setQ] = useState('');
  const [teamFilter, setTeamFilter] = useState('');

  const a = room.auction || {};
  const history = (a.history || []).slice(-10).reverse();
  const teams = activeTeams(room);
  const currentPlayer = players[a.playerId];
  const currentSet = currentPlayer ? setKeyFor(currentPlayer, room.settings) : null;

  const upcoming = useMemo(() => {
    const start = Math.max(0, (room.pos ?? -1) + 1);
    const list = (room.queue || [])
      .slice(start)
      .filter((pid) => isEligibleInQueue(room, pid) && players[pid])
      .map((pid) => ({ ...players[pid], setName: setKeyFor(players[pid], room.settings) }));
    if (!q.trim()) return list;
    const ql = q.toLowerCase();
    return list.filter((p) => p.name.toLowerCase().includes(ql) || p.setName.toLowerCase().includes(ql) || p.role.toLowerCase().includes(ql));
  }, [room.queue, room.pos, room.sales, room.removed, room.settings, players, q]);

  const soldList = useMemo(() => {
    const ql = q.toLowerCase();
    return Object.entries(room.sales || {})
      .map(([pid, s]) => ({ ...(players[pid] || { id: pid, name: pid, country: '', role: 'Batter', category: '', tier: 'Others' }), ...s }))
      .filter((p) => (!teamFilter || p.team === teamFilter) && (!ql || p.name.toLowerCase().includes(ql)))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  }, [room.sales, players, q, teamFilter]);

  const unsoldList = useMemo(() => {
    const ql = q.toLowerCase();
    return Object.keys(room.unsold || {})
      .map((pid) => players[pid])
      .filter(Boolean)
      .filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.role.toLowerCase().includes(ql))
      .sort((a, b) => b.basePrice - a.basePrice || a.name.localeCompare(b.name));
  }, [room.unsold, players, q]);

  const myStats = myTeam ? teamStats(room, players, myTeam) : null;

  const switchTab = (next) => {
    setTab(next);
    setQ('');
  };

  return (
    <aside className="panel flex flex-col overflow-hidden max-h-[78vh] lg:max-h-[calc(100vh-140px)]">
      <div className="flex gap-1 overflow-x-auto scroll-thin p-2 border-b border-line bg-ink/40">
        {TABS.map(([id, label]) => {
          const badge = id === 'sold' ? Object.keys(room.sales || {}).length
            : id === 'unsold' ? Object.keys(room.unsold || {}).length
            : id === 'upcoming' ? upcoming.length
            : null;
          return (
            <button key={id} onClick={() => switchTab(id)}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition flex items-center gap-1.5 ${tab === id ? 'bg-gold text-ink' : 'text-slate-300 hover:bg-white/5'}`}>
              <span>{label}</span>
              {badge != null && <span className={`text-[10px] rounded px-1 ${tab === id ? 'bg-ink/20' : 'bg-white/10 text-slate-400'}`}>{badge}</span>}
            </button>
          );
        })}
      </div>

      <div className="p-3 overflow-y-auto scroll-thin flex-1">
        {tab === 'bids' && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-widest text-slate-400 mb-2">Last 10 bids (current lot)</p>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No bids placed for this player yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {history.map((h, i) => {
                  const ownerUid = room.teams?.[h.team]?.owner;
                  const ownerName = ownerUid ? room.members?.[ownerUid]?.name : null;
                  return (
                    <li key={`${h.at}-${i}`} className={`flex items-center gap-2.5 rounded-xl px-3 py-2 ${i === 0 ? 'bg-gold/15 border border-gold/40' : 'bg-ink/40'}`}>
                      <TeamLogo id={h.team} size={30} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">
                          {TEAMS[h.team]?.name || h.team}
                          {h.note && <span className="ml-1.5 text-[10px] bg-pink-600 text-white rounded px-1.5 py-0.5 uppercase">{h.note}</span>}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">{ownerName || 'Unassigned'}</p>
                      </div>
                      <span className={`font-display text-lg ${i === 0 ? 'text-gold' : 'text-white'}`}>{fmt(h.amount)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {tab === 'teams' && (
          <div className="space-y-2">
            {teams.map((id) => {
              const st = teamStats(room, players, id);
              const ownerUid = room.teams[id].owner;
              const ownerName = ownerUid ? room.members?.[ownerUid]?.name : 'Unassigned';
              const isOpen = expandedTeam === id;
              const needMin = Math.max(0, SQUAD_MIN - st.count);
              return (
                <div key={id} className={`rounded-xl border transition ${id === myTeam ? 'border-gold/50 bg-gold/5' : 'border-line/70 bg-ink/40'}`}>
                  <button onClick={() => setExpandedTeam(isOpen ? null : id)} className="w-full p-2.5 text-left flex items-center gap-2.5">
                    <TeamLogo id={id} size={34} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold truncate">
                          {id} {id === myTeam && <span className="text-gold text-[10px]">★ YOU</span>}
                        </p>
                        <span className="font-display text-base text-gold">{fmt(st.purseLeft)}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{ownerName}</p>
                      <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] mt-1 text-slate-300">
                        <span className={needMin > 0 ? 'text-amber-300' : 'text-emerald-400'}>Squad {st.count}/{SQUAD_MAX}</span>
                        <span>OS {st.overseas}/{OVERSEAS_MAX}</span>
                        <span>Slots {st.slotsLeft}</span>
                        {room.settings.mode === 'mega' && <span className="text-pink-300">RTM {st.rtmLeft}</span>}
                      </div>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="px-3 pb-3 pt-1 border-t border-line/50">
                      <SquadGroups squad={st.squad} empty="No players bought yet." />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'mine' && (
          myStats ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 bg-ink/50 rounded-xl p-3">
                <TeamLogo id={myTeam} size={38} />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate">{TEAMS[myTeam].name}</p>
                  <p className="text-xs text-slate-400">
                    Purse left <b className="text-gold">{fmt(myStats.purseLeft)}</b> · Spent {fmt(myStats.spent)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="bg-ink/40 rounded-lg p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Players</p>
                  <p className="font-display text-base">{myStats.count}/{SQUAD_MAX}</p>
                </div>
                <div className="bg-ink/40 rounded-lg p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Overseas</p>
                  <p className="font-display text-base">{myStats.overseas}/{OVERSEAS_MAX}</p>
                </div>
                <div className="bg-ink/40 rounded-lg p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Min 18</p>
                  <p className={`font-display text-base ${myStats.count < SQUAD_MIN ? 'text-amber-300' : 'text-emerald-400'}`}>
                    {myStats.count < SQUAD_MIN ? `Need ${SQUAD_MIN - myStats.count}` : 'Met ✓'}
                  </p>
                </div>
              </div>
              <SquadGroups squad={myStats.squad} empty="No players in your squad yet." />
            </div>
          ) : (
            <p className="text-sm text-slate-400 py-8 text-center">You are spectating with no franchise assigned.</p>
          )
        )}

        {tab === 'upcoming' && (
          <div className="space-y-2">
            <input className={`${inputCls} !py-2 text-sm`} placeholder="Search upcoming players or sets…" value={q} onChange={(e) => setQ(e.target.value)} />
            {upcoming.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No upcoming players in this round.</p>
            ) : (
              <ul className="space-y-1.5">
                {upcoming.slice(0, 120).map((p) => {
                  const inCurrent = currentSet && p.setName === currentSet;
                  const intCount = room.interestCounts?.[p.id] || 0;
                  const autoSkip = shouldAutoSkipZeroInterest(room, p.id);
                  const inWish = Boolean(myWishlist[p.id]);
                  return (
                    <li key={p.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 ${inWish ? 'bg-gold/15 border border-gold/60' : inCurrent ? 'bg-gold/10 border border-gold/30' : 'bg-ink/40'} ${autoSkip ? 'opacity-60' : ''}`}>
                      {inWish && <span className="text-gold shrink-0" title="On your wishlist">⭐</span>}
                      <PlayerLine p={p} sub={p.setName} />
                      {(intCount > 0 || autoSkip) && (
                        <span className={`text-[10px] rounded px-1.5 py-0.5 shrink-0 ${autoSkip ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-slate-300'}`}>
                          {autoSkip ? 'Auto-skip' : `♥ ${intCount}`}
                        </span>
                      )}
                      <span className="text-xs font-semibold text-gold shrink-0">{fmt(p.basePrice)}</span>
                    </li>
                  );
                })}
                {upcoming.length > 120 && (
                  <p className="text-[11px] text-slate-500 text-center pt-1">Showing first 120 of {upcoming.length} — search to filter.</p>
                )}
              </ul>
            )}
          </div>
        )}

        {tab === 'sold' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input className={`${inputCls} !py-2 text-sm flex-1`} placeholder="Search sold…" value={q} onChange={(e) => setQ(e.target.value)} />
              <select className={`${inputCls} !py-2 !w-auto text-xs`} value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
                <option value="">All teams</option>
                {teams.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            {soldList.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No players sold yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {soldList.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 bg-ink/40 rounded-xl px-2.5 py-2">
                    <PlayerLine p={p} />
                    <TeamChip id={p.team} />
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${TYPE_TAG[p.type]?.cls}`}>{TYPE_TAG[p.type]?.label}</span>
                    <span className="text-xs font-semibold text-gold shrink-0">{fmt(p.price)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'unsold' && (
          <div className="space-y-2">
            <input className={`${inputCls} !py-2 text-sm`} placeholder="Search unsold…" value={q} onChange={(e) => setQ(e.target.value)} />
            {unsoldList.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No unsold players.</p>
            ) : (
              <ul className="space-y-1.5">
                {unsoldList.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 bg-ink/40 rounded-xl px-2.5 py-2">
                    <PlayerLine p={p} />
                    <span className="text-xs text-slate-400 shrink-0">{fmt(p.basePrice)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
