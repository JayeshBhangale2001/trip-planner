import * as React from 'react';
import {
  FP_MEALS,
  getDaySummary,
  getProgressSummary,
  parseFoods,
  parseRecipes,
  searchFoods,
  type DiaryRow,
  type FoodBasis,
  type FoodItem,
  type FpMeal,
} from '../mindspace/lib/fitness-pal';
import { localDiaryDate, shiftDiaryDate } from '../mindspace/lib/diary-app';
import { loadSessionJson, saveSessionJson } from '../mindspace/lib/app-page-state';
import { FITNESS_PAL_CSS } from './ui/fitness-pal.css';
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Progress,
  Select,
  Separator,
  Sheet,
  Tabs,
} from './ui/primitives';

const h = React.createElement;

export type FitnessTab = 'dashboard' | 'diary' | 'progress' | 'more';
export type ThemeChoice = 'system' | 'light' | 'dark';

export interface UsdaResult {
  name: string;
  brand?: string;
  source: 'usda';
  sourceId: string;
  basis: FoodBasis;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FitnessPalProps {
  completion: number;
  vaultName: string;
  vaultInitial: string;
  date: string;
  tab: FitnessTab;
  hostScheme: 'light' | 'dark';
  themeChoice: ThemeChoice;
  writable: boolean;
  busy: boolean;
  pending: boolean;
  queuedCount: number;
  queuedErrors: { key: string; label: string; error: string }[];
  syncingQueue: boolean;
  error: string;
  status: string;
  statusSeq?: number;
  canUndo: boolean;
  files: {
    foods?: string;
    servings?: string;
    diary?: string;
    goals?: string;
    weight?: string;
    water?: string;
    exercise?: string;
    recipes?: string;
    recipeItems?: string;
    recents?: string;
    favorites?: string;
  };
  onNavigate: (tab: FitnessTab, date: string) => void;
  onThemeChoice: (choice: ThemeChoice) => void;
  onOpenVaultFiles: () => void;
  onRefresh: () => Promise<void>;
  onSyncQueue: () => Promise<void>;
  onDismissQueuedError: (key: string) => void;
  onSignOut: () => Promise<void>;
  onLogFood: (input: {
    date: string;
    items: {
      text?: string;
      food_id?: string;
      quantity: number;
      unit: string;
      meal: FpMeal;
      estimate?: boolean;
      calories?: number;
      protein?: number;
      carbs?: number;
      fat?: number;
    }[];
  }) => Promise<void>;
  onUpdateEntry: (patch: {
    id: string;
    meal?: FpMeal;
    quantity?: number;
    unit?: string;
    food_id?: string;
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
  }) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onSetGoals: (input: {
    date: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  }) => Promise<void>;
  onLogWater: (date: string, ml: number) => Promise<void>;
  onLogWeight: (date: string, kg: number) => Promise<void>;
  onLogExercise: (input: {
    date: string;
    name: string;
    minutes: number;
    calories?: number | null;
  }) => Promise<void>;
  onDeleteExercise: (id: string) => Promise<void>;
  onCreateCustomFood: (input: {
    name: string;
    brand?: string;
    basis?: FoodBasis;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    servingLabel: string;
    servingGrams: number;
  }) => Promise<void>;
  onCreateRecipe: (input: {
    name: string;
    servings?: number;
    items: { food_id: string; quantity: number; unit: string }[];
  }) => Promise<void>;
  onLogRecipe: (recipeId: string, date: string, meal: FpMeal, servingsMultiplier?: number) => Promise<void>;
  onLookupBarcode: (code: string) => Promise<{ found: boolean; foodId?: string }>;
  onSearchUsda: (query: string) => Promise<{ available: boolean; results: UsdaResult[] }>;
  onImportExternalFood: (product: UsdaResult) => Promise<string>;
  onToggleFavorite: (foodId: string) => Promise<void>;
  onCopyYesterday: (date: string) => Promise<void>;
  onRetry: () => void;
  onForget: () => void;
  onUndo: () => void;
  onDismissStatus?: () => void;
  onSheetChange?: (hasOverlay: boolean) => void;
  closeSignal?: number;
}

const fmtInt = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n);
const fmt1 = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);

function formatDayHeading(date: string): { title: string; subtitle: string } {
  const today = localDiaryDate();
  const d = new Date(date + 'T12:00:00');
  const subtitle = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d);
  if (date === today) return { title: 'Today', subtitle };
  if (date === shiftDiaryDate(today, -1)) return { title: 'Yesterday', subtitle };
  if (date === shiftDiaryDate(today, 1)) return { title: 'Tomorrow', subtitle };
  return { title: subtitle, subtitle: date };
}

