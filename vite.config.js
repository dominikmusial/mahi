import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

function mahlAssetsAndImportmapPlugin() {
  return {
    name: 'mahi-assets-and-importmap',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/<script\s+type=["']importmap["'][\s\S]*?<\/script>\s*/i, '');
    },
    closeBundle() {
      const rootDir = process.cwd();
      const outDir = path.resolve(rootDir, 'dist');
      const assetsSrc = path.resolve(rootDir, 'assets');
      const assetsDst = path.join(outDir, 'assets');
      if (fs.existsSync(assetsSrc)) {
        fs.cpSync(assetsSrc, assetsDst, { recursive: true });
      }
      const favSrc = path.resolve(rootDir, 'favicon.svg');
      if (fs.existsSync(favSrc)) {
        fs.copyFileSync(favSrc, path.join(outDir, 'favicon.svg'));
      }
    },
  };
}

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500,
  },
  plugins: [mahlAssetsAndImportmapPlugin()],
});
