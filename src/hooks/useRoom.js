import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { serverNow } from '../lib/clock';

export function useRoom(code) {
  const [room, setRoom] = useState(undefined); // undefined = loading, null = not found
  const [players, setPlayers] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!code) return;
    const unsub = onSnapshot(
      doc(db, 'rooms', code),
      (s) => setRoom(s.exists() ? s.data({ serverTimestamps: 'estimate' }) : null),
      (e) => setError(e.message),
    );
    const unsubP = onSnapshot(
      doc(db, 'rooms', code, 'data', 'players'),
      (s) => setPlayers(s.exists() ? s.data().players || {} : {}),
      (e) => setError(e.message),
    );
    return () => { unsub(); unsubP(); };
  }, [code]);

  return { room, players, error };
}

export function useServerNow(interval = 200) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}
