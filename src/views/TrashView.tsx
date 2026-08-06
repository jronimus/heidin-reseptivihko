import { ArrowLeft, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useApp } from "../context/AppContext";
import { EmptyState } from "../components/EmptyState";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { formatDate } from "../lib/recipeUtils";

export function TrashView() {
  const { database, navigate, restoreRecipe, permanentlyDeleteRecipe, showToast } = useApp();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const recipes = database.recipes.filter((recipe) => recipe.deletedAt).sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""));
  return <div className="page simple-page"><header className="page-header"><button className="back-button" onClick={() => navigate({ name: "home" })}><ArrowLeft /> Reseptit</button></header><div className="simple-page-title"><span className="eyebrow">Turvaverkko</span><h1>Roskakori</h1><p>Palauta resepti takaisin kokoelmaan tai poista se lopullisesti.</p></div>{recipes.length ? <div className="trash-list">{recipes.map((recipe) => <article key={recipe.id}><div>{recipe.images[0] ? <img src={recipe.images[0].thumbnailDataUrl} alt="" /> : <Trash2 />}</div><section><h2>{recipe.title}</h2><p>Poistettu {formatDate(recipe.deletedAt)}</p></section><button className="button secondary" onClick={() => { restoreRecipe(recipe.id); showToast("Resepti palautettiin."); }}><RotateCcw /> Palauta</button><button className="button ghost danger-text" onClick={() => setDeleteId(recipe.id)}><Trash2 /> Poista lopullisesti</button></article>)}</div> : <EmptyState icon={Trash2} title="Roskakori on tyhjä">Täällä ei ole poistettuja reseptejä.</EmptyState>}<ConfirmDialog open={!!deleteId} title="Poistetaanko resepti lopullisesti?" destructive confirmLabel="Poista lopullisesti" onCancel={() => setDeleteId(null)} onConfirm={() => { if (deleteId) permanentlyDeleteRecipe(deleteId); setDeleteId(null); showToast("Resepti poistettiin lopullisesti."); }}><p>Tätä toimintoa ei voi perua. Resepti ja sen kuvat poistuvat kokonaan.</p></ConfirmDialog></div>;
}
