import * as React from 'react';
import {
  MEALS,
  shiftDiaryDate,
  localDiaryDate,
  foodInput,
  diaryDate,
  type AppManifest,
  type DiaryChange,
  type DiaryEntry,
  type FoodInput,
  type diarySummary,
} from './lib/diary-app';
const h = React.createElement;
export interface DiaryProps {
  completion: number;
  manifest: AppManifest;
  screen: 'today' | 'diary';
  date: string;
  summary: ReturnType<typeof diarySummary>;
  revision: number;
  goalRevision: number;
  writable: boolean;
  busy: boolean;
  pending: boolean;
  error: string;
  status: string;
  canUndo: boolean;
  navigate: (screen: 'today' | 'diary', date: string) => void;
  builder: () => void;
  save: (change: DiaryChange, revision: number) => Promise<void>;
  retry: () => void;
  forget: () => void;
  undo: () => void;
}
const fmt = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);
export function MetricCard({ label, value, unit }: { label: string; value: string; unit: string }) {
  return h(
    'section',
    { className: 'metric' },
    h('span', null, label),
    h('strong', null, value),
    h('small', null, unit),
  );
}
export function NutrientBar({
  label,
  value,
  target,
}: {
  label: string;
  value: number;
  target: number | null;
}) {
  return h(
    'div',
    { className: 'nutrient' },
    h(
      'div',
      null,
      h('span', null, label),
      h('strong', null, fmt(value) + (target === null ? ' g' : ' / ' + fmt(target) + ' g')),
    ),
    h('progress', {
      max: target && target > 0 ? target : Math.max(value, 1),
      value: target === null ? 0 : value,
      'aria-label': label + ' intake',
    }),
  );
}
export function DiaryApp(p: DiaryProps) {
  const [form, setForm] = React.useState<{
    kind: 'food' | 'goal';
    entry?: DiaryEntry;
    revision: number;
    date: string;
  } | null>(null);
  const [error, setError] = React.useState('');
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    setForm(null);
    setError('');
  }, [p.completion]);
  React.useEffect(() => {
    if (form)
      document
        .getElementById('diary-form-title')
        ?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [form]);
  const locked = p.busy || p.pending || !p.writable;
  const totals = p.summary.totals,
    goal = p.summary.goal;
  const openFood = (entry?: DiaryEntry, meal = 'Breakfast') => {
    setError('');
    setDraft(
      Object.fromEntries(
        Object.entries(
          entry ?? {
            food: '',
            serving: '1 serving',
            quantity: 1,
            meal,
            calories: '',
            protein: '',
            carbs: '',
            fat: '',
          },
        ).map(([k, v]) => [k, String(v)]),
      ),
    );
    setForm({ kind: 'food', entry, revision: p.revision, date: p.date });
  };
  const openGoal = () => {
    setError('');
    setDraft(
      Object.fromEntries(
        Object.entries(goal ?? { calories: '', protein: '', carbs: '', fat: '' }).map(([k, v]) => [
          k,
          String(v),
        ]),
      ),
    );
    setForm({ kind: 'goal', revision: p.goalRevision, date: p.date });
  };
  const navigate = (screen: 'today' | 'diary', date: string) => {
    if (form) {
      setError('Save or cancel your open form before changing the date or tab.');
      return;
    }
    p.navigate(screen, date);
  };
  const field = (name: string, label: string, type = 'text') =>
    h(
      'label',
      { key: name },
      label,
      h('input', {
        name,
        type,
        value: draft[name] ?? '',
        required: true,
        min: type === 'number' ? (name === 'quantity' ? '0.001' : '0') : undefined,
        max:
          type === 'number'
            ? name === 'quantity'
              ? '1000'
              : name === 'calories'
                ? '10000'
                : '1000'
            : undefined,
        step: type === 'number' ? 'any' : undefined,
        maxLength: type === 'text' ? 200 : undefined,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setDraft((d) => ({ ...d, [name]: e.target.value })),
        disabled: p.busy || p.pending,
      }),
    );
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError('');
    try {
      const nutrients = {
        calories: Number(draft['calories']),
        protein: Number(draft['protein']),
        carbs: Number(draft['carbs']),
        fat: Number(draft['fat']),
      };
      if (Object.values(draft).some((v) => v.trim() === ''))
        throw Error('Complete every field. Zero is allowed for nutrients.');
      const change: DiaryChange =
        form.kind === 'goal'
          ? { kind: 'goal', date: form.date, nutrients }
          : {
              kind: form.entry ? 'edit' : 'add',
              id: form.entry?.id ?? crypto.randomUUID(),
              food: foodInput({
                date: form.date,
                meal: draft['meal'] as FoodInput['meal'],
                food: draft['food'],
                serving: draft['serving'],
                quantity: Number(draft['quantity']),
                ...nutrients,
              }),
            };
      await p.save(change, form.revision);
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return h(
    'div',
    { className: 'diary-app' },
    h('style', null, styles),
    h(
      'header',
      { className: 'app-header' },
      h(
        'div',
        { className: 'brand' },
        h('span', { className: 'brand-mark', 'aria-hidden': true }, '◒'),
        h(
          'div',
          null,
          h('small', null, 'MINDSPACE · FITNESS'),
          h('strong', null, p.manifest.title),
        ),
      ),
      h(
        'button',
        {
          onClick: () => {
            if (form) setError('Save or cancel the open form before opening the builder.');
            else p.builder();
          },
        },
        'Open builder',
      ),
    ),
    h(
      'main',
      null,
      h(
        'section',
        { className: 'page-heading' },
        h(
          'div',
          null,
          h(
            'p',
            { className: 'eyebrow' },
            p.screen === 'today' ? 'YOUR DAILY PICTURE' : 'ONE MEAL AT A TIME',
          ),
          h('h1', null, p.screen === 'today' ? 'A little progress, every day.' : 'Your food diary'),
          h(
            'p',
            null,
            p.screen === 'today'
              ? 'Log what you eat. See what adds up.'
              : 'Your portions, your day, all in one place.',
          ),
        ),
        h(
          'div',
          { className: 'date-nav' },
          h(
            'button',
            {
              'aria-label': 'Previous day',
              disabled: !!form || p.date <= '1900-01-01',
              onClick: () => navigate(p.screen, shiftDiaryDate(p.date, -1)),
            },
            '←',
          ),
          h(
            'label',
            null,
            h('span', { className: 'sr-only' }, 'Diary date'),
            h('input', {
              type: 'date',
              value: p.date,
              min: '1900-01-01',
              max: '2200-12-31',
              disabled: !!form,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                try {
                  navigate(p.screen, diaryDate(e.target.value));
                } catch {}
              },
            }),
          ),
          h(
            'button',
            {
              'aria-label': 'Next day',
              disabled: !!form || p.date >= '2200-12-31',
              onClick: () => navigate(p.screen, shiftDiaryDate(p.date, 1)),
            },
            '→',
          ),
          h(
            'button',
            { disabled: !!form, onClick: () => navigate(p.screen, localDiaryDate()) },
            'Today',
          ),
        ),
      ),
      !p.writable &&
        h(
          'p',
          { className: 'notice' },
          'Read-only diary. Ask the vault owner for edit access to log food.',
        ),
      (p.error || error) && h('p', { role: 'alert', className: 'error' }, error || p.error),
      p.status && h('p', { role: 'status', className: 'notice' }, p.status),
      p.pending &&
        h(
          'section',
          { className: 'pending', 'aria-label': 'Pending save' },
          h(
            'p',
            null,
            'A save is pending. Retry the same request to recover it without duplicate entries.',
          ),
          h('button', { disabled: p.busy, onClick: p.retry }, 'Retry pending save'),
          h('button', { disabled: p.busy, onClick: p.forget }, 'Clear pending request'),
        ),
      p.screen === 'today' &&
        h(
          React.Fragment,
          null,
          h(
            'section',
            { className: 'summary-card' },
            h(
              'div',
              { className: 'section-title' },
              h('h2', null, 'Calorie balance'),
              h(
                'button',
                { onClick: openGoal, disabled: locked },
                goal ? 'Edit targets' : 'Set targets',
              ),
            ),
            h(
              'div',
              { className: 'metrics' },
              h(MetricCard, {
                label: 'Goal',
                value: goal ? fmt(goal.calories) : '—',
                unit: 'kcal',
              }),
              h(MetricCard, { label: 'Food', value: fmt(totals.calories), unit: 'kcal logged' }),
              h(MetricCard, {
                label:
                  p.summary.remaining !== null && p.summary.remaining < 0
                    ? 'Over target'
                    : 'Remaining',
                value: p.summary.remaining === null ? '—' : fmt(Math.abs(p.summary.remaining)),
                unit: 'kcal',
              }),
            ),
            h(
              'p',
              { className: 'quiet' },
              goal
                ? 'Goal − food. Exercise calories are not added back.'
                : 'Set your own targets to see remaining calories. No calorie goal has been assumed.',
            ),
          ),
          h(
            'section',
            { className: 'summary-card' },
            h('h2', null, 'Your macros'),
            ...(['protein', 'carbs', 'fat'] as const).map((k) =>
              h(NutrientBar, {
                key: k,
                label: k[0].toUpperCase() + k.slice(1),
                value: totals[k],
                target: goal?.[k] ?? null,
              }),
            ),
          ),
          h(
            'section',
            { className: 'section-title' },
            h(
              'div',
              null,
              h('h2', null, 'Make room for a check-in'),
              h(
                'p',
                { className: 'quiet' },
                p.summary.entries.length
                  ? `${p.summary.entries.length} food entries for this day.`
                  : 'No food logged for this day yet.',
              ),
            ),
            h(
              'button',
              { className: 'primary', disabled: locked, onClick: () => openFood() },
              '+ Log food',
            ),
          ),
        ),
      p.screen === 'diary' &&
        h(
          'div',
          { className: 'diary-summary' },
          h('strong', null, fmt(totals.calories) + ' kcal logged'),
          h(
            'span',
            null,
            `P ${fmt(totals.protein)}g · C ${fmt(totals.carbs)}g · F ${fmt(totals.fat)}g`,
          ),
        ),
      h(
        'div',
        { className: 'meal-grid' },
        ...MEALS.map((meal) => {
          const rows = p.summary.entries.filter((e) => e.meal === meal);
          return h(
            'section',
            { key: meal, className: 'meal-card' },
            h(
              'div',
              { className: 'section-title' },
              h(
                'div',
                null,
                h('h2', null, meal),
                h(
                  'small',
                  null,
                  fmt(rows.reduce((n, e) => n + e.calories * e.quantity, 0)) + ' kcal',
                ),
              ),
              h(
                'button',
                {
                  disabled: locked,
                  onClick: () => openFood(undefined, meal),
                  'aria-label': 'Add food to ' + meal,
                },
                '+ Add',
              ),
            ),
            rows.length
              ? h(
                  'ul',
                  null,
                  ...rows.map((e) =>
                    h(
                      'li',
                      { key: e.id },
                      h(
                        'button',
                        {
                          className: 'food-entry',
                          disabled: locked,
                          onClick: () => openFood(e),
                          'aria-label': 'Edit ' + e.food,
                        },
                        h(
                          'span',
                          null,
                          h('strong', null, e.food),
                          h('small', null, fmt(e.quantity) + ' × ' + e.serving),
                        ),
                        h('strong', null, fmt(e.calories * e.quantity)),
                      ),
                      h(
                        'button',
                        {
                          className: 'remove',
                          'aria-label': 'Delete ' + e.food,
                          disabled: locked,
                          onClick: async () => {
                            try {
                              await p.save({ kind: 'delete', id: e.id }, p.revision);
                            } catch (e) {
                              setError((e as Error).message);
                            }
                          },
                        },
                        'Remove',
                      ),
                    ),
                  ),
                )
              : h('p', { className: 'empty' }, 'Nothing logged yet.'),
          );
        }),
      ),
      p.canUndo && h('button', { disabled: locked, onClick: p.undo }, 'Undo last change'),
      h(
        'p',
        { className: 'footer-note' },
        'Manual food logging · Nutrition values are per serving. Empty days mean no entries, not zero food consumed.',
      ),
      form &&
        h(
          'section',
          {
            className: 'form-card',
            role: 'dialog',
            'aria-modal': false,
            'aria-labelledby': 'diary-form-title',
          },
          h(
            'h2',
            { id: 'diary-form-title' },
            form.kind === 'goal' ? 'Your daily targets' : form.entry ? 'Edit food' : 'Log food',
          ),
          h(
            'p',
            null,
            form.kind === 'goal'
              ? `Effective ${form.date}. Targets on earlier dates stay unchanged.`
              : `Diary date: ${form.date}. Enter nutrients for one serving; quantity scales the totals.`,
          ),
          h(
            'form',
            { onSubmit: submit },
            form.kind === 'food' &&
              h(
                React.Fragment,
                null,
                field('food', 'Food name'),
                h(
                  'label',
                  null,
                  'Meal',
                  h(
                    'select',
                    {
                      value: draft['meal'],
                      disabled: p.busy || p.pending,
                      onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                        setDraft((d) => ({ ...d, meal: e.target.value })),
                    },
                    ...MEALS.map((m) => h('option', { key: m }, m)),
                  ),
                ),
                field('serving', 'Serving description'),
                field('quantity', 'Number of servings', 'number'),
              ),
            h(
              'div',
              { className: 'form-grid' },
              field(
                'calories',
                form.kind === 'goal' ? 'Calories target (kcal)' : 'Calories per serving (kcal)',
                'number',
              ),
              field('protein', 'Protein (g)', 'number'),
              field('carbs', 'Carbohydrates (g)', 'number'),
              field('fat', 'Fat (g)', 'number'),
            ),
            h(
              'div',
              { className: 'form-actions' },
              h(
                'button',
                { type: 'submit', className: 'primary', disabled: locked },
                p.busy ? 'Saving…' : 'Save',
              ),
              h(
                'button',
                {
                  type: 'button',
                  disabled: p.busy || p.pending,
                  onClick: () => {
                    setForm(null);
                    setError('');
                  },
                },
                'Cancel',
              ),
            ),
          ),
        ),
    ),
    h(
      'nav',
      { 'aria-label': 'Fitness navigation', className: 'app-nav' },
      ...(['today', 'diary'] as const).map((screen) =>
        h(
          'button',
          {
            key: screen,
            'aria-current': p.screen === screen ? 'page' : undefined,
            onClick: () => navigate(screen, p.date),
          },
          h('span', { 'aria-hidden': true }, screen === 'today' ? '◒' : '▤'),
          screen === 'today' ? 'Today' : 'Diary',
        ),
      ),
    ),
  );
}
const styles = `.diary-app{--app-bg:#f4f6f8;--app-card:#fff;--app-ink:#152c32;--app-muted:#586b70;--app-line:#dce5e6;--app-green:#086d60;background:var(--app-bg);color:var(--app-ink);font:16px/1.5 system-ui,sans-serif;min-height:100dvh;box-sizing:border-box;padding-bottom:100px;color-scheme:light}.diary-app *{box-sizing:border-box}.diary-app button,.diary-app input,.diary-app select{font:inherit;color:inherit;min-height:44px;border-radius:12px;border:1px solid var(--app-line);background:var(--app-card);padding:9px 14px;max-width:100%;min-width:0}.diary-app button{cursor:pointer}.diary-app button:disabled{opacity:.5;cursor:default}.diary-app :focus-visible{outline:3px solid #e6a640;outline-offset:3px}.diary-app .app-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px max(20px,calc((100vw - 1120px)/2));border-bottom:1px solid var(--app-line);background:var(--app-card)}.diary-app .brand{display:flex;align-items:center;gap:12px}.diary-app .brand small,.diary-app .brand strong{display:block}.diary-app .brand small{font-size:10px;letter-spacing:.16em;color:var(--app-muted)}.diary-app .brand-mark{font-size:36px;color:var(--app-green)}.diary-app main{max-width:1160px;margin:auto;padding:32px 20px}.diary-app h1{font-size:clamp(28px,4vw,44px);line-height:1.15;letter-spacing:-.04em;margin:8px 0 12px;max-width:680px}.diary-app h2{font-size:19px;margin:0 0 10px}.diary-app p{margin:10px 0}.diary-app .eyebrow{font-size:11px;letter-spacing:.15em;font-weight:700;color:var(--app-green)}.diary-app .page-heading{margin-bottom:26px}.diary-app .date-nav{display:flex;gap:6px;flex-wrap:wrap;margin-top:22px}.diary-app .date-nav input{width:158px}.diary-app .summary-card,.diary-app .meal-card,.diary-app .form-card{padding:24px;background:var(--app-card);border:1px solid var(--app-line);border-radius:22px;margin:18px 0}.diary-app .metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:20px 0}.diary-app .metric{display:grid;border-left:3px solid #b9d7cb;padding-left:14px}.diary-app .metric span,.diary-app .metric small,.diary-app .quiet,.diary-app .empty,.diary-app .footer-note{color:var(--app-muted)}.diary-app .metric strong{font-size:clamp(24px,3vw,38px);letter-spacing:-.03em}.diary-app .metric small{font-size:12px}.diary-app .section-title{display:flex;justify-content:space-between;align-items:center;gap:12px}.diary-app .nutrient{margin:18px 0}.diary-app .nutrient>div{display:flex;justify-content:space-between;gap:10px}.diary-app progress{width:100%;height:9px;accent-color:var(--app-green)}.diary-app .primary{background:var(--app-green);color:white;border-color:var(--app-green)}.diary-app .meal-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.diary-app .meal-card{margin:0}.diary-app .meal-card ul{list-style:none;margin:12px 0 0;padding:0}.diary-app .meal-card li{border-top:1px solid var(--app-line);padding:12px 0;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.diary-app .food-entry{display:flex;align-items:center;justify-content:space-between;gap:12px;border:none;text-align:left;flex:1}.diary-app .food-entry small{display:block;color:var(--app-muted)}.diary-app .food-entry strong{overflow-wrap:anywhere}.diary-app .remove{font-size:12px}.diary-app .empty{padding:25px 0}.diary-app .form-card{scroll-margin-top:20px;border:2px solid var(--app-green)}.diary-app form{display:grid;gap:16px}.diary-app label{display:grid;gap:6px}.diary-app .form-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.diary-app .form-actions{display:flex;gap:10px}.diary-app .diary-summary{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:20px;background:#deeee7;border-radius:16px;margin-bottom:20px}.diary-app .notice,.diary-app .pending{background:#e0eee8;padding:14px;border-radius:12px}.diary-app .error{color:#a42424;background:#fff0ee;padding:14px;border-radius:12px}.diary-app .app-nav{position:fixed;bottom:0;left:0;right:0;z-index:40;background:#fff;border-top:1px solid var(--app-line);display:flex;justify-content:center;gap:40px;padding:8px 16px calc(8px + env(safe-area-inset-bottom))}.diary-app .app-nav button{border:none;display:grid;justify-items:center;min-width:100px;color:var(--app-muted)}.diary-app .app-nav [aria-current=page]{background:#e0eee8;color:var(--app-green);font-weight:700}.diary-app .app-nav span{font-size:22px}.diary-app .footer-note{font-size:12px;margin-top:24px}.diary-app .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}@media(max-width:767px){.diary-app main{padding:24px 16px}.diary-app .app-header{padding:12px 16px}.diary-app .app-header button{font-size:12px;padding:8px}.diary-app .brand strong{font-size:16px}.diary-app .summary-card,.diary-app .meal-card,.diary-app .form-card{padding:18px;border-radius:18px}.diary-app .meal-grid{grid-template-columns:1fr}.diary-app .metrics{gap:6px}.diary-app .metric{padding-left:8px}.diary-app .metric span{font-size:12px}.diary-app .date-nav button{padding:8px}.diary-app .date-nav input{width:147px}.diary-app .form-grid{grid-template-columns:1fr}.diary-app .section-title>div{min-width:0}.diary-app .section-title button{flex-shrink:0}}`;
