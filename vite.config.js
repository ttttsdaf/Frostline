import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command, mode }) => {
  const isStatic = mode === 'static';
  const useStaticAssets = command === 'serve' || isStatic;
  return {
    base: './',
    define: {
      __FROSTLINE_STATIC_ASSETS__: JSON.stringify(useStaticAssets),
    },
    resolve: {
      alias: {
        './v2-asset-urls.js': path.resolve(
          __dirname,
          useStaticAssets ? 'v2-asset-urls.static.js' : 'v2-asset-urls.inline.js',
        ),
      },
    },
    build: {
      outDir: isStatic ? 'dist-static' : 'dist',
      // Keep external assets un-inlined in static HTTP build to drop main JS from ~10.6MB to <1MB
      assetsInlineLimit: isStatic ? 0 : 4096,
    },
  };
});
