import { useEffect, useRef, useState } from 'react';
import { TEAMS, TEAM_IDS } from '../lib/constants';
import {
  pickTeam, releaseTeam, setTeamOwner, kickMember, toggleReady, triggerStartNow, beginFromLobby,
} from '../lib/actions';
import { fmt } from '../lib/money';
import { teamsOwnedBy, effectiveTimerSeconds, countdownEndsAt } from '../lib/rules';
import { useServerNow } from '../hooks/useRoom';
import { Btn, Panel, TeamLogo, run } from './ui';
import RoomHeader from './RoomHeader';
import AdminSettings from './AdminSettings';
import WishlistDrawer from './WishlistDrawer';

export default function Lobby({ room, players, uid, isAdmin, code, onLeave }) {
  const [busy, setBusy] = useState(false);
  const [wishOpen, setWishOpen] = useState(false);
  const now = useServerNow(200);

  const members = Object.entries(room.members || {}).sort((a, b) => a[1].joinedAt - b[1].joinedAt);
  const myTeams = teamsOwnedBy(room, uid);
  const claimed = TEAM_IDS.filter((t) => room.teams[t].owner);
  const readyMap = room.ready || {};
  const readyCount = claimed.filter((t) => readyMap[t]).length;
  const amReady = myTeams.length > 0 && myTeams.every((t) => readyMap[t]);
  const s = room.settings;

  const cEnd = countdownEndsAt(room);
  const countdownRemaining = cEnd != null ? Math.max(0, cEnd - now) : null;
  const countdownSecs = countdownRemaining != null ? Math.ceil(countdownRemaining / 1000) : null;

  // Any connected client triggers the transition once the 5-second countdown completes.
  const starting = useRef(false);
  useEffect(() => {
    if (cEnd == null || now < cEnd + 50 || starting.current || !Object.keys(players).length) return;
    starting.current = true;
    beginFromLobby(code, players)
      .catch((e) => console.warn('beginFromLobby', e))
      .finally(() => { starting.current = false; });
  }, [now, cEnd, code, players]);

  const onToggleReady = async () => {
    setBusy(true);
    await run(() => toggleReady(code, uid, !amReady));
    setBusy(false);
  };

  const onStartNow = async () => {
    setBusy(true);
    await run(() => triggerStartNow(code));
    setBusy(false);
  };

  return (
    <div className="max-w-6xl mx-auto p-4 pb-32">
      <RoomHeader
        room={room}
        onLeave={onLeave}
        right={
          <Btn variant="ghost" className="!px-3 h-11 text-sm" onClick={() => setWishOpen(true)}>
            ⭐ Wishlist
          </Btn>
        }
      />

      {countdownSecs != null && (
        <div className="panel gold-border p-4 mb-4 text-center bg-gold/10 animate-slide">
          <p className="font-display text-3xl sm:text-4xl gold-text uppercase tracking-wider">
            {countdownSecs > 0 ? `Auction starting in ${countdownSecs}…` : 'Launching…'}
          </p>
          <p className="text-xs text-slate-300 mt-1">
            {s.mode === 'mega' ? 'Opening Retention phase' : 'First player goes live automatically'}
          </p>
        </div>
      )}

      <div className="grid lg:grid-cols-[1fr_360px] gap-4">
        <div className="space-y-4">
          <Panel
            title="Pick your franchise"
            right={
              <span className="text-xs text-slate-400">
                {claimed.length}/10 claimed · <b className="text-emerald-400">{readyCount}/{claimed.length} ready</b>
              </span>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {TEAM_IDS.map((id) => {
                const t = TEAMS[id];
                const owner = room.teams[id].owner;
                const mine = owner === uid;
                const isReady = Boolean(readyMap[id]);
                const ownerName = owner ? room.members?.[owner]?.name || 'Unknown' : null;
                return (
                  <div key={id} className={`relative rounded-2xl p-3 text-center border-2 transition ${mine ? 'border-gold shadow-[0_0_24px_rgba(245,197,66,0.3)]' : isReady ? 'border-emerald-500/70' : 'border-transparent'}`}
                    style={{ background: `linear-gradient(160deg, ${t.primary}55, #0e1530 70%)` }}>
                    {owner && (
                      <span className={`absolute top-2 right-2 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isReady ? 'bg-emerald-500 text-ink' : 'bg-white/15 text-slate-300'}`}>
                        {isReady ? '✅' : '⏳'}
                      </span>
                    )}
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
            <p className="text-[11px] text-slate-500 mt-3">
              Pick a franchise and press <b>I'm Ready ✅</b>. The auction starts automatically once all claimed teams are ready (or when admin presses Start now).
            </p>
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
              const memberReady = teams.length > 0 && teams.every((t) => readyMap[t]);
              return (
                <li key={mUid} className="flex items-center gap-2 bg-ink/40 rounded-xl px-3 py-2">
                  <div className="flex -space-x-2">
                    {teams.length ? teams.map((t) => <TeamLogo key={t} id={t} size={28} />) : <div className="w-7 h-7 rounded-full bg-white/10 grid place-items-center text-xs">?</div>}
                  </div>
                  <span className="flex-1 truncate text-sm">
                    {m.name}{mUid === uid && ' (you)'}
                    {mUid === room.adminUid && <span className="ml-1 text-[10px] bg-gold text-ink rounded px-1 font-bold">ADMIN</span>}
                  </span>
                  {teams.length > 0 && (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${memberReady ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-400'}`}>
                      {memberReady ? 'Ready ✅' : 'Waiting'}
                    </span>
                  )}
                  {isAdmin && mUid !== uid && (
                    <button className="text-[11px] text-red-400 hover:underline" onClick={() => confirm(`Kick ${m.name}?`) && run(() => kickMember(code, mUid))}>Kick</button>
                  )}
                </li>
              );
            })}
          </ul>
          {!isAdmin && myTeams.length > 0 && (
            <p className="text-xs text-slate-400 mt-4 text-center">
              You can open <b>⭐ Wishlist</b> anytime while waiting or during the auction.
            </p>
          )}
        </Panel>
      </div>

      {/* Bottom Ready / Start bar */}
      <div className="fixed bottom-0 inset-x-0 p-3 bg-gradient-to-t from-ink via-ink/95 to-transparent">
        <div className="max-w-6xl mx-auto flex flex-wrap gap-2">
          {myTeams.length > 0 && (
            <Btn
              variant={amReady ? 'ghost' : 'green'}
              className="flex-1 py-4 text-lg font-display uppercase tracking-widest"
              disabled={busy || cEnd != null}
              onClick={onToggleReady}
            >
              {amReady ? 'Ready ✅ (tap to cancel)' : "I'm Ready ✅"}
            </Btn>
          )}
          {isAdmin && (
            <Btn
              variant={myTeams.length ? 'gold' : 'gold'}
              className={`${myTeams.length ? 'sm:w-64' : 'w-full'} py-4 text-lg font-display uppercase tracking-widest`}
              disabled={busy || claimed.length < 2 || cEnd != null}
              onClick={onStartNow}
            >
              {claimed.length < 2 ? 'Need 2+ teams' : cEnd != null ? `Starting (${countdownSecs})…` : 'Start now →'}
            </Btn>
          )}
        </div>
      </div>

      <WishlistDrawer open={wishOpen} onClose={() => setWishOpen(false)} room={room} players={players} uid={uid} isAdmin={isAdmin} code={code} live={false} />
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
