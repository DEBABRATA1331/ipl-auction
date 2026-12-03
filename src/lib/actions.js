import {
  doc, setDoc, getDoc, updateDoc, runTransaction, serverTimestamp, deleteField,
} from 'firebase/firestore';
import { db } from '../firebase';
import { serverNow } from './clock';
import { TEAM_IDS, DEFAULT_SETTINGS, RTM_SECONDS, RESULT_SECONDS, ADMIN_GRACE_MS } from './constants';
import {
  teamStats, purchaseBlock, bidBlock, currentNextBid, endsAt, buildQueue, rtmCandidate,
  retentionPrices, defaultSetOrder,
} from './rules';
import { isCapped } from './players';

const roomRef = (code) => doc(db, 'rooms', code);
const playersRef = (code) => doc(db, 'rooms', code, 'data', 'players');

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

async function tx(code, fn) {
  return runTransaction(db, async (t) => {
    const snap = await t.get(roomRef(code));
    if (!snap.exists()) fail('Room not found');
    return fn(t, snap.data(), roomRef(code));
  });
}

/* ============================== Rooms & lobby ============================== */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export async function createRoom(uid, adminName, roomName, players) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = genCode();
    const exists = (await getDoc(roomRef(code))).exists();
    if (exists) continue;
    const teams = {};
    TEAM_IDS.forEach((t) => (teams[t] = { owner: null, active: false }));
    await setDoc(roomRef(code), {
      code,
      name: roomName || `${adminName}'s Auction`,
      adminUid: uid,
      createdAt: serverTimestamp(),
      status: 'lobby',
      settings: { ...DEFAULT_SETTINGS, setOrder: defaultSetOrder('role'), playerSource: 'builtin', playerCount: Object.keys(players).length },
      members: { [uid]: { name: adminName, joinedAt: Date.now() } },
      banned: {},
      teams,
      sales: {},
      saleLog: [],
      unsold: {},
      queue: [],
      pos: -1,
      round: 'main',
      auction: { state: 'waiting', seq: 0 },
    });
    await setDoc(playersRef(code), { players });
    return code;
  }
  throw new Error('Could not allocate a room code, try again');
}

export async function fetchPlayers(code) {
  const s = await getDoc(playersRef(code));
  return s.exists() ? s.data().players : {};
}

export async function joinRoom(code, uid, name) {
  return tx(code, (t, room, ref) => {
    if (room.banned?.[uid]) fail('You were removed from this room by the admin');
    t.update(ref, { [`members.${uid}`]: { name, joinedAt: room.members?.[uid]?.joinedAt || Date.now() } });
  });
}

export async function pickTeam(code, uid, teamId) {
  return tx(code, (t, room, ref) => {
    if (!room.members?.[uid]) fail('Join the room first');
    const team = room.teams[teamId];
    if (team.owner && team.owner !== uid) fail('That franchise is already taken');
    if (room.status !== 'lobby' && !team.active) fail('That franchise is not part of this auction');
    const patch = { [`teams.${teamId}.owner`]: uid };
    if (uid !== room.adminUid) {
      // Regular players own exactly one franchise.
      TEAM_IDS.forEach((id) => {
        if (id !== teamId && room.teams[id].owner === uid) patch[`teams.${id}.owner`] = null;
      });
    }
    t.update(ref, patch);
  });
}

export async function releaseTeam(code, uid, teamId, isAdmin) {
  return tx(code, (t, room, ref) => {
    if (room.teams[teamId].owner !== uid && !isAdmin) fail('Not your team');
    t.update(ref, { [`teams.${teamId}.owner`]: null });
  });
}

export const setTeamOwner = (code, teamId, uid) => updateDoc(roomRef(code), { [`teams.${teamId}.owner`]: uid || null });

export const updateSettings = (code, partial) => {
  const patch = {};
  Object.entries(partial).forEach(([k, v]) => (patch[`settings.${k}`] = v));
  return updateDoc(roomRef(code), patch);
};

