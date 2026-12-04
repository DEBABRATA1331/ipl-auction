import {
  doc, setDoc, getDoc, updateDoc, runTransaction, serverTimestamp, deleteField,
} from 'firebase/firestore';
import { db } from '../firebase';
import { serverNow } from './clock';
import { TEAM_IDS, DEFAULT_SETTINGS, RTM_SECONDS, RESULT_SECONDS, ADMIN_GRACE_MS } from './constants';
import {
  teamStats, purchaseBlock, bidBlock, customBidBlock, currentNextBid, endsAt,
  buildQueue, rtmCandidate, retentionPrices, defaultSetOrder, effectiveTimerSeconds,
  isEligibleInQueue, shouldAutoSkipZeroInterest,
} from './rules';
import { isCapped } from './players';

const roomRef = (code) => doc(db, 'rooms', code);
const playersRef = (code) => doc(db, 'rooms', code, 'data', 'players');
const interestRef = (code, teamId) => doc(db, 'rooms', code, 'interests', teamId);

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

async function tx(code, fn) {
  return runTransaction(db, async (t) => {
    const snap = await t.get(roomRef(code));
    if (!snap.exists()) fail('Room not found');
    return fn(t, snap.data(), roomRef(code));
  });
}

const noticeObj = (message) => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  message,
  at: serverNow(),
});

function sanitizeAuction(a) {
  if (!a) return { state: 'waiting', seq: 0 };
  const start = a.timerStart && typeof a.timerStart.toMillis === 'function' ? a.timerStart.toMillis() : (a.timerStart ?? null);
  return { ...a, timerStart: start };
}

function pushUndo(room, label) {
  const entry = {
    label,
    queue: room.queue || [],
    pos: room.pos ?? -1,
    round: room.round || 'main',
    unsold: room.unsold || {},
    removed: room.removed || {},
    sales: room.sales || {},
    saleLog: room.saleLog || [],
    auction: sanitizeAuction(room.auction),
  };
  return [...(room.adminUndo || []), entry].slice(-5);
}

/* ============================== Rooms & lobby ============================== */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export async function createRoom(uid, adminName, roomName, players, source = '2026-27 Pool (385)') {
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
      settings: { ...DEFAULT_SETTINGS, setOrder: defaultSetOrder('role'), playerSource: source, playerCount: Object.keys(players).length },
      members: { [uid]: { name: adminName, joinedAt: Date.now() } },
      banned: {},
      teams,
      sales: {},
      saleLog: [],
      unsold: {},
      removed: {},
      interestCounts: {},
      interestSaved: {},
      interestActive: false,
      interestLocked: false,
      notice: null,
      adminUndo: [],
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

export const setTeamOwner = (code, teamId, uid) =>
  updateDoc(roomRef(code), { [`teams.${teamId}.owner`]: uid || null });

export const updateSettings = (code, partial, noticeMsg = null) => {
  const patch = {};
  Object.entries(partial).forEach(([k, v]) => (patch[`settings.${k}`] = v));
  if (noticeMsg) patch.notice = noticeObj(noticeMsg);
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
    const name = room.members?.[uid]?.name || 'a player';
    const patch = { [`members.${uid}`]: deleteField(), [`banned.${uid}`]: true, notice: noticeObj(`Admin removed ${name} from the room`) };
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
    t.update(ref, { ...activatePatch(room), status: 'retention', sales: {}, saleLog: [], unsold: {}, removed: {} });
  });
}

export async function startInterestPhase(code) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'lobby' && room.status !== 'retention') fail('Cannot open interest phase now');
    const patch = room.status === 'lobby' ? { ...activatePatch(room), sales: {}, saleLog: [], unsold: {}, removed: {} } : {};
    t.update(ref, {
      ...patch,
      status: 'interest',
      interestActive: true,
      interestLocked: false,
      notice: noticeObj('Interest List phase open — tick the players you want'),
    });
  });
}

export const setInterestLock = (code, locked) =>
  updateDoc(roomRef(code), {
    interestLocked: locked,
    notice: noticeObj(locked ? 'Admin locked interest lists' : 'Admin unlocked interest lists'),
  });

