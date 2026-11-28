#!/usr/bin/env node
/**
 * Two esbuild bundles, dist/extension.js (VS Code) and dist/cli.js (npx). No runtime dependencies.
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

export async function buildAll() {
    fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
    const web = await buildWebview();
    await build({
        ...common,
        entryPoints: [path.join(root, 'src', 'extension.ts')],
        outfile: path.join(root, 'dist', 'extension.js'),
        external: ['vscode'],
        define: { ...common.define, __CHATS_WEBVIEW_JS__: JSON.stringify(web.js), __CHATS_WEBVIEW_CSS__: JSON.stringify(web.css) },
    });
    await build({ ...common, entryPoints: [path.join(root, 'src', 'cli.ts')], outfile: path.join(root, 'dist', 'cli.js'), banner: { js: '#!/usr/bin/env node' } });
    for (const f of ['extension.js', 'cli.js']) {
        const s = fs.statSync(path.join(root, 'dist', f));
        console.log(`dist/${f} ${s.size} bytes`);
    }
    console.log(`webview script ${Buffer.byteLength(web.js)} bytes, style ${Buffer.byteLength(web.css)} bytes (inlined)`);
    return web;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    buildAll().catch((e) => { console.error(e); process.exit(1); });
}
