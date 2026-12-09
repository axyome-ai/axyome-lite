/**
 * The hand-off to Axyome XM ("piggy back on Axyome XM").
 * XM installed → run its dashboard command; not installed → open XM's Marketplace page.
 * Only ever on a click: Lite shows no notification about XM (0.4.2 removed the one-time hint after the first export).
 */
import type * as vscodeTypes from 'vscode';
import { XM_DASHBOARD_COMMAND, XM_EXTENSION_ID, XM_LISTING_URL } from '../model';

type Api = Pick<typeof vscodeTypes, 'extensions' | 'commands' | 'env' | 'Uri' | 'window'>;

export function isXmInstalled(api: Pick<typeof vscodeTypes, 'extensions'>): boolean {
    return api.extensions.getExtension(XM_EXTENSION_ID) !== undefined;
}

export async function xmHandoff(api: Api): Promise<'xm' | 'listing'> {
    if (isXmInstalled(api)) {
        await api.commands.executeCommand(XM_DASHBOARD_COMMAND);
        return 'xm';
    }
    await api.env.openExternal(api.Uri.parse(XM_LISTING_URL));
    return 'listing';
}

