#!/usr/bin/env node
/** Bundle said-yes/dist/cli.js: one file, no runtime dependencies. `node said-yes/build.mjs` */
import { build } from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export async function buildSaidYes(outfile = path.join(DIR, 'dist', 'cli.js')) {
    const { version } = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'));
    await build({
        entryPoints: [path.join(DIR, 'src', 'cli.ts')], outfile,
        bundle: true, platform: 'node', format: 'cjs', target: 'node18', minify: true, sourcemap: false, legalComments: 'inline',
        banner: { js: '#!/usr/bin/env node' },
        define: { __SAID_YES_VERSION__: JSON.stringify(version) },
        logLevel: 'warning',
    });
    return outfile;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    buildSaidYes().then((f) => console.log(`${f} ${fs.statSync(f).size} bytes`), (e) => { console.error(e); process.exit(1); });
}
