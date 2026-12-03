import { doc, setDoc, getDocFromServer, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

// Estimated (serverTime - localTime). Everybody's countdown is computed against
// server-stamped timerStart + duration, compared with serverNow().
let offset = 0;

export const serverNow = () => Date.now() + offset;

export async function syncClock(uid) {
  try {
    const ref = doc(db, 'clocks', uid);
    let best = null;
    for (let i = 0; i < 2; i++) {
      const t0 = Date.now();
      await setDoc(ref, { t: serverTimestamp() });
      const t1 = Date.now();
      const snap = await getDocFromServer(ref);
      const server = snap.data().t.toMillis();
      const rtt = t1 - t0;
      const est = server - (t0 + t1) / 2;
      if (!best || rtt < best.rtt) best = { rtt, est };
    }
    offset = best.est;
  } catch (e) {
    console.warn('Clock sync failed, using local clock', e);
  }
  return offset;
}
