import { Clock3, Heart, Image as ImageIcon, Star, Utensils } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { Recipe } from "../types";
import { formatMinutes, totalMinutes } from "../lib/recipeUtils";

export function RecipeCard({ recipe, compact = false }: { recipe: Recipe; compact?: boolean }) {
  const { database, navigate, saveRecipe } = useApp();
  const primaryImage = recipe.images.find((image) => image.isPrimary) ?? recipe.images[0];
  const categories = database.categories.filter((category) => recipe.categoryIds.includes(category.id));

  const toggleFavorite = (event: React.MouseEvent) => {
    event.stopPropagation();
    saveRecipe({ ...recipe, favorite: !recipe.favorite });
  };

  if (compact) {
    return (
      <article className="recipe-row" tabIndex={0} role="button" onClick={() => navigate({ name: "recipe", recipeId: recipe.id })} onKeyDown={(event) => event.key === "Enter" && navigate({ name: "recipe", recipeId: recipe.id })}>
        <div className="row-thumbnail">{primaryImage ? <img src={primaryImage.thumbnailDataUrl} alt="" /> : <ImageIcon />}</div>
        <div className="row-main"><h3>{recipe.title}</h3><span>{categories.map((item) => item.name).join(" · ") || "Luokittelematon"}</span></div>
        <span className="row-meta"><Clock3 /> {formatMinutes(totalMinutes(recipe))}</span>
        <span className="row-meta"><Utensils /> {recipe.servings ? `${recipe.servings} annosta` : "–"}</span>
        <button className={`favorite-button ${recipe.favorite ? "active" : ""}`} onClick={toggleFavorite} aria-label={recipe.favorite ? "Poista suosikeista" : "Lisää suosikiksi"}><Heart fill={recipe.favorite ? "currentColor" : "none"} /></button>
      </article>
    );
  }

  return (
    <article className="recipe-card" tabIndex={0} role="button" onClick={() => navigate({ name: "recipe", recipeId: recipe.id })} onKeyDown={(event) => event.key === "Enter" && navigate({ name: "recipe", recipeId: recipe.id })}>
      <div className="card-image">
        {primaryImage ? <img src={primaryImage.thumbnailDataUrl} alt={`Reseptin ${recipe.title} kuva`} /> : <div className="image-placeholder"><ImageIcon /><span>Lisää kuva</span></div>}
        <button className={`favorite-button overlay ${recipe.favorite ? "active" : ""}`} onClick={toggleFavorite} aria-label={recipe.favorite ? "Poista suosikeista" : "Lisää suosikiksi"}><Heart fill={recipe.favorite ? "currentColor" : "none"} /></button>
      </div>
      <div className="card-body">
        <div className="category-line">{categories.slice(0, 2).map((category) => <span key={category.id} style={{ "--category": category.color } as React.CSSProperties}>{category.name}</span>)}</div>
        <h3>{recipe.title}</h3>
        {recipe.description && <p>{recipe.description}</p>}
        <div className="card-meta"><span><Clock3 /> {formatMinutes(totalMinutes(recipe))}</span>{recipe.servings && <span><Utensils /> {recipe.servings} annosta</span>}{recipe.rating !== null && <span className="card-rating"><Star fill="currentColor" /> {recipe.rating.toLocaleString("fi-FI")} / 5</span>}</div>
      </div>
    </article>
  );
}
