import { lazy, Suspense } from "react";
import { LoaderCircle } from "lucide-react";
import { Layout } from "./components/Layout";
import { UpdateManager } from "./components/UpdateManager";
import { useApp } from "./context/AppContext";
import { HomeView } from "./views/HomeView";
const CategoriesView = lazy(() => import("./views/CategoriesView").then((module) => ({ default: module.CategoriesView })));
const EditorView = lazy(() => import("./views/EditorView").then((module) => ({ default: module.EditorView })));
const ImportView = lazy(() => import("./views/ImportView").then((module) => ({ default: module.ImportView })));
const RecipeView = lazy(() => import("./views/RecipeView").then((module) => ({ default: module.RecipeView })));
const SettingsView = lazy(() => import("./views/SettingsView").then((module) => ({ default: module.SettingsView })));
const TrashView = lazy(() => import("./views/TrashView").then((module) => ({ default: module.TrashView })));

export default function App() {
  const { loading, screen } = useApp();
  if (loading) return <div className="app-loading"><div className="brand-mark"><LoaderCircle className="spin" /></div><h1>Heidin Reseptivihko</h1><p>Avataan reseptikokoelmaa…</p></div>;
  let content: React.ReactNode;
  switch (screen.name) {
    case "recipe": content = <RecipeView recipeId={screen.recipeId} />; break;
    case "editor": content = <EditorView recipeId={screen.recipeId} />; break;
    case "import": content = <ImportView />; break;
    case "trash": content = <TrashView />; break;
    case "categories": content = <CategoriesView />; break;
    case "settings": content = <SettingsView />; break;
    default: content = <HomeView />;
  }
  return <><Layout><Suspense fallback={<div className="page loading-page"><LoaderCircle className="spin" /><p>Avataan näkymää…</p></div>}>{content}</Suspense></Layout><UpdateManager /></>;
}