function SvgIcon({ name, size = 20, color = 'currentColor' }: { name: string; size?: number; color?: string }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'home':
      return h('svg', common, h('path', { d: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' }));
    case 'diary':
      return h('svg', common, h('rect', { x: 4, y: 4, width: 16, height: 17, rx: 2 }), h('path', { d: 'M8 2v4M16 2v4M4 10h16' }));
    case 'plus':
      return h('svg', { ...common, strokeWidth: 2.5 }, h('path', { d: 'M12 5v14M5 12h14' }));
    case 'progress':
      return h('svg', common, h('path', { d: 'M4 20V14M10 20V8M16 20V11M21 20H3' }));
    case 'more':
      return h('svg', common, h('circle', { cx: 6, cy: 12, r: 1.5, fill: color }), h('circle', { cx: 12, cy: 12, r: 1.5, fill: color }), h('circle', { cx: 18, cy: 12, r: 1.5, fill: color }));
    case 'dumbbell':
      return h('svg', common, h('path', { d: 'M6 7v10M18 7v10M3 9v6M21 9v6M6 12h12' }));
    case 'wheat':
      return h('svg', common, h('path', { d: 'M12 22V6M12 10c-2-2-4-2-5-1 1 2 3 3 5 3M12 14c-2-2-4-2-5-1 1 2 3 3 5 3M12 10c2-2 4-2 5-1-1 2-3 3-5 3M12 14c2-2 4-2 5-1-1 2-3 3-5 3' }));
    case 'drop':
      return h('svg', { ...common, fill: color, stroke: 'none' }, h('path', { d: 'M12 2.5C9.2 6.8 6 10.6 6 14.3a6 6 0 0 0 12 0c0-3.7-3.2-7.5-6-11.8z' }));
    case 'steps':
      return h('svg', common, h('path', { d: 'M8 14c0-2 1-4 2.2-4S12 11.8 12 14c0 1.4-.5 2.5-2 2.5S8 15.4 8 14zM14 9c0-2 1-4 2.2-4S18 6.8 18 9c0 1.4-.5 2.5-2 2.5S14 10.4 14 9z' }));
    case 'glass':
      return h('svg', { ...common, viewBox: '0 0 24 24' }, h('path', { d: 'M6 4h12l-1.5 16h-9L6 4z' }));
    case 'search':
      return h('svg', common, h('circle', { cx: 11, cy: 11, r: 7 }), h('path', { d: 'm20 20-3.5-3.5' }));
    case 'barcode':
      return h('svg', common, h('path', { d: 'M4 6v12M8 6v12M11 6v12M15 6v12M19 6v12' }));
    case 'star':
      return h('svg', common, h('polygon', { points: '12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2' }));
    case 'chevron-left':
      return h('svg', common, h('path', { d: 'm15 18-6-6 6-6' }));
    case 'chevron-right':
      return h('svg', common, h('path', { d: 'm9 18 6-6-6-6' }));
    case 'chevron-down':
      return h('svg', common, h('path', { d: 'm6 9 6 6 6-6' }));
    case 'trash':
      return h('svg', common, h('path', { d: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3' }));
    default:
      return h('svg', common, h('circle', { cx: 12, cy: 12, r: 8 }));
  }
}

function formatServingDetail(
  label: string,
  grams: number,
  basis: 'per_100_g' | 'per_100_ml' = 'per_100_g',
): string {
  const unit = basis === 'per_100_ml' ? 'ml' : 'g';
  const norm = label.trim().toLowerCase();
  const bare = `${grams} ${unit}`;
  if (norm === bare || norm === `${grams}${unit}` || norm.includes(`(${bare})`)) {
    return label;
  }
  return `${label} (${bare})`;
}

function CalorieRing({
  goal,
  food,
  remaining,
}: {
  goal: number | null;
  food: number;
  remaining: number | null;
}) {
  const size = 154;
  const r = 60;
  const circ = 2 * Math.PI * r;
  const pct = goal && goal > 0 ? Math.min(1, Math.max(0, food / goal)) : food > 0 ? 0.25 : 0;
  const offset = circ * (1 - pct);
  const over = remaining !== null && remaining < 0;
  const displayNum = remaining !== null ? Math.abs(remaining) : food;
  const label = remaining === null ? 'Logged' : over ? 'Over' : 'Remaining';

  return h(
    'div',
    { className: 'fp-ring-wrap' },
    h(
      'svg',
      { width: size, height: size, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': true },
      h('circle', {
        cx: size / 2,
        cy: size / 2,
        r,
        fill: 'none',
        stroke: 'var(--fp-ring-track)',
        strokeWidth: 12,
      }),
      h('circle', {
        cx: size / 2,
        cy: size / 2,
        r,
        fill: 'none',
        stroke: over ? 'var(--fp-danger)' : 'var(--fp-primary)',
        strokeWidth: 12,
        strokeLinecap: 'round',
        strokeDasharray: circ,
        strokeDashoffset: offset,
        transform: `rotate(-90 ${size / 2} ${size / 2})`,
      }),
    ),
    h(
      'div',
      { className: 'fp-ring-center' },
      h('span', { className: 'fp-ring-number', 'data-testid': 'fp-ring-value' }, fmtInt(displayNum)),
      h('span', { className: 'fp-ring-label' }, label),
      h('span', { className: 'fp-ring-unit' }, 'kcal'),
    ),
  );
}

function MacroDonut({ protein, carbs, fat, calories }: { protein: number; carbs: number; fat: number; calories: number }) {
  const pCal = protein * 4;
  const cCal = carbs * 4;
  const fCal = fat * 9;
  const total = pCal + cCal + fCal || 1;
  const r = 44;
  const circ = 2 * Math.PI * r;
  const pLen = (pCal / total) * circ;
  const cLen = (cCal / total) * circ;
  const fLen = (fCal / total) * circ;
  const pPct = Math.round((pCal / total) * 100);
  const cPct = Math.round((cCal / total) * 100);
  const fPct = Math.max(0, 100 - pPct - cPct);

  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: '18px' } },
    h(
      'div',
      { style: { position: 'relative', width: '112px', height: '112px', flexShrink: 0 } },
      h(
        'svg',
        { width: 112, height: 112, viewBox: '0 0 112 112', 'aria-hidden': true },
        h('circle', { cx: 56, cy: 56, r, fill: 'none', stroke: 'var(--fp-ring-track)', strokeWidth: 12 }),
        h('circle', {
          cx: 56,
          cy: 56,
          r,
          fill: 'none',
          stroke: 'var(--fp-primary)',
          strokeWidth: 12,
          strokeDasharray: `${pLen} ${circ}`,
          transform: 'rotate(-90 56 56)',
        }),
        h('circle', {
          cx: 56,
          cy: 56,
          r,
          fill: 'none',
          stroke: '#22c55e',
          strokeWidth: 12,
          strokeDasharray: `${cLen} ${circ}`,
          strokeDashoffset: -pLen,
          transform: 'rotate(-90 56 56)',
        }),
        h('circle', {
          cx: 56,
          cy: 56,
          r,
          fill: 'none',
          stroke: 'var(--fp-fat)',
          strokeWidth: 12,
          strokeDasharray: `${fLen} ${circ}`,
          strokeDashoffset: -(pLen + cLen),
          transform: 'rotate(-90 56 56)',
        }),
      ),
      h(
        'div',
        { className: 'fp-ring-center' },
        h('strong', { style: { fontSize: '20px', fontWeight: 800, lineHeight: 1.1 } }, fmtInt(calories)),
        h('span', { className: 'fp-ring-unit' }, 'kcal'),
      ),
    ),
    h(
      'div',
      { style: { display: 'grid', gap: '8px', flex: 1 } },
      ...[
        { label: 'Protein', g: protein, pct: pPct, color: 'var(--fp-primary)' },
        { label: 'Carbs', g: carbs, pct: cPct, color: '#22c55e' },
        { label: 'Fat', g: fat, pct: fPct, color: 'var(--fp-fat)' },
      ].map((m) =>
        h(
          'div',
          { key: m.label, style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' } },
          h(
            'span',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 } },
            h('span', { style: { width: '9px', height: '9px', borderRadius: '999px', background: m.color } }),
            m.label,
          ),
          h('span', { style: { color: 'var(--fp-muted)' } }, `${fmt1(m.g)} g (${m.pct}%)`),
        ),
      ),
    ),
  );
}

/** In-progress Fitness Pal drafts kept per tab, so leaving the app (Exit,
 *  Back, tab hide) and returning restores the edit instead of losing it. */
interface FpDraftsSnapshot {
  goalDraft: Record<string, string>;
  weightDraft: string;
  exerciseDraft: Record<string, string>;
  customDraft: Record<string, string>;
  estimateDraft: Record<string, string>;
  recipeDraft: Record<string, string>;
  searchQuery: string;
  servingQty: number;
  servingUnit: string;
  addTab: string;
  progressRange: string;
  barcodeInput: string;
  goalsOpen: boolean;
  weightOpen: boolean;
  exerciseOpen: boolean;
  customFoodOpen: boolean;
  estimateOpen: boolean;
  barcodeOpen: boolean;
  recipesOpen: boolean;
  addSheetMeal: FpMeal | null;
  selectedFood: FoodItem | null;
  editingEntry: DiaryRow | null;
}

const FP_SNACKBAR_MS = 10_000;

function fpDraftsKey(vaultName: string): string {
  return `mindspace-fp-drafts:${vaultName}`;
}

function loadFpDrafts(vaultName: string): FpDraftsSnapshot | null {
  try {
    return loadSessionJson<FpDraftsSnapshot>(sessionStorage, fpDraftsKey(vaultName));
  } catch {
    return null;
  }
}

function fpDraftStrings(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function fpDraftFood(value: unknown): FoodItem | null {
  if (!value || typeof value !== 'object') return null;
  const f = value as FoodItem;
  return typeof f.id === 'string' && typeof f.name === 'string' &&
    ['calories', 'protein', 'carbs', 'fat'].every((k) => typeof f[k as keyof FoodItem] === 'number')
    ? f
    : null;
}

function fpDraftEntry(value: unknown): DiaryRow | null {
  if (!value || typeof value !== 'object') return null;
  const r = value as DiaryRow;
  return typeof r.id === 'string' && typeof r.quantity === 'number' && typeof r.unit === 'string' ? r : null;
}

export function FitnessPalApp(p: FitnessPalProps) {
  const [storedDrafts] = React.useState(() => loadFpDrafts(p.vaultName));
  const [addSheetMeal, setAddSheetMeal] = React.useState<FpMeal | null>(() =>
    storedDrafts && storedDrafts.addSheetMeal && FP_MEALS.includes(storedDrafts.addSheetMeal)
      ? storedDrafts.addSheetMeal
      : null,
  );
  const [addTab, setAddTab] = React.useState<'all' | 'recent' | 'favorites' | 'custom'>(() =>
    storedDrafts && ['all', 'recent', 'favorites', 'custom'].includes(storedDrafts.addTab)
      ? (storedDrafts.addTab as 'all' | 'recent' | 'favorites' | 'custom')
      : 'all',
  );
  const [searchQuery, setSearchQuery] = React.useState(() =>
    typeof storedDrafts?.searchQuery === 'string' ? storedDrafts.searchQuery : '',
  );
  const [selectedFood, setSelectedFood] = React.useState<FoodItem | null>(() =>
    fpDraftFood(storedDrafts?.selectedFood),
  );
  const [editingEntry, setEditingEntry] = React.useState<DiaryRow | null>(() =>
    fpDraftEntry(storedDrafts?.editingEntry),
  );
  const [servingUnit, setServingUnit] = React.useState(() =>
    typeof storedDrafts?.servingUnit === 'string' && storedDrafts.servingUnit ? storedDrafts.servingUnit : '100 g',
  );
  const [servingQty, setServingQty] = React.useState(() =>
    typeof storedDrafts?.servingQty === 'number' && storedDrafts.servingQty > 0 ? storedDrafts.servingQty : 1,
  );

  const [goalsOpen, setGoalsOpen] = React.useState(() => storedDrafts?.goalsOpen === true);
  const [weightOpen, setWeightOpen] = React.useState(() => storedDrafts?.weightOpen === true);
  const [exerciseOpen, setExerciseOpen] = React.useState(() => storedDrafts?.exerciseOpen === true);
  const [customFoodOpen, setCustomFoodOpen] = React.useState(() => storedDrafts?.customFoodOpen === true);
  const [estimateOpen, setEstimateOpen] = React.useState(() => storedDrafts?.estimateOpen === true);
  const [barcodeOpen, setBarcodeOpen] = React.useState(() => storedDrafts?.barcodeOpen === true);
  const [recipesOpen, setRecipesOpen] = React.useState(() => storedDrafts?.recipesOpen === true);
  const [diaryMenuOpen, setDiaryMenuOpen] = React.useState(false);
  const [progressRange, setProgressRange] = React.useState<'1W' | '1M' | '3M' | '1Y'>(() =>
    storedDrafts && ['1W', '1M', '3M', '1Y'].includes(storedDrafts.progressRange)
      ? (storedDrafts.progressRange as '1W' | '1M' | '3M' | '1Y')
      : '1M',
  );
  const [localError, setLocalError] = React.useState('');

  // Pull-to-refresh state
  const pullStartY = React.useRef<number | null>(null);
  const [pullOffset, setPullOffset] = React.useState(0);
  const [refreshing, setRefreshing] = React.useState(false);

  // Barcode & USDA state
  const [barcodeInput, setBarcodeInput] = React.useState(() =>
    typeof storedDrafts?.barcodeInput === 'string' ? storedDrafts.barcodeInput : '',
  );
  const [barcodeBusy, setBarcodeBusy] = React.useState(false);
  const [pendingPickFoodId, setPendingPickFoodId] = React.useState<string | null>(null);
  const [usdaResults, setUsdaResults] = React.useState<UsdaResult[]>([]);
  const [usdaStatus, setUsdaStatus] = React.useState('');

  // Form drafts
  const [goalDraft, setGoalDraft] = React.useState({
    calories: '', protein: '', carbs: '', fat: '',
    ...fpDraftStrings(storedDrafts?.goalDraft),
  });
  const [weightDraft, setWeightDraft] = React.useState(() =>
    typeof storedDrafts?.weightDraft === 'string' ? storedDrafts.weightDraft : '',
  );
  const [exerciseDraft, setExerciseDraft] = React.useState({
    name: '', minutes: '30', calories: '',
    ...fpDraftStrings(storedDrafts?.exerciseDraft),
  });
  const [customDraft, setCustomDraft] = React.useState({
    name: '',
    brand: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
    servingLabel: '1 serving',
    servingGrams: '100',
    ...fpDraftStrings(storedDrafts?.customDraft),
  });
  const [estimateDraft, setEstimateDraft] = React.useState({
    text: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
    ...fpDraftStrings(storedDrafts?.estimateDraft),
  });
  const [recipeDraft, setRecipeDraft] = React.useState({
    name: '',
    servings: '1',
    foodId: 'food-paneer',
    quantity: '100',
    unit: 'g',
    ...fpDraftStrings(storedDrafts?.recipeDraft),
  });

  const hasSheetOpen = !!(
    addSheetMeal ||
    selectedFood ||
    editingEntry ||
    goalsOpen ||
    weightOpen ||
    exerciseOpen ||
    customFoodOpen ||
    estimateOpen ||
    barcodeOpen ||
    recipesOpen ||
    diaryMenuOpen
  );

  React.useEffect(() => {
    p.onSheetChange?.(hasSheetOpen);
  }, [hasSheetOpen]);

  // ---- Draft persistence: every edit is kept per tab, so exiting the app,
  // browser Back, hiding the tab or navigating away and back restores the
  // in-progress food log / form instead of losing it.
  const fpDraftsSnapshotRef = React.useRef<FpDraftsSnapshot | null>(null);
  fpDraftsSnapshotRef.current = {
    goalDraft, weightDraft, exerciseDraft, customDraft, estimateDraft, recipeDraft,
    searchQuery, servingQty, servingUnit, addTab,
    progressRange, barcodeInput,
    goalsOpen, weightOpen, exerciseOpen, customFoodOpen, estimateOpen, barcodeOpen, recipesOpen,
    addSheetMeal, selectedFood, editingEntry,
  };
  React.useEffect(() => {
    if (fpDraftsSnapshotRef.current) {
      saveSessionJson(sessionStorage, fpDraftsKey(p.vaultName), fpDraftsSnapshotRef.current);
    }
  }, [
    goalDraft, weightDraft, exerciseDraft, customDraft, estimateDraft, recipeDraft,
    searchQuery, servingQty, servingUnit, addTab, progressRange, barcodeInput,
    goalsOpen, weightOpen, exerciseOpen, customFoodOpen, estimateOpen, barcodeOpen, recipesOpen,
    addSheetMeal, selectedFood, editingEntry, p.vaultName,
  ]);
  React.useEffect(() => {
    const save = () => {
      if (fpDraftsSnapshotRef.current) {
        saveSessionJson(sessionStorage, fpDraftsKey(p.vaultName), fpDraftsSnapshotRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save();
    };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [p.vaultName]);

  // ---- Status snackbar queue: one toast at a time, at least ~10s, pausable
  // on hover/focus/touch, with Undo + close. Errors keep their own banner.
  const [snackQueue, setSnackQueue] = React.useState<
    { id: number; text: string; canUndo: boolean }[]
  >([]);
  const snackQueueRef = React.useRef(snackQueue);
  const snackSeenSeq = React.useRef(-1);
  const snackSeenText = React.useRef('');
  const snackIdSeq = React.useRef(0);
  const snackTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const snackDeadline = React.useRef(0);
  const snackRemaining = React.useRef(FP_SNACKBAR_MS);
  const snackPaused = React.useRef(false);

  React.useEffect(() => {
    const seq = p.statusSeq ?? 0;
    // New sequence = new save message (even when the text repeats); a text
    // change without a sequence covers hosts that render this view directly.
    const isNew =
      seq !== snackSeenSeq.current || (p.status !== '' && p.status !== snackSeenText.current);
    snackSeenSeq.current = seq;
    if (!p.status) {
      snackSeenText.current = '';
      return;
    }
    if (!isNew) return;
    snackSeenText.current = p.status;
    const item = { id: ++snackIdSeq.current, text: p.status, canUndo: p.canUndo };
    snackQueueRef.current = [...snackQueueRef.current, item];
    setSnackQueue(snackQueueRef.current);
  }, [p.status, p.statusSeq]);

  const dismissVisibleSnack = () => {
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackTimer.current = null;
    const rest = snackQueueRef.current.slice(1);
    snackQueueRef.current = rest;
    setSnackQueue(rest);
    snackRemaining.current = FP_SNACKBAR_MS;
    snackPaused.current = false;
    if (!rest.length) p.onDismissStatus?.();
  };
  const snackDismissRef = React.useRef(dismissVisibleSnack);
  snackDismissRef.current = dismissVisibleSnack;

  const armSnackTimer = () => {
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackDeadline.current = Date.now() + snackRemaining.current;
    snackTimer.current = setTimeout(() => snackDismissRef.current(), snackRemaining.current);
  };
  const pauseSnack = () => {
    snackPaused.current = true;
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackTimer.current = null;
    if (snackDeadline.current) {
      snackRemaining.current = Math.max(0, snackDeadline.current - Date.now());
    }
  };
  const resumeSnack = () => {
    if (!snackPaused.current) return;
    snackPaused.current = false;
    armSnackTimer();
  };

  const snackVisible = snackQueue[0] ?? null;
  const snackHasError = !!(p.error || localError);
  React.useEffect(() => {
    if (!snackVisible || snackHasError) {
      if (snackTimer.current) clearTimeout(snackTimer.current);
      snackTimer.current = null;
      return;
    }
    if (snackPaused.current) return;
    snackRemaining.current = FP_SNACKBAR_MS;
    armSnackTimer();
    return () => {
      if (snackTimer.current) clearTimeout(snackTimer.current);
      snackTimer.current = null;
    };
    // armSnackTimer is ref-based; re-arm only when the visible toast changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snackVisible?.id, snackHasError]);

  // Android back closes top-most sheet/detail first
  const lastCloseSignal = React.useRef(p.closeSignal ?? 0);
  React.useEffect(() => {
    if ((p.closeSignal ?? 0) === lastCloseSignal.current) return;
    lastCloseSignal.current = p.closeSignal ?? 0;
    if (customFoodOpen) setCustomFoodOpen(false);
    else if (estimateOpen) setEstimateOpen(false);
    else if (barcodeOpen) setBarcodeOpen(false);
    else if (recipesOpen) setRecipesOpen(false);
    else if (selectedFood) setSelectedFood(null);
    else if (editingEntry) setEditingEntry(null);
    else if (goalsOpen) setGoalsOpen(false);
    else if (weightOpen) setWeightOpen(false);
    else if (exerciseOpen) setExerciseOpen(false);
    else if (diaryMenuOpen) setDiaryMenuOpen(false);
    else if (addSheetMeal) setAddSheetMeal(null);
  }, [p.closeSignal]);

  const dark =
    p.themeChoice === 'dark' || (p.themeChoice === 'system' && p.hostScheme === 'dark');
  const locked = !p.writable || p.busy || p.pending;

  const summary = React.useMemo(() => getDaySummary(p.files, p.date), [p.files, p.date, p.completion]);
  const progress = React.useMemo(
    () => getProgressSummary(p.files, progressRange, p.date),
    [p.files, progressRange, p.date, p.completion],
  );
  const catalog = React.useMemo(
    () => parseFoods(p.files.foods, p.files.servings),
    [p.files.foods, p.files.servings],
  );
  const recipes = React.useMemo(() => parseRecipes(p.files), [p.files.recipes, p.files.recipeItems, p.completion]);
  const searchResults = React.useMemo(
    () => searchFoods(p.files.foods, p.files.servings, searchQuery, 20).results,
    [p.files.foods, p.files.servings, searchQuery],
  );

  const openFoodPicker = (food: FoodItem) => {
    setLocalError('');
    const foodServings = catalog.servings.filter((s) => s.foodId === food.id);
    const defaultServing = foodServings[0]?.label ?? (food.basis === 'per_100_ml' ? '100 ml' : '100 g');
    setServingUnit(defaultServing);
    setServingQty(1);
    setSelectedFood(food);
  };

  React.useEffect(() => {
    if (!pendingPickFoodId) return;
    const found = catalog.foods.find((f) => f.id === pendingPickFoodId);
    if (found) {
      setPendingPickFoodId(null);
      openFoodPicker(found);
    }
  }, [pendingPickFoodId, catalog.foods]);

  const openEntryEditor = (entry: DiaryRow) => {
    setLocalError('');
    setServingUnit(entry.unit);
    setServingQty(entry.quantity);
    setEditingEntry(entry);
  };

  const openGoalsSheet = () => {
    setLocalError('');
    setGoalDraft({
      calories: summary.goal ? String(summary.goal.calories) : '',
      protein: summary.goal ? String(summary.goal.protein) : '',
      carbs: summary.goal ? String(summary.goal.carbs) : '',
      fat: summary.goal ? String(summary.goal.fat) : '',
    });
    setGoalsOpen(true);
  };

  const runAction = async (fn: () => Promise<void>) => {
    setLocalError('');
    try {
      await fn();
    } catch (e) {
      setLocalError((e as Error).message);
    }
  };

  const dayMeta = formatDayHeading(p.date);
  const glassesFilled = Math.min(8, Math.round(summary.waterMl / 250));

  const filteredFoodIds = React.useMemo(() => {
    if (addTab === 'recent') return new Set(summary.recentFoodIds);
    if (addTab === 'favorites') return new Set(summary.favoriteFoodIds);
    return null;
  }, [addTab, summary.recentFoodIds, summary.favoriteFoodIds]);

  const visibleFoods = React.useMemo(() => {
    return searchResults.filter((r) => {
      if (addTab === 'custom') return r.source === 'custom';
      if (filteredFoodIds) return filteredFoodIds.has(r.id);
      return true;
    });
  }, [searchResults, addTab, filteredFoodIds]);

  const computePickerPreview = () => {
    if (!selectedFood) return null;
    const foodServings = catalog.servings.filter((s) => s.foodId === selectedFood.id);
    let gramsPerUnit = 100;
    if (servingUnit === 'g' || servingUnit === 'ml') gramsPerUnit = 1;
    else if (servingUnit === '100 g' || servingUnit === '100 ml') gramsPerUnit = 100;
    else {
      const found = foodServings.find((s) => s.label.toLowerCase() === servingUnit.toLowerCase());
      if (found) gramsPerUnit = found.grams;
    }
    const scale = (gramsPerUnit * servingQty) / 100;
    return {
      calories: Math.round(selectedFood.calories * scale),
      protein: Math.round(selectedFood.protein * scale * 10) / 10,
      carbs: Math.round(selectedFood.carbs * scale * 10) / 10,
      fat: Math.round(selectedFood.fat * scale * 10) / 10,
    };
  };

  const panelScrollTop = (target: EventTarget | null): number => {
    const el = target instanceof HTMLElement ? target : null;
    const scroller = el?.closest('app-fitness-pal') ?? el?.parentElement;
    return scroller ? scroller.scrollTop : window.scrollY;
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (hasSheetOpen || panelScrollTop(e.currentTarget) > 0) return;
    pullStartY.current = e.touches[0]?.clientY ?? null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (pullStartY.current === null || hasSheetOpen) return;
    if (panelScrollTop(e.currentTarget) > 0) {
      pullStartY.current = null;
      setPullOffset(0);
      return;
    }
    const dy = (e.touches[0]?.clientY ?? 0) - pullStartY.current;
    if (dy > 0) setPullOffset(Math.min(84, dy));
  };
  const onTouchEnd = () => {
    if (pullStartY.current === null) return;
    pullStartY.current = null;
    if (pullOffset > 60 && !refreshing) {
      setRefreshing(true);
      void p.onRefresh().finally(() => {
        setRefreshing(false);
        setPullOffset(0);
      });
    } else {
      setPullOffset(0);
    }
  };

  const offlineBanner = p.queuedCount > 0 &&
    h(
      'div',
      { style: { display: 'grid', gap: '8px' }, 'data-testid': 'fp-offline-banner' },
      h(
        'div',
        { className: 'fp-alert fp-alert-info', role: 'status' },
        h(
          'span',
          null,
          `${p.queuedCount} offline food log${p.queuedCount === 1 ? '' : 's'} queued to send once when online.`,
        ),
        h(
          Button,
          {
            size: 'sm',
            variant: 'primary',
            disabled: p.syncingQueue || p.busy,
            onClick: () => void runAction(p.onSyncQueue),
          },
          p.syncingQueue ? 'Syncing…' : 'Sync queued',
        ),
      ),
      ...p.queuedErrors.map((qe) =>
        h(
          'div',
          { key: qe.key, className: 'fp-alert fp-alert-error', role: 'alert' },
          h('span', null, `${qe.label}: ${qe.error}`),
          h(
            Button,
            { size: 'sm', onClick: () => p.onDismissQueuedError(qe.key) },
            'Dismiss',
          ),
        ),
      ),
    );

  const errorBanner = (p.error || localError) &&
    h(
      'div',
      {
        className: 'fp-alert fp-alert-error',
        role: 'alert',
      },
      h('span', null, p.error || localError),
      p.pending &&
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          h(Button, { size: 'sm', variant: 'primary', onClick: p.onRetry }, 'Retry'),
          h(Button, { size: 'sm', onClick: p.onForget }, 'Discard'),
        ),
    );

  const statusSnackbar = !snackHasError && snackVisible &&
    h(
      'div',
      {
        className: 'fp-snackbar',
        role: 'status',
        'data-testid': 'fp-snackbar',
        onMouseEnter: pauseSnack,
        onMouseLeave: resumeSnack,
        onFocus: pauseSnack,
        onBlur: resumeSnack,
        onTouchStart: pauseSnack,
        onTouchEnd: resumeSnack,
      },
      h('span', { className: 'fp-snackbar-text' }, snackVisible.text),
      h(
        'span',
        { style: { display: 'flex', gap: '6px', alignItems: 'center', flex: 'none' } },
        snackVisible.canUndo &&
          h(
            Button,
            {
              size: 'sm',
              variant: 'outline',
              disabled: locked,
              onClick: () => {
                p.onUndo();
                dismissVisibleSnack();
              },
            },
            'Undo',
          ),
        h(
          'button',
          {
            type: 'button',
            className: 'fp-snackbar-close',
            'data-testid': 'fp-snackbar-close',
            'aria-label': 'Dismiss notification',
            onClick: (e: React.MouseEvent) => {
              e.stopPropagation();
              dismissVisibleSnack();
            },
          },
          '✕',
        ),
      ),
    );

  // ---------------- DASHBOARD ----------------
  const renderDashboard = () =>
    h(
      React.Fragment,
      null,
      h(
        'header',
        { className: 'fp-header' },
        h(
          'div',
          { className: 'fp-header-title' },
          h('h1', null, dayMeta.title),
          h('p', { className: 'fp-header-sub' }, dayMeta.subtitle),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
          h(
            Button,
            {
              variant: 'icon',
              'aria-label': 'Previous day',
              onClick: () => p.onNavigate('dashboard', shiftDiaryDate(p.date, -1)),
            },
            h(SvgIcon, { name: 'chevron-left', size: 18 }),
          ),
          h(
            Button,
            {
              variant: 'icon',
              'aria-label': 'Next day',
              onClick: () => p.onNavigate('dashboard', shiftDiaryDate(p.date, 1)),
            },
            h(SvgIcon, { name: 'chevron-right', size: 18 }),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'fp-avatar-btn',
              'aria-label': 'Open vault and settings',
              onClick: () => p.onNavigate('more', p.date),
            },
            h('span', { className: 'fp-avatar' }, p.vaultInitial || 'F'),
            h(SvgIcon, { name: 'chevron-down', size: 16, color: 'var(--fp-muted)' }),
          ),
        ),
      ),
      offlineBanner,
      errorBanner,
      // Calories Ring Card
      h(
        Card,
        { className: 'fp-cal-card', 'data-testid': 'fp-calories-card' },
        h(
          'div',
          { className: 'fp-cal-stats' },
          h(
            'div',
            null,
            h('span', { className: 'fp-stat-label' }, 'Goal'),
            summary.goal
              ? h('span', { className: 'fp-stat-value' }, fmtInt(summary.goal.calories))
              : h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                  h('span', { className: 'fp-stat-value', style: { fontSize: '18px' } }, 'Not set'),
                  h(
                    Button,
                    { variant: 'ghost', size: 'sm', onClick: openGoalsSheet },
                    'Set goal',
                  ),
                ),
          ),
          h(
            'div',
            null,
            h('span', { className: 'fp-stat-label' }, 'Food'),
            h(
              'span',
              { className: 'fp-stat-value' },
              fmtInt(summary.totals.calories),
              h('span', { className: 'fp-stat-unit' }, 'kcal'),
            ),
          ),
          h(
            'div',
            null,
            h('span', { className: 'fp-stat-label' }, 'Exercise'),
            h(
              'span',
              { className: 'fp-stat-value' },
              fmtInt(summary.exerciseCalories),
              h('span', { className: 'fp-stat-unit' }, 'kcal'),
            ),
          ),
        ),
        h(CalorieRing, {
          goal: summary.goal?.calories ?? null,
          food: summary.totals.calories,
          remaining: summary.remaining,
        }),
      ),
      // Macronutrients Card
      h(
        Card,
        { 'data-testid': 'fp-macros-card' },
        h('h2', { className: 'fp-card-title' }, 'Macronutrients'),
        h(
          'div',
          { className: 'fp-macro-list' },
          ...[
            {
              key: 'protein' as const,
              name: 'Protein',
              icon: 'dumbbell',
              color: 'var(--fp-protein)',
              bg: '#0f9d94',
              val: summary.totals.protein,
              target: summary.goal?.protein ?? null,
            },
            {
              key: 'carbs' as const,
              name: 'Carbs',
              icon: 'wheat',
              color: 'var(--fp-carbs)',
              bg: '#1668f2',
              val: summary.totals.carbs,
              target: summary.goal?.carbs ?? null,
            },
            {
              key: 'fat' as const,
              name: 'Fat',
              icon: 'drop',
              color: 'var(--fp-fat)',
              bg: '#e5a119',
              val: summary.totals.fat,
              target: summary.goal?.fat ?? null,
            },
          ].map((m) =>
            h(
              'div',
              { key: m.key, className: 'fp-macro-row' },
              h(
                'div',
                { className: 'fp-circle-icon', style: { background: m.bg } },
                h(SvgIcon, { name: m.icon, size: 18, color: '#ffffff' }),
              ),
              h(
                'div',
                { className: 'fp-macro-mid' },
                h('span', { className: 'fp-macro-name' }, m.name),
                h(Progress, {
                  value: m.val,
                  max: m.target ?? Math.max(m.val, 1),
                  color: m.color,
                  label: `${m.name} progress`,
                }),
              ),
              h(
                'div',
                { className: 'fp-macro-qty', style: { color: m.color } },
                fmt1(m.val),
                h('span', null, m.target !== null ? `/${fmtInt(m.target)} g` : ' g'),
              ),
            ),
          ),
        ),
      ),
      // Water Card
      h(
        Card,
        { 'data-testid': 'fp-water-card' },
        h(
          'div',
          { className: 'fp-compact-row' },
          h(
            'div',
            { className: 'fp-compact-left' },
            h(
              'div',
              { className: 'fp-circle-icon', style: { background: 'var(--fp-primary-soft)' } },
              h(SvgIcon, { name: 'drop', size: 18, color: 'var(--fp-primary)' }),
            ),
            h(
              'div',
              null,
              h('p', { className: 'fp-compact-title' }, 'Water'),
              h(
                'p',
                { className: 'fp-compact-sub' },
                h('strong', { style: { color: 'var(--fp-primary)' } }, String(glassesFilled)),
                '/8 glasses',
              ),
            ),
          ),
          h(
            'div',
            { className: 'fp-glasses', role: 'group', 'aria-label': 'Add 250 ml glass of water' },
            ...Array.from({ length: 8 }, (_, idx) => {
              const filled = idx < glassesFilled;
              return h(
                'button',
                {
                  key: idx,
                  type: 'button',
                  className: 'fp-glass-btn',
                  disabled: locked,
                  'aria-label': `Add 250 ml water (glass ${idx + 1})`,
                  onClick: () => void runAction(() => p.onLogWater(p.date, 250)),
                },
                h(SvgIcon, {
                  name: 'glass',
                  size: 18,
                  color: filled ? 'var(--fp-primary)' : 'var(--fp-muted)',
                }),
              );
            }),
          ),
        ),
      ),
      // Steps / Exercise Card
      h(
        Card,
        { 'data-testid': 'fp-steps-card' },
        h(
          'div',
          { className: 'fp-compact-row' },
          h(
            'div',
            { className: 'fp-compact-left' },
            h(
              'div',
              { className: 'fp-circle-icon', style: { background: 'var(--fp-primary-soft)' } },
              h(SvgIcon, { name: 'steps', size: 18, color: 'var(--fp-primary)' }),
            ),
            h(
              'div',
              null,
              h('p', { className: 'fp-compact-title' }, 'Steps & Exercise'),
              h(
                'p',
                { className: 'fp-compact-sub' },
                summary.exercise.length > 0
                  ? `${summary.exercise.length} logged (${fmtInt(summary.exerciseCalories)} kcal) · Steps not connected`
                  : 'Not connected · Device health sync off',
              ),
            ),
          ),
          h(
            Button,
            {
              size: 'sm',
              variant: 'ghost',
              disabled: locked,
              onClick: () => {
                setExerciseDraft({ name: '', minutes: '30', calories: '' });
                setExerciseOpen(true);
              },
            },
            '+ Log',
          ),
        ),
      ),
    );

  // ---------------- DIARY ----------------
  const renderDiary = () =>
    h(
      React.Fragment,
      null,
      h(
        'header',
        { className: 'fp-date-bar' },
        h(
          'div',
          { className: 'fp-date-pill' },
          h(
            Button,
            {
              variant: 'icon',
              'aria-label': 'Previous day',
              onClick: () => p.onNavigate('diary', shiftDiaryDate(p.date, -1)),
            },
            h(SvgIcon, { name: 'chevron-left', size: 18 }),
          ),
          h('span', { className: 'fp-date-pill-label' }, dayMeta.title),
          h(
            Button,
            {
              variant: 'icon',
              'aria-label': 'Next day',
              onClick: () => p.onNavigate('diary', shiftDiaryDate(p.date, 1)),
            },
            h(SvgIcon, { name: 'chevron-right', size: 18 }),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h(
            'div',
            { className: 'fp-date-picker-btn', title: 'Choose date' },
            h(SvgIcon, { name: 'diary', size: 18 }),
            h('input', {
              type: 'date',
              'aria-label': 'Diary date',
              value: p.date,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                if (e.target.value) p.onNavigate('diary', e.target.value);
              },
            }),
          ),
          h(
            Button,
            {
              variant: 'icon',
              'aria-label': 'Diary actions',
              onClick: () => setDiaryMenuOpen(true),
            },
            h(SvgIcon, { name: 'more', size: 18 }),
          ),
        ),
      ),
      offlineBanner,
      errorBanner,
      // Equation strip (Goal - Food + Exercise = Remaining display)
      h(
        Card,
        null,
        h(
          'div',
          { className: 'fp-eq-grid', 'data-testid': 'fp-eq-grid' },
          h(
            'div',
            { className: 'fp-eq-item' },
            h('small', null, 'Goal'),
            h(
              'strong',
              { style: { color: 'var(--fp-primary)' } },
              summary.goal ? fmtInt(summary.goal.calories) : 'Not set',
            ),
          ),
          h('span', { className: 'fp-eq-op', 'aria-hidden': 'true' }, '−'),
          h(
            'div',
            { className: 'fp-eq-item' },
            h('small', null, 'Food'),
            h('strong', null, fmtInt(summary.totals.calories)),
          ),
          h('span', { className: 'fp-eq-op', 'aria-hidden': 'true' }, '+'),
          h(
            'div',
            { className: 'fp-eq-item' },
            h('small', null, 'Exercise'),
            h('strong', null, fmtInt(summary.exerciseCalories)),
          ),
          h('span', { className: 'fp-eq-op', 'aria-hidden': 'true' }, '='),
          h(
            'div',
            { className: 'fp-eq-item' },
            h('small', null, 'Remaining'),
            h(
              'strong',
              { style: { color: summary.remaining !== null && summary.remaining < 0 ? 'var(--fp-danger)' : 'var(--fp-primary)' } },
              summary.remaining !== null ? fmtInt(summary.remaining) : '—',
            ),
          ),
        ),
      ),
      ...FP_MEALS.map((meal) => {
        const rows = summary.meals[meal];
        return h(
          Card,
          { key: meal, className: 'fp-meal-card', 'data-testid': `fp-meal-${meal}` },
          h(
            'div',
            { className: 'fp-meal-head' },
            h('h2', null, meal),
            h('span', { className: 'fp-meal-kcal' }, fmtInt(summary.mealCalories[meal])),
          ),
          rows.length > 0
            ? h(
                'div',
                { className: 'fp-meal-rows' },
                ...rows.map((row) =>
                  h(
                    'div',
                    { key: row.id, className: 'fp-entry-row' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'fp-entry-main',
                        disabled: locked,
                        onClick: () => openEntryEditor(row),
                      },
                      h(
                        'div',
                        null,
                        h(
                          'div',
                          { className: 'fp-entry-name' },
                          row.label,
                          row.estimate && h(Badge, { tone: 'warn' }, 'Check this'),
                          row.mealUnspecified && h(Badge, { tone: 'info' }, 'Meal not set'),
                        ),
                        h(
                          'div',
                          { className: 'fp-entry-sub' },
                          `${fmt1(row.quantity)} ${row.unit}${row.grams > 0 ? ` (${fmtInt(row.grams)} g)` : ''}`,
                        ),
                      ),
                      h('span', { className: 'fp-entry-cal' }, `${fmtInt(row.calories)} kcal`),
                    ),
                    h(
                      Button,
                      {
                        variant: 'icon',
                        disabled: locked,
                        'aria-label': `Delete ${row.label}`,
                        onClick: () => void runAction(() => p.onDeleteEntry(row.id)),
                      },
                      h(SvgIcon, { name: 'trash', size: 16, color: 'var(--fp-muted)' }),
                    ),
                  ),
                ),
              )
            : h('div', { className: 'fp-empty-meal' }, 'No foods logged yet'),
          h(
            'button',
            {
              type: 'button',
              className: 'fp-add-food-row',
              disabled: locked,
              onClick: () => {
                setLocalError('');
                setAddTab('all');
                setSearchQuery('');
                setUsdaResults([]);
                setUsdaStatus('');
                setAddSheetMeal(meal);
              },
            },
            'ADD FOOD',
          ),
        );
      }),
    );

  // ---------------- PROGRESS ----------------
  const renderProgress = () => {
    const weights = progress.weights;
    const minW = weights.length ? Math.min(...weights.map((w) => w.kg)) - 1 : 60;
    const maxW = weights.length ? Math.max(...weights.map((w) => w.kg)) + 1 : 80;
    const wSpan = Math.max(1, maxW - minW);
    const points = weights
      .map((w, idx) => {
        const x = weights.length === 1 ? 150 : (idx / (weights.length - 1)) * 280 + 10;
        const y = 90 - ((w.kg - minW) / wSpan) * 72;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const goalCal = progress.currentGoal?.calories ?? null;
    const maxBar = Math.max((goalCal ?? 2000) * 1.2, ...progress.weeklyDays.map((d) => d.calories), 500);
    const goalLinePct = goalCal ? Math.min(95, Math.max(5, (goalCal / maxBar) * 100)) : null;

    return h(
      React.Fragment,
      null,
      h(
        'header',
        { className: 'fp-header' },
        h('div', { className: 'fp-header-title' }, h('h1', null, 'Progress')),
      ),
      offlineBanner,
      errorBanner,
      h(Tabs, {
        value: progressRange,
        onChange: (v: string) => setProgressRange(v as '1W' | '1M' | '3M' | '1Y'),
        options: [
          { value: '1W', label: '1W' },
          { value: '1M', label: '1M' },
          { value: '3M', label: '3M' },
          { value: '1Y', label: '1Y' },
        ],
      }),
      h(
        Card,
        null,
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' } },
          h('h2', { className: 'fp-card-title', style: { margin: 0 } }, 'Weight'),
          progress.weightDelta !== null &&
            h(
              'span',
              {
                style: {
                  fontSize: '13px',
                  fontWeight: 600,
                  color: progress.weightDelta <= 0 ? 'var(--fp-success)' : 'var(--fp-muted)',
                },
              },
              `${progress.weightDelta > 0 ? '+' : ''}${fmt1(progress.weightDelta)} kg`,
            ),
        ),
        h(
          'p',
          { style: { margin: '6px 0 10px', fontSize: '28px', fontWeight: 800 } },
          progress.latestWeight ? `${fmt1(progress.latestWeight.kg)} kg` : 'No weight logged yet',
        ),
        weights.length >= 2
          ? h(
              'svg',
              {
                viewBox: '0 0 300 105',
                style: { width: '100%', height: '110px', display: 'block' },
                role: 'img',
                'aria-label': 'Weight trend',
              },
              h('polyline', {
                fill: 'none',
                stroke: 'var(--fp-primary)',
                strokeWidth: 3,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                points,
              }),
              ...weights.map((w, idx) => {
                const x = (idx / (weights.length - 1)) * 280 + 10;
                const y = 90 - ((w.kg - minW) / wSpan) * 72;
                return h('circle', { key: w.id, cx: x, cy: y, r: 4, fill: 'var(--fp-primary)' });
              }),
            )
          : h(
              'p',
              { style: { margin: 0, fontSize: '13px', color: 'var(--fp-muted)' } },
              'Log at least two weight entries to see your trend line.',
            ),
        weights.length > 0 &&
          h(
            'div',
            { style: { marginTop: '10px', borderTop: '1px solid var(--fp-line)', paddingTop: '8px', display: 'grid', gap: '4px' } },
            ...weights
              .slice()
              .reverse()
              .slice(0, 5)
              .map((w) =>
                h(
                  'div',
                  { key: w.id, style: { display: 'flex', justifyContent: 'space-between', fontSize: '13px' } },
                  h('span', { style: { color: 'var(--fp-muted)' } }, w.date),
                  h('strong', null, `${fmt1(w.kg)} kg`),
                ),
              ),
          ),
      ),
      h(
        Card,
        null,
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' } },
          h('h2', { className: 'fp-card-title', style: { margin: 0 } }, 'Calories (7 days)'),
          h(
            'span',
            { style: { fontSize: '13px', color: 'var(--fp-muted)' } },
            goalCal ? `Goal: ${fmtInt(goalCal)}` : 'No goal set',
          ),
        ),
        h(
          'div',
          { className: 'fp-weekly-chart' },
          goalLinePct !== null &&
            h('div', {
              'aria-hidden': true,
              style: {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: `${22 + Math.round((goalLinePct / 100) * 96)}px`,
                borderTop: '2px dashed var(--fp-muted)',
                opacity: 0.45,
                pointerEvents: 'none',
              },
            }),
          ...progress.weeklyDays.map((d) => {
            const barPx = d.calories > 0 ? Math.max(4, Math.min(96, Math.round((d.calories / maxBar) * 96))) : 4;
            const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(
              new Date(d.date + 'T12:00:00'),
            );
            return h(
              'div',
              { key: d.date, className: 'fp-weekly-col' },
              h(
                'div',
                { className: 'fp-weekly-track' },
                h('div', {
                  className: 'fp-weekly-bar',
                  title: `${d.date}: ${d.calories} kcal`,
                  style: {
                    height: `${barPx}px`,
                    background: d.calories > 0 ? 'var(--fp-primary)' : 'var(--fp-ring-track)',
                  },
                }),
              ),
              h('span', { style: { fontSize: '11px', color: 'var(--fp-muted)' } }, dayName),
            );
          }),
        ),
      ),
      h(
        Card,
        null,
        h('h2', { className: 'fp-card-title' }, 'Goals'),
        ...[
          { label: 'Daily calories', val: summary.goal ? `${fmtInt(summary.goal.calories)} kcal` : 'Not set' },
          { label: 'Protein', val: summary.goal ? `${fmtInt(summary.goal.protein)} g` : 'Not set' },
          { label: 'Carbs', val: summary.goal ? `${fmtInt(summary.goal.carbs)} g` : 'Not set' },
          { label: 'Fat', val: summary.goal ? `${fmtInt(summary.goal.fat)} g` : 'Not set' },
        ].map((g) =>
          h(
            'button',
            {
              key: g.label,
              type: 'button',
              onClick: openGoalsSheet,
              style: {
                width: '100%',
                minHeight: '44px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderTop: '1px solid var(--fp-line)',
                fontSize: '14px',
              },
            },
            h('span', { style: { fontWeight: 600 } }, g.label),
            h('span', { style: { color: 'var(--fp-primary)', fontWeight: 650 } }, `${g.val} ›`),
          ),
        ),
      ),
      summary.exercise.length > 0 &&
        h(
          Card,
          null,
          h('h2', { className: 'fp-card-title' }, `Exercise (${dayMeta.title})`),
          ...summary.exercise.map((ex) =>
            h(
              'div',
              {
                key: ex.id,
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 0',
                  borderTop: '1px solid var(--fp-line)',
                },
              },
              h(
                'div',
                null,
                h('div', { style: { fontWeight: 650 } }, ex.name),
                h(
                  'div',
                  { style: { fontSize: '13px', color: 'var(--fp-muted)' } },
                  `${ex.minutes} min${ex.calories !== null ? ` · ${ex.calories} kcal` : ''}`,
                ),
              ),
              h(
                Button,
                {
                  variant: 'icon',
                  disabled: locked,
                  'aria-label': `Delete ${ex.name}`,
                  onClick: () => void runAction(() => p.onDeleteExercise(ex.id)),
                },
                h(SvgIcon, { name: 'trash', size: 16, color: 'var(--fp-muted)' }),
              ),
            ),
          ),
        ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
        h(
          Button,
          {
            variant: 'outline',
            disabled: locked,
            onClick: () => {
              setWeightDraft(progress.latestWeight ? String(progress.latestWeight.kg) : '');
              setWeightOpen(true);
            },
          },
          'Log weight',
        ),
        h(
          Button,
          {
            variant: 'outline',
            disabled: locked,
            onClick: () => {
              setExerciseDraft({ name: '', minutes: '30', calories: '' });
              setExerciseOpen(true);
            },
          },
          'Log exercise',
        ),
      ),
    );
  };

  // ---------------- MORE ----------------
  const renderMore = () =>
    h(
      React.Fragment,
      null,
      h('header', { className: 'fp-header' }, h('div', { className: 'fp-header-title' }, h('h1', null, 'More'))),
      offlineBanner,
      errorBanner,
      h(
        Card,
        null,
        h('h2', { className: 'fp-card-title' }, 'Vault & Appearance'),
        h('p', { style: { margin: '0 0 12px', color: 'var(--fp-muted)', fontSize: '14px' } }, `Active vault: ${p.vaultName}`),
        h(Label, null, 'Theme'),
        h(Tabs, {
          value: p.themeChoice,
          onChange: (v: string) => p.onThemeChoice(v as ThemeChoice),
          options: [
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ],
        }),
        h(Separator),
        h(
          'div',
          { style: { display: 'grid', gap: '10px' } },
          h(Button, { variant: 'outline', onClick: openGoalsSheet }, 'Edit nutrition targets'),
          h(Button, { variant: 'outline', onClick: p.onOpenVaultFiles }, 'Vault files'),
          h(
            Button,
            {
              variant: 'outline',
              style: { color: 'var(--fp-danger)' },
              onClick: () => void runAction(p.onSignOut),
            },
            'Sign out',
          ),
        ),
      ),
      h(
        Card,
        null,
        h('h2', { className: 'fp-card-title' }, 'Units & Data Sources'),
        h(
          'p',
          { style: { margin: '0 0 8px', fontSize: '14px', color: 'var(--fp-muted)' } },
          'API and ChatGPT logging accept g, ml, piece, and cup. Household servings like roti, bowl, and plate map to gram weights on each food.',
        ),
        h(
          'p',
          { style: { margin: 0, fontSize: '13px', color: 'var(--fp-muted)' } },
          'Nutrition data: Mindspace staple seed, USDA FoodData Central (when configured), and Open Food Facts (ODbL).',
        ),
      ),
    );

  // ---------------- SHEETS ----------------
  const pickerPreview = computePickerPreview();
  const pickerFoodServings = selectedFood
    ? catalog.servings.filter((s) => s.foodId === selectedFood.id)
    : [];

  return h(
    'div',
    {
      id: 'fitness-pal',
      className: dark ? 'dark' : '',
      'data-theme': dark ? 'dark' : 'light',
      onTouchStart,
      onTouchMove,
      onTouchEnd,
    },
    h('style', null, FITNESS_PAL_CSS),
    (pullOffset > 12 || refreshing) &&
      h(
        'div',
        {
          style: {
            textAlign: 'center',
            fontSize: '12px',
            color: 'var(--fp-muted)',
            padding: '6px 0',
          },
        },
        refreshing ? 'Refreshing…' : pullOffset > 60 ? 'Release to refresh' : 'Pull to refresh',
      ),
    h(
      'main',
      { className: 'fp-shell' },
      p.tab === 'dashboard'
        ? renderDashboard()
        : p.tab === 'diary'
          ? renderDiary()
          : p.tab === 'progress'
            ? renderProgress()
            : renderMore(),
    ),
    statusSnackbar,
    // Bottom tab bar
    h(
      'nav',
      { className: 'fp-tabbar', 'aria-label': 'Fitness navigation' },
      h(
        'div',
        { className: 'fp-tabbar-inner' },
        h(
          'button',
          {
            type: 'button',
            className: 'fp-tab-btn',
            'aria-current': p.tab === 'dashboard' ? 'page' : undefined,
            onClick: () => p.onNavigate('dashboard', p.date),
          },
          h(SvgIcon, { name: 'home', size: 20 }),
          h('span', null, 'Dashboard'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'fp-tab-btn',
            'aria-current': p.tab === 'diary' ? 'page' : undefined,
            onClick: () => p.onNavigate('diary', p.date),
          },
          h(SvgIcon, { name: 'diary', size: 20 }),
          h('span', null, 'Diary'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'fp-tab-add',
            'aria-label': 'Add food',
            disabled: locked,
            onClick: () => {
              setLocalError('');
              setAddTab('all');
              setSearchQuery('');
              setUsdaResults([]);
              setUsdaStatus('');
              setAddSheetMeal('lunch');
            },
          },
          h(SvgIcon, { name: 'plus', size: 24, color: '#ffffff' }),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'fp-tab-btn',
            'aria-current': p.tab === 'progress' ? 'page' : undefined,
            onClick: () => p.onNavigate('progress', p.date),
          },
          h(SvgIcon, { name: 'progress', size: 20 }),
          h('span', null, 'Progress'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'fp-tab-btn',
            'aria-current': p.tab === 'more' ? 'page' : undefined,
            onClick: () => p.onNavigate('more', p.date),
          },
          h(SvgIcon, { name: 'more', size: 20 }),
          h('span', null, 'More'),
        ),
      ),
    ),

    // Sheet 1: Add Food search
    h(
      Sheet,
      {
        open: !!addSheetMeal && !selectedFood && !customFoodOpen && !estimateOpen && !barcodeOpen && !recipesOpen,
        onClose: () => setAddSheetMeal(null),
        title: addSheetMeal ? `Add to ${addSheetMeal}` : 'Add food',
        testId: 'fp-add-food-sheet',
      },
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        h(
          Select,
          {
            'aria-label': 'Meal',
            value: addSheetMeal ?? 'lunch',
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
              setAddSheetMeal(e.target.value as FpMeal),
            style: { width: 'auto', minWidth: '126px', flexShrink: 0, textTransform: 'capitalize' },
          },
          ...FP_MEALS.map((m) => h('option', { key: m, value: m }, m)),
        ),
        h(Input, {
          placeholder: 'Search foods (e.g. paneer, roti)',
          'aria-label': 'Search foods',
          style: { flex: 1, minWidth: 0 },
          value: searchQuery,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value),
        }),
        h(
          Button,
          {
            variant: 'icon',
            'aria-label': 'Barcode lookup',
            title: 'Barcode lookup (Open Food Facts)',
            onClick: () => {
              setBarcodeInput('');
              setLocalError('');
              setBarcodeOpen(true);
            },
          },
          h(SvgIcon, { name: 'barcode', size: 18 }),
        ),
      ),
      h(Tabs, {
        value: addTab,
        onChange: (v: string) => setAddTab(v as 'all' | 'recent' | 'favorites' | 'custom'),
        options: [
          { value: 'all', label: 'All' },
          { value: 'recent', label: 'Recent' },
          { value: 'favorites', label: 'Favorites' },
          { value: 'custom', label: 'My Foods' },
        ],
      }),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h(Button, { size: 'sm', variant: 'outline', onClick: () => setCustomFoodOpen(true) }, '+ Custom food'),
        h(Button, { size: 'sm', variant: 'outline', onClick: () => setEstimateOpen(true) }, 'Quick estimate'),
        h(Button, { size: 'sm', variant: 'outline', onClick: () => setRecipesOpen(true) }, `Recipes (${recipes.length})`),
        searchQuery.trim().length >= 2 &&
          h(
            Button,
            {
              size: 'sm',
              variant: 'outline',
              onClick: () =>
                void runAction(async () => {
                  setUsdaStatus('Searching USDA…');
                  const res = await p.onSearchUsda(searchQuery.trim());
                  setUsdaResults(res.results);
                  setUsdaStatus(
                    !res.available
                      ? 'USDA key not configured on server; showing local catalog.'
                      : res.results.length === 0
                        ? 'No USDA matches found.'
                        : '',
                  );
                }),
            },
            'Search USDA',
          ),
      ),
      usdaStatus && h('p', { style: { margin: 0, fontSize: '12px', color: 'var(--fp-muted)' } }, usdaStatus),
      usdaResults.length > 0 &&
        h(
          'div',
          { style: { display: 'grid', gap: '4px', padding: '8px', borderRadius: '12px', background: 'var(--fp-muted-bg)' } },
          h('strong', { style: { fontSize: '12px', color: 'var(--fp-muted)' } }, 'USDA FoodData Central'),
          ...usdaResults.map((u) =>
            h(
              'button',
              {
                key: u.sourceId,
                type: 'button',
                style: { textAlign: 'left', padding: '6px 4px', borderBottom: '1px solid var(--fp-line)' },
                onClick: () =>
                  void runAction(async () => {
                    const id = await p.onImportExternalFood(u);
                    setUsdaResults([]);
                    await p.onLogFood({
                      date: p.date,
                      items: [{ food_id: id, quantity: 100, unit: 'g', meal: addSheetMeal ?? 'lunch' }],
                    });
                    setAddSheetMeal(null);
                  }),
              },
              h('div', { style: { fontWeight: 600, fontSize: '14px' } }, u.name),
              h('div', { style: { fontSize: '12px', color: 'var(--fp-muted)' } }, `100 g · ${u.calories} kcal`),
            ),
          ),
        ),
      h(
        'div',
        { style: { display: 'grid', gap: '6px' } },
        ...visibleFoods.map((item) => {
          const full = catalog.foods.find((f) => f.id === item.id)!;
          const isFav = summary.favoriteFoodIds.includes(item.id);
          const defaultSrv = item.servings[0]?.label ?? (item.basis === 'per_100_ml' ? '100 ml' : '100 g');
          const defaultGrams = item.servings[0]?.grams ?? 100;
          const previewCal = Math.round((item.calories_per_100 * defaultGrams) / 100);

          return h(
            'div',
            {
              key: item.id,
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 4px',
                borderBottom: '1px solid var(--fp-line)',
              },
            },
            h(
              'button',
              {
                type: 'button',
                style: { flex: 1, textAlign: 'left', minHeight: '44px' },
                onClick: () => openFoodPicker(full),
              },
              h(
                'div',
                { style: { fontWeight: 650, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                item.name,
                item.brand ? ` · ${item.brand}` : '',
                item.incomplete && h(Badge, { tone: 'warn' }, 'Incomplete'),
              ),
              h(
                'div',
                { style: { fontSize: '13px', color: 'var(--fp-muted)' } },
                `${formatServingDetail(defaultSrv, defaultGrams, item.basis)} · ${previewCal} kcal`,
              ),
            ),
            h(
              Button,
              {
                variant: 'icon',
                'aria-label': isFav ? `Unfavorite ${item.name}` : `Favorite ${item.name}`,
                onClick: () => void runAction(() => p.onToggleFavorite(item.id)),
              },
              h(SvgIcon, {
                name: 'star',
                size: 17,
                color: isFav ? 'var(--fp-fat)' : 'var(--fp-muted)',
              }),
            ),
            h(
              Button,
              {
                variant: 'icon',
                style: { background: 'var(--fp-primary)', color: '#ffffff', width: '36px', height: '36px', minWidth: '36px', minHeight: '36px' },
                'aria-label': `Quick add ${item.name}`,
                onClick: () =>
                  void runAction(async () => {
                    await p.onLogFood({
                      date: p.date,
                      items: [
                        {
                          food_id: item.id,
                          quantity: 1,
                          unit: defaultSrv,
                          meal: addSheetMeal ?? 'lunch',
                        },
                      ],
                    });
                    setAddSheetMeal(null);
                  }),
              },
              h(SvgIcon, { name: 'plus', size: 18, color: '#ffffff' }),
            ),
          );
        }),
        visibleFoods.length === 0 &&
          h('div', { className: 'fp-empty-meal' }, 'No matching foods yet.'),
      ),
    ),

    // Sheet 2: Serving Picker
    h(
      Sheet,
      {
        open: !!selectedFood,
        onClose: () => setSelectedFood(null),
        title: selectedFood?.name ?? 'Food details',
        testId: 'fp-serving-picker',
      },
      selectedFood &&
        pickerPreview &&
        h(
          React.Fragment,
          null,
          selectedFood.incomplete &&
            h(
              'div',
              { className: 'fp-alert fp-alert-info', role: 'status' },
              h('span', null, 'Open Food Facts was missing some nutrients for this product.'),
            ),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: '1fr auto', gap: '12px', alignItems: 'end' } },
            h(
              'div',
              null,
              h(Label, { htmlFor: 'fp-srv-select' }, 'Serving size'),
              h(
                Select,
                {
                  id: 'fp-srv-select',
                  value: servingUnit,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setServingUnit(e.target.value),
                },
                ...pickerFoodServings.map((s) =>
                  h('option', { key: s.id, value: s.label }, formatServingDetail(s.label, s.grams, selectedFood.basis)),
                ),
                h('option', { value: 'g' }, '1 g'),
                selectedFood.basis === 'per_100_ml' && h('option', { value: 'ml' }, '1 ml'),
              ),
            ),
            h(
              'div',
              null,
              h(Label, null, 'Quantity'),
              h(
                'div',
                { className: 'fp-stepper' },
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-label': 'Decrease quantity',
                    onClick: () => setServingQty((q) => Math.max(0.5, Math.round((q - 0.5) * 10) / 10)),
                  },
                  '−',
                ),
                h('input', {
                  type: 'number',
                  'aria-label': 'Quantity',
                  min: 0.1,
                  step: 'any',
                  value: servingQty,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n > 0) setServingQty(n);
                  },
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-label': 'Increase quantity',
                    onClick: () => setServingQty((q) => Math.round((q + 0.5) * 10) / 10),
                  },
                  '+',
                ),
              ),
            ),
          ),
          h(
            'div',
            null,
            h(
              'p',
              { style: { margin: '4px 0 10px', fontSize: '13px', color: 'var(--fp-muted)' } },
              `Nutrition snapshot · ${fmtInt(pickerPreview.calories)} kcal`,
            ),
            h(MacroDonut, pickerPreview),
          ),
          h(
            Button,
            {
              variant: 'primary',
              disabled: locked,
              onClick: () =>
                void runAction(async () => {
                  await p.onLogFood({
                    date: p.date,
                    items: [
                      {
                        food_id: selectedFood.id,
                        quantity: servingQty,
                        unit: servingUnit,
                        meal: addSheetMeal ?? 'lunch',
                      },
                    ],
                  });
                  setSelectedFood(null);
                  setAddSheetMeal(null);
                }),
            },
            `Add to ${(addSheetMeal ?? 'lunch').replace(/^./, (c) => c.toUpperCase())}`,
          ),
        ),
    ),

    // Sheet 3: Barcode Lookup (Open Food Facts)
    h(
      Sheet,
      {
        open: barcodeOpen,
        onClose: () => setBarcodeOpen(false),
        title: 'Barcode lookup',
        testId: 'fp-barcode-sheet',
      },
      h(
        'form',
        {
          style: { display: 'grid', gap: '12px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              setBarcodeBusy(true);
              try {
                const res = await p.onLookupBarcode(barcodeInput.trim());
                if (!res.found || !res.foodId) {
                  setLocalError('Product not found in Open Food Facts. Try search or custom food.');
                  return;
                }
                setBarcodeOpen(false);
                const found = catalog.foods.find((f) => f.id === res.foodId);
                if (found) openFoodPicker(found);
                else setPendingPickFoodId(res.foodId);
              } finally {
                setBarcodeBusy(false);
              }
            });
          },
        },
        h(
          'p',
          { style: { margin: 0, fontSize: '13px', color: 'var(--fp-muted)' } },
          'Enter a product barcode (EAN/UPC) to look up nutrition from Open Food Facts (ODbL).',
        ),
        h(Input, {
          placeholder: 'e.g. 0000000000123',
          inputMode: 'numeric',
          required: true,
          value: barcodeInput,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setBarcodeInput(e.target.value),
        }),
        h(
          Button,
          { type: 'submit', variant: 'primary', disabled: barcodeBusy || locked },
          barcodeBusy ? 'Looking up…' : 'Look up product',
        ),
      ),
    ),

    // Sheet 4: Recipes
    h(
      Sheet,
      {
        open: recipesOpen,
        onClose: () => setRecipesOpen(false),
        title: 'Recipes',
        testId: 'fp-recipes-sheet',
      },
      recipes.length > 0 &&
        h(
          'div',
          { style: { display: 'grid', gap: '8px' } },
          ...recipes.map((r) =>
            h(
              'div',
              {
                key: r.id,
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 0',
                  borderBottom: '1px solid var(--fp-line)',
                },
              },
              h(
                'div',
                null,
                h('div', { style: { fontWeight: 650 } }, r.name),
                h('div', { style: { fontSize: '12px', color: 'var(--fp-muted)' } }, `${r.items.length} ingredient(s) · ${r.servings} serving(s)`),
              ),
              h(
                Button,
                {
                  size: 'sm',
                  variant: 'primary',
                  disabled: locked,
                  onClick: () =>
                    void runAction(async () => {
                      await p.onLogRecipe(r.id, p.date, addSheetMeal ?? 'lunch', 1);
                      setRecipesOpen(false);
                      setAddSheetMeal(null);
                    }),
                },
                'Log 1 serving',
              ),
            ),
          ),
        ),
      h(Separator),
      h(
        'form',
        {
          style: { display: 'grid', gap: '10px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              await p.onCreateRecipe({
                name: recipeDraft.name,
                servings: Number(recipeDraft.servings || 1),
                items: [
                  {
                    food_id: recipeDraft.foodId,
                    quantity: Number(recipeDraft.quantity),
                    unit: recipeDraft.unit,
                  },
                ],
              });
              setRecipeDraft((d) => ({ ...d, name: '' }));
            });
          },
        },
        h('strong', { style: { fontSize: '14px' } }, 'New quick recipe'),
        h(Input, {
          placeholder: 'Recipe name (e.g. Paneer wrap)',
          required: true,
          value: recipeDraft.name,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            setRecipeDraft((d) => ({ ...d, name: e.target.value })),
        }),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 80px 72px', gap: '8px' } },
          h(
            Select,
            {
              value: recipeDraft.foodId,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                setRecipeDraft((d) => ({ ...d, foodId: e.target.value })),
            },
            ...catalog.foods.map((f) => h('option', { key: f.id, value: f.id }, f.name)),
          ),
          h(Input, {
            type: 'number',
            min: 1,
            value: recipeDraft.quantity,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setRecipeDraft((d) => ({ ...d, quantity: e.target.value })),
          }),
          h(
            Select,
            {
              value: recipeDraft.unit,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                setRecipeDraft((d) => ({ ...d, unit: e.target.value })),
            },
            h('option', { value: 'g' }, 'g'),
            h('option', { value: 'piece' }, 'piece'),
            h('option', { value: 'cup' }, 'cup'),
          ),
        ),
        h(Button, { type: 'submit', variant: 'outline', disabled: locked }, 'Save recipe'),
      ),
    ),

    // Sheet 5: Edit Diary Entry
    h(
      Sheet,
      {
        open: !!editingEntry,
        onClose: () => setEditingEntry(null),
        title: editingEntry?.label ?? 'Edit entry',
      },
      editingEntry &&
        h(
          'form',
          {
            style: { display: 'grid', gap: '12px' },
            onSubmit: (e: React.FormEvent) => {
              e.preventDefault();
              void runAction(async () => {
                await p.onUpdateEntry({
                  id: editingEntry.id,
                  meal: editingEntry.meal,
                  quantity: servingQty,
                  unit: servingUnit,
                });
                setEditingEntry(null);
              });
            },
          },
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-edit-meal' }, 'Meal'),
            h(
              Select,
              {
                id: 'fp-edit-meal',
                value: editingEntry.meal,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                  setEditingEntry({ ...editingEntry, meal: e.target.value as FpMeal }),
              },
              ...FP_MEALS.map((m) => h('option', { key: m, value: m }, m)),
            ),
          ),
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-edit-qty' }, `Quantity (${servingUnit})`),
            h(Input, {
              id: 'fp-edit-qty',
              type: 'number',
              step: 'any',
              min: 0.01,
              value: servingQty,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => setServingQty(Number(e.target.value)),
            }),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '10px' } },
            h(Button, { type: 'submit', variant: 'primary', style: { flex: 1 }, disabled: locked }, 'Save changes'),
            h(
              Button,
              {
                variant: 'outline',
                disabled: locked,
                onClick: () =>
                  void runAction(async () => {
                    await p.onDeleteEntry(editingEntry.id);
                    setEditingEntry(null);
                  }),
              },
              'Delete',
            ),
          ),
        ),
    ),

    // Sheet 6: Goals
    h(
      Sheet,
      {
        open: goalsOpen,
        onClose: () => setGoalsOpen(false),
        title: 'Nutrition targets',
        testId: 'fp-goals-sheet',
      },
      h(
        'form',
        {
          style: { display: 'grid', gap: '12px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              await p.onSetGoals({
                date: p.date,
                calories: Number(goalDraft.calories),
                protein: Number(goalDraft.protein || 0),
                carbs: Number(goalDraft.carbs || 0),
                fat: Number(goalDraft.fat || 0),
              });
              setGoalsOpen(false);
            });
          },
        },
        h(
          'p',
          { style: { margin: 0, fontSize: '13px', color: 'var(--fp-muted)' } },
          `Effective ${p.date}. These are your personal targets, not a calculated or medical recommendation.`,
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-g-cal' }, 'Calories (kcal)'),
            h(Input, {
              id: 'fp-g-cal',
              type: 'number',
              required: true,
              min: 1,
              value: goalDraft.calories,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setGoalDraft((d) => ({ ...d, calories: e.target.value })),
            }),
          ),
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-g-pro' }, 'Protein (g)'),
            h(Input, {
              id: 'fp-g-pro',
              type: 'number',
              required: true,
              min: 0,
              value: goalDraft.protein,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setGoalDraft((d) => ({ ...d, protein: e.target.value })),
            }),
          ),
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-g-carb' }, 'Carbs (g)'),
            h(Input, {
              id: 'fp-g-carb',
              type: 'number',
              required: true,
              min: 0,
              value: goalDraft.carbs,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setGoalDraft((d) => ({ ...d, carbs: e.target.value })),
            }),
          ),
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-g-fat' }, 'Fat (g)'),
            h(Input, {
              id: 'fp-g-fat',
              type: 'number',
              required: true,
              min: 0,
              value: goalDraft.fat,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setGoalDraft((d) => ({ ...d, fat: e.target.value })),
            }),
          ),
        ),
        h(Button, { type: 'submit', variant: 'primary', disabled: locked }, 'Save targets'),
      ),
    ),

    // Sheet 7: Log weight
    h(
      Sheet,
      { open: weightOpen, onClose: () => setWeightOpen(false), title: 'Log weight' },
      h(
        'form',
        {
          style: { display: 'grid', gap: '12px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              await p.onLogWeight(p.date, Number(weightDraft));
              setWeightOpen(false);
            });
          },
        },
        h(Label, { htmlFor: 'fp-wt-kg' }, `Weight on ${p.date} (kg)`),
        h(Input, {
          id: 'fp-wt-kg',
          type: 'number',
          step: '0.1',
          required: true,
          min: 1,
          value: weightDraft,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setWeightDraft(e.target.value),
        }),
        h(Button, { type: 'submit', variant: 'primary', disabled: locked }, 'Save weight'),
      ),
    ),

    // Sheet 8: Log exercise
    h(
      Sheet,
      { open: exerciseOpen, onClose: () => setExerciseOpen(false), title: 'Log exercise' },
      h(
        'form',
        {
          style: { display: 'grid', gap: '12px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              await p.onLogExercise({
                date: p.date,
                name: exerciseDraft.name,
                minutes: Number(exerciseDraft.minutes),
                calories: exerciseDraft.calories ? Number(exerciseDraft.calories) : null,
              });
              setExerciseOpen(false);
            });
          },
        },
        h(
          'p',
          { style: { margin: 0, fontSize: '13px', color: 'var(--fp-muted)' } },
          'Exercise calories are tracked separately and do not increase your food budget.',
        ),
        h(Label, { htmlFor: 'fp-ex-name' }, 'Activity'),
        h(Input, {
          id: 'fp-ex-name',
          required: true,
          placeholder: 'e.g. Evening walk',
          value: exerciseDraft.name,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            setExerciseDraft((d) => ({ ...d, name: e.target.value })),
        }),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-ex-min' }, 'Minutes'),
            h(Input, {
              id: 'fp-ex-min',
              type: 'number',
              required: true,
              min: 1,
              value: exerciseDraft.minutes,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setExerciseDraft((d) => ({ ...d, minutes: e.target.value })),
            }),
          ),
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-ex-cal' }, 'Calories (optional)'),
            h(Input, {
              id: 'fp-ex-cal',
              type: 'number',
              min: 0,
              value: exerciseDraft.calories,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setExerciseDraft((d) => ({ ...d, calories: e.target.value })),
            }),
          ),
        ),
        h(Button, { type: 'submit', variant: 'primary', disabled: locked }, 'Save exercise'),
      ),
    ),

    // Sheet 9: Custom food
    h(
      Sheet,
      { open: customFoodOpen, onClose: () => setCustomFoodOpen(false), title: 'Create custom food' },
      h(
        'form',
        {
          style: { display: 'grid', gap: '10px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              await p.onCreateCustomFood({
                name: customDraft.name,
                brand: customDraft.brand,
                calories: Number(customDraft.calories),
                protein: Number(customDraft.protein),
                carbs: Number(customDraft.carbs),
                fat: Number(customDraft.fat),
                servingLabel: customDraft.servingLabel,
                servingGrams: Number(customDraft.servingGrams),
              });
              setCustomFoodOpen(false);
              setAddTab('custom');
            });
          },
        },
        h(Label, { htmlFor: 'fp-cf-name' }, 'Food name'),
        h(Input, {
          id: 'fp-cf-name',
          required: true,
          value: customDraft.name,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            setCustomDraft((d) => ({ ...d, name: e.target.value })),
        }),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-cf-srv' }, 'Serving label'),
            h(Input, {
              id: 'fp-cf-srv',
              required: true,
              value: customDraft.servingLabel,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setCustomDraft((d) => ({ ...d, servingLabel: e.target.value })),
            }),
          ),
          h(
            'div',
            null,
            h(Label, { htmlFor: 'fp-cf-g' }, 'Serving grams'),
            h(Input, {
              id: 'fp-cf-g',
              type: 'number',
              required: true,
              min: 1,
              value: customDraft.servingGrams,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setCustomDraft((d) => ({ ...d, servingGrams: e.target.value })),
            }),
          ),
        ),
        h('p', { style: { margin: 0, fontSize: '12px', color: 'var(--fp-muted)' } }, 'Nutrients per 100 g:'),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h(Input, {
            placeholder: 'Calories',
            type: 'number',
            required: true,
            value: customDraft.calories,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setCustomDraft((d) => ({ ...d, calories: e.target.value })),
          }),
          h(Input, {
            placeholder: 'Protein (g)',
            type: 'number',
            required: true,
            value: customDraft.protein,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setCustomDraft((d) => ({ ...d, protein: e.target.value })),
          }),
          h(Input, {
            placeholder: 'Carbs (g)',
            type: 'number',
            required: true,
            value: customDraft.carbs,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setCustomDraft((d) => ({ ...d, carbs: e.target.value })),
          }),
          h(Input, {
            placeholder: 'Fat (g)',
            type: 'number',
            required: true,
            value: customDraft.fat,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setCustomDraft((d) => ({ ...d, fat: e.target.value })),
          }),
        ),
        h(Button, { type: 'submit', variant: 'primary', disabled: locked }, 'Save custom food'),
      ),
    ),

    // Sheet 10: Quick Estimate
    h(
      Sheet,
      { open: estimateOpen, onClose: () => setEstimateOpen(false), title: 'Quick estimate' },
      h(
        'form',
        {
          style: { display: 'grid', gap: '10px' },
          onSubmit: (e: React.FormEvent) => {
            e.preventDefault();
            void runAction(async () => {
              await p.onLogFood({
                date: p.date,
                items: [
                  {
                    text: estimateDraft.text,
                    quantity: 1,
                    unit: 'piece',
                    meal: addSheetMeal ?? 'snacks',
                    estimate: true,
                    calories: Number(estimateDraft.calories),
                    protein: Number(estimateDraft.protein),
                    carbs: Number(estimateDraft.carbs),
                    fat: Number(estimateDraft.fat),
                  },
                ],
              });
              setEstimateOpen(false);
              setAddSheetMeal(null);
            });
          },
        },
        h(
          'p',
          { style: { margin: 0, fontSize: '13px', color: 'var(--fp-muted)' } },
          'Estimated entries are badged "Check this" in your diary.',
        ),
        h(Input, {
          placeholder: 'What did you eat? (e.g. Homemade bowl)',
          required: true,
          value: estimateDraft.text,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            setEstimateDraft((d) => ({ ...d, text: e.target.value })),
        }),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h(Input, {
            placeholder: 'Calories (kcal)',
            type: 'number',
            required: true,
            value: estimateDraft.calories,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setEstimateDraft((d) => ({ ...d, calories: e.target.value })),
          }),
          h(Input, {
            placeholder: 'Protein (g)',
            type: 'number',
            required: true,
            value: estimateDraft.protein,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setEstimateDraft((d) => ({ ...d, protein: e.target.value })),
          }),
          h(Input, {
            placeholder: 'Carbs (g)',
            type: 'number',
            required: true,
            value: estimateDraft.carbs,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setEstimateDraft((d) => ({ ...d, carbs: e.target.value })),
          }),
          h(Input, {
            placeholder: 'Fat (g)',
            type: 'number',
            required: true,
            value: estimateDraft.fat,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setEstimateDraft((d) => ({ ...d, fat: e.target.value })),
          }),
        ),
        h(Button, { type: 'submit', variant: 'primary', disabled: locked }, 'Log estimate'),
      ),
    ),

    // Sheet 11: Diary actions menu
    h(
      Sheet,
      { open: diaryMenuOpen, onClose: () => setDiaryMenuOpen(false), title: 'Diary actions' },
      h(
        Button,
        {
          variant: 'outline',
          disabled: locked,
          onClick: () =>
            void runAction(async () => {
              await p.onCopyYesterday(p.date);
              setDiaryMenuOpen(false);
            }),
        },
        'Copy yesterday to this day',
      ),
      p.canUndo &&
        h(
          Button,
          {
            variant: 'outline',
            disabled: locked,
            onClick: () => {
              setDiaryMenuOpen(false);
              p.onUndo();
            },
          },
          'Undo last change',
        ),
    ),
  );
}
