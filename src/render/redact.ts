/**
 * Secret redaction for exports and titles, with Axyome XM's own rules (vendored scrubSecrets,
 * claude-code-parser.ts, and secret-rules.ts): keys and tokens of the common services, private keys, bearer and basic
 * authorization, passwords in URLs, command options and `password=`-style assignments, JWTs and UUIDs are replaced by
 * [REDACTED].
 */
import { scrubSecrets } from '../xm-core/capture/claude-code-parser';

export function redactForExport(text: string): string {
    return scrubSecrets(text);
}
