import { useState } from 'react';
import { TEAMS, TEAM_IDS } from '../lib/constants';
import { pickTeam, releaseTeam, setTeamOwner, kickMember, startRetention, startInterestPhase, startAuctionPhase } from '../lib/actions';
import { fmt } from '../lib/money';
import { teamsOwnedBy, effectiveTimerSeconds } from '../lib/rules';
import { Btn, Panel, TeamLogo, run } from './ui';
import RoomHeader from './RoomHeader';
import AdminSettings from './AdminSettings';

export default function Lobby({ room, players, uid, isAdmin, code, onLeave }) {
  const [busy, setBusy] = useState(false);
  const members = Object.entries(room.members || {}).sort((a, b) => a[1].joinedAt - b[1].joinedAt);
  const myTeams = teamsOwnedBy(room, uid);
  const claimed = TEAM_IDS.filter((t) => room.teams[t].owner);
  const s = room.settings;

  const start = async (skipInterest = false) => {
    const unclaimed = 10 - claimed.length;
    if (unclaimed && !confirm(`${unclaimed} unclaimed franchise(s) will be left out. Tap a franchise as admin to play it yourself. Continue?`)) return;
    setBusy(true);
    await run(() => (
      s.mode === 'mega'
        ? startRetention(code)
        : skipInterest
          ? startAuctionPhase(code, players)
          : startInterestPhase(code)
    ));
    setBusy(false);
  };

  return (
    <div className="max-w-6xl mx-auto p-4 pb-28">
      <RoomHeader room={room} onLeave={onLeave} />

      <div className="grid lg:grid-cols-[1fr_360px] gap-4">
        <div className="space-y-4">
          <Panel title="Pick your franchise" right={<span className="text-xs text-slate-400">{claimed.length}/10 claimed</span>}>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {TEAM_IDS.map((id) => {
                const t = TEAMS[id];
                const owner = room.teams[id].owner;
                const mine = owner === uid;
                const ownerName = owner ? room.members?.[owner]?.name || 'Unknown' : null;
                return (
                  <div key={id} className={`relative rounded-2xl p-3 text-center border-2 transition ${mine ? 'border-gold shadow-[0_0_24px_rgba(245,197,66,0.3)]' : 'border-transparent'}`}
                    style={{ background: `linear-gradient(160deg, ${t.primary}55, #0e1530 70%)` }}>
                    <TeamLogo id={id} size={52} className="mx-auto mb-2" />
                    <p className="text-[11px] leading-tight text-slate-200 min-h-[28px]">{t.name}</p>
                    <p className={`text-xs mt-1 font-semibold truncate ${owner ? 'text-gold' : 'text-slate-500'}`}>
                      {ownerName ? `${ownerName}${owner === room.adminUid ? ' (admin)' : ''}` : 'Available'}
                    </p>
                    {mine ? (
                      <button className="mt-2 text-[11px] text-slate-400 underline" onClick={() => run(() => releaseTeam(code, uid, id, isAdmin))}>Release</button>
                    ) : !owner ? (
                      <Btn className="mt-2 w-full !py-1.5 text-xs" onClick={() => run(() => pickTeam(code, uid, id))}>
                        {isAdmin && myTeams.length ? 'Admin plays' : 'Pick'}
                      </Btn>
                    ) : isAdmin ? (
                      <button className="mt-2 text-[11px] text-slate-400 underline" onClick={() => run(() => setTeamOwner(code, id, null))}>Free up</button>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 mt-3">Unclaimed franchises are left out of the auction. The admin can pick extra franchises to play them.</p>
          </Panel>

          {isAdmin ? (
            <AdminSettings room={room} players={players} code={code} />
          ) : (
            <Panel title="Auction settings">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <Info label="Purse" value={fmt(s.purse)} />
                <Info label="Bid timer" value={s.acceleratedMode ? '10s (Accelerated)' : `${effectiveTimerSeconds(s)}s`} />
                <Info label="Mode" value={s.mode === 'mega' ? 'Mega + retentions' : 'Fresh auction'} />
                <Info label="Players" value={`${s.playerCount} (${s.playerSource})`} />
              </div>
            </Panel>
          )}
        </div>

        <Panel title={`In the room (${members.length})`}>
          <ul className="space-y-2">
            {members.map(([mUid, m]) => {
              const teams = teamsOwnedBy(room, mUid);
              return (
                <li key={mUid} className="flex items-center gap-2 bg-ink/40 rounded-xl px-3 py-2">
                  <div className="flex -space-x-2">
                    {teams.length ? teams.map((t) => <TeamLogo key={t} id={t} size={28} />) : <div className="w-7 h-7 rounded-full bg-white/10 grid place-items-center text-xs">?</div>}
                  </div>
                  <span className="flex-1 truncate text-sm">
                    {m.name}{mUid === uid && ' (you)'}
                    {mUid === room.adminUid && <span className="ml-1 text-[10px] bg-gold text-ink rounded px-1 font-bold">ADMIN</span>}
                  </span>
                  {isAdmin && mUid !== uid && (
                    <button className="text-[11px] text-red-400 hover:underline" onClick={() => confirm(`Kick ${m.name}?`) && run(() => kickMember(code, mUid))}>Kick</button>
                  )}
                </li>
              );
            })}
          </ul>
          {!isAdmin && <p className="text-xs text-slate-500 mt-4 text-center">Waiting for the admin to start…</p>}
        </Panel>
      </div>

      {isAdmin && (
        <div className="fixed bottom-0 inset-x-0 p-3 bg-gradient-to-t from-ink via-ink/95 to-transparent">
          <div className="max-w-6xl mx-auto flex flex-wrap gap-2">
            <Btn className="flex-1 py-4 text-lg font-display uppercase tracking-widest" disabled={busy || !claimed.length || !s.playerCount} onClick={() => start(false)}>
              {s.mode === 'mega' ? 'Start retention phase →' : 'Open Interest Lists →'}
            </Btn>
            {s.mode !== 'mega' && (
              <Btn variant="ghost" className="py-4 text-xs sm:text-sm" disabled={busy || !claimed.length || !s.playerCount} onClick={() => start(true)}>
                Skip Interest → Auction
              </Btn>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function Info({ label, value }) {
  return (
    <div className="bg-ink/40 rounded-xl p-3">
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className="font-semibold text-white">{value}</p>
    </div>
  );
}
