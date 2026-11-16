import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { applyStoredServerBase } from './app/mindspace/lib/server-config';

applyStoredServerBase();

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