export async function setPlayers(code, players, source) {
  await setDoc(playersRef(code), { players });
  await updateDoc(roomRef(code), {
    'settings.playerSource': source,
    'settings.playerCount': Object.keys(players).length,
  });
}

export async function kickMember(code, uid) {
  return tx(code, (t, room, ref) => {
    if (uid === room.adminUid) fail("Admin can't be kicked");
    const patch = { [`members.${uid}`]: deleteField(), [`banned.${uid}`]: true };
    TEAM_IDS.forEach((id) => { if (room.teams[id].owner === uid) patch[`teams.${id}.owner`] = null; });
    t.update(ref, patch);
  });
}

/* ============================== Phase changes ============================== */

function activatePatch(room) {
  const patch = {};
  let n = 0;
  TEAM_IDS.forEach((id) => {
    const on = !!room.teams[id].owner;
    if (on) n++;
    patch[`teams.${id}.active`] = on;
  });
  if (n === 0) fail('At least one franchise must be claimed');
  return patch;
}

export async function startRetention(code) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'lobby') fail('Already started');
    t.update(ref, { ...activatePatch(room), status: 'retention', sales: {}, saleLog: [], unsold: {} });
  });
}

export async function startAuctionPhase(code, players) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'lobby' && room.status !== 'retention') fail('Already started');
    const patch = room.status === 'lobby' ? { ...activatePatch(room), sales: {}, saleLog: [], unsold: {} } : {};
    const sales = room.status === 'retention' ? room.sales || {} : {};
    const queue = buildQueue(players, room.settings, new Set(Object.keys(sales)));
    t.update(ref, {
      ...patch,
      status: 'auction',
      queue,
      pos: -1,
      round: 'main',
      auction: { state: 'waiting', seq: 0 },
    });
  });
}

export const endAuction = (code) => updateDoc(roomRef(code), { status: 'ended' });
export const reopenAuction = (code) => updateDoc(roomRef(code), { status: 'auction' });

/* ============================== Retention ============================== */

export async function retainPlayer(code, players, uid, teamId, pid) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'retention') fail('Retention is locked');
    if (room.teams[teamId].owner !== uid && room.adminUid !== uid) fail('Not your team');
    if (room.sales?.[pid]) fail('Player already retained');
    const mine = Object.entries(room.sales || {})
      .filter(([, s]) => s.team === teamId && s.type === 'retained')
      .map(([p, s]) => ({ pid: p, at: s.at }));
    const capped = mine.filter((r) => isCapped(players[r.pid])).length;
    const uncapped = mine.length - capped;
    if (mine.length >= 6) fail('Max 6 retentions');
    if (isCapped(players[pid]) && capped >= 5) fail('Max 5 capped retentions');
    if (!isCapped(players[pid]) && uncapped >= 2) fail('Max 2 uncapped retentions');
    const list = [...mine, { pid, at: serverNow() }].sort((a, b) => a.at - b.at);
    const prices = retentionPrices(list, players, room.settings.retentionCosts);
    const total = Object.values(prices).reduce((a, b) => a + b, 0);
    if (total > room.settings.purse) fail('Not enough purse');
    const patch = {};
    list.forEach((r) => (patch[`sales.${r.pid}`] = { team: teamId, price: prices[r.pid], type: 'retained', at: r.at }));
    t.update(ref, patch);
  });
}

export async function releaseRetention(code, players, uid, teamId, pid) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'retention') fail('Retention is locked');
    if (room.teams[teamId].owner !== uid && room.adminUid !== uid) fail('Not your team');
    const list = Object.entries(room.sales || {})
      .filter(([p, s]) => s.team === teamId && s.type === 'retained' && p !== pid)
      .map(([p, s]) => ({ pid: p, at: s.at }))
      .sort((a, b) => a.at - b.at);
    const prices = retentionPrices(list, players, room.settings.retentionCosts);
    const patch = { [`sales.${pid}`]: deleteField() };
    list.forEach((r) => (patch[`sales.${r.pid}`] = { team: teamId, price: prices[r.pid], type: 'retained', at: r.at }));
    t.update(ref, patch);
  });
}

