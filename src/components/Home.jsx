import { useState } from 'react';
import { Btn, Field, inputCls, run, TeamLogo } from './ui';
import { createRoom, joinRoom } from '../lib/actions';
import { fullPoolPlayers } from '../lib/fullPool';
import { TEAM_IDS } from '../lib/constants';
import { getSession } from '../lib/session';

export default function Home({ uid, initialCode, onEnter }) {
  const saved = getSession();
  const [tab, setTab] = useState(initialCode ? 'join' : 'create');
  const [name, setName] = useState(saved?.name || '');
  const [roomName, setRoomName] = useState('');
  const [code, setCode] = useState(initialCode || '');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const c = await run(() => createRoom(uid, name.trim(), roomName.trim(), fullPoolPlayers()));
    setBusy(false);
    if (c) onEnter(c, name.trim());
  };
  const join = async () => {
    const c = code.trim().toUpperCase();
    if (!name.trim() || c.length !== 6) return;
    setBusy(true);
    const ok = await run(async () => { await joinRoom(c, uid, name.trim()); return true; });
    setBusy(false);
    if (ok) onEnter(c, name.trim());
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-5">
      <div className="text-center mb-8">
        <div className="flex justify-center -space-x-2 mb-5">
          {TEAM_IDS.map((t) => <TeamLogo key={t} id={t} size={34} />)}
        </div>
        <p className="text-xs tracking-[0.4em] text-slate-400 uppercase">Live with friends</p>
        <h1 className="font-display text-5xl sm:text-6xl font-bold gold-text tracking-wide">IPL AUCTION</h1>
        <p className="text-slate-400 mt-2 text-sm">Real-time bidding war. 10 franchises. ₹130 Cr each.</p>
      </div>

      <div className="panel w-full max-w-md p-5">
        <div className="grid grid-cols-2 gap-1 bg-ink/60 p-1 rounded-xl mb-5">
          {['create', 'join'].map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`py-2 rounded-lg text-sm font-semibold uppercase tracking-wider transition ${tab === t ? 'bg-gold text-ink' : 'text-slate-300'}`}>
              {t === 'create' ? 'Create room' : 'Join room'}
            </button>
          ))}
        </div>
        <div className="space-y-4">
          <Field label="Your name">
            <input className={inputCls} value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul" />
          </Field>
          {tab === 'create' ? (
            <>
              <Field label="Room name (optional)">
                <input className={inputCls} value={roomName} maxLength={40} onChange={(e) => setRoomName(e.target.value)} placeholder="Sunday Mega Auction" />
              </Field>
              <Btn className="w-full py-3 text-lg font-display uppercase tracking-wider" disabled={busy || !name.trim()} onClick={create}>
                {busy ? 'Creating…' : 'Create auction room'}
              </Btn>
            </>
          ) : (
            <>
              <Field label="Room code">
                <input className={`${inputCls} uppercase tracking-[0.5em] text-center font-display text-2xl`} value={code} maxLength={6}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="ABC123" />
              </Field>
              <Btn className="w-full py-3 text-lg font-display uppercase tracking-wider" disabled={busy || !name.trim() || code.length !== 6} onClick={join}>
                {busy ? 'Joining…' : 'Join auction'}
              </Btn>
            </>
          )}
        </div>
      </div>
      <p className="text-[11px] text-slate-500 mt-6">Your seat is remembered on this device — refresh any time.</p>
    </div>
  );
}
