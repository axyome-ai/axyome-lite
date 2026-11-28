/**
 * The "My AI coding year" panel: the card, and three buttons (Save PNG, Save SVG, Copy summary text).
 *
 * The webview can only post three message types. The extension writes only to the file the user picks in the save
 * dialog (never inside an assistant's chat store), and a PNG must start with the PNG signature and stay under 8 MB.
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import type * as vscodeTypes from 'vscode';
import { exportTargetProblem } from '../locate/safe-path';
import { pngScript } from '../render/wrapped-html';
import { escapeXml } from '../render/wrapped-svg';

export interface WrappedData {
    svg: string;
    text: string;
    year: number;
    note?: string;
}

export type WrappedResult = 'saved' | 'cancelled' | 'copied' | 'refused' | 'ignored';

type Api = Pick<typeof vscodeTypes, 'window' | 'ViewColumn' | 'env'>;

/** Largest PNG accepted from the webview. */
export const MAX_PNG_BYTES = 8 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_PREFIX = 'data:image/png;base64,';

/** The PNG bytes of a data URL, or null when it is not a PNG data URL within the size cap. */
export function decodePngDataUrl(dataUrl: unknown): Buffer | null {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PNG_PREFIX)) { return null; }
    const b64 = dataUrl.slice(PNG_PREFIX.length);
    if (b64.length > Math.ceil(MAX_PNG_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) { return null; }
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) { return null; }
    return bytes;
}

export function renderWrappedPanelHtml(data: WrappedData, nonce: string): string {
    const csp = `default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';`;
    const script = pngScript(`
var vscode = acquireVsCodeApi();
function svgText() { return new XMLSerializer().serializeToString(document.querySelector('#card svg')); }
document.getElementById('png').addEventListener('click', function () {
  axyomeCardPng(svgText(), function (canvas) { vscode.postMessage({ type: 'savePng', dataUrl: canvas.toDataURL('image/png') }); });
});
document.getElementById('svg').addEventListener('click', function () { vscode.postMessage({ type: 'saveSvg' }); });
document.getElementById('copy').addEventListener('click', function () { vscode.postMessage({ type: 'copyText' }); });`);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`
        + `<title>My AI coding year ${data.year}</title>`
        + '<style>body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:12px 18px}'
        + '#card svg{max-width:100%;height:auto;border-radius:12px}'
        + 'button{font:inherit;margin:12px 8px 0 0;padding:6px 14px;border:0;border-radius:4px;cursor:pointer;'
        + 'background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.note{opacity:.75;font-size:.9em}</style></head><body>'
        + `<div id="card">${data.svg}</div>`
        + '<div><button id="png" type="button">Save PNG</button><button id="svg" type="button">Save SVG</button>'
        + '<button id="copy" type="button">Copy summary text</button></div>'
        + (data.note ? `<p class="note">${escapeXml(data.note)}</p>` : '')
        + '<p class="note">Made on your computer. Nothing is sent anywhere; share the picture only if you want to.</p>'
        + `<script nonce="${nonce}">${script}</script></body></html>`;
}

/** Handles one message from the webview. Anything but the three known messages is ignored. */
export async function handleWrappedMessage(api: Api, msg: unknown, data: WrappedData, stores: readonly string[] = []): Promise<WrappedResult> {
    const type = (msg as { type?: unknown } | null)?.type;
    if (type === 'copyText') {
        await api.env.clipboard.writeText(data.text);
        void api.window.showInformationMessage('Axyome Lite: summary copied.');
        return 'copied';
    }
    let bytes: Buffer | string;
    let ext: 'png' | 'svg';
    if (type === 'savePng') {
        const png = decodePngDataUrl((msg as { dataUrl?: unknown }).dataUrl);
        if (!png) { return 'ignored'; }
        bytes = png;
        ext = 'png';
    } else if (type === 'saveSvg') {
        bytes = data.svg;
        ext = 'svg';
    } else {
        return 'ignored';
    }
    const target = await api.window.showSaveDialog({
        filters: ext === 'png' ? { PNG: ['png'] } : { SVG: ['svg'] },
        saveLabel: 'Save card',
        title: `axyome-wrapped-${data.year}.${ext}`,
    });
    if (!target) { return 'cancelled'; }
    // The save dialog already confirmed any overwrite (force); the chat stores stay read-only.
    const problem = exportTargetProblem(target.fsPath, stores, true);
    if (problem) { void api.window.showErrorMessage(`Axyome Lite: ${problem}`); return 'refused'; }
    if (typeof bytes === 'string') { fs.writeFileSync(target.fsPath, bytes, 'utf8'); } else { fs.writeFileSync(target.fsPath, bytes); }
    void api.window.showInformationMessage(`Axyome Lite: card saved to ${target.fsPath}`);
    return 'saved';
}

export function showWrappedPanel(api: Api, data: WrappedData, stores: readonly string[] = []): vscodeTypes.WebviewPanel {
    const panel = api.window.createWebviewPanel('axyomeLite.wrapped', `My AI coding year ${data.year}`, api.ViewColumn.Active, {
        enableScripts: true,
        enableCommandUris: false,
        localResourceRoots: [],
    });
    panel.webview.html = renderWrappedPanelHtml(data, randomBytes(16).toString('base64'));
    panel.webview.onDidReceiveMessage((msg: unknown) => { void handleWrappedMessage(api, msg, data, stores); });
    return panel;
}
