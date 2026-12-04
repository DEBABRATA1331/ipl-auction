import { useEffect, useMemo, useRef, useState } from 'react';
import { TEAMS, flagFor, ROLE_ICON } from '../lib/constants';
import {
  endsAt, teamsOwnedBy, activeTeams, bidBlock, customBidBlock, currentNextBid,
  setKeyFor, purchaseBlock, teamStats, effectiveTimerSeconds, isEligibleInQueue,
  shouldAutoSkipZeroInterest,
} from '../lib/rules';
import {
  placeBid, passLot, requestCustomBid, approveCustomBid, rejectCustomBid, findSingleInterestedTeam,
  tick, rtmUse, rtmDecline, rtmRaise, rtmNoRaise, rtmMatch, rtmNoMatch,
  pauseAuction, resumeAuction, undoLastBid, advanceCurrentNow, nextPlayerNow, undoLastAdminAction,
} from '../lib/actions';
import { fmt, increment, parseMoney } from '../lib/money';
import { useServerNow, useTeamInterest } from '../hooks/useRoom';
import { playBid, playSold, playUnsold, playTick, isMuted, setMuted } from '../lib/sound';
import { Btn, Field, Modal, TeamLogo, TeamChip, inputCls, run, toast } from './ui';
import RoomHeader from './RoomHeader';
import AuctionTabs from './AuctionTabs';
import AdminPanel from './AdminPanel';
import WishlistDrawer from './WishlistDrawer';
import AuctionQueueModal from './AuctionQueueModal';

