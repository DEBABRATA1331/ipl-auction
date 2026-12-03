import { flagFor, ROLE_ICON, ROLE_GROUPS } from '../lib/constants';
import { fmt } from '../lib/money';

export function PlayerLine({ p, sub }) {
  return (
    <div className="flex-1 min-w-0 flex items-center gap-2">
      <span className="text-lg" title={p.country}>{flagFor(p.country)}</span>
      <div className="min-w-0">
        <p className="text-sm font-semibold truncate">{p.name}</p>
        <p className="text-[11px] text-slate-400 truncate">
          {ROLE_ICON[p.role]} {p.role} · {p.category}{p.tier !== 'Others' ? ` · ${p.tier}` : ''}{sub ? ` · ${sub}` : ''}
        </p>
      </div>
    </div>
  );
}

export const TYPE_TAG = {
  retained: { label: 'RET', cls: 'bg-purple-600' },
  rtm: { label: 'RTM', cls: 'bg-pink-600' },
  bought: { label: 'BUY', cls: 'bg-emerald-700' },
};

export function SquadGroups({ squad, empty = 'No players yet.' }) {
  if (!squad.length) return <p className="text-sm text-slate-500 py-4 text-center">{empty}</p>;
  return (
    <div className="space-y-3">
      {ROLE_GROUPS.map((g) => {
        const list = squad.filter((p) => g.roles.includes(p.role)).sort((a, b) => b.price - a.price);
        if (!list.length) return null;
        return (
          <div key={g.key}>
            <p className="text-[10px] uppercase tracking-widest text-gold mb-1">{g.key} ({list.length})</p>
            <ul className="space-y-1">
              {list.map((p) => (
                <li key={p.id} className="flex items-center gap-2 bg-ink/40 rounded-lg px-2.5 py-1.5">
                  <span className="text-base">{flagFor(p.country)}</span>
                  <span className="flex-1 text-sm truncate">{p.name}</span>
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${TYPE_TAG[p.type]?.cls}`}>{TYPE_TAG[p.type]?.label}</span>
                  <span className="text-sm font-semibold text-gold w-20 text-right">{fmt(p.price)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
