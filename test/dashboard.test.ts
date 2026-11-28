/**
 * DB-F1…DB-F3: the formatters kept from the "My chats" page. The page itself is now the Stats tab of the Chats panel:
 * its escape, CSP, no-network and empty-state assertions moved to chats-panel.test.ts (PN-S1, PN-B*) and
 * webview/chats-webview.test.ts (ST-1…ST-5).
 */
import { describe, expect, it } from 'vitest';
import { escapeHtml, formatBytes, formatTokens } from '../src/vscode/dashboard';

describe('dashboard formatters', () => {
    it('DB-F1 tokens: the page figures (4.2 M · 300.0 K) and the unit steps', () => {
        expect(formatTokens(4_200_000)).toBe('4.2 M');
        expect(formatTokens(300_000)).toBe('300.0 K');
        expect(formatTokens(999)).toBe('999');
        expect(formatTokens(2_500_000_000)).toBe('2.5 B');
    });

    it('DB-F2 bytes: B, KB, MB, GB', () => {
        expect(formatBytes(512)).toBe('512 B');
        expect(formatBytes(2048)).toBe('2 KB');
        expect(formatBytes(48 * 1048576)).toBe('48.0 MB');
        expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
    });

    it('DB-F3 escapeHtml escapes all five characters', () => {
        expect(escapeHtml(`<img src=x onerror="1"> & 'q'`)).toBe('&lt;img src=x onerror=&quot;1&quot;&gt; &amp; &#39;q&#39;');
    });
});
