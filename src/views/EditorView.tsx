import { ArrowLeft, Camera, Check, ChevronDown, Heart, ImagePlus, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../context/AppContext";
import { createEmptyRecipe, createId, normalizeRecipeSections } from "../data/defaultData";
import type { Recipe, RecipeImage } from "../types";
import { findRecipeByTitle, parseDurationInput, totalMinutes } from "../lib/recipeUtils";
import { prepareImage } from "../lib/images";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { RecipeSectionsEditor } from "../components/RecipeSectionsEditor";

const numeric = (value: string): number | null => value === "" ? null : Number(value);

export function EditorView({ recipeId }: { recipeId?: string }) {
  const { database, navigate, saveRecipe, setDraft, addCategory, addUnit, showToast } = useApp();
  const stored = database.recipes.find((item) => item.id === recipeId);
  const initial = useMemo(() => stored ? structuredClone(stored) : database.draft ? structuredClone(database.draft) : createEmptyRecipe(), [stored?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [recipe, setRecipe] = useState<Recipe>(initial);
  const [tagInput, setTagInput] = useState("");
  const [tagSuggestionsOpen, setTagSuggestionsOpen] = useState(false);
  const [categoryInput, setCategoryInput] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [duplicateRecipe, setDuplicateRecipe] = useState<Recipe | null>(null);
  const [draggingImage, setDraggingImage] = useState(false);
  const [savedLabel, setSavedLabel] = useState("Luonnos tallennettu");
  const [mobileTab, setMobileTab] = useState<"basics" | "sections" | "images" | "notes">("basics");
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);
  const activeFamily = database.families.find((family) => family.id === database.activeFamilyId);
  const existingTags = useMemo(() => [...new Set(database.recipes.flatMap((item) => item.tags))]
    .filter((tag) => !recipe.tags.some((selected) => selected.toLocaleLowerCase("fi-FI") === tag.toLocaleLowerCase("fi-FI")))
    .filter((tag) => !tagInput.trim() || tag.toLocaleLowerCase("fi-FI").includes(tagInput.trim().toLocaleLowerCase("fi-FI")))
    .sort((a, b) => a.localeCompare(b, "fi")), [database.recipes, recipe.tags, tagInput]);

  useEffect(() => {
    if (recipeId) return;
    const timer = window.setTimeout(() => {
      setDraft(recipe);
      setSavedLabel(`Luonnos tallennettu ${new Intl.DateTimeFormat("fi-FI", { hour: "2-digit", minute: "2-digit" }).format(new Date())}`);
      dirty.current = false;
    }, 600);
    return () => window.clearTimeout(timer);
  }, [recipe, recipeId, setDraft]);

  const update = <K extends keyof Recipe>(key: K, value: Recipe[K]) => { dirty.current = true; setRecipe((current) => ({ ...current, [key]: value })); };
  const updateCookTime = (value: string) => { dirty.current = true; setRecipe((current) => ({ ...current, cookTimeText: value, cookMinutes: parseDurationInput(value) })); };

  const validate = () => {
    const next: string[] = [];
    if (!recipe.title.trim()) next.push("Anna reseptille nimi.");
    if (!recipe.sections.some((section) => section.ingredients.some((item) => item.name.trim()))) next.push("Lisää vähintään yksi ainesosa.");
    if (!recipe.sections.some((section) => section.instructionSteps.some((item) => item.text.trim()))) next.push("Lisää vähintään yksi valmistusvaihe.");
    setErrors(next);
    return next.length === 0;
  };

  const persistRecipe = (target: Recipe, message: string) => {
    saveRecipe(normalizeRecipeSections({ ...target, totalMinutes: target.totalMinutes ?? totalMinutes(target), sections: target.sections.map((section) => ({ ...section, ingredients: section.ingredients.filter((item) => item.name.trim()), instructionSteps: section.instructionSteps.filter((item) => item.text.trim()) })) }));
    setDraft(null);
    showToast(message);
    navigate({ name: "recipe", recipeId: target.id });
  };

  const submit = () => {
    if (!validate()) { document.querySelector(".validation-summary")?.scrollIntoView({ behavior: "smooth" }); return; }
    const duplicate = findRecipeByTitle(database.recipes, recipe.title, recipe.id);
    if (duplicate) { setDuplicateRecipe(duplicate); return; }
    persistRecipe(recipe, recipeId ? "Muutokset tallennettiin." : "Resepti lisättiin reseptivihkoon.");
  };

  const leave = () => {
    if (recipeId && dirty.current) setDiscardOpen(true);
    else navigate(recipeId ? { name: "recipe", recipeId } : { name: "home" });
  };

  const addTag = (suggestion?: string) => {
    const value = (suggestion ?? tagInput).trim().replace(/^#/, "");
    if (value && !recipe.tags.some((tag) => tag.toLocaleLowerCase("fi-FI") === value.toLocaleLowerCase("fi-FI"))) update("tags", [...recipe.tags, value]);
    setTagInput("");
    setTagSuggestionsOpen(false);
  };

  const createCategory = () => {
    const value = categoryInput.trim();
    if (!value) return;
    const existing = database.categories.find((item) => item.name.toLocaleLowerCase("fi-FI") === value.toLocaleLowerCase("fi-FI"));
    const category = existing ?? addCategory(value);
    if (!recipe.categoryIds.includes(category.id)) update("categoryIds", [...recipe.categoryIds, category.id]);
    setCategoryInput("");
  };

  const addImageFiles = async (files: File[]) => {
    if (!files.length) return;
    try {
      const next: RecipeImage[] = [];
      for (const file of files) next.push(await prepareImage(file, recipe.images.length === 0 && next.length === 0));
      update("images", [...recipe.images, ...next]);
    } catch (error) { showToast(error instanceof Error ? error.message : "Kuvan lisääminen epäonnistui.", "error"); }
    if (fileRef.current) fileRef.current.value = "";
  };
  const addImages = (files: FileList | null) => void addImageFiles(files ? Array.from(files) : []);
  const imageFiles = (files: FileList | null) => files ? Array.from(files).filter((file) => file.type.startsWith("image/")) : [];
  const pasteImage = (event: React.ClipboardEvent) => {
    const itemFiles = Array.from(event.clipboardData.items).filter((item) => item.kind === "file" && item.type.startsWith("image/")).map((item) => item.getAsFile()).filter((file): file is File => !!file);
    const files = itemFiles.length ? itemFiles : imageFiles(event.clipboardData.files);
    if (!files.length) return;
    event.preventDefault();
    void addImageFiles(files);
  };

  const removeImage = (id: string) => {
    const remaining = recipe.images.filter((image) => image.id !== id);
    if (remaining.length && !remaining.some((image) => image.isPrimary)) remaining[0] = { ...remaining[0], isPrimary: true };
    update("images", remaining);
  };

  const makePrimary = (id: string) => update("images", recipe.images.map((image) => ({ ...image, isPrimary: image.id === id })));

  if (activeFamily?.role === "viewer") return <div className="page"><div className="empty-state"><h2>Sinulla on katseluoikeus</h2><p>Tämän perheen reseptejä voi lukea, mutta vain omistaja tai muokkaaja voi muuttaa niitä.</p><button className="button primary" onClick={() => navigate(recipeId ? { name: "recipe", recipeId } : { name: "home" })}>Takaisin</button></div></div>;

  return (
    <div className="page editor-page" onPaste={pasteImage}>
      <header className="page-header editor-header"><button className="back-button" onClick={leave}><ArrowLeft /> {recipeId ? "Takaisin reseptiin" : "Peruuta"}</button><div><span className="autosave"><Check /> {recipeId ? "Muutokset tallennetaan valmiiksi-painikkeella" : savedLabel}</span><button className="button primary" onClick={submit}><Save /> Tallenna resepti</button></div></header>
      <div className="editor-title"><span className="eyebrow">{recipeId ? "Muokkaa reseptiä" : "Uusi resepti"}</span><h1>{recipeId ? recipe.title || "Nimetön resepti" : "Lisää uusi suosikki"}</h1><p>Täytä ainakin nimi, yksi ainesosa ja yksi valmistusvaihe.</p></div>
      <nav className="mobile-editor-tabs" aria-label="Muokkauksen vaiheet">{([["basics", "1 Perustiedot"], ["sections", "2 Resepti"], ["images", "3 Kuvat"], ["notes", "4 Muistiinpanot"]] as const).map(([value, label]) => <button key={value} className={mobileTab === value ? "active" : ""} onClick={() => setMobileTab(value)}>{label}</button>)}</nav>
      {errors.length > 0 && <div className="validation-summary" role="alert"><strong>Tarkista vielä nämä kohdat:</strong><ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}

      <div className="editor-layout"><div className={`editor-main mobile-editor-${mobileTab}`}>
        <section className="form-card"><div className="form-card-heading"><span>01</span><div><h2>Perustiedot</h2><p>Reseptin nimi ja lyhyt esittely</p></div></div><div className="form-grid">
          <label className="full"><span>Reseptin nimi *</span><input className="title-input" value={recipe.title} onChange={(event) => update("title", event.target.value)} placeholder="Esimerkiksi mummon omenapiirakka" autoFocus /></label>
          <label className="full"><span>Lyhyt kuvaus</span><textarea rows={3} value={recipe.description} onChange={(event) => update("description", event.target.value)} placeholder="Mikä tekee tästä reseptistä erityisen?" /></label>
          <label><span>Annosmäärä</span><div className="input-suffix"><input type="number" min="1" value={recipe.servings ?? ""} onChange={(event) => update("servings", numeric(event.target.value))} /><em>annosta</em></div></label>
          <label><span>Lämpötila</span><input value={recipe.temperature} onChange={(event) => update("temperature", event.target.value)} placeholder="esim. 200 °C" /></label>
          <label><span>Valmisteluaika</span><div className="input-suffix"><input type="number" min="0" value={recipe.prepMinutes ?? ""} onChange={(event) => update("prepMinutes", numeric(event.target.value))} /><em>min</em></div></label>
          <label><span>Kypsennysaika</span><input value={recipe.cookTimeText || (recipe.cookMinutes ?? "")} onChange={(event) => updateCookTime(event.target.value)} placeholder="esim. 15 min tai 15–18 min" /></label>
          <label><span>Kokonaisaika</span><div className="input-suffix"><input type="number" min="0" value={recipe.totalMinutes ?? ""} onChange={(event) => update("totalMinutes", numeric(event.target.value))} /><em>min</em></div></label>
          <label><span>Lähde</span><input value={recipe.source} onChange={(event) => update("source", event.target.value)} placeholder="Kirja, lehti tai henkilö" /></label>
        </div></section>

        <section className="form-card wide-form-card"><div className="form-card-heading"><span>02</span><div><h2>Reseptin osiot</h2><p>Jokaisella osiolla voi olla ainekset, valmistusohjeet tai molemmat. Kirjoita määrä desimaalilukuna, esimerkiksi 0,5 tai 1,5.</p></div></div><RecipeSectionsEditor sections={recipe.sections} units={database.units} onAddUnit={addUnit} onChange={(sections) => update("sections", sections)} /></section>

        <section className="form-card"><div className="form-card-heading"><span>04</span><div><h2>Kuvat</h2><p>Voit lisätä useita kuvia ja valita pääkuvan.</p></div></div><input ref={fileRef} className="sr-only" id="recipe-images" type="file" accept="image/*" multiple onChange={(event) => addImages(event.target.files)} /><button type="button" className={`image-dropzone ${draggingImage ? "dragging" : ""}`} onClick={() => fileRef.current?.click()} onDragEnter={(event) => { event.preventDefault(); setDraggingImage(true); }} onDragOver={(event) => { event.preventDefault(); setDraggingImage(true); }} onDragLeave={() => setDraggingImage(false)} onDrop={(event) => { event.preventDefault(); setDraggingImage(false); void addImageFiles(imageFiles(event.dataTransfer.files)); }}><ImagePlus /><strong>Lisää, pudota tai liitä kuva</strong><span>Valitse tiedosto, vedä kuva tähän tai paina Ctrl+V · enintään 25 Mt / kuva</span></button>{recipe.images.length > 0 && <div className="image-editor-grid">{recipe.images.map((image, index) => <div className="image-editor-item" key={image.id}><img src={image.thumbnailDataUrl} alt={`Kuva ${index + 1}`} />{image.isPrimary && <span className="primary-badge"><Camera /> Pääkuva</span>}<div><button onClick={() => makePrimary(image.id)} disabled={image.isPrimary}>Aseta pääkuvaksi</button><button className="danger-text" onClick={() => removeImage(image.id)}><Trash2 /></button></div></div>)}</div>}</section>

        <section className="form-card"><div className="form-card-heading"><span>05</span><div><h2>Muistiinpanot</h2><p>Säilytä muistot, vinkit ja omat muunnelmat.</p></div></div><label><span className="sr-only">Muistiinpanot</span><textarea rows={6} value={recipe.notes} onChange={(event) => update("notes", event.target.value)} placeholder="Esimerkiksi: Tämä sopii erityisesti sunnuntaihin…" /></label></section>
      </div>

      <aside className="editor-side">
        <section className="form-card sticky-card"><h3>Järjestele resepti</h3><label><span>Kategoriat</span><div className="inline-add category-search"><input value={categoryInput} onChange={(event) => setCategoryInput(event.target.value)} onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), createCategory())} placeholder="Hae tai lisää kategoria" /><button onClick={createCategory} aria-label="Lisää ja valitse kategoria"><Plus /></button></div><div className="category-picker">{[...database.categories].sort((a, b) => a.sortOrder - b.sortOrder).filter((category) => !categoryInput.trim() || category.name.toLocaleLowerCase("fi-FI").includes(categoryInput.toLocaleLowerCase("fi-FI"))).map((category) => <label key={category.id} className={recipe.categoryIds.includes(category.id) ? "selected" : ""}><input type="checkbox" checked={recipe.categoryIds.includes(category.id)} onChange={(event) => update("categoryIds", event.target.checked ? [...recipe.categoryIds, category.id] : recipe.categoryIds.filter((id) => id !== category.id))} /><i style={{ background: category.color }} /><span>{category.name}</span><Check /></label>)}</div></label><label><span>Tunnisteet</span><div className="tag-entry"><input value={tagInput} onFocus={() => setTagSuggestionsOpen(true)} onChange={(event) => { setTagInput(event.target.value); setTagSuggestionsOpen(true); }} onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), addTag())} placeholder="Valitse tai kirjoita uusi" aria-expanded={tagSuggestionsOpen} /><button type="button" onClick={() => setTagSuggestionsOpen((open) => !open)} aria-label="Näytä olemassa olevat tunnisteet"><ChevronDown /></button>{tagSuggestionsOpen && existingTags.length > 0 && <div className="tag-suggestions">{existingTags.map((tag) => <button type="button" key={tag} onMouseDown={(event) => event.preventDefault()} onClick={() => addTag(tag)}><span>#{tag}</span><small>olemassa oleva tunniste</small></button>)}</div>}</div></label>{recipe.tags.length > 0 && <div className="tag-list editable">{recipe.tags.map((tag) => <span key={tag}>#{tag}<button onClick={() => update("tags", recipe.tags.filter((value) => value !== tag))} aria-label={`Poista tunniste ${tag}`}><X /></button></span>)}</div>}<label className="favorite-switch"><input type="checkbox" checked={recipe.favorite} onChange={(event) => update("favorite", event.target.checked)} /><span><Heart fill={recipe.favorite ? "currentColor" : "none"} /></span><div><strong>Merkitse suosikiksi</strong><small>Näkyy suosikkien joukossa</small></div></label><div className="side-actions"><button className="button primary full" onClick={submit}><Save /> Tallenna resepti</button>{!recipeId && database.draft && <button className="button ghost full" onClick={() => { const fresh = createEmptyRecipe(); setRecipe(fresh); setDraft(null); }}><RotateCcw /> Aloita tyhjästä</button>}</div></section>
      </aside></div>
      <ConfirmDialog open={discardOpen} title="Hylätäänkö tallentamattomat muutokset?" destructive confirmLabel="Hylkää muutokset" onCancel={() => setDiscardOpen(false)} onConfirm={() => navigate(recipeId ? { name: "recipe", recipeId } : { name: "home" })}><p>Viimeisimmät muutokset eivät säily.</p></ConfirmDialog>
      <ConfirmDialog open={!!duplicateRecipe} title="Resepti on jo olemassa" confirmLabel="Päivitä olemassa oleva" alternativeLabel="Tallenna uutena" onCancel={() => setDuplicateRecipe(null)} onAlternative={() => {
        const now = new Date().toISOString();
        const target = recipeId ? { ...recipe, id: createId(), createdAt: now, updatedAt: now, sync: { ...recipe.sync, version: 1, eTag: null, status: "local" as const, lastSyncedAt: null } } : recipe;
        setDuplicateRecipe(null); persistRecipe(target, "Resepti tallennettiin uutena.");
      }} onConfirm={() => {
        if (!duplicateRecipe) return;
        const target = { ...recipe, id: duplicateRecipe.id, createdAt: duplicateRecipe.createdAt, deletedAt: null, lastViewedAt: duplicateRecipe.lastViewedAt, sync: duplicateRecipe.sync };
        setDuplicateRecipe(null); persistRecipe(target, "Olemassa oleva resepti päivitettiin.");
      }}><p>Reseptivihkossa on jo resepti nimeltä ”{duplicateRecipe?.title}”. Haluatko päivittää olemassa olevan reseptin?</p></ConfirmDialog>
    </div>
  );
}
