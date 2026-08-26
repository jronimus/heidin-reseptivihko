import { BookOpen, FolderHeart, Home, Import, Menu, MessageSquareWarning, Plus, Settings, Tags, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useApp } from "../context/AppContext";
import type { Screen } from "../types";
import { ToastRegion } from "./ToastRegion";
import { AccountMenu } from "./AccountMenu";

const items: Array<{ screen: Screen; label: string; icon: typeof Home }> = [
  { screen: { name: "home" }, label: "Reseptit", icon: Home },
  { screen: { name: "categories" }, label: "Kategoriat", icon: Tags },
  { screen: { name: "trash" }, label: "Roskakori", icon: Trash2 },
  { screen: { name: "settings" }, label: "Asetukset", icon: Settings },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { screen, navigate, database, storageError, syncing, syncError } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeRecipes = database.recipes.filter((recipe) => !recipe.deletedAt).length;
  const isActive = (target: Screen) => target.name === screen.name;

  return (
    <div className="app-shell">
      <header className="app-topbar no-print">
        <button className="icon-button menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Avaa valikko"><Menu /></button>
        <button className="mobile-brand" onClick={() => navigate({ name: "home" })}><BookOpen /> Heidin Reseptivihko</button>
        <div className="topbar-actions">
          <AccountMenu />
          <button className="icon-button accent new-recipe-shortcut" onClick={() => navigate({ name: "editor" })} aria-label="Lisää resepti"><Plus /></button>
        </div>
      </header>

      <aside className={`sidebar no-print ${menuOpen ? "open" : ""}`} aria-label="Päävalikko">
        <button className="sidebar-close icon-button" onClick={() => setMenuOpen(false)} aria-label="Sulje valikko"><X /></button>
        <button className="brand" onClick={() => { navigate({ name: "home" }); setMenuOpen(false); }}>
          <span className="brand-mark"><BookOpen /></span>
          <span><strong>Heidin</strong><small>Reseptivihko</small></span>
        </button>
        <nav className="main-nav">
          {items.map(({ screen: target, label, icon: Icon }) => (
            <button key={target.name} className={isActive(target) ? "active" : ""} onClick={() => { navigate(target); setMenuOpen(false); }}>
              <Icon /><span>{label}</span>{target.name === "home" && <em>{activeRecipes}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-actions">
          <button className="button primary full" onClick={() => { navigate({ name: "editor" }); setMenuOpen(false); }}><Plus /> Uusi resepti</button>
          <button className="button ghost full" onClick={() => { navigate({ name: "import" }); setMenuOpen(false); }}><Import /> Tuo Word-reseptejä</button>
          <button className="button ghost full" onClick={() => { navigate({ name: "settings" }); setMenuOpen(false); window.setTimeout(() => document.getElementById("feedback")?.scrollIntoView({ behavior: "smooth" }), 80); }}><MessageSquareWarning /> Anna palautetta</button>
        </div>
        <div className="sidebar-note"><FolderHeart /><span>{syncing ? "Synkronoidaan OneDriveen…" : syncError ? "Synkronointi vaatii huomiota" : database.settings.syncEnabled ? `Synkronointi: ${database.syncQueue.length ? `${database.syncQueue.length} muutosta jonossa` : "ajan tasalla"}` : "Paikallinen tila · ei pilviyhteyttä"}</span></div>
      </aside>
      {menuOpen && <div className="menu-scrim no-print" onClick={() => setMenuOpen(false)} />}
      <main className="main-content">
        {storageError && <div className="storage-error" role="alert">{storageError} Tarkista, että levyllä on vapaata tilaa.</div>}
        {children}
      </main>
      <ToastRegion />
    </div>
  );
}
