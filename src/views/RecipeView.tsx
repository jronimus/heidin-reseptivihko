import { ArrowLeft, Check, ChefHat, Clock3, Edit3, FileText, Flame, Heart, ImageOff, Minus, NotebookPen, Plus, Printer, Share2, Trash2, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useApp } from "../context/AppContext";
import { displayIngredientQuantity, formatMinutes, totalMinutes } from "../lib/recipeUtils";

export function RecipeView({ recipeId }: { recipeId: string }) {
  const { database, navigate, saveRecipe, deleteRecipe, markViewed, showToast, updateSettings } = useApp();
  const recipe = database.recipes.find((item) => item.id === recipeId && !item.deletedAt);
  const [servings, setServings] = useState(recipe?.servings ?? 1);
  const [activeImage, setActiveImage] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [cooking, setCooking] = useState(false);
  const [checkedSteps, setCheckedSteps] = useState<string[]>([]);

  useEffect(() => { if (recipe) markViewed(recipe.id); }, [recipe?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cooking || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock.request("screen").then((value) => { lock = value; }).catch(() => undefined);
    return () => { void lock?.release(); };
  }, [cooking]);
  const categories = useMemo(() => database.categories.filter((category) => recipe?.categoryIds.includes(category.id)), [database.categories, recipe?.categoryIds]);

  if (!recipe) return <div className="page"><div className="empty-state"><h2>Reseptiä ei löytynyt</h2><button className="button primary" onClick={() => navigate({ name: "home" })}>Takaisin resepteihin</button></div></div>;
  const selectedImage = recipe.images[activeImage] ?? recipe.images[0];
  const canEdit = database.families.find((family) => family.id === database.activeFamilyId)?.role !== "viewer";
  const estimatedLines = recipe.sections.reduce((sum, section) => sum + section.ingredients.length + section.instructionSteps.reduce((lines, step) => lines + Math.max(1, Math.ceil(step.text.length / 85)), 0) + (section.title ? 2 : 0), 0);
  const compactWarning = database.settings.printLayout === "compact" && estimatedLines + (database.settings.includeImagesInPrint && selectedImage ? 18 : 0) > 68;
  const doPrint = (pdf = false) => {
    document.body.classList.add("printing-recipe");
    document.body.classList.toggle("print-compact", database.settings.printLayout === "compact");
    if (pdf) showToast("Valitse avautuvasta tulostusikkunasta ”Microsoft Print to PDF”.", "info");
    window.setTimeout(() => { window.print(); document.body.classList.remove("printing-recipe", "print-compact"); }, 120);
  };
  const exportWord = async () => { try { const { exportRecipeDocx } = await import("../lib/wordExport"); if (await exportRecipeDocx(recipe)) showToast("Muokattava Word-tiedosto tallennettiin."); } catch (error) { showToast(error instanceof Error ? error.message : "Word-vienti epäonnistui.", "error"); } };

  return <div className="recipe-reader print-surface">
    <div className="reader-toolbar no-print"><button className="back-button" onClick={() => navigate({ name: "home" })}><ArrowLeft /> Kaikki reseptit</button><div>{canEdit && <button className="button ghost" onClick={() => navigate({ name: "editor", recipeId: recipe.id })}><Edit3 /> Muokkaa</button>}<button className="button ghost" onClick={() => setCooking(true)}><ChefHat /> Kokkaustila</button><button className="button ghost" onClick={() => setPrintOpen((value) => !value)}><Printer /> Tulosta ja vie</button>{canEdit && <button className="icon-button danger-text" onClick={() => setConfirmDelete(true)} aria-label="Siirrä roskakoriin"><Trash2 /></button>}</div></div>
    {printOpen && <section className="print-panel no-print"><div><strong>Tulostusasettelu</strong><label><input type="radio" checked={database.settings.printLayout === "normal"} onChange={() => updateSettings({ printLayout: "normal" })} /> Normaali</label><label><input type="radio" checked={database.settings.printLayout === "compact"} onChange={() => updateSettings({ printLayout: "compact" })} /> Tiivis yhden sivun A4</label><label><input type="checkbox" checked={database.settings.includeImagesInPrint} onChange={(event) => updateSettings({ includeImagesInPrint: event.target.checked })} /> Sisällytä kuva</label></div>{compactWarning && <div className="print-warning"><strong>Resepti ei todennäköisesti mahdu yhdelle sivulle.</strong><span>Poista kuva, käytä normaalia asettelua tai hyväksy useampi sivu.</span><button onClick={() => updateSettings({ includeImagesInPrint: false })}>Poista kuva tulosteesta</button></div>}<div><button className="button secondary" onClick={() => doPrint(false)}><Printer /> Tulosta</button><button className="button secondary" onClick={() => doPrint(true)}><Share2 /> Tallenna PDF</button><button className="button primary" onClick={exportWord}><FileText /> Vie Wordiin</button></div></section>}

    <article className="reader-paper"><header className="recipe-header"><div className="recipe-heading"><div className="category-line large">{categories.map((category) => <span key={category.id} style={{ "--category": category.color } as React.CSSProperties}>{category.name}</span>)}</div><h1>{recipe.title}</h1>{recipe.description && <p className="recipe-lead">{recipe.description}</p>}<button className={`favorite-pill no-print ${recipe.favorite ? "active" : ""}`} onClick={() => saveRecipe({ ...recipe, favorite: !recipe.favorite })}><Heart fill={recipe.favorite ? "currentColor" : "none"} /> {recipe.favorite ? "Suosikki" : "Lisää suosikiksi"}</button></div><div className={`hero-photo ${database.settings.includeImagesInPrint ? "" : "hide-when-printing"}`}>{selectedImage ? <img src={selectedImage.dataUrl} alt={`Reseptin ${recipe.title} kuva`} /> : <div className="large-placeholder"><ImageOff /><span>Ei kuvaa</span></div>}{recipe.images.length > 1 && <div className="image-dots no-print">{recipe.images.map((image, index) => <button key={image.id} className={activeImage === index ? "active" : ""} onClick={() => setActiveImage(index)} aria-label={`Näytä kuva ${index + 1}`} />)}</div>}</div></header>
      <div className="facts-bar"><div><Clock3 /><span>Valmistelu</span><strong>{formatMinutes(recipe.prepMinutes)}</strong></div><div><ChefHat /><span>Kypsennys</span><strong>{formatMinutes(recipe.cookMinutes)}</strong></div><div><Flame /><span>Yhteensä</span><strong>{formatMinutes(totalMinutes(recipe))}</strong></div><div><Users /><span>Annoksia</span><strong>{recipe.servings ?? "Ei ilmoitettu"}</strong></div>{recipe.temperature && <div><Flame /><span>Lämpötila</span><strong>{recipe.temperature}</strong></div>}</div>
      {recipe.servings && <div className="global-serving no-print"><span>Skaalaa ainekset</span><button onClick={() => setServings(Math.max(1, servings - 1))}><Minus /></button><strong>{servings}</strong><span>annosta</span><button onClick={() => setServings(servings + 1)}><Plus /></button></div>}
      <div className="reader-recipe-sections">{recipe.sections.map((section, sectionIndex) => <section className="reader-recipe-section" key={section.id}>{(section.title || recipe.sections.length > 1) && <h2>{section.title || `Osio ${sectionIndex + 1}`}</h2>}<div className="recipe-columns">{section.ingredients.some((item) => item.name) && <div className="ingredients-section"><div className="reader-section-title"><div><span>{String(sectionIndex + 1).padStart(2, "0")}</span><h3>Ainekset</h3></div></div><ul className="ingredient-list">{section.ingredients.filter((item) => item.name).map((ingredient) => <li key={ingredient.id}><Check /><span className="ingredient-amount">{displayIngredientQuantity(ingredient, recipe.servings, servings)} {ingredient.unit}</span><span>{ingredient.name}{ingredient.note && <small>{ingredient.note}</small>}</span></li>)}</ul></div>}{section.instructionSteps.some((item) => item.text) && <div className="steps-section"><div className="reader-section-title"><div><span>{String(sectionIndex + 1).padStart(2, "0")}</span><h3>Valmistus</h3></div></div><ol className="step-list">{section.instructionSteps.filter((item) => item.text).map((step, index) => <li key={step.id}><span>{index + 1}</span><p>{step.text}</p></li>)}</ol></div>}</div>{section.notes && <p className="section-reader-note">{section.notes}</p>}</section>)}</div>
      {(recipe.notes || recipe.source || recipe.tags.length > 0) && <footer className="recipe-notes">{recipe.notes && <div><NotebookPen /><section><h3>Muistiinpanot</h3><p>{recipe.notes}</p></section></div>}{recipe.source && <p className="source"><strong>Lähde:</strong> {recipe.source}</p>}{recipe.tags.length > 0 && <div className="tag-list">{recipe.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>}</footer>}
    </article>
    {cooking && <div className="cooking-mode no-print"><header><div><ChefHat /><span><small>Kokkaustila</small><strong>{recipe.title}</strong></span></div><button onClick={() => setCooking(false)} aria-label="Sulje kokkaustila"><X /></button></header><main>{recipe.sections.map((section, sectionIndex) => <section key={section.id}>{(section.title || recipe.sections.length > 1) && <h2>{section.title || `Osio ${sectionIndex + 1}`}</h2>}{section.instructionSteps.filter((step) => step.text).map((step, index) => <label key={step.id} className={checkedSteps.includes(step.id) ? "done" : ""}><input type="checkbox" checked={checkedSteps.includes(step.id)} onChange={(event) => setCheckedSteps((values) => event.target.checked ? [...values, step.id] : values.filter((id) => id !== step.id))} /><strong>{index + 1}</strong><span>{step.text}</span><Check /></label>)}</section>)}</main><footer>Näyttö pidetään hereillä kokkaustilan aikana, jos laite sallii sen.</footer></div>}
    <ConfirmDialog open={confirmDelete} title="Siirretäänkö resepti roskakoriin?" confirmLabel="Siirrä roskakoriin" destructive onCancel={() => setConfirmDelete(false)} onConfirm={() => { deleteRecipe(recipe.id); showToast("Resepti siirrettiin roskakoriin."); navigate({ name: "home" }); }}><p>Reseptin voi palauttaa myöhemmin roskakorista.</p></ConfirmDialog>
  </div>;
}
