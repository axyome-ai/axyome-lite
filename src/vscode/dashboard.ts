/**
 * Formatting shared by the Chats panel's Stats tab and the extension. ("My chats" is now the Stats tab of the Chats
 * panel, src/vscode/chats-panel.ts; this file keeps only the formatters.)
 */

export function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function formatBytes(n: number): string {
    if (n >= 1024 ** 3) { return `${(n / 1024 ** 3).toFixed(1)} GB`; }
    if (n >= 1024 ** 2) { return `${(n / 1024 ** 2).toFixed(1)} MB`; }
    if (n >= 1024) { return `${(n / 1024).toFixed(0)} KB`; }
    return `${n} B`;
}

export function formatTokens(n: number): string {
    if (n >= 1e9) { return `${(n / 1e9).toFixed(1)} B`; }
    if (n >= 1e6) { return `${(n / 1e6).toFixed(1)} M`; }
    if (n >= 1e3) { return `${(n / 1e3).toFixed(1)} K`; }
    return String(n);
}
