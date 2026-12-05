export const isE2eeEnabled = (env: Pick<ImportMetaEnv, 'DEV' | 'MODE'> & { VITE_E2EE?: string } = import.meta.env) => {
  if (env.VITE_E2EE) return env.VITE_E2EE === 'true';
  return env.DEV && env.MODE !== 'test';
};
