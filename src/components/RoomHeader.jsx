import { toast } from './ui';

export default function RoomHeader({ room, onLeave, right }) {
  const link = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Join my IPL Auction', text: `Room code ${room.code}`, url: link }); return; } catch { /* fallthrough */ }
    }
    await navigator.clipboard?.writeText(link);
    toast('Invite link copied!', 'ok');
  };
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-[0.35em] text-slate-500">IPL Auction</p>
        <h1 className="font-display text-2xl sm:text-3xl gold-text truncate">{room.name}</h1>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={share} className="panel px-3 py-1.5 text-left hover:border-gold transition" title="Share invite link">
          <span className="block text-[9px] uppercase tracking-widest text-slate-400">Room code · tap to share</span>
          <span className="font-display text-xl tracking-[0.3em] text-white">{room.code}</span>
        </button>
        {right}
        <button onClick={() => { if (confirm('Leave this room on this device?')) onLeave(); }}
          className="text-slate-500 hover:text-red-400 text-xs px-2" title="Leave room">Leave</button>
      </div>
    </header>
  );
}
