import { useState } from 'react';
import { Loader2, LogIn, UserCog } from 'lucide-react';
import { useApp } from '../lib/store';

/** Banner yang selalu tampil selama Super Admin "Login sebagai" pengguna lain. */
export default function ImpersonationBanner() {
  const { user, stopImpersonate } = useApp();
  const [busy, setBusy] = useState(false);
  if (!user?.impersonatedBy) return null;
  return (
    <div role="alert" className="z-50 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 bg-amber-400 px-4 py-2 text-sm text-amber-950 shadow-sm">
      <UserCog size={18} className="shrink-0" />
      <span className="min-w-0 flex-1">
        Anda masuk sebagai <b>{user.displayName}</b>
        <span className="hidden sm:inline"> ({user.role.replace('_', ' ')}{user.branchName ? ` · ${user.branchName}` : ''})</span>.
        <span className="hidden md:inline"> Semua aksi tercatat atas nama {user.impersonatedBy.displayName}.</span>
      </span>
      <button
        disabled={busy}
        onClick={async () => { setBusy(true); await stopImpersonate(); setBusy(false); }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-950 px-3 py-1.5 text-xs font-bold text-white hover:bg-black disabled:opacity-60"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
        Kembali ke akun Super Admin
      </button>
    </div>
  );
}
