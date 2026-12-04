import {
  TEAM_IDS, ROLES, CATEGORIES, SQUAD_MIN, SQUAD_MAX, OVERSEAS_MAX, MIN_SLOT_PRICE,
  MAIN_NATIONS, nationGroupFor,
} from './constants';
import { isOverseas, isCapped } from './players';
import { fmt, nextBidAmount } from './money';

/* ---------------- Team stats (derived from room.sales — single source of truth) ------------- */

export function teamStats(room, players, teamId) {
  const sales = room.sales || {};
  let spent = 0, count = 0, overseas = 0, retained = 0, rtmUsed = 0;
  const squad = [];
  for (const [pid, s] of Object.entries(sales)) {
    if (s.team !== teamId) continue;
    const p = players?.[pid];
    spent += s.price;
    count++;
    if (p && isOverseas(p)) overseas++;
    if (s.type === 'retained') retained++;
    if (s.type === 'rtm') rtmUsed++;
    squad.push({ ...(p || { id: pid, name: pid }), price: s.price, type: s.type, at: s.at });
  }
  const purse = room.settings.purse;
  const rtmTotal = room.settings.mode === 'mega' ? Math.max(0, 6 - retained) : 0;
  return {
    teamId, spent, count, overseas, retained, squad,
    purseLeft: purse - spent,
    slotsLeft: SQUAD_MAX - count,
    rtmTotal, rtmLeft: Math.max(0, rtmTotal - rtmUsed),
  };
}

export const activeTeams = (room) => TEAM_IDS.filter((t) => room.teams?.[t]?.active);
export const teamsOwnedBy = (room, uid) => TEAM_IDS.filter((t) => room.teams?.[t]?.owner === uid);

/* Returns null if team can buy player at `amount`, otherwise a human readable reason. */
export function purchaseBlock(stats, player, amount) {
  if (stats.count >= SQUAD_MAX) return `Squad full (${SQUAD_MAX} players)`;
  if (isOverseas(player) && stats.overseas >= OVERSEAS_MAX) return `Overseas limit reached (${OVERSEAS_MAX})`;
  const remainingMinSlots = Math.max(0, SQUAD_MIN - (stats.count + 1));
  const reserve = remainingMinSlots * MIN_SLOT_PRICE;
  if (stats.purseLeft - amount < reserve)
    return amount > stats.purseLeft
      ? 'Not enough purse'
      : `Must keep ${fmt(reserve)} for ${remainingMinSlots} more slots`;
  return null;
}

export function currentNextBid(room, player) {
  return nextBidAmount(room.auction?.bid ?? null, player?.basePrice ?? 0);
}

export function bidBlock(room, players, teamId, now) {
  const a = room.auction || {};
  const t = room.teams?.[teamId];
  if (!t?.active) return 'Team not in auction';
  if (a.state === 'paused') return 'Auction paused';
  if (a.state !== 'bidding') return 'Bidding closed';
  if (now != null && endsAt(a) != null && now >= endsAt(a)) return "Time's up";
  if (a.leader === teamId) return "You're the highest bidder";
  const player = players?.[a.playerId];
  if (!player) return 'Loading…';
  return purchaseBlock(teamStats(room, players, teamId), player, currentNextBid(room, player));
}

export function customBidBlock(room, players, teamId, amount, now) {
  if (room.settings?.customBidsEnabled === false) return 'Custom bids are disabled';
  const a = room.auction || {};
  const t = room.teams?.[teamId];
  if (!t?.active) return 'Team not in auction';
  if (a.customBid) return 'A custom bid request is pending';
  if (a.state === 'paused') return 'Auction paused';
  if (a.state !== 'bidding') return 'Bidding closed';
  if (now != null && endsAt(a) != null && now >= endsAt(a)) return "Time's up";
  if (a.leader === teamId) return "You're already the highest bidder";
  const player = players?.[a.playerId];
  if (!player) return 'Loading…';
  if (amount == null || isNaN(amount) || amount <= 0) return 'Enter a valid bid amount';
  if (a.bid != null && amount <= a.bid) return `Must be higher than ${fmt(a.bid)}`;
  if (a.bid == null && amount < player.basePrice) return `Must be at least base price (${fmt(player.basePrice)})`;
  return purchaseBlock(teamStats(room, players, teamId), player, amount);
}

/* ---------------- Timer ---------------- */

