import { useEffect, useRef, useState } from 'react';
import { firebaseConfigured, ensureSignedIn } from './firebase';
import { syncClock } from './lib/clock';
import { useRoom } from './hooks/useRoom';
import { joinRoom, heartbeat, claimAdminIfDisconnected } from './lib/actions';
import { ADMIN_TIMEOUT_MS, HEARTBEAT_MS } from './lib/constants';
import { serverNow } from './lib/clock';
import { Toaster, run, toast } from './components/ui';
import Home from './components/Home';
import Lobby from './components/Lobby';
import Retention from './components/Retention';
import Auction from './components/Auction';
import Summary from './components/Summary';
import { unlockAudio } from './lib/sound';
import { getSession, saveSession, clearSession } from './lib/session';

function roomFromUrl() {
  const p = new URLSearchParams(window.location.search);
  return (p.get('room') || '').toUpperCase() || null;
}
function setUrlRoom(code) {
  const url = new URL(window.location.href);
  if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
  window.history.replaceState(null, '', url);
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [code, setCode] = useState(() => {
    const fromUrl = roomFromUrl();
    const s = getSession();
    if (fromUrl) return s?.code === fromUrl ? fromUrl : null;
    return s?.code || null;
  });

  useEffect(() => {
    if (!firebaseConfigured) return;
    ensureSignedIn().then(async (u) => { await syncClock(u.uid); setUser(u); }).catch((e) => setAuthError(e.message));
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
  }, []);

  useEffect(() => { if (code) setUrlRoom(code); }, [code]);

  if (!firebaseConfigured) return <SetupNeeded />;
  if (authError) return <Center>Sign-in failed: {authError}<br />Enable Anonymous auth in Firebase console.</Center>;
  if (!user) return <Center><Spinner /> Connecting…</Center>;

  const enter = (c, name) => { saveSession({ code: c, name }); setCode(c); };
  const leave = () => { clearSession(); setUrlRoom(null); setCode(null); };

  return (
    <>
      <Toaster />
      {code ? (
        <RoomGate code={code} uid={user.uid} onLeave={leave} />
      ) : (
        <Home uid={user.uid} initialCode={roomFromUrl()} onEnter={enter} />
      )}
    </>
  );
}

function RoomGate({ code, uid, onLeave }) {
  const { room, players, error } = useRoom(code);
  const [rejoining, setRejoining] = useState(false);
  const session = getSession();
  const lastNoticeId = useRef(undefined);

  // Auto-rejoin after refresh / reconnect if we are not in members anymore.
  useEffect(() => {
    if (room && !room.members?.[uid] && !room.banned?.[uid] && session?.name && !rejoining) {
      setRejoining(true);
      run(() => joinRoom(code, uid, session.name)).finally(() => setRejoining(false));
    }
  }, [room, uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Presence heartbeat (admin keeps alive; non-admin only pings if admin goes quiet >40s) & 60s handover.
  useEffect(() => {
    if (!room?.members?.[uid] || room.adminUid !== uid) return;
    heartbeat(code, uid).catch(() => {});
    const id = setInterval(() => {
      heartbeat(code, uid).catch(() => {});
    }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [code, uid, room?.adminUid, Boolean(room?.members?.[uid])]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!room || room.adminUid === uid || !room.members?.[uid]) return;
    const id = setInterval(() => {
      const stale = serverNow() - (room.presence?.[room.adminUid] || 0);
      if (stale > 40_000) {
        heartbeat(code, uid).catch(() => {});
      }
      if (stale > ADMIN_TIMEOUT_MS) {
        claimAdminIfDisconnected(code, uid).catch(() => {});
      }
    }, 15_000);
    return () => clearInterval(id);
  }, [code, uid, room?.adminUid, room?.presence, Boolean(room?.members?.[uid])]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show global notices to every connected client.
  useEffect(() => {
    if (!room) return;
    if (lastNoticeId.current === undefined) {
      lastNoticeId.current = room.notice?.id || null;
      return;
    }
    if (room.notice?.id && room.notice.id !== lastNoticeId.current) {
      lastNoticeId.current = room.notice.id;
      toast(room.notice.message, 'info');
    }
  }, [room?.notice?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <Center>Error: {error} <button className="underline ml-2" onClick={onLeave}>Back</button></Center>;
  if (room === undefined) return <Center><Spinner /> Loading room…</Center>;
  if (room === null) return <Center>Room {code} not found. <button className="underline ml-2 text-gold" onClick={onLeave}>Go home</button></Center>;
  if (room.banned?.[uid]) return <Center>You were removed from this room. <button className="underline ml-2 text-gold" onClick={onLeave}>Go home</button></Center>;
  if (!room.members?.[uid]) return <Center><Spinner /> Joining…</Center>;

  const isAdmin = room.adminUid === uid;
  const props = { room, players, uid, isAdmin, code, onLeave };
  switch (room.status) {
    case 'lobby': return <Lobby {...props} />;
    case 'retention': return <Retention {...props} />;
    case 'auction': return <Auction {...props} />;
    case 'ended': return <Summary {...props} />;
    default: return <Center>Unknown state</Center>;
  }
}

export function Center({ children }) {
  return <div className="min-h-screen grid place-items-center p-6 text-center text-slate-300"><div>{children}</div></div>;
}
export function Spinner() {
  return <span className="inline-block w-5 h-5 border-2 border-gold border-t-transparent rounded-full animate-spin align-middle mr-2" />;
}

function SetupNeeded() {
  return (
    <Center>
      <div className="panel p-6 max-w-md text-left">
        <h1 className="font-display text-2xl gold-text mb-2">Firebase not configured</h1>
        <p className="text-sm text-slate-300">Copy <code>.env.example</code> to <code>.env.local</code>, fill in your Firebase web-app config and restart <code>npm run dev</code>. On Vercel/Netlify add the same variables in the project settings. See README.md.</p>
      </div>
    </Center>
  );
}
