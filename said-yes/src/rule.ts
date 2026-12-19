/**
 * The rule: a reply counts when it does nothing but tell the AI to go ahead.
 *
 * References to the AI's plan (1,2 · #419 · 1.2.20 · option A) are taken out first. Every word that is left must be on
 * the lists below, and one of them must be a go-ahead word, or a plain "do the step you proposed" verb such as push.
 * A refusal ("don't push", "stop the build") never counts; "don't stop" and "don't wait" are no refusals.
 * English only. The word lists are frozen: they were tested on replies the rule had never seen, so a change here needs
 * a new test.
 */
const words = (s: string): ReadonlySet<string> => new Set(s.split(/\s+/).filter(Boolean));

const GO = words('go yes yep yeah y ok okay sure approve approved agreed proceed continue goahead accepted confirm confirmed');
const DO = words('commit push merge implement build rebuild deploy ship publish apply execute');
const FILLER = words(`all as recommended recommendation recommendations it them this that do ahead on and then now please with both everything sync
    again keep going first to main the a i we you your my plan stop dont don't wait non until done finished everything's
    option options decision decisions fixes fix step steps phase phases section sections item items pr prs issue issues id od ids
    proposed export too for me of run start finish write`);

/** The lists as tested; a test pins them, so a word cannot be added or removed by accident. */
export const RULE_WORDS = { go: [...GO], do: [...DO], filler: [...FILLER] };

const MAX_TOKENS = 16;
const MAX_WORDS = 12;

const REFERENCE = new RegExp(
    '(?<![\\p{L}\\p{N}_])(?:'
    + [
        '#\\p{Nd}+',
        '§\\s*\\p{Nd}+(?:\\.\\p{Nd}+)*',
        '[a-z]+(?:-[a-z0-9]+)*-\\p{Nd}+[a-z]?',
        '[a-z]{1,3}\\p{Nd}+(?:\\.\\p{Nd}+)?',
        '\\p{Nd}+(?:\\.\\p{Nd}+)*',
        '(?:option|options|with)\\s+[a-d](?:\\s*(?:,|\\+|and)\\s*[a-d])*',
    ].join('|')
    + ')(?![\\p{L}\\p{N}_])', 'gu');
const SYNC_WITH = /(?<![\p{L}\p{N}_])sync with (?:the |all )*(?:other|others|master)(?: sessions?)?(?![\p{L}\p{N}_])/gu;

/** The reply as the person typed it: without pasted blocks (each becomes a marker) and added instructions. */
export function ownText(reply: string): string {
    return reply
        .replace(/<browser_instruction>[\s\S]*?<\/browser_instruction>/g, '')
        .trim()
        .replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, ' ⟦paste⟧ ')
        .trim();
}

const isDont = (x: string | undefined): boolean => x === "don't" || x === 'dont';

function isRefusal(w: string[]): boolean {
    return w.some((x, i) => isDont(x) ? w[i + 1] !== 'stop' && w[i + 1] !== 'wait'
        : x === 'stop' && !isDont(w[i - 1]) && w[i - 1] !== 'non' && DO.has(w[i + 1] === 'the' ? w[i + 2] : w[i + 1]));
}

export function isGoAhead(reply: string): boolean {
    const own = ownText(reply).replace(/’/g, "'").toLowerCase();
    if ((own.match(/[a-z0-9'#-]+/g) ?? []).length > MAX_TOKENS) { return false; }
    const rest = own.replace(REFERENCE, ' ').replace(SYNC_WITH, ' sync ');
    // Words, and every sign that is not plain punctuation: "?", "/" or an accented letter rules the reply out.
    const w: string[] = rest.match(/[a-z0-9']+|[^\sa-z0-9',.;!()+&-]/gu) ?? [];
    if (w.length === 0 || w.length > MAX_WORDS) { return false; }
    if (!w.every((x) => GO.has(x) || DO.has(x) || FILLER.has(x))) { return false; }
    if (isRefusal(w)) { return false; }
    if (w.some((x) => GO.has(x))) { return true; }
    if (w.includes('done') || w.includes('finished')) { return false; } // a report, not a go-ahead
    if (w.includes('do') && w.includes('it')) { return true; }
    return w.some((x) => DO.has(x));
}