/* ============================== Auction engine ============================== */

const timer = (ms) => ({ timerStart: serverTimestamp(), duration: ms });

function biddingAuction(room, pid) {
  return {
    state: 'bidding',
    playerId: pid,
    bid: null,
    leader: null,
    history: [],
    rtm: null,
    result: null,
    seq: (room.auction?.seq || 0) + 1,
    ...timer(room.settings.timer * 1000),
  };
}

function advancePatch(room) {
  const q = room.queue || [];
  let pos = (room.pos ?? -1) + 1;
  while (pos < q.length && room.sales?.[q[pos]]) pos++;
  if (pos >= q.length) {
    return { pos: q.length, auction: { state: 'complete', seq: (room.auction?.seq || 0) + 1 } };
  }
  return { pos, [`unsold.${q[pos]}`]: deleteField(), auction: biddingAuction(room, q[pos]) };
}

function sellPatch(room, pid, team, price, type, extra = {}) {
  return {
    [`sales.${pid}`]: { team, price, type, at: serverNow(), ...extra },
    [`unsold.${pid}`]: deleteField(),
    saleLog: [...(room.saleLog || []), pid],
    auction: {
      ...room.auction,
      state: 'sold',
      result: { type: 'sold', team, price, via: type },
      rtm: null,
      ...timer(RESULT_SECONDS * 1000),
    },
  };
}

function unsoldPatch(room, pid) {
  return {
    [`unsold.${pid}`]: true,
    auction: { ...room.auction, state: 'unsold', result: { type: 'unsold' }, rtm: null, ...timer(RESULT_SECONDS * 1000) },
  };
}

function requireAuction(room) {
  if (room.status !== 'auction') fail('Auction is not running');
}

export async function startNext(code) {
  return tx(code, (t, room, ref) => {
    requireAuction(room);
    if (!['waiting', 'sold', 'unsold'].includes(room.auction.state)) fail('A player is already up');
    t.update(ref, advancePatch(room));
  });
}

export async function placeBid(code, players, uid, teamId, expectedPid, expectedAmount) {
  return tx(code, (t, room, ref) => {
    requireAuction(room);
    if (room.teams[teamId]?.owner !== uid) fail('Not your team');
    const a = room.auction;
    if (a.playerId !== expectedPid) fail('Player changed');
    const block = bidBlock(room, players, teamId, serverNow());
    if (block) fail(block);
    const amount = currentNextBid(room, players[a.playerId]);
    if (amount !== expectedAmount) fail('Someone bid first — try again');
    t.update(ref, {
      auction: {
        ...a,
        bid: amount,
        leader: teamId,
        history: [...(a.history || []), { team: teamId, amount, at: serverNow() }],
        ...timer(room.settings.timer * 1000),
      },
    });
  });
}

/** Called repeatedly by clients when the timer of the current phase has expired.
 *  Admin acts immediately, others only after ADMIN_GRACE_MS (fallback if admin is offline).
 *  Inside a transaction, so an expired phase is resolved exactly once. */
