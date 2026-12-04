export const TEAMS = {
  CSK: { id: 'CSK', name: 'Chennai Super Kings', primary: '#F9CD05', secondary: '#0081E9', text: '#1a1a1a' },
  MI: { id: 'MI', name: 'Mumbai Indians', primary: '#004BA0', secondary: '#D1AB3E', text: '#ffffff' },
  RCB: { id: 'RCB', name: 'Royal Challengers Bengaluru', primary: '#EC1C24', secondary: '#2B2A29', text: '#ffffff' },
  KKR: { id: 'KKR', name: 'Kolkata Knight Riders', primary: '#3A225D', secondary: '#B3A123', text: '#ffffff' },
  SRH: { id: 'SRH', name: 'Sunrisers Hyderabad', primary: '#FF822A', secondary: '#1a1a1a', text: '#1a1a1a' },
  DC: { id: 'DC', name: 'Delhi Capitals', primary: '#17479E', secondary: '#EF1B23', text: '#ffffff' },
  PBKS: { id: 'PBKS', name: 'Punjab Kings', primary: '#DD1F2D', secondary: '#DCDDDF', text: '#ffffff' },
  RR: { id: 'RR', name: 'Rajasthan Royals', primary: '#EA1A85', secondary: '#254AA5', text: '#ffffff' },
  GT: { id: 'GT', name: 'Gujarat Titans', primary: '#1B2133', secondary: '#B5985A', text: '#ffffff' },
  LSG: { id: 'LSG', name: 'Lucknow Super Giants', primary: '#0057E2', secondary: '#F28B00', text: '#ffffff' },
};
export const TEAM_IDS = Object.keys(TEAMS);

export const ROLES = ['Batter', 'WK-Batter', 'All-rounder', 'Spin', 'Pace'];
export const CATEGORIES = ['Indian Capped', 'Overseas', 'Domestic-IPL', 'Domestic-Uncapped'];
export const TIERS = ['Marquee', 'Semi', 'Others'];

export const SQUAD_MIN = 18;
export const SQUAD_MAX = 25;
export const OVERSEAS_MAX = 8;
export const MIN_SLOT_PRICE = 30; // lakhs
export const RTM_SECONDS = 10;
export const RESULT_SECONDS = 3;
export const COUNTDOWN_SECONDS = 5;
export const ADMIN_TIMEOUT_MS = 60_000;
export const HEARTBEAT_MS = 25_000;
export const WISHLIST_MIN_PICKS = 10;

export const DEFAULT_SETTINGS = {
  purse: 13000, // lakhs (= ₹130 Cr)
  timer: 30,
  mode: 'fresh', // 'mega' | 'fresh'
  retentionCosts: { capped: [1800, 1400, 1100, 1800, 1400], uncapped: 400 },
  setMode: 'role', // 'role' | 'category'
  setOrder: null, // filled from defaultSetOrder()
  marqueeFirst: true,
  shuffle: true,
  customBidsEnabled: true,
  customBidsAutoApprove: true,
  skipZeroInterest: true,
  autoSellSingleInterest: false,
  acceleratedMode: false,
};

export const MAIN_NATIONS = [
  'India', 'Australia', 'England', 'New Zealand',
  'South Africa', 'Afghanistan', 'Sri Lanka', 'West Indies',
];

export function nationGroupFor(country = '') {
  const c = country.trim().toLowerCase();
  const hit = MAIN_NATIONS.find((n) => n.toLowerCase() === c);
  return hit || 'Associates';
}

const FLAGS = {
  india: '🇮🇳', australia: '🇦🇺', england: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', 'south africa': '🇿🇦', 'new zealand': '🇳🇿',
  'west indies': '🌴', afghanistan: '🇦🇫', 'sri lanka': '🇱🇰', bangladesh: '🇧🇩', pakistan: '🇵🇰',
  zimbabwe: '🇿🇼', ireland: '🇮🇪', netherlands: '🇳🇱', scotland: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', nepal: '🇳🇵', usa: '🇺🇸',
  'united states': '🇺🇸', uae: '🇦🇪', namibia: '🇳🇦', canada: '🇨🇦', oman: '🇴🇲', italy: '🇮🇹', wales: '🏴󠁧󠁢󠁷󠁬󠁳󠁿',
};
export const flagFor = (country = '') => FLAGS[country.trim().toLowerCase()] || '🏳️';

export const ROLE_ICON = { Batter: '🏏', 'WK-Batter': '🧤', 'All-rounder': '⚡', Spin: '🌀', Pace: '🔥' };
export const ROLE_GROUPS = [
  { key: 'Batters', roles: ['Batter'] },
  { key: 'Wicket-keepers', roles: ['WK-Batter'] },
  { key: 'All-rounders', roles: ['All-rounder'] },
  { key: 'Bowlers', roles: ['Pace', 'Spin'] },
];
