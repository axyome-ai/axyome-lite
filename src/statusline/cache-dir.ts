/**
 * Where the status line keeps its cache of today's summaries: the operating system's own cache folder.
 * The cache is derived and rebuildable; deleting it costs one scan of today's files.
 */
import * as path from 'path';

export function statuslineCacheDir(env: Record<string, string | undefined>, platform: string, home: string): string {
    if (platform === 'win32') {
        return path.win32.join(env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local'), 'axyome-lite');
    }
    if (platform === 'darwin') { return path.posix.join(home, 'Library', 'Caches', 'axyome-lite'); }
    return path.posix.join(env.XDG_CACHE_HOME || path.posix.join(home, '.cache'), 'axyome-lite');
}
