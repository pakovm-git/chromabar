import GLib from 'gi://GLib';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';
import {Workspace, WorkspaceBackground} from 'resource:///org/gnome/shell/ui/workspace.js';

// Run in a disposable session without the standalone Overview Seamless Zoom extension.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar@pakovm-git').stateObj;
    const helper = extension._seamlessOverview;
    const controls = Main.overview._overview.controls;
    const layout = controls.layout_manager;
    const monitor = Main.layoutManager.primaryMonitor;
    const area = () => Main.layoutManager.getWorkAreaForMonitor(monitor.index);
    const originalArea = area();
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    Main.overview.hide();
    await delay(800);
    const baseline = helper._computeBaseline;
    const init = helper._origInit;
    const workspaces = () => controls._workspacesDisplay._workspacesViews.flatMap(view => {
        const inner = view._workspacesView ?? view;
        return inner._workspaces ?? (inner._workspace ? [inner._workspace] : []);
    }).filter(workspace => workspace.monitorIndex === monitor.index);
    const check = () => {
        const box = layout._cachedWorkspaceBoxes.get(ControlsState.HIDDEN);
        if (box.x1 !== 0 || box.y1 !== 0 || box.get_width() !== monitor.width || box.get_height() !== monitor.height)
            throw new Error('Hidden workspace card must cover the full monitor');
        const live = workspaces();
        if (!live.length) throw new Error('Expected live primary-monitor workspaces');
        for (const workspace of live) {
            const rect = workspace._container.layout_manager._workarea;
            if (rect.y !== monitor.y || rect.height !== monitor.height || rect.width !== monitor.width)
                throw new Error('Window previews must use full monitor geometry');
            if (workspace._background.constructor.name !== 'ChromabarSeamlessWorkspaceBackground')
                throw new Error('Wallpaper must use the seamless allocation');
            const background = workspace._background;
            const content = background.get_theme_node().get_content_box(background.get_allocation_box());
            const bin = background._bin.get_allocation_box();
            if ([content.x1-bin.x1, content.y1-bin.y1, content.x2-bin.x2, content.y2-bin.y2].some(v => Math.abs(v)>0.1))
                throw new Error('Wallpaper bin must fill the card without a work-area offset');
        }
        if (area().y !== originalArea.y || area().height !== originalArea.height)
            throw new Error('Integration changed the real desktop work area');
    };
    try {
        Main.overview.show();
        await delay(800);
        check();
        helper.disable();
        if (layout._computeWorkspacesBoxForState !== baseline || Workspace.prototype._init !== init)
            throw new Error('Disable did not restore patched methods');
        for (const workspace of workspaces()) {
            if (!(workspace._background instanceof WorkspaceBackground) ||
                workspace._background.constructor.name !== 'WorkspaceBackground' ||
                workspace._container.layout_manager._workarea.height !== originalArea.height)
                throw new Error('Disable did not restore live workspaces');
        }
        helper.enable();
        if (helper._gate) throw new Error('Enabling in Overview must defer geometry changes');
        Main.overview.hide();
        await delay(70);
        Main.overview.show();
        await delay(800);
        if (helper._gate) throw new Error('Interrupted hide must not install patches');
        Main.overview.hide();
        await delay(800);
        if (!helper._gate?.active) throw new Error('Patches were not installed after Overview closed');
        Main.overview.show();
        await delay(800);
        check();
        return ['Full-monitor workspace card, previews and wallpaper', 'Desktop work area unchanged',
            'Live disable restores stock geometry', 'Enable defers through interrupted Overview hides'];
    } finally {
        Main.overview.hide();
    }
}