export async function startAuctionPhase(code, players, { lockInterest = false } = {}) {
  return tx(code, (t, room, ref) => {
    if (!['lobby', 'retention', 'interest'].includes(room.status)) fail('Already started');
    const fromLobby = room.status === 'lobby';
    const sales = fromLobby ? {} : (room.sales || {});
    const queue = buildQueue(players, room.settings, new Set(Object.keys(sales)));
    const hasAnyInterest = Object.keys(room.interestCounts || {}).length > 0;
    const interestActive = lockInterest ? hasAnyInterest : false;

    const baseRoom = {
      ...room,
      ...(fromLobby ? { sales: {}, unsold: {}, removed: {} } : {}),
      queue,
      pos: -1,
      round: 'main',
      interestActive,
    };

    // Find the first eligible player immediately so the auction starts live when admin chooses to start.
    let pos = 0;
    const skippedIds = [];
    while (pos < queue.length) {
      const pid = queue[pos];
      if (!isEligibleInQueue(baseRoom, pid)) {
        pos++;
        continue;
      }
      if (shouldAutoSkipZeroInterest(baseRoom, pid)) {
        skippedIds.push(pid);
        pos++;
        continue;
      }
      break;
    }

    const firstAuction = pos < queue.length
      ? biddingAuction(baseRoom, queue[pos])
      : { state: 'complete', seq: 1 };

    const patch = {
      ...(fromLobby ? { ...activatePatch(room), sales: {}, saleLog: [], removed: {} } : {}),
      status: 'auction',
      ...(lockInterest ? { interestLocked: true, interestActive } : {}),
      queue,
      pos: pos < queue.length ? pos : queue.length,
      round: 'main',
      auction: firstAuction,
      notice: noticeObj('Auction started!'),
    };

    if (fromLobby) {
      patch.unsold = Object.fromEntries(skippedIds.map((id) => [id, true]));
    } else {
      skippedIds.forEach((id) => { patch[`unsold.${id}`] = true; });
      if (pos < queue.length && room.unsold?.[queue[pos]]) {
        patch[`unsold.${queue[pos]}`] = deleteField();
      }
    }

    t.update(ref, patch);
  });
}

export const lockInterestAndStartAuction = (code, players) =>
  startAuctionPhase(code, players, { lockInterest: true });

export const endAuction = (code) => updateDoc(roomRef(code), { status: 'ended' });
export const reopenAuction = (code) => updateDoc(roomRef(code), { status: 'auction' });

/* ============================== Interest Lists ============================== */

export async function saveTeamInterest(code, teamId, newPidsMap, uid) {
  return runTransaction(db, async (t) => {
    const rSnap = await t.get(roomRef(code));
    if (!rSnap.exists()) fail('Room not found');
    const iSnap = await t.get(interestRef(code, teamId));
    const room = rSnap.data();

    if (room.teams?.[teamId]?.owner !== uid && room.adminUid !== uid) fail('Not your team');
    if (room.status === 'interest' && room.interestLocked && uid !== room.adminUid) {
      fail('Interest lists are locked by the admin');
    }

    const oldPids = iSnap.exists() ? (iSnap.data().pids || {}) : {};
    let finalPids = {};

    if (room.status === 'auction') {
      const q = room.queue || [];
      const pos = room.pos ?? -1;
      const currentPid = room.auction?.playerId;
      const upcomingSet = new Set(q.slice(pos + 1));
      const editable = new Set();
      for (const pid of upcomingSet) {
        if (!room.sales?.[pid] && !room.removed?.[pid] && pid !== currentPid) editable.add(pid);
      }
      for (const pid of Object.keys(room.unsold || {})) {
        if (!room.sales?.[pid] && !room.removed?.[pid] && pid !== currentPid) editable.add(pid);
      }
      // Preserve existing choices for non-editable players; apply new choices for upcoming/unsold players.
      for (const pid of Object.keys(oldPids)) {
        if (oldPids[pid] && !editable.has(pid)) finalPids[pid] = true;
      }
      for (const pid of editable) {
        if (newPidsMap[pid]) finalPids[pid] = true;
      }
    } else {
      for (const [pid, val] of Object.entries(newPidsMap || {})) {
        if (val) finalPids[pid] = true;
      }
    }

    const counts = { ...(room.interestCounts || {}) };
    const allKeys = new Set([...Object.keys(oldPids), ...Object.keys(finalPids)]);
    for (const pid of allKeys) {
      const was = Boolean(oldPids[pid]);
      const now = Boolean(finalPids[pid]);
      if (was === now) continue;
      const next = Math.max(0, (counts[pid] || 0) + (now ? 1 : -1));
      if (next === 0) delete counts[pid];
      else counts[pid] = next;
    }

    const count = Object.keys(finalPids).length;
    t.set(interestRef(code, teamId), { pids: finalPids, updatedAt: serverNow() });
    t.update(roomRef(code), {
      interestCounts: counts,
      [`interestSaved.${teamId}`]: { count, at: serverNow() },
    });
    return count;
  });
}