export async function tick(code, players, isAdmin) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'auction') return false;
    const a = room.auction;
    const end = endsAt(a);
    if (end == null) return false;
    if (serverNow() < end + (isAdmin ? 150 : ADMIN_GRACE_MS)) return false;
    const pid = a.playerId;
    switch (a.state) {
      case 'bidding': {
        if (a.bid == null) { t.update(ref, unsoldPatch(room, pid)); return true; }
        const rtmTeam = rtmCandidate(room, players, pid, a.leader, a.bid);
        if (rtmTeam) {
          t.update(ref, {
            auction: { ...a, state: 'rtm_offer', rtm: { team: rtmTeam, winner: a.leader, amount: a.bid }, ...timer(RTM_SECONDS * 1000) },
          });
        } else t.update(ref, sellPatch(room, pid, a.leader, a.bid, 'bought'));
        return true;
      }
      case 'rtm_offer':
        t.update(ref, sellPatch(room, pid, a.rtm.winner, a.rtm.amount, 'bought'));
        return true;
      case 'rtm_raise':
        t.update(ref, sellPatch(room, pid, a.rtm.team, a.rtm.amount, 'rtm'));
        return true;
      case 'rtm_match':
        t.update(ref, sellPatch(room, pid, a.rtm.winner, a.rtm.amount, 'bought'));
        return true;
      case 'sold':
      case 'unsold':
        t.update(ref, advancePatch(room));
        return true;
      default:
        return false;
    }
  });
}

/* ------------------------------ RTM ------------------------------ */

function rtmGuard(room, uid, state, role) {
  requireAuction(room);
  const a = room.auction;
  if (a.state !== state) fail('RTM window closed');
  const team = role === 'rtm' ? a.rtm.team : a.rtm.winner;
  if (room.teams[team]?.owner !== uid) fail('Not your decision');
  if (serverNow() >= endsAt(a)) fail("Time's up");
  return a;
}

export const rtmUse = (code, uid) => tx(code, (t, room, ref) => {
  const a = rtmGuard(room, uid, 'rtm_offer', 'rtm');
  t.update(ref, {
    auction: {
      ...a, state: 'rtm_raise',
      history: [...(a.history || []), { team: a.rtm.team, amount: a.rtm.amount, at: serverNow(), note: 'RTM used' }],
      ...timer(RTM_SECONDS * 1000),
    },
  });
});

export const rtmDecline = (code, uid) => tx(code, (t, room, ref) => {
  const a = rtmGuard(room, uid, 'rtm_offer', 'rtm');
  t.update(ref, sellPatch(room, a.playerId, a.rtm.winner, a.rtm.amount, 'bought'));
});

export const rtmRaise = (code, players, uid, amount) => tx(code, (t, room, ref) => {
  const a = rtmGuard(room, uid, 'rtm_raise', 'winner');
  if (amount <= a.rtm.amount) fail('Raise must be higher than the current bid');
  const block = purchaseBlock(teamStats(room, players, a.rtm.winner), players[a.playerId], amount);
  if (block) fail(block);
  t.update(ref, {
    auction: {
      ...a, state: 'rtm_match', bid: amount,
      rtm: { ...a.rtm, amount, raised: true },
      history: [...(a.history || []), { team: a.rtm.winner, amount, at: serverNow(), note: 'Final raise' }],
      ...timer(RTM_SECONDS * 1000),
    },
  });
});

export const rtmNoRaise = (code, uid) => tx(code, (t, room, ref) => {
  const a = rtmGuard(room, uid, 'rtm_raise', 'winner');
  t.update(ref, sellPatch(room, a.playerId, a.rtm.team, a.rtm.amount, 'rtm'));
});

export const rtmMatch = (code, players, uid) => tx(code, (t, room, ref) => {
  const a = rtmGuard(room, uid, 'rtm_match', 'rtm');
  const block = purchaseBlock(teamStats(room, players, a.rtm.team), players[a.playerId], a.rtm.amount);
  if (block) fail(block);
  t.update(ref, sellPatch(room, a.playerId, a.rtm.team, a.rtm.amount, 'rtm'));
});

export const rtmNoMatch = (code, uid) => tx(code, (t, room, ref) => {
  const a = rtmGuard(room, uid, 'rtm_match', 'rtm');
  t.update(ref, sellPatch(room, a.playerId, a.rtm.winner, a.rtm.amount, 'bought'));
});

