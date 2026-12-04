import { useMemo, useState } from 'react';
import { TEAMS, SQUAD_MIN, SQUAD_MAX, OVERSEAS_MAX } from '../lib/constants';
import { activeTeams, teamStats } from '../lib/rules';
import { reopenAuction } from '../lib/actions';
import { computeHighlights, exportCsv, exportPdf } from '../lib/export';
import { fmt } from '../lib/money';
import { Btn, Panel, TeamLogo, run, toast } from './ui';
import RoomHeader from './RoomHeader';
import { PlayerLine, SquadGroups } from './PlayerBits';

export default function Summary({ room, players, isAdmin, code, onLeave }) {
  const teams = activeTeams(room);
  const hi = useMemo(() => computeHighlights(room, players), [room, players]);
  const [showUnsold, setShowUnsold] = useState(false);

  const unsoldList = useMemo(() =>
    Object.keys(room.unsold || {})
      .map((pid) => players[pid])
      .filter(Boolean)
      .sort((a, b) => b.basePrice - a.basePrice || a.name.localeCompare(b.name)),
  [room.unsold, players]);

  const downloadPdf = async () => {
    try {
      await exportPdf(room, players);
      toast('PDF downloaded!', 'ok');
    } catch (e) {
      console.error(e);
      toast(`PDF export failed: ${e.message}`);
    }
  };

  const downloadCsv = () => {
    try {
      exportCsv(room, players);
      toast('CSV downloaded!', 'ok');
    } catch (e) {
      console.error(e);
      toast(`CSV export failed: ${e.message}`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-4 pb-16 space-y-6">
      <RoomHeader
        room={room}
        onLeave={onLeave}
        right={
          <div className="flex flex-wrap gap-2">
            <Btn onClick={downloadPdf}>⬇ Download PDF</Btn>
            <Btn variant="ghost" onClick={downloadCsv}>⬇ Export CSV</Btn>
            {isAdmin && (
              <Btn variant="ghost" onClick={() => confirm('Reopen this auction?') && run(() => reopenAuction(code))}>
                ↺ Reopen Auction
              </Btn>
            )}
          </div>
        }
      />

      {/* Highlights */}
      <section>
        <h2 className="font-display text-lg uppercase tracking-widest text-gold mb-3">Auction Highlights</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <HighlightCard
            label="Most Expensive Buy"
            title={hi.mostExpensive ? hi.mostExpensive.name : '—'}
            sub={hi.mostExpensive ? `${hi.mostExpensive.team} · ${fmt(hi.mostExpensive.price)}` : 'No sales'}
            team={hi.mostExpensive?.team}
          />
          <HighlightCard
            label="Best Bargain"
            title={hi.bestBargain ? hi.bestBargain.name : '—'}
            sub={hi.bestBargain ? `${hi.bestBargain.team} · ${fmt(hi.bestBargain.price)} (base ${fmt(hi.bestBargain.basePrice)})` : 'No sales'}
            team={hi.bestBargain?.team}
          />
          <HighlightCard
            label="Most Players Bought"
            title={hi.mostBought ? TEAMS[hi.mostBought.teamId].name : '—'}
            sub={hi.mostBought ? `${hi.mostBought.boughtCount} bought (${hi.mostBought.count} total)` : '—'}
            team={hi.mostBought?.teamId}
          />
          <HighlightCard
            label="Highest Spend"
            title={hi.highestSpend ? TEAMS[hi.highestSpend.teamId].name : '—'}
            sub={hi.highestSpend ? `${fmt(hi.highestSpend.spent)} spent · ${fmt(hi.highestSpend.purseLeft)} left` : '—'}
            team={hi.highestSpend?.teamId}
          />
        </div>
      </section>

      {/* Team Squads */}
      <section>
        <h2 className="font-display text-lg uppercase tracking-widest text-gold mb-3">Final Squads ({teams.length} Franchises)</h2>
        <div className="grid md:grid-cols-2 gap-4">
          {teams.map((id) => {
            const t = TEAMS[id];
            const st = teamStats(room, players, id);
            const ownerUid = room.teams[id].owner;
            const ownerName = ownerUid ? room.members?.[ownerUid]?.name : 'Unassigned';
            const underMin = st.count < SQUAD_MIN;
            return (
              <div key={id} className="panel overflow-hidden">
                <div className="p-4 flex items-center gap-3"
                  style={{ background: `linear-gradient(135deg, ${t.primary}cc, #0e1530 85%)`, borderBottom: `2px solid ${t.secondary}` }}>
                  <TeamLogo id={id} size={46} />
                  <div className="flex-1 min-w-0">
                    <h3 className="font-display text-xl uppercase truncate">{t.name}</h3>
                    <p className="text-xs text-slate-200/80">{ownerName}</p>
                  </div>
                  {underMin && (
                    <span className="shrink-0 bg-red-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-full">
                      ⚠ Under 18 ({st.count}/{SQUAD_MIN})
                    </span>
                  )}
                </div>
                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    <MiniStat label="Spent" value={fmt(st.spent)} />
                    <MiniStat label="Purse Left" value={fmt(st.purseLeft)} gold />
                    <MiniStat label="Squad" value={`${st.count}/${SQUAD_MAX}`} warn={underMin} />
                    <MiniStat label="Overseas" value={`${st.overseas}/${OVERSEAS_MAX}`} />
                  </div>
                  <SquadGroups squad={st.squad} empty="No players acquired." />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Unsold Pool */}
      <Panel
        title={`Unsold Players (${unsoldList.length})`}
        right={
          unsoldList.length > 0 && (
            <button className="text-xs text-gold underline" onClick={() => setShowUnsold(!showUnsold)}>
              {showUnsold ? 'Hide list' : 'Show list'}
            </button>
          )
        }
      >
        {unsoldList.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-2">No unsold players.</p>
        ) : showUnsold ? (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-96 overflow-y-auto scroll-thin pr-1">
            {unsoldList.map((p) => (
              <li key={p.id} className="flex items-center gap-2 bg-ink/40 rounded-xl px-3 py-2">
                <PlayerLine p={p} />
                <span className="text-xs text-slate-400 shrink-0">{fmt(p.basePrice)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">Click “Show list” to view all {unsoldList.length} unsold players (also included on the last page of the PDF).</p>
        )}
      </Panel>
    </div>
  );
}

function HighlightCard({ label, title, sub, team }) {
  return (
    <div className="panel gold-border p-4 flex items-center gap-3">
      {team ? <TeamLogo id={team} size={42} /> : <div className="w-10 h-10 rounded-full bg-white/10 grid place-items-center">🏆</div>}
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-widest text-gold font-bold">{label}</p>
        <p className="font-display text-xl truncate">{title}</p>
        <p className="text-xs text-slate-300 truncate">{sub}</p>
      </div>
    </div>
  );
}

function MiniStat({ label, value, gold, warn }) {
  return (
    <div className="bg-ink/50 rounded-xl py-2 px-1">
      <p className="text-[9px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`font-display text-base ${warn ? 'text-red-400' : gold ? 'text-gold' : 'text-white'}`}>{value}</p>
    </div>
  );
}
