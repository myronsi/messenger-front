import { afterAll, afterEach, vi } from 'vitest';

vi.resetModules();

const [{ APP_LANGUAGES }, { loadTranslations }] = await Promise.all([
  import('@/shared/lang/languages'),
  import('@/shared/lang/translations'),
]);
await Promise.all(APP_LANGUAGES.map((language) => loadTranslations(language)));

const worker = globalThis as typeof globalThis & { sharedMatchMedia?: typeof window.matchMedia };
if (typeof window !== 'undefined') worker.sharedMatchMedia ??= window.matchMedia;

afterEach(() => {
  vi.useRealTimers();
  if (typeof localStorage !== 'undefined') localStorage.clear();
  if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (typeof window !== 'undefined' && worker.sharedMatchMedia && window.matchMedia !== worker.sharedMatchMedia) {
    window.matchMedia = worker.sharedMatchMedia;
  }
});
