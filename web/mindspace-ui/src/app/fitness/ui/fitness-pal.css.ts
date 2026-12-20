export const FITNESS_PAL_CSS = `
#fitness-pal {
  --fp-bg: #f6f8fb;
  --fp-card: #ffffff;
  --fp-muted-bg: #eef2f7;
  --fp-ink: #111827;
  --fp-muted: #64748b;
  --fp-line: #e5eaf1;
  --fp-primary: #1668f2;
  --fp-primary-ink: #ffffff;
  --fp-primary-soft: #e8f1ff;
  --fp-protein: #0f9d94;
  --fp-protein-soft: #e6f7f5;
  --fp-carbs: #1668f2;
  --fp-carbs-soft: #e8f1ff;
  --fp-fat: #e5a119;
  --fp-fat-soft: #fef6e4;
  --fp-danger: #dc2626;
  --fp-danger-soft: #fee2e2;
  --fp-success: #16a34a;
  --fp-shadow: 0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.03);
  --fp-ring-track: #e9edf2;
  color-scheme: light;
  background: var(--fp-bg);
  color: var(--fp-ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, system-ui, sans-serif;
  font-size: 15px;
  line-height: 1.45;
  min-height: 100dvh;
  width: 100%;
  box-sizing: border-box;
  overflow-x: hidden;
  padding-top: env(safe-area-inset-top);
  padding-bottom: calc(128px + env(safe-area-inset-bottom));
}

#fitness-pal.dark {
  --fp-bg: #0f141c;
  --fp-card: #18202c;
  --fp-muted-bg: #232d3d;
  --fp-ink: #f1f5f9;
  --fp-muted: #94a3b8;
  --fp-line: #293548;
  --fp-primary: #3b82f6;
  --fp-primary-ink: #ffffff;
  --fp-primary-soft: rgba(59, 130, 246, 0.16);
  --fp-protein: #2dd4bf;
  --fp-protein-soft: rgba(45, 212, 191, 0.14);
  --fp-carbs: #60a5fa;
  --fp-carbs-soft: rgba(96, 165, 250, 0.16);
  --fp-fat: #fbbf24;
  --fp-fat-soft: rgba(251, 191, 36, 0.14);
  --fp-danger: #f87171;
  --fp-danger-soft: rgba(248, 113, 113, 0.16);
  --fp-success: #4ade80;
  --fp-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  --fp-ring-track: #263142;
  color-scheme: dark;
}

#fitness-pal *,
#fitness-pal *::before,
#fitness-pal *::after {
  box-sizing: border-box;
}

#fitness-pal button,
#fitness-pal input,
#fitness-pal select,
#fitness-pal textarea {
  font: inherit;
  color: inherit;
  min-width: 0;
}

#fitness-pal button {
  cursor: pointer;
  background: transparent;
  border: 0;
  padding: 0;
  transition: none;
}

#fitness-pal button:disabled {
  opacity: 0.5;
  cursor: default;
}

#fitness-pal :focus-visible {
  outline: 2px solid var(--fp-primary);
  outline-offset: 2px;
}

#fitness-pal .fp-shell {
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 12px 16px 28px;
  display: grid;
  gap: 10px;
}

#fitness-pal .fp-shell > * {
  min-width: 0;
  max-width: 100%;
}

/* Header */
#fitness-pal .fp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

#fitness-pal .fp-header-title h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 750;
  letter-spacing: -0.025em;
  line-height: 1.15;
}

#fitness-pal .fp-header-sub {
  margin: 2px 0 0;
  font-size: 14px;
  color: var(--fp-muted);
}

#fitness-pal .fp-avatar-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 4px 6px;
  border-radius: 999px;
}

#fitness-pal .fp-avatar {
  width: 38px;
  height: 38px;
  border-radius: 999px;
  background: linear-gradient(135deg, #1668f2, #0f9d94);
  color: #ffffff;
  font-weight: 700;
  font-size: 14px;
  display: grid;
  place-items: center;
}

/* Card primitive */
#fitness-pal .fp-card {
  background: var(--fp-card);
  border: 1px solid var(--fp-line);
  border-radius: 18px;
  box-shadow: var(--fp-shadow);
  padding: 16px;
}

#fitness-pal .fp-card-title {
  margin: 0 0 12px;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.015em;
}

/* Buttons */
#fitness-pal .fp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 16px;
  border-radius: 12px;
  font-weight: 600;
  font-size: 14px;
  white-space: nowrap;
  flex-shrink: 0;
  transition: opacity 0.15s ease;
}

#fitness-pal .fp-btn-primary {
  background: var(--fp-primary);
  color: var(--fp-primary-ink);
}

#fitness-pal .fp-btn-outline {
  border: 1px solid var(--fp-line);
  background: var(--fp-card);
  color: var(--fp-ink);
}

#fitness-pal .fp-btn-ghost {
  color: var(--fp-primary);
  padding: 0 10px;
}

#fitness-pal .fp-btn-icon {
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

#fitness-pal .fp-btn-sm {
  min-height: 36px;
  padding: 0 12px;
  font-size: 13px;
}

/* Badge */
#fitness-pal .fp-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid var(--fp-line);
  background: var(--fp-muted-bg);
  color: var(--fp-muted);
}

#fitness-pal .fp-badge-warn {
  background: var(--fp-fat-soft);
  color: var(--fp-fat);
  border-color: transparent;
}

#fitness-pal .fp-badge-info {
  background: var(--fp-primary-soft);
  color: var(--fp-primary);
  border-color: transparent;
}

/* Inputs & Selects */
#fitness-pal .fp-label {
  display: block;
  font-size: 13px;
  font-weight: 600;
  color: var(--fp-muted);
  margin-bottom: 6px;
}

#fitness-pal .fp-input,
#fitness-pal .fp-select {
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1px solid var(--fp-line);
  background: var(--fp-card);
  color: var(--fp-ink);
}

#fitness-pal .fp-separator {
  height: 1px;
  width: 100%;
  background: var(--fp-line);
  margin: 10px 0;
}

/* Progress bar */
#fitness-pal .fp-progress-track {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: var(--fp-ring-track);
  overflow: hidden;
}

#fitness-pal .fp-progress-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}

/* Dashboard Hero Card */
#fitness-pal .fp-cal-card {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 12px;
  padding: 18px 16px;
}

#fitness-pal .fp-cal-stats {
  display: grid;
  gap: 10px;
}

#fitness-pal .fp-stat-label {
  display: block;
  font-size: 13px;
  color: var(--fp-muted);
}

#fitness-pal .fp-stat-value {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  font-size: 24px;
  font-weight: 750;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

#fitness-pal .fp-stat-unit {
  font-size: 13px;
  font-weight: 500;
  color: var(--fp-muted);
}

#fitness-pal .fp-ring-wrap {
  position: relative;
  width: 154px;
  height: 154px;
  display: grid;
  place-items: center;
}

#fitness-pal .fp-ring-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 12px;
}

#fitness-pal .fp-ring-number {
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.05;
}

#fitness-pal .fp-ring-label {
  font-size: 13px;
  color: var(--fp-muted);
  margin-top: 2px;
}

#fitness-pal .fp-ring-unit {
  font-size: 12px;
  color: var(--fp-muted);
}

/* Macros */
#fitness-pal .fp-macro-list {
  display: grid;
  gap: 14px;
}

#fitness-pal .fp-macro-row {
  display: grid;
  grid-template-columns: 40px 1fr auto;
  align-items: center;
  gap: 12px;
}

#fitness-pal .fp-circle-icon {
  width: 40px;
  height: 40px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

#fitness-pal .fp-macro-mid {
  display: grid;
  gap: 6px;
  min-width: 0;
}

#fitness-pal .fp-macro-name {
  font-size: 14px;
  font-weight: 600;
}

#fitness-pal .fp-macro-qty {
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
}

#fitness-pal .fp-macro-qty span {
  font-weight: 500;
  color: var(--fp-muted);
}

/* Water & Steps cards */
#fitness-pal .fp-compact-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

#fitness-pal .fp-compact-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

#fitness-pal .fp-compact-title {
  font-size: 15px;
  font-weight: 700;
  margin: 0;
}

#fitness-pal .fp-compact-sub {
  font-size: 13px;
  color: var(--fp-muted);
  margin: 1px 0 0;
}

#fitness-pal .fp-glasses {
  display: flex;
  align-items: center;
  gap: 1px;
  flex-wrap: nowrap;
  justify-content: flex-end;
  flex-shrink: 0;
}

#fitness-pal .fp-glass-btn {
  width: 20px;
  min-width: 20px;
  min-height: 44px;
  display: grid;
  place-items: center;
  border-radius: 4px;
}

/* Diary screen */
#fitness-pal .fp-date-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

#fitness-pal .fp-date-pill {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  background: var(--fp-card);
  border: 1px solid var(--fp-line);
  border-radius: 999px;
  padding: 2px 4px;
  min-height: 44px;
  min-width: 0;
}

#fitness-pal .fp-date-pill-label {
  font-weight: 650;
  font-size: 13px;
  padding: 0 6px;
  white-space: nowrap;
}

#fitness-pal .fp-date-picker-btn {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  border: 1px solid var(--fp-line);
  background: var(--fp-card);
  display: grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;
}

#fitness-pal .fp-date-picker-btn input[type="date"] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}

#fitness-pal .fp-weekly-chart {
  position: relative;
  height: 124px;
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 8px;
  align-items: end;
}

#fitness-pal .fp-weekly-col {
  display: grid;
  justify-items: center;
  gap: 4px;
}

#fitness-pal .fp-weekly-track {
  width: 100%;
  height: 96px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

#fitness-pal .fp-weekly-bar {
  width: 100%;
  max-width: 28px;
  border-radius: 6px 6px 2px 2px;
}

#fitness-pal .fp-eq-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 4px;
  text-align: center;
  align-items: center;
}

#fitness-pal .fp-eq-op {
  font-size: 16px;
  font-weight: 700;
  color: var(--fp-muted);
  padding-top: 12px;
}

#fitness-pal .fp-eq-item small {
  display: block;
  font-size: 12px;
  color: var(--fp-muted);
}

#fitness-pal .fp-eq-item strong {
  font-size: 17px;
  font-weight: 750;
}

#fitness-pal .fp-meal-card {
  padding: 0;
  overflow: hidden;
}

#fitness-pal .fp-meal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px 10px;
}

#fitness-pal .fp-meal-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  text-transform: capitalize;
}

#fitness-pal .fp-meal-kcal {
  font-size: 16px;
  font-weight: 750;
  color: var(--fp-primary);
}

#fitness-pal .fp-meal-rows {
  border-top: 1px solid var(--fp-line);
}

#fitness-pal .fp-entry-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--fp-line);
}

#fitness-pal .fp-entry-row:last-child {
  border-bottom: 0;
}

#fitness-pal .fp-entry-main {
  flex: 1;
  text-align: left;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

#fitness-pal .fp-entry-name {
  font-weight: 600;
  font-size: 15px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

#fitness-pal .fp-entry-sub {
  font-size: 13px;
  color: var(--fp-muted);
}

#fitness-pal .fp-entry-cal {
  font-weight: 650;
  font-size: 14px;
  color: var(--fp-muted);
  white-space: nowrap;
}

#fitness-pal .fp-empty-meal {
  margin: 4px 16px 8px;
  padding: 14px;
  border: 1px dashed var(--fp-line);
  border-radius: 12px;
  text-align: center;
  font-size: 13px;
  color: var(--fp-muted);
}

#fitness-pal .fp-add-food-row {
  width: 100%;
  min-height: 44px;
  padding: 10px 16px;
  border-top: 1px solid var(--fp-line);
  text-align: left;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: var(--fp-primary);
}

/* Segmented Tabs */
#fitness-pal .fp-seg-tabs {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  background: var(--fp-card);
  border: 1px solid var(--fp-line);
  border-radius: 12px;
  padding: 4px;
  gap: 4px;
}

#fitness-pal .fp-seg-tab {
  min-height: 38px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 650;
  color: var(--fp-muted);
}

#fitness-pal .fp-seg-tab[aria-selected="true"] {
  background: var(--fp-primary);
  color: var(--fp-primary-ink);
}

/* Bottom Tab Bar */
#fitness-pal .fp-tabbar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 40;
  background: var(--fp-card);
  border-top: 1px solid var(--fp-line);
  padding: 6px 8px calc(6px + env(safe-area-inset-bottom));
}

#fitness-pal .fp-tabbar-inner {
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  align-items: center;
  height: 52px;
}

#fitness-pal .fp-tab-btn {
  min-height: 44px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--fp-muted);
}

#fitness-pal .fp-tab-btn[aria-current="page"] {
  color: var(--fp-primary);
}

#fitness-pal .fp-tab-add {
  width: 48px;
  height: 48px;
  margin: -10px auto 0;
  border-radius: 999px;
  background: var(--fp-primary);
  color: #ffffff;
  box-shadow: 0 6px 14px rgba(22, 104, 242, 0.35);
  display: grid;
  place-items: center;
}

/* Sheet / Drawer Overlay */
#fitness-pal .fp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

#fitness-pal .fp-sheet {
  width: 100%;
  max-width: 480px;
  max-height: 92dvh;
  background: var(--fp-card);
  color: var(--fp-ink);
  border-radius: 22px 22px 0 0;
  border-top: 1px solid var(--fp-line);
  padding: 10px 16px calc(18px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
}

#fitness-pal .fp-sheet-handle {
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: var(--fp-line);
  margin: 0 auto 4px;
  flex-shrink: 0;
}

#fitness-pal .fp-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

#fitness-pal .fp-sheet-head h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 750;
}

#fitness-pal .fp-stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--fp-line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--fp-card);
}

#fitness-pal .fp-stepper button {
  min-width: 44px;
  min-height: 44px;
  font-size: 18px;
  font-weight: 700;
}

#fitness-pal .fp-stepper input {
  width: 56px;
  min-height: 44px;
  text-align: center;
  border: 0;
  border-left: 1px solid var(--fp-line);
  border-right: 1px solid var(--fp-line);
  background: transparent;
  font-weight: 700;
}

#fitness-pal .fp-alert {
  padding: 12px 14px;
  border-radius: 12px;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

#fitness-pal .fp-alert-error {
  background: var(--fp-danger-soft);
  color: var(--fp-danger);
}

#fitness-pal .fp-alert-info {
  background: var(--fp-primary-soft);
  color: var(--fp-primary);
}

#fitness-pal .fp-snackbar-text { flex: 1; min-width: 0; }
#fitness-pal .fp-snackbar-close {
  border: 0;
  background: transparent;
  color: inherit;
  min-width: 32px;
  min-height: 32px;
  padding: 4px;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
#fitness-pal .fp-snackbar {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(82px + env(safe-area-inset-bottom));
  z-index: 45;
  width: min(448px, calc(100% - 24px));
  padding: 10px 14px;
  border-radius: 14px;
  border: 1px solid var(--fp-line);
  background: var(--fp-card);
  color: var(--fp-ink);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  font-size: 13px;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

#fitness-pal .fp-switch {
  width: 48px;
  height: 28px;
  border-radius: 999px;
  background: var(--fp-ring-track);
  position: relative;
  transition: background-color 0.2s ease;
}

#fitness-pal .fp-switch[aria-checked="true"] {
  background: var(--fp-primary);
}

#fitness-pal .fp-switch-thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: #ffffff;
  transition: transform 0.2s ease;
}

#fitness-pal .fp-switch[aria-checked="true"] .fp-switch-thumb {
  transform: translateX(20px);
}
`;
