/** Pages of turns for the Chats panel: a long chat never travels to the webview in one message. */

export const PAGE_TURNS = 50;
/** Characters of turn text per page; a single larger turn travels alone. */
export const PAGE_CHARS = 512 * 1024;

export function pageTurns<T extends { text: string }>(turns: readonly T[], from: number): { turns: T[]; from: number; more: boolean } {
    const start = Math.max(0, Math.min(Math.floor(from), turns.length));
    const page: T[] = [];
    let chars = 0;
    for (let i = start; i < turns.length && page.length < PAGE_TURNS; i++) {
        const len = turns[i].text.length;
        if (page.length > 0 && chars + len > PAGE_CHARS) { break; }
        page.push(turns[i]);
        chars += len;
    }
    return { turns: page, from: start, more: start + page.length < turns.length };
}
