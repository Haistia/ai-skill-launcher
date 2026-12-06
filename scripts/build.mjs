// Compiles the main and preload scripts with esbuild and the renderer with Vite, into out/.
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'out');
rmSync(out, { recursive: true, force: true });

// Main and preload run inside Electron as CommonJS.
await esbuild({
  entryPoints: { main: path.join(root, 'src/main/main.ts'), preload: path.join(root, 'src/main/preload.ts') },
  outdir: path.join(out, 'main'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
  logLevel: 'warning',
});

await viteBuild({
  root: path.join(root, 'src/renderer'),
  configFile: false,
  base: './',
  logLevel: 'warn',
  plugins: [react()],
  build: { outDir: path.join(out, 'renderer'), emptyOutDir: true },
});

console.log(`build ok: ${path.relative(root, out)}`);