export async function findSingleInterestedTeam(code, activeTeamIds, pid) {
  const snaps = await Promise.all(activeTeamIds.map((t) => getDoc(interestRef(code, t)).then((s) => [t, s])));
  const hits = snaps.filter(([, s]) => s.exists() && s.data().pids?.[pid]).map(([t]) => t);
  return hits.length === 1 ? hits[0] : null;
}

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
    customBid: null,
    result: null,
    seq: (room.auction?.seq || 0) + 1,
    ...timer(effectiveTimerSeconds(room.settings) * 1000),
  };
}

function advancePatch(room) {
  const q = room.queue || [];
  let pos = (room.pos ?? -1) + 1;
  const skippedUnsold = {};
  while (pos < q.length) {
    const pid = q[pos];
    if (!isEligibleInQueue(room, pid)) {
      pos++;
      continue;
    }
    if (shouldAutoSkipZeroInterest(room, pid)) {
      skippedUnsold[`unsold.${pid}`] = true;
      pos++;
      continue;
    }
    break;
  }
  if (pos >= q.length) {
    return { ...skippedUnsold, pos: q.length, auction: { state: 'complete', seq: (room.auction?.seq || 0) + 1 } };
  }
  return {
    ...skippedUnsold,
    pos,
    [`unsold.${q[pos]}`]: deleteField(),
    auction: biddingAuction(room, q[pos]),
  };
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
      customBid: null,
      ...timer(RESULT_SECONDS * 1000),
    },
  };
}

function unsoldPatch(room, pid) {
  return {
    [`unsold.${pid}`]: true,
    auction: { ...room.auction, state: 'unsold', result: { type: 'unsold' }, rtm: null, customBid: null, ...timer(RESULT_SECONDS * 1000) },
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
        ...timer(effectiveTimerSeconds(room.settings) * 1000),
      },
    });
  });
}

/* ------------------------------ Custom bids ------------------------------ */

export async function requestCustomBid(code, players, uid, teamId, expectedPid, amount) {
  return tx(code, (t, room, ref) => {
    requireAuction(room);
    if (room.teams[teamId]?.owner !== uid) fail('Not your team');
    const a = room.auction;
    if (a.playerId !== expectedPid) fail('Player changed');
    const block = customBidBlock(room, players, teamId, amount, serverNow());
    if (block) fail(block);

    const reqId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (room.settings?.customBidsAutoApprove) {
      t.update(ref, {
        auction: {
          ...a,
          bid: amount,
          leader: teamId,
          history: [...(a.history || []), { team: teamId, amount, at: serverNow(), note: 'Custom bid' }],
          customBidFeedback: { id: reqId, status: 'approved', team: teamId, uid, amount },
          ...timer(effectiveTimerSeconds(room.settings) * 1000),
        },
        notice: noticeObj(`${teamId} placed a custom bid`),
      });
      return 'auto';
    }

    t.update(ref, {
      auction: {
        ...a,
        state: 'paused',
        pausedFrom: 'bidding',
        pausedRemaining: Math.max(0, endsAt(a) - serverNow()),
        timerStart: null,
        duration: null,
        customBid: { id: reqId, team: teamId, uid, amount, requestedAt: serverNow() },
      },
    });
    return 'pending';
  });
}

