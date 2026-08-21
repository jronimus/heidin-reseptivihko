import { AlertTriangle, Check, Cloud, CloudOff, LogIn, LogOut, RefreshCw, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useApp } from "../context/AppContext";
import { microsoftAuthErrorMessage } from "../services/auth";
import { formatDate } from "../lib/recipeUtils";

/**
 * Sign-in state and sync health in the top bar. Everything here is informational except sign-in
 * and sign-out; syncing itself runs on its own and the manual button is only a fallback.
 */
export function AccountMenu() {
  const { auth, signIn, signOut, syncing, syncError, syncNow, lastSyncedAt, database, showToast } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", escape); };
  }, [open]);

  if (!auth.configured) return null;

  const queued = database.syncQueue.length;
  const initials = (auth.account?.name || auth.account?.username || "?").trim().charAt(0).toUpperCase();

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); } catch (error) { showToast(microsoftAuthErrorMessage(error), "error"); } finally { setBusy(false); }
  };

  if (!auth.account) {
    return (
      <button className="account-chip signed-out" onClick={() => void run(signIn)} disabled={busy} aria-label="Kirjaudu Microsoft-tilillä" title="Kirjaudu Microsoft-tilillä">
        {busy ? <RefreshCw className="spin" /> : <LogIn />}<span>Kirjaudu</span>
      </button>
    );
  }

  const status = auth.needsInteraction
    ? { icon: <AlertTriangle />, tone: "warn", text: "Kirjautuminen vanhentui" }
    : syncing
      ? { icon: <RefreshCw className="spin" />, tone: "busy", text: "Synkronoidaan…" }
      : syncError
        ? { icon: <CloudOff />, tone: "warn", text: "Synkronointi ei onnistunut" }
        : queued
          ? { icon: <Cloud />, tone: "busy", text: `${queued} muutosta tallentuu` }
          : { icon: <Check />, tone: "ok", text: "Ajan tasalla" };

  return (
    <div className="account-menu" ref={container}>
      <button className={`account-chip ${status.tone}`} onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="menu">
        <span className="account-avatar" aria-hidden="true">{initials}</span>
        <span className="account-chip-text">
          <strong>{auth.account.name || auth.account.username}</strong>
          <small>{status.text}</small>
        </span>
        <span className={`account-status ${status.tone}`} aria-hidden="true">{status.icon}</span>
      </button>
      {open && (
        <div className="account-popover" role="menu">
          <div className="account-identity-row">
            <span className="account-avatar large" aria-hidden="true">{initials}</span>
            <span>
              <strong>{auth.account.name || "Microsoft-tili"}</strong>
              <small>{auth.account.username}</small>
            </span>
          </div>
          {auth.needsInteraction
            ? <p className="account-note warn">Microsoft-istunto on vanhentunut. Kirjaudu uudelleen ja vastaa <strong>Kyllä</strong> Microsoftin kysymykseen &rdquo;Pysytäänkö kirjautuneena?&rdquo; — muuten kirjautuminen katoaa aina selaimen sulkiessa.</p>
            : <p className="account-note">Reseptit synkronoituvat automaattisesti. Viimeksi tarkistettu: {formatDate(lastSyncedAt).toLocaleLowerCase("fi-FI")}.</p>}
          {syncError && !auth.needsInteraction && <p className="account-note warn">{syncError}</p>}
          {auth.needsInteraction
            ? <button role="menuitem" onClick={() => void run(signIn)} disabled={busy}><LogIn /> Kirjaudu uudelleen</button>
            : <button role="menuitem" onClick={() => void run(async () => { await syncNow({ discover: true }); showToast("Synkronointi valmis."); })} disabled={busy || syncing}><RefreshCw className={syncing ? "spin" : ""} /> Synkronoi nyt</button>}
          <button role="menuitem" onClick={() => void run(signOut)} disabled={busy}><LogOut /> Kirjaudu ulos</button>
          <p className="account-note muted"><User /> Paikalliset reseptit säilyvät laitteella myös uloskirjautumisen jälkeen.</p>
        </div>
      )}
    </div>
  );
}
