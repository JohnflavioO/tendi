import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Mesmo atalho do tsconfig (@/ = apps/web) e JSX automático para testes de componente.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
});
