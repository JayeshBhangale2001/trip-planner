import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./e2e',testMatch:['app-registry.spec.ts','app-previews.spec.ts','app-styles.spec.ts','app-rows.spec.ts','app-structure.spec.ts','app-definitions.spec.ts','content-documents.spec.ts','audit-regressions.spec.ts','reading-mode.spec.ts','connected-documents.spec.ts','advanced-controls.spec.ts','formula-diagnostics.spec.ts','markdown-promotion.spec.ts','vault-index.spec.ts','vault-commands.spec.ts','js-prototype.spec.ts','calculation-preview.spec.ts','component-containment.spec.ts','component-catalog.spec.ts','database-selection.spec.ts','database-bulk-edit.spec.ts','reminders.spec.ts','connector-credential.spec.ts','component-platform.spec.ts','diary-app.spec.ts','app-composition.spec.ts','app-records.spec.ts','app-pagination.spec.ts','app-relations.spec.ts','app-files.spec.ts','app-rich-fields.spec.ts','app-record-layouts.spec.ts','app-action-sequences.spec.ts'],timeout:60000,workers:1,
 use:{baseURL:'http://127.0.0.1:4323',screenshot:'only-on-failure'},
 webServer:{command:'node scripts/serve-production.mjs',url:'http://127.0.0.1:4323',reuseExistingServer:false,timeout:30000},
});