export async function approveCustomBid(code, players) {
  return tx(code, (t, room, ref) => {
    requireAuction(room);
    const a = room.auction;
    const req = a.customBid;
    if (!req) fail('No pending custom bid');
    const player = players?.[a.playerId];
    if (!player) fail('Player not found');
    const block = purchaseBlock(teamStats(room, players, req.team), player, req.amount);
    if (block) fail(block);

    t.update(ref, {
      adminUndo: pushUndo(room, `Approve ${req.team} custom bid`),
      auction: {
        ...a,
        state: 'bidding',
        pausedFrom: null,
        pausedRemaining: null,
        customBid: null,
        bid: req.amount,
        leader: req.team,
        history: [...(a.history || []), { team: req.team, amount: req.amount, at: serverNow(), note: 'Custom bid' }],
        customBidFeedback: { id: req.id, status: 'approved', team: req.team, uid: req.uid, amount: req.amount },
        ...timer(effectiveTimerSeconds(room.settings) * 1000),
      },
      notice: noticeObj(`Admin approved ${req.team}'s custom bid`),
    });
  });
}

export async function rejectCustomBid(code) {
  return tx(code, (t, room, ref) => {
    requireAuction(room);
    const a = room.auction;
    const req = a.customBid;
    if (!req) fail('No pending custom bid');
    const rem = Math.max(2000, a.pausedRemaining || 0);
    t.update(ref, {
      adminUndo: pushUndo(room, `Reject ${req.team} custom bid`),
      auction: {
        ...a,
        state: a.pausedFrom || 'bidding',
        pausedFrom: null,
        pausedRemaining: null,
        customBid: null,
        customBidFeedback: { id: req.id, status: 'rejected', team: req.team, uid: req.uid, amount: req.amount },
        ...timer(rem),
      },
      notice: noticeObj(`Admin rejected ${req.team}'s custom bid`),
    });
  });
}

/** Called repeatedly by clients when the timer of the current phase has expired.
 *  Admin acts immediately, others only after ADMIN_GRACE_MS (fallback if admin is offline).
 *  Inside a transaction, so an expired phase is resolved exactly once. */
export async function tick(code, players, isAdmin, singleTeam = null) {
  return tx(code, (t, room, ref) => {
    if (room.status !== 'auction') return false;
    const a = room.auction;
    const end = endsAt(a);
    if (end == null) return false;
    if (serverNow() < end + (isAdmin ? 150 : ADMIN_GRACE_MS)) return false;
    const pid = a.playerId;
    switch (a.state) {
      case 'bidding': {
        if (a.bid == null) {
          if (
            room.settings?.autoSellSingleInterest &&
            (room.interestCounts?.[pid] || 0) === 1 &&
            singleTeam &&
            room.teams?.[singleTeam]?.active &&
            players?.[pid] &&
            !purchaseBlock(teamStats(room, players, singleTeam), players[pid], players[pid].basePrice)
          ) {
            t.update(ref, {
              ...sellPatch(room, pid, singleTeam, players[pid].basePrice, 'bought', { autoSold: true }),
              notice: noticeObj(`${players[pid].name} auto-sold to ${singleTeam} at base price`),
            });
            return true;
          }
          t.update(ref, unsoldPatch(room, pid));
          return true;
        }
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
    adminUndo: pushUndo(room, 'Pause auction'),
    auction: { ...a, state: 'paused', pausedFrom: a.state, pausedRemaining: Math.max(0, endsAt(a) - serverNow()), timerStart: null, duration: null },
    notice: noticeObj('Admin paused the auction'),
  });
});

export const resumeAuction = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  if (a.state !== 'paused') fail('Not paused');
  if (a.customBid) fail('Approve or reject the pending custom bid first');
  const min = a.pausedFrom === 'bidding' ? 5000 : 3000;
  t.update(ref, {
    adminUndo: pushUndo(room, 'Resume auction'),
    auction: { ...a, state: a.pausedFrom, pausedFrom: null, pausedRemaining: null, ...timer(Math.max(min, a.pausedRemaining || 0)) },
    notice: noticeObj('Admin resumed the auction'),
  });
});

export const skipPlayer = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  const st = a.state === 'paused' ? a.pausedFrom : a.state;
  if (!['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match'].includes(st)) fail('No player is up for bidding');
  t.update(ref, {
    adminUndo: pushUndo(room, 'Mark current player unsold'),
    ...unsoldPatch(room, a.playerId),
    notice: noticeObj('Admin marked current player unsold'),
  });
});

