import { AlertCircle, ArrowLeft, Check, ChevronDown, FileCheck2, FileText, Import, LoaderCircle, Plus, Trash2, UploadCloud } from "lucide-react";
import { useState } from "react";
import { useApp } from "../context/AppContext";
import type { ImportedRecipe, Recipe } from "../types";
import { importDocx } from "../lib/wordImport";
import { readBinaryFile, runningInTauri, selectDocxFiles } from "../lib/storage";
import { RecipeSectionsEditor } from "../components/RecipeSectionsEditor";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { parseDurationInput, planRecipeImport } from "../lib/recipeUtils";

function fileName(path: string): string { return path.split(/[\\/]/).pop() ?? path; }

export function ImportView() {
  const { navigate, saveRecipe, database, addUnit, addCategory, showToast } = useApp();
  const [recipes, setRecipes] = useState<ImportedRecipe[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [categoryQuery, setCategoryQuery] = useState("");
  const [bulkCategoryId, setBulkCategoryId] = useState("");
  const [importPlan, setImportPlan] = useState<{ ready: Recipe[]; duplicates: { incoming: Recipe; existing: Recipe }[] } | null>(null);

  const chooseFiles = async () => {
    if (!runningInTauri()) { const input = document.createElement("input"); input.type = "file"; input.accept = ".docx"; input.multiple = true; input.onchange = () => void readBrowserFiles(input.files); input.click(); return; }
    const paths = await selectDocxFiles();
    if (!paths.length) return;
    setLoading(true); setFailures([]);
    const next: ImportedRecipe[] = [];
    const failed: string[] = [];
    for (const path of paths) {
      try { next.push(await importDocx(await readBinaryFile(path), fileName(path))); }
      catch { failed.push(fileName(path)); }
    }
    setRecipes((current) => [...current, ...next]);
    setFailures(failed);
    setLoading(false);
    if (next.length) showToast(`${next.length} Word-reseptiä luettiin tarkistettavaksi.`);
  };

  const readBrowserFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setLoading(true); setFailures([]); const next: ImportedRecipe[] = []; const failed: string[] = [];
    for (const file of Array.from(files)) { try { next.push(await importDocx(new Uint8Array(await file.arrayBuffer()), file.name)); } catch { failed.push(file.name); } }
    setRecipes((current) => [...current, ...next]); setFailures(failed); setLoading(false);
    if (next.length) showToast(`${next.length} Word-reseptiä luettiin tarkistettavaksi.`);
  };

  const updateRecipe = (patch: Partial<ImportedRecipe>) => setRecipes((items) => items.map((item, index) => index === active ? { ...item, ...patch } : item));
  const current = recipes[active];
  const selectedCount = recipes.filter((recipe) => recipe.selected).length;
  const commitImport = (items: Recipe[]) => {
    items.forEach(saveRecipe);
    showToast(`${items.length} reseptiä tuotiin onnistuneesti.`);
    navigate({ name: "home" });
  };
  const finish = () => {
    const selected = recipes.filter((recipe) => recipe.selected).map(({ sourceFile: _sourceFile, selected: _selected, ...recipe }) => recipe);
    if (!selected.length) return;
    const { ready, duplicates } = planRecipeImport(selected, database.recipes);
    if (duplicates.length) setImportPlan({ ready, duplicates });
    else commitImport(ready);
  };
  const resolveDuplicate = (choice: "update" | "new") => {
    if (!importPlan) return;
    const [{ incoming, existing }, ...duplicates] = importPlan.duplicates;
    const next = choice === "update"
      ? { ...incoming, id: existing.id, createdAt: existing.createdAt, deletedAt: null, lastViewedAt: existing.lastViewedAt, sync: existing.sync }
      : incoming;
    const ready = [...importPlan.ready.filter((recipe) => recipe.id !== next.id), next];
    if (duplicates.length) setImportPlan({ ready, duplicates });
    else { setImportPlan(null); commitImport(ready); }
  };
  const createImportCategory = () => { if (!current || !categoryQuery.trim()) return; const existing = database.categories.find((category) => category.name.toLocaleLowerCase("fi-FI") === categoryQuery.trim().toLocaleLowerCase("fi-FI")); const category = existing ?? addCategory(categoryQuery.trim()); updateRecipe({ categoryIds: current.categoryIds.includes(category.id) ? current.categoryIds : [...current.categoryIds, category.id] }); setCategoryQuery(""); };
  const applyBulkCategory = (scope: "selected" | "all") => {
    if (!bulkCategoryId) return;
    setRecipes((items) => items.map((item) => (scope === "all" || item.selected) && !item.categoryIds.includes(bulkCategoryId)
      ? { ...item, categoryIds: [...item.categoryIds, bulkCategoryId] }
      : item));
    const count = scope === "all" ? recipes.length : selectedCount;
    showToast(`Kategoria lisättiin ${count} reseptille.`);
  };

  if (!recipes.length && !loading) return (
    <div className="page import-page"><header className="page-header"><button className="back-button" onClick={() => navigate({ name: "home" })}><ArrowLeft /> Takaisin</button></header><div className="import-intro"><span className="eyebrow">Word-tuonti</span><h1>Tuo vanhat reseptit talteen</h1><p>Valitse yksi tai useampi Word-tiedosto. Luemme sisällön ja näytämme sen sinulle tarkistettavaksi ennen tallennusta.</p><button className="word-dropzone" onClick={chooseFiles}><span><UploadCloud /></span><strong>Valitse Word-tiedostot</strong><small>Voit valita useita .docx-tiedostoja kerralla</small></button><div className="import-promises"><div><Check /><span><strong>Mitään ei häviä</strong><small>Epäselvä sisältö säilytetään muistiinpanoissa.</small></span></div><div><Check /><span><strong>Kuvat tulevat mukaan</strong><small>Word-tiedoston kuvat tallennetaan reseptiin.</small></span></div><div><Check /><span><strong>Tarkistat kaiken itse</strong><small>Korjaa tiedot ennen lopullista tuontia.</small></span></div></div>{failures.length > 0 && <div className="validation-summary"><AlertCircle /><span>Näitä tiedostoja ei voitu lukea: {failures.join(", ")}</span></div>}</div></div>
  );

  if (loading) return <div className="page loading-page"><LoaderCircle className="spin" /><h2>Luetaan Word-reseptejä…</h2><p>Tämä voi kestää hetken, jos tiedostoissa on paljon kuvia.</p></div>;

  const activeDuplicate = importPlan?.duplicates[0];
  return (<>
    <div className="page import-review-page"><header className="page-header"><button className="back-button" onClick={() => navigate({ name: "home" })}><ArrowLeft /> Keskeytä tuonti</button><div><button className="button secondary" onClick={chooseFiles}><Plus /> Lisää tiedostoja</button><button className="button primary" disabled={!selectedCount} onClick={finish}><Import /> Tuo {selectedCount} reseptiä</button></div></header><div className="editor-title"><span className="eyebrow">Tarkista ennen tuontia</span><h1>Word-reseptien tiedot</h1><p>Valitse tuotavat reseptit ja korjaa tarvittaessa automaattisesti tunnistetut tiedot.</p></div><section className="bulk-category-card"><div><strong>Lisää sama kategoria usealle reseptille</strong><small>Valitse vasemmalta haluamasi reseptit tai käytä kaikkia reseptejä.</small></div><select value={bulkCategoryId} onChange={(event) => setBulkCategoryId(event.target.value)} aria-label="Joukkokategoria"><option value="">Valitse kategoria</option>{database.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button className="button secondary" disabled={!bulkCategoryId || !selectedCount} onClick={() => applyBulkCategory("selected")}>Lisää valituille ({selectedCount})</button><button className="button secondary" disabled={!bulkCategoryId || !recipes.length} onClick={() => applyBulkCategory("all")}>Lisää kaikille ({recipes.length})</button></section><div className="import-review-layout"><aside className="import-file-list"><h2>Tiedostot <span>{recipes.length}</span></h2>{recipes.map((recipe, index) => <button key={recipe.id} className={active === index ? "active" : ""} onClick={() => setActive(index)}><input type="checkbox" checked={recipe.selected} onClick={(event) => event.stopPropagation()} onChange={(event) => setRecipes((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))} aria-label={`Tuo ${recipe.title}`} /><FileText /><span><strong>{recipe.title}</strong><small>{recipe.sourceFile}</small></span><ChevronDown /></button>)}</aside>
      {current && <section className="import-editor form-card"><div className="import-editor-head"><div><FileCheck2 /><span><strong>Tarkistettava resepti</strong><small>Alkuperäinen teksti on tallessa alhaalla.</small></span></div><button className="icon-button danger-text" onClick={() => { const next = recipes.filter((_, index) => index !== active); setRecipes(next); setActive(Math.max(0, active - 1)); }} aria-label="Poista tuontilistalta"><Trash2 /></button></div><div className="form-grid">
        <label className="full"><span>Reseptin nimi *</span><input className="title-input" value={current.title} onChange={(event) => updateRecipe({ title: event.target.value })} /></label>
        <label><span>Annosmäärä</span><input type="number" value={current.servings ?? ""} onChange={(event) => updateRecipe({ servings: event.target.value ? Number(event.target.value) : null })} /></label>
        <label><span>Lämpötila</span><input value={current.temperature} onChange={(event) => updateRecipe({ temperature: event.target.value })} /></label>
        <label><span>Valmisteluaika (min)</span><input type="number" value={current.prepMinutes ?? ""} onChange={(event) => updateRecipe({ prepMinutes: event.target.value ? Number(event.target.value) : null })} /></label>
        <label><span>Kypsennysaika</span><input value={current.cookTimeText || (current.cookMinutes ?? "")} onChange={(event) => updateRecipe({ cookTimeText: event.target.value, cookMinutes: parseDurationInput(event.target.value) })} placeholder="esim. 15 min tai 15–18 min" /></label>
        <fieldset className="full"><legend>Tunnistetut reseptiosiot</legend><p className="field-help">Voit nimetä, yhdistää, jakaa ja järjestää osioita, vaihtaa rivin tyyppiä sekä siirtää rivejä osiosta toiseen.</p><RecipeSectionsEditor sections={current.sections} units={database.units} onAddUnit={addUnit} onChange={(sections) => updateRecipe({ sections })} /></fieldset>
        <label className="full"><span>Kategoriat</span><div className="inline-add category-search"><input value={categoryQuery} onChange={(event) => setCategoryQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), createImportCategory())} placeholder="Hae tai lisää kategoria" /><button type="button" onClick={createImportCategory}><Plus /></button></div><div className="category-picker import-category-picker">{database.categories.filter((category) => !categoryQuery || category.name.toLocaleLowerCase("fi-FI").includes(categoryQuery.toLocaleLowerCase("fi-FI"))).map((category) => <label key={category.id} className={current.categoryIds.includes(category.id) ? "selected" : ""}><input type="checkbox" checked={current.categoryIds.includes(category.id)} onChange={(event) => updateRecipe({ categoryIds: event.target.checked ? [...current.categoryIds, category.id] : current.categoryIds.filter((id) => id !== category.id) })} /><i style={{ background: category.color }} /><span>{category.name}</span><Check /></label>)}</div></label>
        <label className="full"><span>Muistiinpanot ja epäselvä sisältö</span><textarea rows={5} value={current.notes} onChange={(event) => updateRecipe({ notes: event.target.value })} /></label>
        <details className="original-text full"><summary>Katso Word-tiedoston alkuperäinen teksti</summary><pre>{current.originalText}</pre></details>
      </div></section>}
    </div></div>
    <ConfirmDialog open={!!activeDuplicate} title="Resepti on jo olemassa" confirmLabel="Päivitä olemassa oleva" alternativeLabel="Tallenna uutena" onCancel={() => setImportPlan(null)} onAlternative={() => resolveDuplicate("new")} onConfirm={() => resolveDuplicate("update")}><p>Reseptivihkossa on jo resepti nimeltä ”{activeDuplicate?.existing.title}”. Haluatko päivittää olemassa olevan reseptin?</p></ConfirmDialog>
  </>);
}