export default function Auction({ room, players, uid, isAdmin, code, onLeave }) {
  const now = useServerNow(200);
  const a = room.auction || {};
  const end = endsAt(a);
  const remaining = end != null ? Math.max(0, end - now) : null;
  const myTeams = teamsOwnedBy(room, uid).filter((t) => room.teams[t].active);
  const [teamSel, setTeamSel] = useState(null);
  const myTeam = myTeams.includes(teamSel) ? teamSel : myTeams[0] || null;
  const { pids: myWishlist } = useTeamInterest(code, myTeam);
  const [muted, setMutedState] = useState(isMuted());
  const [adminOpen, setAdminOpen] = useState(false);
  const [wishOpen, setWishOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  /* ---- Self-driving timer engine: ANY connected client finalises when timer hits 0 ---- */
  const ticking = useRef(false);
  const lastTry = useRef(0);
  useEffect(() => {
    if (end == null || !Object.keys(players).length) return;
    if (now < end + 100) return;
    if (ticking.current || Date.now() - lastTry.current < 800) return;
    ticking.current = true;
    lastTry.current = Date.now();
    (async () => {
      let singleTeam = null;
      if (
        a.state === 'bidding' &&
        a.bid == null &&
        room.settings?.autoSellSingleInterest &&
        (room.interestCounts?.[a.playerId] || 0) === 1
      ) {
        if (isAdmin) {
          singleTeam = await findSingleInterestedTeam(code, activeTeams(room), a.playerId);
        } else if (myTeam && myWishlist[a.playerId]) {
          singleTeam = myTeam;
        }
      }
      await tick(code, players, a.seq, singleTeam);
    })()
      .catch((e) => console.warn('tick', e))
      .finally(() => { ticking.current = false; });
  }, [now, end, isAdmin, code, players, a.state, a.bid, a.playerId, a.seq, room, myTeam, myWishlist]);

  /* ---- Sounds ---- */
  const prev = useRef({ seq: a.seq, hist: a.history?.length || 0, state: a.state, sec: null });
  useEffect(() => {
    const p = prev.current;
    const hl = a.history?.length || 0;
    if (a.seq === p.seq && hl > p.hist) playBid();
    if (a.state !== p.state) {
      if (a.state === 'sold') playSold();
      if (a.state === 'unsold') playUnsold();
    }
    prev.current = { ...p, seq: a.seq, hist: hl, state: a.state };
  }, [a.seq, a.history?.length, a.state]);

  useEffect(() => {
    if (a.state !== 'bidding' || remaining == null) return;
    const sec = Math.ceil(remaining / 1000);
    if (sec <= 5 && sec > 0 && sec !== prev.current.sec) playTick();
    prev.current.sec = sec;
  }, [remaining, a.state]);

  /* ---- Custom bid rejection feedback for requesting owner ---- */
  const lastFeedbackId = useRef(a.customBidFeedback?.id || null);
  useEffect(() => {
    const fb = a.customBidFeedback;
    if (!fb?.id || fb.id === lastFeedbackId.current) return;
    lastFeedbackId.current = fb.id;
    if (fb.status === 'rejected' && fb.uid === uid) {
      toast('Custom bid rejected', 'error');
    }
  }, [a.customBidFeedback, uid]);

  /* ---- Next-up wishlist alert ---- */
  const nextUpPid = useMemo(() => (
    (room.queue || [])
      .slice((room.pos ?? -1) + 1)
      .find((id) => isEligibleInQueue(room, id) && !shouldAutoSkipZeroInterest(room, id)) || null
  ), [room.queue, room.pos, room.sales, room.removed, room.round, room.settings, room.interestSaved, room.interestCounts, room.teams]);

  const nextIsWishlisted = Boolean(nextUpPid && myWishlist[nextUpPid] && nextUpPid !== a.playerId);
  const lastAlertPid = useRef(null);
  useEffect(() => {
    if (nextIsWishlisted && nextUpPid !== lastAlertPid.current) {
      lastAlertPid.current = nextUpPid;
      toast(`⭐ Your wishlist player is next: ${players[nextUpPid]?.name || ''}`, 'info');
    }
  }, [nextIsWishlisted, nextUpPid, players]);

  const player = players[a.playerId];
  const setName = player ? setKeyFor(player, room.settings) : null;
  const effTimer = effectiveTimerSeconds(room.settings);

  return (
    <div className="max-w-7xl mx-auto p-3 sm:p-4 pb-10">
      <RoomHeader room={room} onLeave={onLeave} right={
        <>
          <button onClick={() => { setMuted(!muted); setMutedState(!muted); }} className="panel w-11 h-11 grid place-items-center text-lg" title="Mute">
            {muted ? '🔇' : '🔊'}
          </button>
          {(myTeam || isAdmin) && (
            <Btn variant="ghost" className="!px-3 h-11 text-sm" onClick={() => setWishOpen(true)}>⭐ Wishlist</Btn>
          )}
          {isAdmin && (
            <Btn className="!px-3 h-11 text-sm" onClick={() => setAdminOpen(true)}>⚙ Admin</Btn>
          )}
        </>
      } />

      <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
        <span className="rounded-full bg-gold/15 text-gold px-3 py-1 font-semibold uppercase tracking-wider">
          {room.round === 'accelerated' ? 'Accelerated round' : 'Main auction'}
        </span>
        {setName && <span className="rounded-full bg-white/10 px-3 py-1">Set: {setName}</span>}
        <span className="text-slate-400">Player {Math.min((room.pos ?? -1) + 1, room.queue?.length || 0)} / {room.queue?.length || 0}</span>
        {room.settings?.acceleratedMode ? (
          <span className="rounded-full bg-amber-500/20 text-amber-300 px-2.5 py-0.5 font-semibold">⚡ 10s Accelerated</span>
        ) : (
          <span className="text-slate-400">· Timer {effTimer}s</span>
        )}
        {myTeams.length > 1 && (
          <div className="flex gap-1 ml-auto">
            <span className="text-slate-400 self-center mr-1">Bid as</span>
            {myTeams.map((t) => (
              <button key={t} onClick={() => setTeamSel(t)} className={`rounded-full p-0.5 ${t === myTeam ? 'ring-2 ring-gold' : 'opacity-60'}`}>
                <TeamLogo id={t} size={28} />
              </button>
            ))}
          </div>
        )}
      </div>

      {nextIsWishlisted && (
        <div className="panel gold-border bg-gold/10 px-3 py-2 mb-3 text-xs sm:text-sm text-gold flex items-center gap-2 animate-slide">
          <span>⭐ Your wishlist player is next: <b>{players[nextUpPid]?.name}</b> ({players[nextUpPid]?.role} · {fmt(players[nextUpPid]?.basePrice)})</span>
        </div>
      )}

      <div className="grid lg:grid-cols-[1fr_400px] gap-4">
        <div className="space-y-4">
          <Stage
            room={room}
            players={players}
            uid={uid}
            isAdmin={isAdmin}
            code={code}
            now={now}
            remaining={remaining}
            myTeam={myTeam}
            myWishlist={myWishlist}
          />
        </div>
        <AuctionTabs room={room} players={players} myTeam={myTeam} myWishlist={myWishlist} />
      </div>

      <ResultOverlay room={room} players={players} />
      <WishlistDrawer open={wishOpen} onClose={() => setWishOpen(false)} room={room} players={players} uid={uid} isAdmin={isAdmin} code={code} live={true} />
      {isAdmin && (
        <>
          <AuctionQueueModal open={queueOpen} onClose={() => setQueueOpen(false)} room={room} players={players} code={code} />
          <AdminPanel
            open={adminOpen}
            onClose={() => setAdminOpen(false)}
            room={room}
            players={players}
            code={code}
            uid={uid}
            onOpenQueue={() => { setAdminOpen(false); setQueueOpen(true); }}
            onOpenInterest={() => { setAdminOpen(false); setWishOpen(true); }}
          />
          <CustomBidApprovalModal room={room} players={players} code={code} />
        </>
      )}
    </div>
  );
}

/* ================================= Stage ================================= */

function Stage({ room, players, uid, isAdmin, code, now, remaining, myTeam, myWishlist }) {
  const a = room.auction;

  if (a.state === 'complete') {
    const unsold = Object.keys(room.unsold || {}).length;
    return (
      <div className="panel p-8 text-center">
        <h2 className="font-display text-4xl gold-text mb-2">All sets complete</h2>
        <p className="text-slate-300 mb-6">{unsold} player(s) in the unsold pool.</p>
        {isAdmin ? <p className="text-sm text-slate-400">Open <b className="text-gold">⚙ Admin</b> to run an Accelerated Round or end the auction.</p>
          : <p className="text-slate-400">Waiting for summary…</p>}
      </div>
    );
  }

  const player = players[a.playerId];
  if (!player) return <div className="panel p-8 text-center text-slate-400">Loading player…</div>;
  const leader = a.leader ? TEAMS[a.leader] : null;
  const accent = leader?.primary || '#f5c542';
  const paused = a.state === 'paused';
  const timerTotal = a.duration || effectiveTimerSeconds(room.settings) * 1000;
  const interestCount = room.interestCounts?.[player.id] || 0;
  const inMyWishlist = Boolean(myWishlist[player.id]);

  return (
    <>
      <div className="panel relative overflow-hidden" style={{ boxShadow: `0 0 60px -20px ${accent}` }}>
        <div className="absolute inset-0 opacity-30 transition-colors duration-500" style={{ background: `radial-gradient(600px 300px at 80% 0%, ${accent}, transparent 70%)` }} />
        <div className="relative p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="text-6xl sm:text-7xl leading-none">{flagFor(player.country)}</div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap gap-1.5 mb-1">
                {player.tier !== 'Others' && <span className="shine text-[10px] font-bold uppercase tracking-wider bg-gold text-ink rounded px-2 py-0.5">{player.tier === 'Semi' ? 'Semi-marquee' : player.tier}</span>}
                <span className="text-[10px] font-semibold uppercase tracking-wider bg-white/10 rounded px-2 py-0.5">{player.category}</span>
                {inMyWishlist && <span className="text-[10px] font-bold uppercase tracking-wider bg-gold/20 text-gold border border-gold/50 rounded px-2 py-0.5">⭐ In your wishlist</span>}
              </div>
              <h2 className="font-display text-3xl sm:text-5xl font-bold uppercase leading-tight break-words">{player.name}</h2>
              <p className="text-slate-300 text-sm sm:text-base mt-1">{ROLE_ICON[player.role]} {player.role} · {player.country}{player.state ? ` (${player.state})` : ''}</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-4 text-sm">
            <div className="bg-ink/50 rounded-xl px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Base price</p>
              <p className="font-display text-xl">{fmt(player.basePrice)}</p>
            </div>
            <div className="bg-ink/50 rounded-xl px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Previous team</p>
              <div className="font-display text-xl">{player.previousTeam ? <TeamChip id={player.previousTeam} className="!text-sm" /> : '—'}</div>
            </div>
            <div className="bg-ink/50 rounded-xl px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Interested teams</p>
              <p className="font-display text-xl text-gold">{interestCount}</p>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <p className="text-[10px] uppercase tracking-[0.3em] text-slate-400">{a.bid != null ? 'Current bid' : 'Opening bid'}</p>
              <p key={a.history?.length} className="font-display text-5xl sm:text-6xl gold-text leading-tight animate-slide">{fmt(a.bid ?? player.basePrice)}</p>
              {leader ? (
                <div className="flex items-center gap-2 mt-1">
                  <TeamLogo id={a.leader} size={30} />
                  <div className="min-w-0">
                    <p className="font-semibold truncate" style={{ color: leader.id === 'CSK' || leader.id === 'SRH' ? leader.primary : '#fff' }}>{leader.name}</p>
                    <p className="text-[11px] text-slate-400">{room.members?.[room.teams[a.leader].owner]?.name || 'Unassigned'}</p>
                  </div>
                </div>
              ) : <p className="text-slate-400 text-sm mt-1">No bids yet</p>}
            </div>
            <CircleTimer remaining={paused ? a.pausedRemaining : remaining} total={timerTotal} paused={paused} label={a.state.startsWith('rtm') ? 'RTM' : null} />
          </div>
        </div>
        {paused && (
          <div className="absolute inset-0 bg-ink/75 backdrop-blur-[2px] grid place-items-center p-4 text-center">
            {a.customBid ? (
              <div className="space-y-1">
                <p className="font-display text-2xl sm:text-3xl tracking-wider text-gold">CUSTOM BID REQUEST</p>
                <p className="text-sm sm:text-base text-white">
                  <b>{a.customBid.team}</b> wants to bid <b className="text-gold">{fmt(a.customBid.amount)}</b> — waiting for admin approval…
                </p>
              </div>
            ) : (
              <p className="font-display text-5xl tracking-[0.3em] text-gold animate-pulse">PAUSED</p>
            )}
          </div>
        )}
      </div>

      {a.state.startsWith('rtm') && <RtmPanel room={room} players={players} uid={uid} code={code} />}
      {(a.state === 'bidding' || paused) && <BidButton room={room} players={players} uid={uid} code={code} now={now} myTeam={myTeam} />}
      {isAdmin && <AdminQuick room={room} players={players} code={code} />}
    </>
  );
}

function CircleTimer({ remaining, total, paused, label }) {
  const r = 42, c = 2 * Math.PI * r;
  const frac = remaining == null ? 0 : Math.max(0, Math.min(1, remaining / total));
  const secs = remaining == null ? '–' : Math.ceil(remaining / 1000);
  const color = frac > 0.5 ? '#22c55e' : frac > 0.2 ? '#f5c542' : '#ef4444';
  return (
    <div className={`relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 ${!paused && frac <= 0.2 && remaining > 0 ? 'animate-pulse' : ''}`}>
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle cx="50" cy="50" r={r} stroke="#1e2a55" strokeWidth="8" fill="none" />
        <circle cx="50" cy="50" r={r} stroke={color} strokeWidth="8" fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} style={{ transition: 'stroke-dashoffset 0.2s linear, stroke 0.3s' }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="font-display text-3xl sm:text-4xl leading-none" style={{ color }}>{secs}</p>
          <p className="text-[9px] uppercase tracking-widest text-slate-400">{label || (paused ? 'paused' : 'sec')}</p>
        </div>
      </div>
    </div>
  );
}

function BidButton({ room, players, uid, code, now, myTeam }) {
  const [busy, setBusy] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const a = room.auction;
  if (!myTeam) return <div className="panel p-4 text-center text-slate-400 text-sm">You're spectating (no franchise).</div>;
  const t = TEAMS[myTeam];
  const player = players[a.playerId];
  const amount = currentNextBid(room, player);
  const block = bidBlock(room, players, myTeam, now);
  const leading = a.leader === myTeam;
  const customEnabled = room.settings?.customBidsEnabled !== false;
  const hasPassed = Boolean(a.passed?.[myTeam]);
  const passCount = Object.keys(a.passed || {}).length;
  const passLabel = a.bid != null ? 'Pass' : 'Not interested';

  const bid = async () => {
    setBusy(true);
    await run(() => placeBid(code, players, uid, myTeam, a.playerId, amount));
    setBusy(false);
  };

  const pass = async () => {
    setBusy(true);
    await run(() => passLot(code, players, uid, myTeam, a.playerId));
    setBusy(false);
  };

  const parsedCustom = parseMoney(customInput);
  const customBlock = customOpen ? customBidBlock(room, players, myTeam, parsedCustom, now) : null;

  const submitCustom = async () => {
    if (customBlock) return;
    setBusy(true);
    const res = await run(() => requestCustomBid(code, players, uid, myTeam, a.playerId, parsedCustom));
    setBusy(false);
    if (res === 'pending') {
      toast('Custom bid sent to admin for approval', 'info');
      setCustomOpen(false);
      setCustomInput('');
    } else if (res === 'auto') {
      toast(`Custom bid ${fmt(parsedCustom)} accepted!`, 'ok');
      setCustomOpen(false);
      setCustomInput('');
    }
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-2">
        <button onClick={bid} disabled={!!block || busy}
          className={`flex-1 rounded-2xl py-5 sm:py-6 font-display text-3xl sm:text-4xl uppercase tracking-wider transition active:scale-[0.98] disabled:active:scale-100 flex items-center justify-center gap-3 ${block ? 'opacity-50 grayscale-[0.4]' : 'shadow-[0_8px_40px_-8px_rgba(245,197,66,0.6)]'}`}
          style={{ background: `linear-gradient(135deg, ${t.primary}, ${t.secondary})`, color: t.text, border: '2px solid #f5c542' }}>
          <TeamLogo id={myTeam} size={44} />
          {busy ? 'Bidding…' : leading ? 'Leading ✓' : `BID ${fmt(amount)}`}
        </button>
        {customEnabled && (
          <Btn
            variant="ghost"
            disabled={!!block || busy}
            onClick={() => {
              setCustomInput(fmt(amount + increment(amount), { rupee: false }).replace('Rs ', ''));
              setCustomOpen(true);
            }}
            className="sm:w-36 py-4 font-display text-lg uppercase tracking-wider border-gold/50 text-gold"
          >
            ⚡ Custom
          </Btn>
        )}
        <Btn
          variant="ghost"
          disabled={busy || leading || hasPassed || a.state !== 'bidding'}
          onClick={pass}
          className="sm:w-36 py-4 font-display text-base uppercase tracking-wider text-slate-300"
        >
          {hasPassed ? 'Passed ✓' : passLabel}
        </Btn>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm mt-2 min-h-5">
        <p className={leading ? 'text-emerald-400' : 'text-amber-300/90'}>
          {block ? `⚠ ${block}` : `Next increment +${fmt(increment(amount))}`}
        </p>
        {passCount > 0 && (
          <span className="text-xs text-slate-400">
            Passed: {Object.keys(a.passed).join(', ')}
          </span>
        )}
      </div>

      <Modal open={customOpen} onClose={() => setCustomOpen(false)} title={`Custom Bid — ${myTeam}`}>
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            Jump straight to any price for <b>{player?.name}</b> (current: <b className="text-gold">{a.bid != null ? fmt(a.bid) : `Base ${fmt(player?.basePrice)}`}</b>).
          </p>
          <Field
            label="Bid amount (e.g. 6 Cr, 650 L, 6.5)"
            hint={parsedCustom != null ? `Parsed amount: ${fmt(parsedCustom)}` : 'Enter a valid amount like 6 Cr or 85 L'}
          >
            <input
              autoFocus
              className={`${inputCls} text-lg font-display`}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="e.g. 6 Cr"
              onKeyDown={(e) => { if (e.key === 'Enter' && !customBlock && !busy) submitCustom(); }}
            />
          </Field>
          {customBlock && <p className="text-xs text-amber-300">⚠ {customBlock}</p>}
          <div className="flex gap-2 justify-end">
            <Btn variant="ghost" onClick={() => setCustomOpen(false)}>Cancel</Btn>
            <Btn disabled={!!customBlock || busy} onClick={submitCustom}>
              {room.settings?.customBidsAutoApprove !== false ? `Bid ${parsedCustom != null ? fmt(parsedCustom) : ''}` : `Request ${parsedCustom != null ? fmt(parsedCustom) : ''}`}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function CustomBidApprovalModal({ room, players, code }) {
  const a = room.auction || {};
  const req = a.customBid;
  const [busy, setBusy] = useState(false);
  if (!req) return null;
  const player = players[a.playerId];
  const t = TEAMS[req.team];

  return (
    <Modal open={true} onClose={() => {}} title="Custom Bid Approval">
      <div className="space-y-4">
        <div className="flex items-center gap-3 bg-ink/50 rounded-xl p-3">
          <TeamLogo id={req.team} size={44} />
          <div>
            <p className="text-base font-semibold">
              <span className="text-gold">{t?.name || req.team}</span> wants to bid <span className="text-gold font-display text-2xl">{fmt(req.amount)}</span>
            </p>
            <p className="text-xs text-slate-400">
              For {player?.name} (current: {a.bid != null ? fmt(a.bid) : 'No bids yet'}) · Timer is paused
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Btn variant="green" className="py-3 text-base" disabled={busy} onClick={async () => {
            setBusy(true);
            await run(() => approveCustomBid(code, players));
            setBusy(false);
          }}>
            ✓ Approve
          </Btn>
          <Btn variant="danger" className="py-3 text-base" disabled={busy} onClick={async () => {
            setBusy(true);
            await run(() => rejectCustomBid(code));
            setBusy(false);
          }}>
            ✕ Reject
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

function RtmPanel({ room, players, uid, code }) {
  const a = room.auction;
  const { rtm } = a;
  const [raise, setRaise] = useState(null);
  if (!rtm) return null;
  const rtmOwner = room.teams[rtm.team]?.owner === uid;
  const winnerOwner = room.teams[rtm.winner]?.owner === uid;
  const p = players[a.playerId];
  const base = rtm.amount + increment(rtm.amount);
  const raiseAmt = raise != null && raise >= base ? raise : base;

  let text;
  if (a.state === 'rtm_offer') text = <><b>{rtm.team}</b> can use Right to Match to buy {p?.name} for <b className="text-gold">{fmt(rtm.amount)}</b>.</>;
  else if (a.state === 'rtm_raise') text = <><b>{rtm.team}</b> used RTM! <b>{rtm.winner}</b> may make one final raise.</>;
  else text = <><b>{rtm.winner}</b> raised to <b className="text-gold">{fmt(rtm.amount)}</b>. Will <b>{rtm.team}</b> match?</>;

  const matchBlock = a.state === 'rtm_match' && rtmOwner ? purchaseBlock(teamStats(room, players, rtm.team), p, rtm.amount) : null;
  const raiseBlock = a.state === 'rtm_raise' && winnerOwner ? purchaseBlock(teamStats(room, players, rtm.winner), p, raiseAmt) : null;

  return (
    <div className="panel p-4 border-pink-500/60 animate-slide" style={{ borderColor: '#ec4899' }}>
      <div className="flex items-center gap-3 mb-3">
        <TeamLogo id={rtm.team} size={40} />
        <div className="flex-1">
          <p className="text-[10px] uppercase tracking-[0.3em] text-pink-400 font-bold">Right to Match</p>
          <p className="text-sm">{text}</p>
        </div>
      </div>
      {a.state === 'rtm_offer' && rtmOwner && (
        <div className="grid grid-cols-2 gap-2">
          <Btn variant="green" className="py-3" onClick={() => run(() => rtmUse(code, uid))}>Use RTM ({fmt(rtm.amount)})</Btn>
          <Btn variant="ghost" className="py-3" onClick={() => run(() => rtmDecline(code, uid))}>Decline</Btn>
        </div>
      )}
      {a.state === 'rtm_raise' && winnerOwner && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Btn variant="ghost" className="!px-4" onClick={() => setRaise(Math.max(base, raiseAmt - increment(raiseAmt - 1)))}>−</Btn>
            <div className="flex-1 text-center font-display text-3xl gold-text">{fmt(raiseAmt)}</div>
            <Btn variant="ghost" className="!px-4" onClick={() => setRaise(raiseAmt + increment(raiseAmt))}>+</Btn>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Btn className="py-3" disabled={!!raiseBlock} onClick={() => run(() => rtmRaise(code, players, uid, raiseAmt))}>Final raise</Btn>
            <Btn variant="ghost" className="py-3" onClick={() => run(() => rtmNoRaise(code, uid))}>No raise</Btn>
          </div>
          {raiseBlock && <p className="text-xs text-amber-300 text-center">⚠ {raiseBlock}</p>}
        </div>
      )}
      {a.state === 'rtm_match' && rtmOwner && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Btn variant="green" className="py-3" disabled={!!matchBlock} onClick={() => run(() => rtmMatch(code, players, uid))}>Match {fmt(rtm.amount)}</Btn>
            <Btn variant="ghost" className="py-3" onClick={() => run(() => rtmNoMatch(code, uid))}>Let go</Btn>
          </div>
          {matchBlock && <p className="text-xs text-amber-300 text-center">⚠ {matchBlock}</p>}
        </div>
      )}
      {!rtmOwner && !winnerOwner && <p className="text-xs text-slate-400 text-center">Waiting for decision…</p>}
    </div>
  );
}

function AdminQuick({ room, players, code }) {
  const a = room.auction;
  const [busy, setBusy] = useState(false);
  const go = async (fn) => { setBusy(true); await run(fn); setBusy(false); };
  const isBidding = a.state === 'bidding' || a.pausedFrom === 'bidding';
  const hasUndo = (room.adminUndo?.length || 0) > 0;

  return (
    <div className="flex flex-wrap gap-2 justify-center">
      {a.state === 'paused'
        ? <Btn variant="green" disabled={busy || !!a.customBid} onClick={() => go(() => resumeAuction(code))}>▶ Resume</Btn>
        : <Btn variant="ghost" disabled={busy} onClick={() => go(() => pauseAuction(code))}>⏸ Pause</Btn>}
      {isBidding && (
        <>
          <Btn variant="gold" disabled={busy} onClick={() => go(() => advanceCurrentNow(code, players))} title="End current lot now (SOLD or UNSOLD)">
            ⚡ End lot now
          </Btn>
          <Btn variant="danger" disabled={busy || a.bid != null} onClick={() => go(() => nextPlayerNow(code, players))} title="Skip current player (when no bids) and load next">
            ⏭ Next player
          </Btn>
          <Btn variant="ghost" disabled={busy || !a.history?.length} onClick={() => go(() => undoLastBid(code))}>↶ Undo bid</Btn>
        </>
      )}
      {hasUndo && (
        <Btn variant="ghost" disabled={busy} onClick={() => go(() => undoLastAdminAction(code))}>
          ↶ Undo admin
        </Btn>
      )}
    </div>
  );
}

/* ============================ SOLD / UNSOLD overlay ============================ */

function ResultOverlay({ room, players }) {
  const a = room.auction;
  const [dismissed, setDismissed] = useState(null);
  const show = (a.state === 'sold' || a.state === 'unsold') && a.result && dismissed !== a.seq;
  if (!show) return null;
  const p = players[a.playerId];
  const r = a.result;
  const t = r.team ? TEAMS[r.team] : null;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-6 animate-fade cursor-pointer"
      style={{ background: t ? `radial-gradient(circle at center, ${t.primary}ee, #060a18f5 70%)` : 'rgba(6,10,24,0.92)' }}
      onClick={() => setDismissed(a.seq)}>
      {r.type === 'sold' && <Confetti colors={[t.primary, t.secondary, '#f5c542']} />}
      <div className="text-center relative">
        <p className="text-lg sm:text-2xl font-semibold mb-4 text-white/90">{flagFor(p?.country)} {p?.name}</p>
        {r.type === 'sold' && (
          <>
            <div className="animate-stamp inline-block border-[6px] border-gold rounded-2xl px-8 py-2 mb-6">
              <p className="font-display text-7xl sm:text-9xl font-bold gold-text tracking-wider">SOLD</p>
            </div>
            <div className="flex items-center justify-center gap-3 animate-slide" style={{ animationDelay: '0.4s' }}>
              <TeamLogo id={r.team} size={64} />
              <div className="text-left">
                <p className="text-sm uppercase tracking-widest text-white/70">to {t.name}{r.via === 'rtm' ? ' via RTM' : ''}</p>
                <p className="font-display text-5xl sm:text-6xl text-white">{fmt(r.price)}</p>
              </div>
            </div>
          </>
        )}
        {r.type === 'unsold' && (
          <div className="animate-stamp inline-block border-[6px] border-slate-400 rounded-2xl px-8 py-2">
            <p className="font-display text-6xl sm:text-8xl font-bold text-slate-300 tracking-wider">UNSOLD</p>
          </div>
        )}
        {r.type === 'undone' && <p className="font-display text-5xl text-amber-300">SALE UNDONE</p>}
        <p className="text-xs text-white/50 mt-8">Tap to close</p>
      </div>
    </div>
  );
}

function Confetti({ colors }) {
  const bits = useRef(Array.from({ length: 50 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.8, dur: 2 + Math.random() * 2,
    color: colors[i % colors.length], size: 6 + Math.random() * 8,
  }))).current;
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      {bits.map((b, i) => (
        <span key={i} className="absolute top-0 rounded-sm" style={{
          left: `${b.left}%`, width: b.size, height: b.size * 0.5, background: b.color,
          animation: `confetti ${b.dur}s ${b.delay}s ease-in forwards`,
        }} />
      ))}
    </div>
  );
}