export const advanceCurrentNow = (code, players) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  const st = a.state === 'paused' ? a.pausedFrom : a.state;
  if (a.state === 'sold' || a.state === 'unsold') {
    t.update(ref, {
      adminUndo: pushUndo(room, 'Advance to next player'),
      ...advancePatch(room),
      notice: noticeObj('Admin advanced to the next player'),
    });
    return;
  }
  if (st !== 'bidding') fail('No active bidding to advance');
  const pid = a.playerId;
  if (a.bid == null) {
    t.update(ref, {
      adminUndo: pushUndo(room, 'Advance (mark unsold)'),
      ...unsoldPatch(room, pid),
      notice: noticeObj('Admin ended lot — UNSOLD'),
    });
    return;
  }
  const rtmTeam = rtmCandidate(room, players, pid, a.leader, a.bid);
  if (rtmTeam) {
    t.update(ref, {
      adminUndo: pushUndo(room, 'Advance to RTM'),
      auction: { ...a, state: 'rtm_offer', pausedFrom: null, pausedRemaining: null, customBid: null, rtm: { team: rtmTeam, winner: a.leader, amount: a.bid }, ...timer(RTM_SECONDS * 1000) },
      notice: noticeObj(`Admin advanced lot — RTM offered to ${rtmTeam}`),
    });
  } else {
    t.update(ref, {
      adminUndo: pushUndo(room, `Advance (sold to ${a.leader})`),
      ...sellPatch(room, pid, a.leader, a.bid, 'bought'),
      notice: noticeObj(`Admin sold player to ${a.leader}`),
    });
  }
});

export const nextPlayerNow = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const a = room.auction;
  const st = a.state === 'paused' ? a.pausedFrom : a.state;
  const adv = advancePatch(room);
  if (['bidding', 'rtm_offer', 'rtm_raise', 'rtm_match'].includes(st)) {
    t.update(ref, {
      adminUndo: pushUndo(room, 'Next player (skip current)'),
      ...adv,
      [`unsold.${a.playerId}`]: true,
      notice: noticeObj('Admin skipped to next player'),
    });
    return;
  }
  if (['waiting', 'sold', 'unsold'].includes(a.state)) {
    t.update(ref, {
      adminUndo: pushUndo(room, 'Next player'),
      ...adv,
      notice: noticeObj('Admin loaded next player'),
    });
    return;
  }
  fail('Cannot skip right now');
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
  const full = effectiveTimerSeconds(room.settings) * 1000;
  t.update(ref, {
    adminUndo: pushUndo(room, 'Undo last bid'),
    auction: {
      ...a, history: hist, bid: prev?.amount ?? null, leader: prev?.team ?? null,
      ...(a.state === 'paused' ? { pausedRemaining: full } : timer(full)),
    },
    notice: noticeObj('Admin undid the last bid'),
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
  const patch = {
    adminUndo: pushUndo(room, 'Undo last sale'),
    [`sales.${pid}`]: deleteField(),
    saleLog: log,
    queue: q,
    notice: noticeObj('Admin undid the last sale'),
  };
  const a = room.auction;
  if (a.state === 'complete' || a.state === 'waiting') {
    patch.pos = insertAt - 1;
    patch.auction = { state: 'waiting', seq: (a.seq || 0) + 1 };
  } else if (a.state === 'sold' && a.playerId === pid) {
    patch.auction = { ...a, result: { type: 'undone' } };
  }
  t.update(ref, patch);
});

export const setTimerLength = (code, sec) =>
  updateDoc(roomRef(code), { 'settings.timer': sec, notice: noticeObj(`Admin set bid timer to ${sec}s`) });

export const manualAssign = (code, pid, team, price) => tx(code, (t, room, ref) => {
  if (room.sales?.[pid]) fail('Player already belongs to a team (undo that sale first)');
  if (!room.teams[team]?.active) fail('Team not in auction');
  const a = room.auction;
  const isCurrent = a.playerId === pid && ['bidding', 'paused', 'rtm_offer', 'rtm_raise', 'rtm_match'].includes(a.state);
  const undo = pushUndo(room, `Manual assign to ${team}`);
  if (isCurrent) {
    t.update(ref, {
      adminUndo: undo,
      ...sellPatch(room, pid, team, price, 'bought', { manual: true }),
      notice: noticeObj(`Admin assigned player to ${team}`),
    });
  } else {
    t.update(ref, {
      adminUndo: undo,
      [`sales.${pid}`]: { team, price, type: 'bought', at: serverNow(), manual: true },
      [`unsold.${pid}`]: deleteField(),
      saleLog: [...(room.saleLog || []), pid],
      notice: noticeObj(`Admin assigned player to ${team}`),
    });
  }
});

