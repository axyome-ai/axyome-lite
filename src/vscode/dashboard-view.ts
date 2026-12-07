/**
 * The dashboard's view in Lite's own activity-bar container (SV-1…SV-3), as Axyome XM does it: the same page as before
 * (renderChatsShell: one script with a nonce, no network, no local resource) and the same message handler (ChatsPanel),
 * docked in the sidebar instead of an editor tab.
 *
 * A hidden view is not kept alive (no retainContextWhenHidden): VS Code reloads the page when it is shown again, the
 * page restores its tab and filters from its saved state and posts `ready`, and ChatsPanel answers from what it holds.
 */
import type * as vscodeTypes from 'vscode';
import { ChatsPanel, DASHBOARD_VIEW, type ChatsHost, type PanelDeps } from './chats-panel';

export { DASHBOARD_VIEW };

/** The page's options: scripts on, command links off, no local file reachable. */
export const DASHBOARD_WEBVIEW_OPTIONS = { enableScripts: true, enableCommandUris: false, localResourceRoots: [] as vscodeTypes.Uri[] };

export class DashboardViewProvider {
    constructor(private readonly deps: PanelDeps) {}

    async resolveWebviewView(view: vscodeTypes.WebviewView): Promise<void> {
        view.webview.options = DASHBOARD_WEBVIEW_OPTIONS;
        const d = await this.deps.actions.current();
        ChatsPanel.attach(view as ChatsHost, this.deps, d);
    }
}