export function effectiveTimerSeconds(settings) {
  return settings?.acceleratedMode ? 10 : (settings?.timer ?? 30);
}

export function endsAt(auction) {
  if (!auction?.timerStart || auction.duration == null) return null;
  const start = typeof auction.timerStart.toMillis === 'function' ? auction.timerStart.toMillis() : auction.timerStart;
  return start + auction.duration;
}

/* ---------------- Sets & queue ---------------- */

export function setKeyFor(player, settings) {
  if (settings.marqueeFirst && player.tier === 'Marquee') return 'Marquee';
  if (settings.setMode === 'category') return player.category;
  return `${isCapped(player) ? 'Capped' : 'Uncapped'} ${player.role}`;
}

export function defaultSetOrder(setMode) {
  const base = setMode === 'category'
    ? [...CATEGORIES]
    : [...ROLES.map((r) => `Capped ${r}`), ...ROLES.map((r) => `Uncapped ${r}`)];
  return ['Marquee', ...base];
}

export function effectiveSetOrder(settings) {
  const def = defaultSetOrder(settings.setMode);
  const custom = (settings.setOrder || []).filter((k) => def.includes(k));
  return [...custom, ...def.filter((k) => !custom.includes(k))];
}

function shuffleArr(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildQueue(players, settings, excludeIds = new Set()) {
  const order = effectiveSetOrder(settings);
  const buckets = {};
  Object.values(players)
    .filter((p) => !excludeIds.has(p.id))
    .sort((a, b) => b.basePrice - a.basePrice || a.id.localeCompare(b.id))
    .forEach((p) => {
      const k = setKeyFor(p, settings);
      (buckets[k] ||= []).push(p.id);
    });
  const queue = [];
  for (const k of order) {
    if (!buckets[k]) continue;
    queue.push(...(settings.shuffle ? shuffleArr(buckets[k]) : buckets[k]));
  }
  return queue;
}

export function isEligibleInQueue(room, pid) {
  return !room.sales?.[pid] && !room.removed?.[pid];
}

export function shouldAutoSkipZeroInterest(room, pid) {
  return Boolean(
    room.round === 'main' &&
    room.settings?.skipZeroInterest !== false &&
    room.interestActive &&
    (room.interestCounts?.[pid] || 0) === 0,
  );
}

/* ---------------- Grouping (Set / State / Nation) ---------------- */

export function groupPlayers(list, mode, settings) {
  const buckets = {};
  for (const p of list) {
    let key;
    if (mode === 'set') {
      key = setKeyFor(p, settings);
    } else if (mode === 'state') {
      if (p.country !== 'India') continue;
      key = p.state || 'Other Domestic';
    } else {
      key = nationGroupFor(p.country);
    }
    (buckets[key] ||= []).push(p);
  }

  let keys;
  if (mode === 'set') {
    const order = effectiveSetOrder(settings);
    keys = [
      ...order.filter((k) => buckets[k]),
      ...Object.keys(buckets).filter((k) => !order.includes(k)).sort(),
    ];
  } else if (mode === 'state') {
    keys = Object.keys(buckets).sort((a, b) => {
      if (a === 'Other Domestic') return 1;
      if (b === 'Other Domestic') return -1;
      return a.localeCompare(b);
    });
  } else {
    const order = [...MAIN_NATIONS, 'Associates'];
    keys = order.filter((k) => buckets[k]);
  }

  return keys.map((key) => ({ key, items: buckets[key] }));
}

/* ---------------- RTM ---------------- */

export function rtmCandidate(room, players, playerId, winner, amount) {
  if (room.settings.mode !== 'mega') return null;
  const p = players?.[playerId];
  const prev = p?.previousTeam;
  if (!prev || prev === winner || !room.teams?.[prev]?.active) return null;
  const stats = teamStats(room, players, prev);
  if (stats.rtmLeft <= 0) return null;
  if (purchaseBlock(stats, p, amount)) return null;
  return prev;
}

/* ---------------- Retention ---------------- */

export function retentionPrices(retainedSorted, players, costs) {
  // retainedSorted: [{pid, at}] sorted by time. Returns {pid: price}
  let c = 0;
  const out = {};
  for (const r of retainedSorted) {
    if (isCapped(players[r.pid])) out[r.pid] = costs.capped[c++] ?? costs.capped[costs.capped.length - 1];
    else out[r.pid] = costs.uncapped;
  }
  return out;
}