export const startAccelerated = (code, pids) => tx(code, (t, room, ref) => {
  requireAuction(room);
  if (!['complete', 'waiting'].includes(room.auction.state)) fail('Finish the current set first');
  if (!pids.length) fail('Pick at least one player');
  const patch = {
    adminUndo: pushUndo(room, `Start accelerated round (${pids.length})`),
    queue: pids,
    pos: -1,
    round: 'accelerated',
    auction: { state: 'waiting', seq: (room.auction.seq || 0) + 1 },
    notice: noticeObj(`Admin started Accelerated Round with ${pids.length} player(s)`),
  };
  pids.forEach((p) => (patch[`unsold.${p}`] = deleteField()));
  t.update(ref, patch);
});

/* ------------------------------ Queue bulk actions & Undo ------------------------------ */

export const queueBulkAction = (code, pids, action) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const targetSet = new Set(pids);
  if (!targetSet.size) fail('Select at least one player');
  const q = room.queue || [];
  const pos = room.pos ?? -1;
  const prefix = q.slice(0, pos + 1);
  const upcoming = q.slice(pos + 1);
  const affected = upcoming.filter((id) => targetSet.has(id));
  if (!affected.length) fail('None of the selected players are in the upcoming queue');
  const rest = upcoming.filter((id) => !targetSet.has(id));

  let newUpcoming;
  const patch = {};
  let msg;
  const n = affected.length;
  const plural = `${n} player${n === 1 ? '' : 's'}`;

  if (action === 'unsold') {
    newUpcoming = rest;
    affected.forEach((id) => (patch[`unsold.${id}`] = true));
    msg = `Admin marked ${plural} unsold`;
  } else if (action === 'move_end') {
    newUpcoming = [...rest, ...affected];
    msg = `Admin moved ${plural} to end of queue`;
  } else if (action === 'bring_next') {
    newUpcoming = [...affected, ...rest];
    msg = `Admin moved ${plural} to front of queue`;
  } else if (action === 'remove') {
    newUpcoming = rest;
    affected.forEach((id) => {
      patch[`unsold.${id}`] = deleteField();
      patch[`removed.${id}`] = true;
    });
    msg = `Admin removed ${plural} from auction`;
  } else {
    fail('Unknown queue action');
  }

  t.update(ref, {
    adminUndo: pushUndo(room, msg),
    queue: [...prefix, ...newUpcoming],
    ...patch,
    notice: noticeObj(msg),
  });
});

export const reorderQueue = (code, newUpcomingPids) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const q = room.queue || [];
  const pos = room.pos ?? -1;
  const prefix = q.slice(0, pos + 1);
  const msg = 'Admin reordered the auction queue';
  t.update(ref, {
    adminUndo: pushUndo(room, msg),
    queue: [...prefix, ...newUpcomingPids],
    notice: noticeObj(msg),
  });
});

export const undoLastAdminAction = (code) => tx(code, (t, room, ref) => {
  requireAuction(room);
  const stack = [...(room.adminUndo || [])];
  const snap = stack.pop();
  if (!snap) fail('Nothing to undo');
  const restA = { ...(snap.auction || { state: 'waiting', seq: 0 }) };
  if (TIMED.includes(restA.state)) {
    const ms = restA.duration || effectiveTimerSeconds(room.settings) * 1000;
    Object.assign(restA, timer(ms));
  }
  t.update(ref, {
    adminUndo: stack,
    queue: snap.queue,
    pos: snap.pos,
    round: snap.round,
    unsold: snap.unsold,
    removed: snap.removed,
    sales: snap.sales,
    saleLog: snap.saleLog,
    auction: restA,
    notice: noticeObj(`Admin undid: ${snap.label}`),
  });
});

export { GameError };
