#!/usr/bin/env node
/**
 * Three esbuild bundles: dist/extension.js (VS Code), dist/cli.js (npx) and dist/usage-worker.js (the Usage tab's scan,
 * run in a worker thread by the extension). No runtime dependencies.
 * A fourth, axyome-statusline/dist/cli.js, is the small `axyome-statusline` package: the status-line command for
 * Claude Code alone, so it starts without loading the rest of the CLI.
 * The Chats panel page (src/webview) is bundled for the browser and its script and style are inlined into
 * dist/extension.js as two strings, so the panel loads no file.
 */
import { build, transform } from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const common = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    sourcemap: false,
    minify: false,
    legalComments: 'inline',
    define: { __LITE_VERSION__: JSON.stringify(pkg.version) },
    logLevel: 'warning',
};

/** The panel page script and style, minified, as strings. Refuses any text that could close its <script> or <style>. */
export async function buildWebview() {
    const out = await build({
        entryPoints: [path.join(root, 'src', 'webview', 'main.ts')],
        bundle: true,
        platform: 'browser',
        format: 'iife',
        target: 'es2020',
        minify: true,
        write: false,
        legalComments: 'none',
        logLevel: 'warning',
    });
    const js = out.outputFiles[0].text;
    const css = (await transform(fs.readFileSync(path.join(root, 'src', 'webview', 'chats.css'), 'utf8'), { loader: 'css', minify: true })).code;
    if (/<\/script/i.test(js) || /<\/style/i.test(css)) { throw new Error('webview bundle contains a closing script or style tag'); }
    return { js, css };
}

/** Size limits in bytes: the page script and style together, and the worker. The VSIX limit (180 KB) is checked on the package. */
export const LIMITS = { webview: 70 * 1024, worker: 65 * 1024 };

/** The `axyome-statusline` package folder, published from the same source. */
export const STATUSLINE_DIR = path.join(root, 'axyome-statusline');

export async function buildAll() {
    fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
    fs.rmSync(path.join(STATUSLINE_DIR, 'dist'), { recursive: true, force: true });
    const web = await buildWebview();
    // Minified for the VSIX size limit (180 KB). The readable source is src/; there is no source map.
    const small = { minify: true };
    await build({
        ...common,
        ...small,
        entryPoints: [path.join(root, 'src', 'extension.ts')],
        outfile: path.join(root, 'dist', 'extension.js'),
        external: ['vscode'],
        define: { ...common.define, __CHATS_WEBVIEW_JS__: JSON.stringify(web.js), __CHATS_WEBVIEW_CSS__: JSON.stringify(web.css) },
    });
    await build({ ...common, ...small, entryPoints: [path.join(root, 'src', 'cli.ts')], outfile: path.join(root, 'dist', 'cli.js'), banner: { js: '#!/usr/bin/env node' } });
    // The worker is minified (size limit 65 KB). Its entry is src/usage/worker-main.ts, which imports only the thread's
    // side of src/usage/worker.ts (the listing and the scan), so the host's UsageService is not bundled into it.
    await build({ ...common, minify: true, entryPoints: [path.join(root, 'src', 'usage', 'worker-main.ts')], outfile: path.join(root, 'dist', 'usage-worker.js') });
    const slPkg = JSON.parse(fs.readFileSync(path.join(STATUSLINE_DIR, 'package.json'), 'utf8'));
    await build({
        ...common,
        minify: true,
        entryPoints: [path.join(STATUSLINE_DIR, 'src', 'cli.ts')],
        outfile: path.join(STATUSLINE_DIR, 'dist', 'cli.js'),
        banner: { js: '#!/usr/bin/env node' },
        define: { ...common.define, __STATUSLINE_VERSION__: JSON.stringify(slPkg.version) },
    });
    for (const f of ['extension.js', 'cli.js', 'usage-worker.js']) {
        const s = fs.statSync(path.join(root, 'dist', f));
        console.log(`dist/${f} ${s.size} bytes${f === 'usage-worker.js' ? ` (limit ${LIMITS.worker})` : ''}`);
    }
    console.log(`axyome-statusline/dist/cli.js ${fs.statSync(path.join(STATUSLINE_DIR, 'dist', 'cli.js')).size} bytes`);
    const page = Buffer.byteLength(web.js) + Buffer.byteLength(web.css);
    console.log(`webview script ${Buffer.byteLength(web.js)} bytes, style ${Buffer.byteLength(web.css)} bytes (inlined; together ${page}, limit ${LIMITS.webview})`);
    const worker = fs.statSync(path.join(root, 'dist', 'usage-worker.js')).size;
    if (worker > LIMITS.worker || page > LIMITS.webview) { throw new Error(`size limit exceeded: worker ${worker} / ${LIMITS.worker}, webview ${page} / ${LIMITS.webview}`); }
    return web;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    buildAll().catch((e) => { console.error(e); process.exit(1); });
}
