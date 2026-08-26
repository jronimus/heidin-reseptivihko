import { ArrowLeft, Check, ChefHat, Edit3, FileText, Flame, Heart, ImageOff, Minus, NotebookPen, Plus, Printer, Share2, Star, Thermometer, Timer, TimerReset, Trash2, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useApp } from "../context/AppContext";
import { displayIngredientQuantity, formatCookTime, formatMinutes, totalMinutes } from "../lib/recipeUtils";

function RatingStars({ value }: { value: number | null }) {
  const rating = value ?? 0;
  return <div className="rating-stars" aria-label={value === null ? "Ei vielä arviota" : `${rating.toLocaleString("fi-FI")} tähteä viidestä`}>{[1, 2, 3, 4, 5].map((star) => {
    const fill = Math.max(0, Math.min(1, rating - (star - 1))) * 100;
    return <span key={star} className="rating-star" style={{ "--star-fill": `${fill}%` } as React.CSSProperties}><Star className="rating-star-empty" /><span><Star className="rating-star-filled" fill="currentColor" /></span></span>;
  })}</div>;
}

export function RecipeView({ recipeId }: { recipeId: string }) {
  const { database, navigate, saveRecipe, deleteRecipe, markViewed, showToast, updateSettings } = useApp();
  const recipe = database.recipes.find((item) => item.id === recipeId && !item.deletedAt);
  const [servings, setServings] = useState(recipe?.servings ?? 1);
  const [activeImage, setActiveImage] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [cooking, setCooking] = useState(false);
  const [checkedSteps, setCheckedSteps] = useState<string[]>([]);
  const [rating, setRating] = useState<number | null>(recipe?.rating ?? null);
  const [ratingComment, setRatingComment] = useState(recipe?.ratingComment ?? "");

  useEffect(() => { if (recipe) markViewed(recipe.id); }, [recipe?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setServings(recipe?.servings ?? 1); setRating(recipe?.rating ?? null); setRatingComment(recipe?.ratingComment ?? ""); }, [recipe?.id, recipe?.servings, recipe?.rating, recipe?.ratingComment]);
  useEffect(() => {
    if (!cooking || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const requestLock = async () => {
      if (!active || document.visibilityState !== "visible" || lock) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (!active) { await next.release(); return; }
        lock = next;
        next.addEventListener("release", () => { if (lock === next) lock = null; }, { once: true });
      } catch { /* The footer explains that device support may vary. */ }
    };
    const onVisibility = () => { if (document.visibilityState === "visible") void requestLock(); };
    void requestLock();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { active = false; document.removeEventListener("visibilitychange", onVisibility); void lock?.release(); lock = null; };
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

    <article className="reader-paper"><header className={`recipe-header ${selectedImage ? "has-image" : ""}`}><div className="recipe-heading"><div className="category-line large">{categories.map((category) => <span key={category.id} style={{ "--category": category.color } as React.CSSProperties}>{category.name}</span>)}</div><h1>{recipe.title}</h1>{recipe.tags.length > 0 && <div className="tag-list recipe-heading-tags" aria-label="Tunnisteet">{recipe.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>}{recipe.description && <p className="recipe-lead">{recipe.description}</p>}<button className={`favorite-pill no-print ${recipe.favorite ? "active" : ""}`} onClick={() => saveRecipe({ ...recipe, favorite: !recipe.favorite })}><Heart fill={recipe.favorite ? "currentColor" : "none"} /> {recipe.favorite ? "Suosikki" : "Lisää suosikiksi"}</button></div><div className={`hero-photo ${selectedImage ? "" : "no-photo"} ${database.settings.includeImagesInPrint ? "" : "hide-when-printing"}`}>{selectedImage ? <img src={selectedImage.dataUrl} alt={`Reseptin ${recipe.title} kuva`} /> : <div className="large-placeholder"><ImageOff /><span>Ei kuvaa</span></div>}{recipe.images.length > 1 && <div className="image-dots no-print">{recipe.images.map((image, index) => <button key={image.id} className={activeImage === index ? "active" : ""} onClick={() => setActiveImage(index)} aria-label={`Näytä kuva ${index + 1}`} />)}</div>}</div></header>
      <div className="facts-bar"><div><Timer /><span>Valmistelu</span><strong>{formatMinutes(recipe.prepMinutes)}</strong></div><div><Flame /><span>Kypsennys</span><strong>{formatCookTime(recipe.cookTimeText, recipe.cookMinutes)}</strong></div><div><TimerReset /><span>Yhteensä</span><strong>{formatMinutes(totalMinutes(recipe))}</strong></div><div><Users /><span>Annoksia</span><strong>{recipe.servings ? servings : "Ei ilmoitettu"}</strong></div>{recipe.temperature && <div><Thermometer /><span>Lämpötila</span><strong>{recipe.temperature}</strong></div>}</div>
      {recipe.servings && <div className="global-serving no-print"><span>Skaalaa ainekset</span><button onClick={() => setServings(Math.max(1, servings - 1))}><Minus /></button><strong>{servings}</strong><span>annosta</span><button onClick={() => setServings(servings + 1)}><Plus /></button></div>}
      <div className="reader-recipe-sections">{recipe.sections.map((section, sectionIndex) => <section className="reader-recipe-section" key={section.id}>{(section.title || recipe.sections.length > 1) && <h2>{section.title || `Osio ${sectionIndex + 1}`}</h2>}<div className="recipe-columns">{section.ingredients.some((item) => item.name) && <div className="ingredients-section"><div className="reader-section-title"><div><span>{String(sectionIndex + 1).padStart(2, "0")}</span><h3>Ainekset</h3></div></div><ul className="ingredient-list">{section.ingredients.filter((item) => item.name).map((ingredient) => <li key={ingredient.id}><span className="ingredient-amount">{displayIngredientQuantity(ingredient, recipe.servings, servings)} {ingredient.unit}</span><span>{ingredient.name}{ingredient.note && <small>{ingredient.note}</small>}</span></li>)}</ul></div>}{section.instructionSteps.some((item) => item.text) && <div className="steps-section"><div className="reader-section-title"><div><span>{String(sectionIndex + 1).padStart(2, "0")}</span><h3>Valmistus</h3></div></div><ol className="step-list">{section.instructionSteps.filter((item) => item.text).map((step, index) => <li key={step.id}><span>{index + 1}</span><p>{step.text}</p></li>)}</ol></div>}</div>{section.notes && <p className="section-reader-note">{section.notes}</p>}</section>)}</div>
      <section className="recipe-rating no-print"><div className="recipe-rating-heading"><div><span className="eyebrow">Kun resepti on kokeiltu</span><h2>Oma arvio</h2></div><div className="rating-value"><RatingStars value={rating} /><strong>{rating === null ? "Ei vielä arviota" : `${rating.toLocaleString("fi-FI", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 5`}</strong></div></div><div className="rating-controls"><label className="rating-slider"><span>Tähtiarvio</span><input type="range" min="0" max="5" step="0.1" value={rating ?? 0} disabled={!canEdit} onChange={(event) => setRating(Number(event.target.value))} /></label><label className="rating-number"><span>Arvio numerona</span><input type="number" min="0" max="5" step="0.1" value={rating ?? ""} disabled={!canEdit} onChange={(event) => setRating(event.target.value === "" ? null : Math.max(0, Math.min(5, Number(event.target.value))))} placeholder="0–5" /></label></div><label><span>Omat huomiot</span><textarea rows={4} value={ratingComment} disabled={!canEdit} onChange={(event) => setRatingComment(event.target.value)} placeholder="Mistä pidettiin ja mitä tekisit ensi kerralla eri tavalla?" /></label>{canEdit && <div className="recipe-rating-actions"><button className="button ghost" onClick={() => { setRating(null); setRatingComment(""); }}>Tyhjennä</button><button className="button primary" onClick={() => { saveRecipe({ ...recipe, rating, ratingComment: ratingComment.trim() }); showToast("Arvio tallennettiin."); }}><Star /> Tallenna arvio</button></div>}</section>
      {(recipe.notes || recipe.source) && <footer className="recipe-notes">{recipe.notes && <div><NotebookPen /><section><h3>Muistiinpanot</h3><p>{recipe.notes}</p></section></div>}{recipe.source && <p className="source"><strong>Lähde:</strong> {recipe.source}</p>}</footer>}
    </article>
    {cooking && <div className="cooking-mode no-print"><header><div><ChefHat /><span><small>Kokkaustila</small><strong>{recipe.title}</strong></span></div><button onClick={() => setCooking(false)} aria-label="Sulje kokkaustila"><X /></button></header><main>{recipe.sections.map((section, sectionIndex) => <section className="cooking-section" key={section.id}>{(section.title || recipe.sections.length > 1) && <h2>{section.title || `Osio ${sectionIndex + 1}`}</h2>}{section.ingredients.some((item) => item.name) && <div className="cooking-ingredients"><h3>Ainekset</h3><ul>{section.ingredients.filter((item) => item.name).map((ingredient) => <li key={ingredient.id}><strong>{displayIngredientQuantity(ingredient, recipe.servings, servings)} {ingredient.unit}</strong><span>{ingredient.name}{ingredient.note && <small>{ingredient.note}</small>}</span></li>)}</ul></div>}{section.instructionSteps.some((step) => step.text) && <div className="cooking-steps"><h3>Valmistus</h3>{section.instructionSteps.filter((step) => step.text).map((step, index) => <label key={step.id} className={checkedSteps.includes(step.id) ? "done" : ""}><input type="checkbox" checked={checkedSteps.includes(step.id)} onChange={(event) => setCheckedSteps((values) => event.target.checked ? [...values, step.id] : values.filter((id) => id !== step.id))} /><strong>{index + 1}</strong><span>{step.text}</span><Check /></label>)}</div>}{section.notes && <p className="section-reader-note">{section.notes}</p>}</section>)}</main><footer>Näyttö pidetään hereillä kokkaustilan aikana, jos laite sallii sen.</footer></div>}
    <ConfirmDialog open={confirmDelete} title="Siirretäänkö resepti roskakoriin?" confirmLabel="Siirrä roskakoriin" destructive onCancel={() => setConfirmDelete(false)} onConfirm={() => { deleteRecipe(recipe.id); showToast("Resepti siirrettiin roskakoriin."); navigate({ name: "home" }); }}><p>Reseptin voi palauttaa myöhemmin roskakorista.</p></ConfirmDialog>
  </div>;
}
