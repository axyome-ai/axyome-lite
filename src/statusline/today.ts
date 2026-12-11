/**
 * The chat files that can hold today's activity: those modified since local midnight. A file last written before
 * midnight cannot contain a message of today, so the status line never opens it.
 */
import { periodRange } from '../usage/aggregate';
import type { UsageRef } from '../usage/summary';

/** `offsetMin` is the zone offset east of UTC; without it, this machine's zone. */
export function todayRefs(refs: readonly UsageRef[], now: number, offsetMin?: number): UsageRef[] {
    const from = periodRange('today', now, offsetMin).from ?? 0;
    return refs.filter((r) => r.mtimeMs >= from);
}