/* ------------------------------ Admin controls ------------------------------ */

const TIMED = ['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match', 'sold', 'unsold'];

export const pauseAuction = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  if (!TIMED.includes(a.state)) fail('Nothing to pause');
  t.update(ref, {
    auction: { ...a, state: 'paused', pausedFrom: a.state, pausedRemaining: Math.max(0, endsAt(a) - serverNow()), timerStart: null, duration: null },
  });
});

export const resumeAuction = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  if (a.state !== 'paused') fail('Not paused');
  const min = a.pausedFrom === 'bidding' ? 8000 : 3000;
  t.update(ref, {
    auction: { ...a, state: a.pausedFrom, pausedFrom: null, pausedRemaining: null, ...timer(Math.max(min, a.pausedRemaining || 0)) },
  });
});

export const skipPlayer = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  const st = a.state === 'paused' ? a.pausedFrom : a.state;
  if (!['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match'].includes(st)) fail('No player is up for bidding');
  t.update(ref, unsoldPatch(room, a.playerId));
});

export const undoLastBid = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  const st = a.state === 'paused' ? a.pausedFrom : a.state;
  if (st !== 'bidding') fail('Can only undo bids while bidding');
  const hist = [...(a.history || [])];
  if (!hist.length) fail('No bids to undo');
  hist.pop();
  const prev = hist[hist.length - 1];
  const full = room.settings.timer * 1000;
  t.update(ref, {
    auction: {
      ...a, history: hist, bid: prev?.amount ?? null, leader: prev?.team ?? null,
      ...(a.state === 'paused' ? { pausedRemaining: full } : timer(full)),
    },
  });
});

export const undoLastSale = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const log = [...(room.saleLog || [])];
  const pid = log.pop();
  if (!pid) fail('No sale to undo');
  const q = [...(room.queue || [])];
  const insertAt = Math.min((room.pos ?? -1) + 1, q.length);
  q.splice(insertAt, 0, pid);
  const patch = { [`sales.${pid}`]: deleteField(), saleLog: log, queue: q };
  const a = room.auction;
  if (a.state === 'complete' || a.state === 'waiting') {
    patch.pos = insertAt - 1;
    patch.auction = { state: 'waiting', seq: (a.seq || 0) + 1 };
  } else if (a.state === 'sold' && a.playerId === pid) {
    patch.auction = { ...a, result: { type: 'undone' } };
  }
  t.update(ref, patch);
});

export const setTimerLength = (code, sec) => updateDoc(roomRef(code), { 'settings.timer': sec });

export const manualAssign = (code, pid, team, price) => tx(code, (t, room, ref) => {
  if (room.sales?.[pid]) fail('Player already belongs to a team (undo that sale first)');
  if (!room.teams[team]?.active) fail('Team not in auction');
  const a = room.auction;
  const isCurrent = a.playerId === pid && ['bidding', 'paused', 'rtm_offer', 'rtm_raise', 'rtm_match'].includes(a.state);
  if (isCurrent) {
    t.update(ref, sellPatch(room, pid, team, price, 'bought', { manual: true }));
  } else {
    t.update(ref, {
      [`sales.${pid}`]: { team, price, type: 'bought', at: serverNow(), manual: true },
      [`unsold.${pid}`]: deleteField(),
      saleLog: [...(room.saleLog || []), pid],
    });
  }
});

export const startAccelerated = (code, pids) => tx(code, (t, room, ref) => {
  requireAuction(room);
  if (!['complete', 'waiting'].includes(room.auction.state)) fail('Finish the current set first');
  if (!pids.length) fail('Pick at least one player');
  const patch = { queue: pids, pos: -1, round: 'accelerated', auction: { state: 'waiting', seq: (room.auction.seq || 0) + 1 } };
  pids.forEach((p) => (patch[`unsold.${p}`] = deleteField()));
  t.update(ref, patch);
});

export { GameError };
