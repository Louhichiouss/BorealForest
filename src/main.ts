import { enableProdMode } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';
import { normalizeDevelopmentHost } from './local-host-normalizer';

if (environment.production) enableProdMode();
if (!normalizeDevelopmentHost()) {
  platformBrowserDynamic().bootstrapModule(AppModule)
    .catch(err => console.error(err));
}
