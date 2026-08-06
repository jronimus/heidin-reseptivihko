import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Category, Database, MeasurementUnit, Recipe, Screen, ToastMessage } from "../types";
import { loadDatabase, saveDatabase } from "../lib/storage";
import { createDefaultDatabase, createId, normalizeRecipeSections } from "../data/defaultData";
import { moveItem } from "../lib/recipeUtils";
import { shouldReturnToMicrosoftSettings } from "../services/auth";
import { screenFromUrl, screenToUrl } from "../lib/navigation";
import { watchTheme } from "../lib/theme";

interface AppContextValue {
  database: Database;
  loading: boolean;
  storageError: string | null;
  screen: Screen;
  toasts: ToastMessage[];
  navigate: (screen: Screen) => void;
  saveRecipe: (recipe: Recipe) => void;
  saveRecipes: (recipes: Recipe[]) => void;
  deleteRecipe: (id: string) => void;
  restoreRecipe: (id: string) => void;
  permanentlyDeleteRecipe: (id: string) => void;
  markViewed: (id: string) => void;
  setDraft: (recipe: Recipe | null) => void;
  setDatabase: (database: Database) => void;
  updateSettings: (settings: Partial<Database["settings"]>) => void;
  addCategory: (name: string) => Category;
  updateCategory: (category: Category) => void;
  removeCategory: (id: string) => void;
  moveCategory: (id: string, direction: -1 | 1) => void;
  addUnit: (name: string) => MeasurementUnit;
  updateUnit: (unit: MeasurementUnit) => void;
  removeUnit: (id: string) => void;
  moveUnit: (id: string, direction: -1 | 1) => void;
  showToast: (text: string, kind?: ToastMessage["kind"]) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [database, setDatabaseState] = useState<Database>(createDefaultDatabase);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>(() => shouldReturnToMicrosoftSettings() ? { name: "settings" } : screenFromUrl(window.location.href));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const loaded = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, kind: ToastMessage["kind"] = "success") => {
    const id = createId();
    setToasts((items) => [...items, { id, text, kind }]);
    window.setTimeout(() => setToasts((items) => items.filter((toast) => toast.id !== id)), 4200);
  }, []);

  useEffect(() => {
    loadDatabase()
      .then((data) => { setDatabaseState(data); loaded.current = true; })
      .catch((error: unknown) => setStorageError(error instanceof Error ? error.message : "Tietojen lataus epäonnistui."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    window.history.replaceState({}, "", screenToUrl(screen, window.location.href));
    const restoreScreen = () => {
      setScreen(screenFromUrl(window.location.href));
      window.scrollTo({ top: 0, behavior: "auto" });
    };
    window.addEventListener("popstate", restoreScreen);
    return () => window.removeEventListener("popstate", restoreScreen);
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    return watchTheme(database.settings.theme);
  }, [database.settings.theme, loading]);

  useEffect(() => {
    if (!loaded.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveDatabase(database).then(() => setStorageError(null)).catch((error: unknown) => {
        setStorageError(error instanceof Error ? error.message : "Tietojen tallennus epäonnistui.");
      });
    }, 450);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [database]);

  const navigate = useCallback((next: Screen) => {
    setScreen(next);
    window.history.pushState({}, "", screenToUrl(next, window.location.href));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const saveRecipe = useCallback((recipe: Recipe) => {
    const now = new Date().toISOString();
    setDatabaseState((current) => {
      const exists = current.recipes.some((item) => item.id === recipe.id);
      const currentRecipe = current.recipes.find((item) => item.id === recipe.id);
      const syncPending = current.settings.syncEnabled && !!current.activeFamilyId;
      const normalized = normalizeRecipeSections({
        ...recipe, title: recipe.title.trim(), updatedAt: now,
        sync: { ...recipe.sync, version: exists ? recipe.sync.version + 1 : recipe.sync.version, status: syncPending ? "pending" : recipe.sync.status },
      });
      const historyCandidates = currentRecipe ? [{ id: createId(), recipeId: recipe.id, savedAt: now, recipe: structuredClone(currentRecipe) }, ...current.history] : current.history;
      const historyCounts = new Map<string, number>();
      const history = historyCandidates.filter((item) => { const count = historyCounts.get(item.recipeId) ?? 0; historyCounts.set(item.recipeId, count + 1); return count < 20; });
      const syncQueue = syncPending ? [...current.syncQueue.filter((item) => !(item.entityType === "recipe" && item.entityId === recipe.id)), { id: createId(), familyId: current.activeFamilyId!, entityType: "recipe" as const, entityId: recipe.id, action: "upsert" as const, queuedAt: now, attempts: 0, lastError: null }] : current.syncQueue;
      return {
        ...current,
        recipes: exists
          ? current.recipes.map((item) => item.id === recipe.id ? normalized : item)
          : [normalized, ...current.recipes],
        draft: current.draft?.id === recipe.id ? null : current.draft,
        history,
        syncQueue,
      };
    });
  }, []);

  const saveRecipes = useCallback((recipes: Recipe[]) => {
    setDatabaseState((current) => ({ ...current, recipes: [...recipes.map(normalizeRecipeSections), ...current.recipes] }));
  }, []);

  const deleteRecipe = useCallback((id: string) => {
    const deletedAt = new Date().toISOString();
    setDatabaseState((current) => {
      const queued = current.settings.syncEnabled && current.activeFamilyId ? [...current.syncQueue.filter((item) => !(item.entityType === "trash" && item.entityId === id)), { id: createId(), familyId: current.activeFamilyId, entityType: "trash" as const, entityId: id, action: "upsert" as const, queuedAt: deletedAt, attempts: 0, lastError: null }] : current.syncQueue;
      return { ...current, recipes: current.recipes.map((recipe) => recipe.id === id ? { ...recipe, deletedAt, updatedAt: deletedAt, sync: { ...recipe.sync, status: current.settings.syncEnabled ? "pending" : recipe.sync.status } } : recipe), syncQueue: queued };
    });
  }, []);

  const restoreRecipe = useCallback((id: string) => {
    setDatabaseState((current) => { const now = new Date().toISOString(); return { ...current, recipes: current.recipes.map((recipe) => recipe.id === id ? { ...recipe, deletedAt: null, updatedAt: now, sync: { ...recipe.sync, status: current.settings.syncEnabled ? "pending" : recipe.sync.status } } : recipe), syncQueue: current.settings.syncEnabled && current.activeFamilyId ? [...current.syncQueue, { id: createId(), familyId: current.activeFamilyId, entityType: "recipe" as const, entityId: id, action: "upsert" as const, queuedAt: now, attempts: 0, lastError: null }] : current.syncQueue }; });
  }, []);

  const permanentlyDeleteRecipe = useCallback((id: string) => {
    setDatabaseState((current) => { const now = new Date().toISOString(); return { ...current, recipes: current.recipes.filter((recipe) => recipe.id !== id), syncQueue: current.settings.syncEnabled && current.activeFamilyId ? [...current.syncQueue, { id: createId(), familyId: current.activeFamilyId, entityType: "recipe" as const, entityId: id, action: "delete" as const, queuedAt: now, attempts: 0, lastError: null }] : current.syncQueue }; });
  }, []);

  const markViewed = useCallback((id: string) => {
    setDatabaseState((current) => ({
      ...current,
      recipes: current.recipes.map((recipe) => recipe.id === id ? { ...recipe, lastViewedAt: new Date().toISOString() } : recipe),
    }));
  }, []);

  const setDraft = useCallback((recipe: Recipe | null) => {
    setDatabaseState((current) => ({ ...current, draft: recipe }));
  }, []);

  const setDatabase = useCallback((next: Database) => {
    setDatabaseState(next);
    loaded.current = true;
  }, []);

  const updateSettings = useCallback((settings: Partial<Database["settings"]>) => {
    setDatabaseState((current) => ({ ...current, settings: { ...current.settings, ...settings } }));
  }, []);

  const addCategory = useCallback((name: string): Category => {
    let category: Category = { id: createId(), name: name.trim(), color: "#9a4f58", sortOrder: 0 };
    setDatabaseState((current) => { category = { ...category, sortOrder: current.categories.length }; return { ...current, categories: [...current.categories, category] }; });
    return category;
  }, []);

  const updateCategory = useCallback((category: Category) => {
    setDatabaseState((current) => ({
      ...current,
      categories: current.categories.map((item) => item.id === category.id ? category : item),
    }));
  }, []);

  const removeCategory = useCallback((id: string) => {
    setDatabaseState((current) => ({
      ...current,
      categories: current.categories.filter((category) => category.id !== id),
      recipes: current.recipes.map((recipe) => ({ ...recipe, categoryIds: recipe.categoryIds.filter((value) => value !== id) })),
    }));
  }, []);

  const moveCategory = useCallback((id: string, direction: -1 | 1) => {
    setDatabaseState((current) => {
      const ordered = [...current.categories].sort((a, b) => a.sortOrder - b.sortOrder);
      const moved = moveItem(ordered, ordered.findIndex((item) => item.id === id), direction).map((item, index) => ({ ...item, sortOrder: index }));
      return { ...current, categories: moved };
    });
  }, []);

  const addUnit = useCallback((name: string): MeasurementUnit => {
    let unit: MeasurementUnit = { id: createId(), name: name.trim(), abbreviation: name.trim(), sortOrder: 0 };
    setDatabaseState((current) => { unit = { ...unit, sortOrder: current.units.length }; return { ...current, units: [...current.units, unit] }; });
    return unit;
  }, []);
  const updateUnit = useCallback((unit: MeasurementUnit) => setDatabaseState((current) => ({ ...current, units: current.units.map((item) => item.id === unit.id ? unit : item) })), []);
  const removeUnit = useCallback((id: string) => setDatabaseState((current) => ({ ...current, units: current.units.filter((unit) => unit.id !== id), recipes: current.recipes.map((recipe) => normalizeRecipeSections({ ...recipe, sections: recipe.sections.map((section) => ({ ...section, ingredients: section.ingredients.map((ingredient) => ingredient.unitId === id ? { ...ingredient, unitId: null } : ingredient) })) })) })), []);
  const moveUnit = useCallback((id: string, direction: -1 | 1) => setDatabaseState((current) => {
    const ordered = [...current.units].sort((a, b) => a.sortOrder - b.sortOrder);
    return { ...current, units: moveItem(ordered, ordered.findIndex((item) => item.id === id), direction).map((item, index) => ({ ...item, sortOrder: index })) };
  }), []);

  const value = useMemo<AppContextValue>(() => ({
    database, loading, storageError, screen, toasts, navigate, saveRecipe, saveRecipes,
    deleteRecipe, restoreRecipe, permanentlyDeleteRecipe, markViewed, setDraft, setDatabase,
    updateSettings, addCategory, updateCategory, removeCategory, moveCategory,
    addUnit, updateUnit, removeUnit, moveUnit, showToast,
    dismissToast: (id) => setToasts((items) => items.filter((toast) => toast.id !== id)),
  }), [database, loading, storageError, screen, toasts, navigate, saveRecipe, saveRecipes,
    deleteRecipe, restoreRecipe, permanentlyDeleteRecipe, markViewed, setDraft, setDatabase,
    updateSettings, addCategory, updateCategory, removeCategory, moveCategory,
    addUnit, updateUnit, removeUnit, moveUnit, showToast]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp pitää kutsua AppProvider-komponentin sisällä.");
  return value;
}
