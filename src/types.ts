export type SyncStatus = "local" | "pending" | "synced" | "conflict" | "error";

export interface Ingredient {
  id: string;
  /** Original free-form quantity. Kept as text so values such as 1½ and "maun mukaan" survive. */
  quantityText: string;
  /** Legacy numeric value used for safe serving scaling when the quantity is unambiguous. */
  amount: number | null;
  unitId: string | null;
  unit: string;
  name: string;
  note: string;
}

export interface RecipeStep { id: string; text: string; }

export interface RecipeSection {
  id: string;
  title: string;
  ingredients: Ingredient[];
  instructionSteps: RecipeStep[];
  notes: string;
  sortOrder: number;
}

export interface RecipeImage {
  id: string;
  name: string;
  dataUrl: string;
  thumbnailDataUrl: string;
  isPrimary: boolean;
}

export interface Category { id: string; name: string; color: string; sortOrder: number; }
export interface MeasurementUnit { id: string; name: string; abbreviation: string; sortOrder: number; }

export interface SyncMetadata {
  version: number;
  updatedBy: string;
  eTag: string | null;
  status: SyncStatus;
  lastSyncedAt: string | null;
}

export interface Recipe {
  id: string;
  title: string;
  description: string;
  sections: RecipeSection[];
  /** Flattened compatibility views for schema v1 backups and search. */
  ingredients: Ingredient[];
  steps: RecipeStep[];
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  /** Free-form cooking time shown to the user, including ranges such as 15–18 min. */
  cookTimeText: string;
  totalMinutes: number | null;
  temperature: string;
  categoryIds: string[];
  tags: string[];
  favorite: boolean;
  images: RecipeImage[];
  source: string;
  notes: string;
  /** Oma 0–5 arvio. Desimaalit sallitaan yhden kymmenesosan tarkkuudella. */
  rating: number | null;
  ratingComment: string;
  originalText: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  lastViewedAt: string | null;
  sync: SyncMetadata;
}

export type FamilyRole = "owner" | "editor" | "viewer";
export interface FamilyMember { id: string; email: string; displayName: string; role: FamilyRole; }
export interface Family {
  id: string;
  name: string;
  ownerAccountId: string;
  driveId: string;
  rootItemId: string;
  role: FamilyRole;
  members: FamilyMember[];
  deltaLink: string | null;
  lastSyncedAt: string | null;
}

export interface PendingSyncOperation {
  id: string;
  familyId: string;
  entityType: "recipe" | "image" | "settings" | "trash" | "family";
  entityId: string;
  action: "upsert" | "delete";
  queuedAt: string;
  attempts: number;
  lastError: string | null;
}

export interface ConflictRecord {
  id: string;
  familyId: string;
  recipeId: string;
  localRecipe: Recipe;
  remoteRecipe: Recipe;
  detectedAt: string;
}

export interface RecipeHistoryEntry { id: string; recipeId: string; savedAt: string; recipe: Recipe; }

export type ThemePreference = "system" | "light" | "dark";

export interface AppSettings {
  includeImagesInPrint: boolean;
  printLayout: "normal" | "compact";
  lastBackupAt: string | null;
  viewMode: "grid" | "list";
  syncEnabled: boolean;
  theme: ThemePreference;
}

export interface Database {
  schemaVersion: number;
  recipes: Recipe[];
  categories: Category[];
  units: MeasurementUnit[];
  settings: AppSettings;
  draft: Recipe | null;
  families: Family[];
  activeFamilyId: string | null;
  syncQueue: PendingSyncOperation[];
  conflicts: ConflictRecord[];
  history: RecipeHistoryEntry[];
}

export type Screen =
  | { name: "home" }
  | { name: "recipe"; recipeId: string }
  | { name: "editor"; recipeId?: string }
  | { name: "import" }
  | { name: "trash" }
  | { name: "categories" }
  | { name: "settings" };

export interface ImportedRecipe extends Recipe { sourceFile: string; selected: boolean; }
export type ToastKind = "success" | "error" | "info";
export interface ToastMessage { id: string; text: string; kind: ToastKind; }
