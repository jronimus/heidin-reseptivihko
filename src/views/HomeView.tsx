import { ChevronDown, Clock3, Grid2X2, Heart, Import, List, Plus, Search, SlidersHorizontal, Sparkles, UtensilsCrossed, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useApp } from "../context/AppContext";
import { RecipeCard } from "../components/RecipeCard";
import { EmptyState } from "../components/EmptyState";
import { recipeSearchText, totalMinutes } from "../lib/recipeUtils";

type Sort = "updated" | "created" | "alpha" | "fastest" | "favorites";

export function HomeView() {
  const { database, navigate, updateSettings } = useApp();
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [tag, setTag] = useState("");
  const [ingredient, setIngredient] = useState("");
  const [maxMinutes, setMaxMinutes] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const recipes = database.recipes.filter((recipe) => !recipe.deletedAt);
  const tags = [...new Set(recipes.flatMap((recipe) => recipe.tags))].sort((a, b) => a.localeCompare(b, "fi"));
  const tagSuggestions = query.trim()
    ? tags.filter((value) => value.toLocaleLowerCase("fi-FI").includes(query.trim().toLocaleLowerCase("fi-FI"))).slice(0, 6)
    : [];

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("fi-FI");
    const normalizedIngredient = ingredient.trim().toLocaleLowerCase("fi-FI");
    return recipes.filter((recipe) => {
      const categoryNames = database.categories.filter((category) => recipe.categoryIds.includes(category.id)).map((category) => category.name);
      if (normalizedQuery && !recipeSearchText(recipe, categoryNames).includes(normalizedQuery)) return false;
      if (favoritesOnly && !recipe.favorite) return false;
      if (categoryId && !recipe.categoryIds.includes(categoryId)) return false;
      if (tag && !recipe.tags.includes(tag)) return false;
      if (normalizedIngredient && !recipe.ingredients.some((item) => item.name.toLocaleLowerCase("fi-FI").includes(normalizedIngredient))) return false;
      if (maxMinutes && (totalMinutes(recipe) ?? Number.MAX_SAFE_INTEGER) > Number(maxMinutes)) return false;
      return true;
    }).sort((a, b) => {
      if (sort === "alpha") return a.title.localeCompare(b.title, "fi");
      if (sort === "created") return b.createdAt.localeCompare(a.createdAt);
      if (sort === "fastest") return (totalMinutes(a) ?? 99999) - (totalMinutes(b) ?? 99999);
      if (sort === "favorites") return Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [recipes, database.categories, query, favoritesOnly, categoryId, tag, ingredient, maxMinutes, sort]);

  const recent = [...recipes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  const viewed = recipes.filter((recipe) => recipe.lastViewedAt).sort((a, b) => (b.lastViewedAt ?? "").localeCompare(a.lastViewedAt ?? "")).slice(0, 4);
  const activeFilterCount = [favoritesOnly, categoryId, tag, ingredient, maxMinutes].filter(Boolean).length;
  const clearFilters = () => { setFavoritesOnly(false); setCategoryId(""); setTag(""); setIngredient(""); setMaxMinutes(""); };

  return (
    <div className="page home-page">
      <section className="hero-section">
        <div><span className="eyebrow"><Sparkles /> Oma reseptikokoelmasi</span><h1>Mitähän hyvää<br />tänään tehtäisiin?</h1><p>Tutut maut, tärkeät muistot ja parhaat reseptit yhdessä paikassa.</p></div>
        <div className="hero-actions"><button className="button primary large" onClick={() => navigate({ name: "editor" })}><Plus /> Lisää uusi resepti</button><button className="button secondary large" onClick={() => navigate({ name: "import" })}><Import /> Tuo Wordista</button></div>
      </section>

      <section className="search-panel" aria-label="Reseptien haku ja suodatus">
        <div className="search-field-wrap"><label className="search-field"><Search /><span className="sr-only">Hae reseptejä</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Hae nimellä, aineksella tai muulla tekstillä…" autoComplete="off" />{query && <button className="icon-button" onClick={() => setQuery("")} aria-label="Tyhjennä haku"><X /></button>}</label>{tagSuggestions.length > 0 && <div className="search-suggestions" role="listbox" aria-label="Tunniste-ehdotukset">{tagSuggestions.map((value) => <button type="button" key={value} onClick={() => { setTag(value); setQuery(""); }}><span>#{value}</span><small>{value} – tunniste</small></button>)}</div>}</div>
        <button className={`button filter-button ${filtersOpen || activeFilterCount ? "active" : ""}`} onClick={() => setFiltersOpen((value) => !value)} aria-expanded={filtersOpen}><SlidersHorizontal /> Suodata {activeFilterCount > 0 && <strong>{activeFilterCount}</strong>}</button>
        <label className="select-field compact"><span className="sr-only">Lajittelu</span><select value={sort} onChange={(event) => setSort(event.target.value as Sort)}><option value="updated">Viimeksi muokatut</option><option value="created">Viimeksi lisätyt</option><option value="alpha">Aakkosjärjestys</option><option value="fastest">Nopeimmat ensin</option><option value="favorites">Suosikit ensin</option></select><ChevronDown /></label>
      </section>

      {filtersOpen && <section className="filter-panel">
        <label className="check-chip"><input type="checkbox" checked={favoritesOnly} onChange={(event) => setFavoritesOnly(event.target.checked)} /><Heart /> Vain suosikit</label>
        <label><span>Kategoria</span><select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Kaikki kategoriat</option>{database.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label><span>Tunniste</span><select value={tag} onChange={(event) => setTag(event.target.value)}><option value="">Kaikki tunnisteet</option>{tags.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>Sisältää aineksen</span><input value={ingredient} onChange={(event) => setIngredient(event.target.value)} placeholder="esim. peruna" /></label>
        <label><span>Enintään</span><select value={maxMinutes} onChange={(event) => setMaxMinutes(event.target.value)}><option value="">Mikä tahansa aika</option><option value="15">15 minuuttia</option><option value="30">30 minuuttia</option><option value="60">1 tunti</option><option value="120">2 tuntia</option></select></label>
        {activeFilterCount > 0 && <button className="text-button" onClick={clearFilters}><X /> Tyhjennä suodattimet</button>}
      </section>}
      {tag && <div className="active-tag-search"><span>#{tag}</span><strong>Tunnistehaku</strong><button onClick={() => setTag("")} aria-label={`Poista tunnistehaku ${tag}`}><X /></button></div>}

      {!query && !activeFilterCount && recipes.length > 0 && <div className="quick-stats">
        <button onClick={() => { setFavoritesOnly(false); clearFilters(); }}><span><UtensilsCrossed /></span><strong>{recipes.length}</strong><small>kaikki reseptit</small></button>
        <button onClick={() => setFavoritesOnly(true)}><span><Heart /></span><strong>{recipes.filter((recipe) => recipe.favorite).length}</strong><small>suosikkia</small></button>
        <button onClick={() => setFiltersOpen(true)}><span><Clock3 /></span><strong>{recipes.filter((recipe) => (totalMinutes(recipe) ?? 999) <= 30).length}</strong><small>alle 30 min</small></button>
      </div>}

      <section className="content-section">
        <div className="section-heading"><div><span className="eyebrow">{query || activeFilterCount ? "Hakutulos" : "Koko reseptivihko"}</span><h2>{query || activeFilterCount ? `${filtered.length} reseptiä löytyi` : "Kaikki reseptit"}</h2></div><div className="view-toggle" role="group" aria-label="Näkymätapa"><button className={database.settings.viewMode === "grid" ? "active" : ""} onClick={() => updateSettings({ viewMode: "grid" })} aria-label="Korttinäkymä"><Grid2X2 /></button><button className={database.settings.viewMode === "list" ? "active" : ""} onClick={() => updateSettings({ viewMode: "list" })} aria-label="Listanäkymä"><List /></button></div></div>
        {filtered.length ? <div className={database.settings.viewMode === "grid" ? "recipe-grid" : "recipe-list"}>{filtered.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} compact={database.settings.viewMode === "list"} />)}</div> : <EmptyState icon={UtensilsCrossed} title={recipes.length ? "Näillä ehdoilla ei löytynyt reseptejä" : "Reseptivihkosi odottaa ensimmäistä reseptiä"} action={recipes.length ? <button className="button secondary" onClick={clearFilters}>Tyhjennä suodattimet</button> : <div className="empty-actions"><button className="button primary" onClick={() => navigate({ name: "editor" })}><Plus /> Lisää resepti</button><button className="button secondary" onClick={() => navigate({ name: "import" })}><Import /> Tuo Wordista</button></div>}>{recipes.length ? "Kokeile muuttaa hakusanaa tai suodattimia." : "Lisää uusi resepti tai tuo vanhat reseptit Word-tiedostoista."}</EmptyState>}
      </section>

      {!query && !activeFilterCount && recent.length > 0 && <section className="content-section secondary-section"><div className="section-heading"><div><span className="eyebrow">Tuoreet lisäykset</span><h2>Viimeksi lisätyt</h2></div></div><div className="mini-grid">{recent.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}</div></section>}
      {!query && !activeFilterCount && viewed.length > 0 && <section className="content-section secondary-section"><div className="section-heading"><div><span className="eyebrow">Takaisin tutun äärelle</span><h2>Viimeksi katsotut</h2></div></div><div className="mini-grid">{viewed.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}</div></section>}
    </div>
  );
}
