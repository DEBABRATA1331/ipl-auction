import Papa from 'papaparse';
import { ROLES, CATEGORIES, TIERS, TEAM_IDS } from './constants';
import { parseMoney } from './money';

export function defaultBasePrice(category, tier) {
  switch (category) {
    case 'Indian Capped':
      return tier === 'Marquee' ? 200 : 100;
    case 'Overseas':
      return tier === 'Marquee' ? 200 : tier === 'Semi' ? 100 : 75;
    case 'Domestic-IPL':
      return 100;
    default:
      return 30;
  }
}

export const isOverseas = (p) => p?.category === 'Overseas';
export const isCapped = (p) => p?.category === 'Indian Capped' || p?.category === 'Overseas';

function fuzzy(value, list, fallback) {
  if (!value) return fallback;
  const v = String(value).trim().toLowerCase().replace(/[\s_-]/g, '');
  const aliases = {
    wk: 'WK-Batter', wicketkeeper: 'WK-Batter', wkbatter: 'WK-Batter', keeper: 'WK-Batter',
    batsman: 'Batter', bat: 'Batter', finisher: 'Batter',
    allrounder: 'All-rounder', ar: 'All-rounder', 'batter/spin': 'All-rounder',
    paceallrounder: 'All-rounder', spinallrounder: 'All-rounder',
    spinner: 'Spin', fast: 'Pace', pacer: 'Pace', seam: 'Pace', bowler: 'Pace',
    capped: 'Indian Capped', indian: 'Indian Capped', indiancapped: 'Indian Capped', foreign: 'Overseas',
    uncapped: 'Domestic-Uncapped', domestic: 'Domestic-IPL',
    domesticipl: 'Domestic-IPL', domesticuncapped: 'Domestic-Uncapped',
    semimarquee: 'Semi',
    other: 'Others',
  };
  const hit = list.find((x) => x.toLowerCase().replace(/[\s_-]/g, '') === v);
  if (hit) return hit;
  if (aliases[v] && list.includes(aliases[v])) return aliases[v];
  return fallback;
}

export function normalisePlayer(raw, idx) {
  const get = (...keys) => {
    for (const k of Object.keys(raw)) {
      if (keys.includes(k.trim().toLowerCase().replace(/[\s_]/g, ''))) return raw[k];
    }
    return undefined;
  };
  const name = String(get('name', 'player', 'playername') || '').trim();
  if (!name) return null;
  const category = fuzzy(get('category', 'type'), CATEGORIES, 'Domestic-Uncapped');
  const tier = fuzzy(get('tier', 'set'), TIERS, 'Others');
  const prevRaw = String(get('previousteam', 'prevteam', 'team', 'previous') || '').trim().toUpperCase();
  const previousTeam = TEAM_IDS.includes(prevRaw) ? prevRaw : prevRaw === 'KXIP' ? 'PBKS' : '';
  return {
    id: `p${String(idx + 1).padStart(3, '0')}`,
    name,
    country: String(get('country', 'nationality') || 'India').trim(),
    role: fuzzy(get('role', 'speciality', 'specialism'), ROLES, 'Batter'),
    category,
    tier,
    basePrice: parseMoney(get('baseprice', 'base', 'price')) ?? defaultBasePrice(category, tier),
    previousTeam,
    state: String(get('state', 'association', 'domesticstate') || '').trim(),
  };
}

export function toPlayerMap(rows) {
  const out = {};
  rows.map(normalisePlayer).filter(Boolean).forEach((p) => (out[p.id] = p));
  return out;
}

export function parsePlayerFile(text, filename = '') {
  const trimmed = text.trim();
  if (filename.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const data = JSON.parse(trimmed);
    return toPlayerMap(Array.isArray(data) ? data : data.players || Object.values(data));
  }
  const res = Papa.parse(trimmed, { header: true, skipEmptyLines: true });
  return toPlayerMap(res.data);
}

const SEED = [
  ['Virat Kohli', 'India', 'Batter', 'Indian Capped', 'Marquee', 'RCB', ''],
  ['Rohit Sharma', 'India', 'Batter', 'Indian Capped', 'Marquee', 'MI', ''],
  ['Jasprit Bumrah', 'India', 'Pace', 'Indian Capped', 'Marquee', 'MI', ''],
  ['Rishabh Pant', 'India', 'WK-Batter', 'Indian Capped', 'Marquee', 'DC', ''],
  ['Shreyas Iyer', 'India', 'Batter', 'Indian Capped', 'Marquee', 'KKR', ''],
  ['Hardik Pandya', 'India', 'All-rounder', 'Indian Capped', 'Marquee', 'MI', ''],
  ['Ravindra Jadeja', 'India', 'All-rounder', 'Indian Capped', 'Others', 'CSK', ''],
  ['Yuzvendra Chahal', 'India', 'Spin', 'Indian Capped', 'Others', 'RR', ''],
  ['Mohammed Siraj', 'India', 'Pace', 'Indian Capped', 'Others', 'RCB', ''],
  ['Jos Buttler', 'England', 'WK-Batter', 'Overseas', 'Marquee', 'RR', ''],
  ['Pat Cummins', 'Australia', 'Pace', 'Overseas', 'Marquee', 'SRH', ''],
  ['Rashid Khan', 'Afghanistan', 'Spin', 'Overseas', 'Marquee', 'GT', ''],
  ['Heinrich Klaasen', 'South Africa', 'WK-Batter', 'Overseas', 'Semi', 'SRH', ''],
  ['Glenn Maxwell', 'Australia', 'All-rounder', 'Overseas', 'Semi', 'RCB', ''],
  ['Mitchell Starc', 'Australia', 'Pace', 'Overseas', 'Semi', 'KKR', ''],
  ['Rachin Ravindra', 'New Zealand', 'All-rounder', 'Overseas', 'Others', 'CSK', ''],
  ['Ashutosh Sharma', 'India', 'Batter', 'Domestic-IPL', 'Others', 'PBKS', 'Railways'],
  ['Ayush Badoni', 'India', 'Batter', 'Domestic-IPL', 'Others', 'LSG', 'Delhi'],
  ['Priyansh Arya', 'India', 'Batter', 'Domestic-Uncapped', 'Others', '', 'Delhi'],
  ['Vaibhav Suryavanshi', 'India', 'Batter', 'Domestic-Uncapped', 'Others', '', 'Bihar'],
];

export const builtInPlayers = () =>
  toPlayerMap(
    SEED.map(([name, country, role, category, tier, previousTeam, state]) => ({
      name, country, role, category, tier, previousTeam, state,
    })),
  );
