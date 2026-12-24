// For phones. The site's ways into YouTube's own app lead nowhere from here, so they are not shown.

import { mentionsApp, withoutAppButtons } from '../../../core/src/app-buttons.ts';
import { changeData } from './page-data.ts';

/** What YouTube tells its own page about itself, before anything is drawn. */
interface Config {
  d?(): Record<string, unknown>;
  set?(...given: unknown[]): void;
  msgs?: Record<string, string>;
}

/** The button on top, and the one for signing in, which otherwise asks for the app instead. */
function switchOff(config: Config): void {
  const settings = config.d?.();
  if (!settings) return;
  settings['SHOW_OPEN_APP_BUTTON'] = false;
  const flags = settings['EXPERIMENT_FLAGS'] as Record<string, unknown> | undefined;
  if (flags) flags['mweb_app_upsell_button'] = false;
}

const page = window as unknown as { ytcfg?: Config };
let own = page.ytcfg;
Object.defineProperty(page, 'ytcfg', {
  configurable: true,
  enumerable: true,
  get: () => own,
  set(config: Config | undefined) {
    own = config;
    const set = config?.set;
    if (!config || !set) return;
    config.set = function (...given) {
      set.apply(this, given);
      switchOff(config);
    };
  },
});

/** The entry in the menu. It is told by YouTube's own words for it, in any language. */
function hide(item: Element): void {
  if (item.textContent?.trim() === page.ytcfg?.msgs?.['OPEN_APP']) (item as HTMLElement).style.display = 'none';
}

new MutationObserver((changes) => {
  for (const { addedNodes } of changes) {
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches('ytm-menu-item')) hide(node);
      else node.querySelectorAll('ytm-menu-item').forEach(hide);
    }
  }
}).observe(document, { childList: true, subtree: true });

/** Now and then a page brings a banner for the app along. Banners about other things may stay. */
changeData((answer) => {
  const overlay = (answer as { overlay?: { mealbarPromoRenderer?: unknown } } | null)?.overlay;
  if (overlay?.mealbarPromoRenderer && /nativeAppDeeplinkEndpoint|appStoreEndpoint|play\.google\.com\/store\/apps/.test(JSON.stringify(overlay.mealbarPromoRenderer))) {
    delete overlay.mealbarPromoRenderer;
  }
});

/** And some dialogs have a button for it, such as the one for "Subscribe" without an account. */
changeData(withoutAppButtons, mentionsApp);
