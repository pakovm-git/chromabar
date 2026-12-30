import GLib from 'gi://GLib';
import {sampleScreenColor} from './pixels.js';

export async function run(Main, uuid) {
    const extension = Main.extensionManager.lookup(uuid).stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.title === 'Chromabar dark');
    const light = windows.find(window => window.title === 'Chromabar light');
    const home = global.workspace_manager.get_active_workspace();
    const away = global.workspace_manager.get_workspace_by_index(home.index() === 0 ? 1 : 0) ??
        global.workspace_manager.append_new_workspace(false, global.get_current_time());
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const background = () => Main.overview._overview.controls._workspacesDisplay._workspacesViews
        .flatMap(view => (view._workspacesView ?? view)._workspaces ?? [])
        .find(workspace => workspace.metaWorkspace === away && workspace.monitorIndex === Main.layoutManager.primaryIndex)?._background;
    const faults = [];
    try {
        Main.overview.hide();
        dark.unminimize();
        light.unminimize();
        dark.maximize();
        light.maximize();
        dark.change_workspace(away);
        light.activate(global.get_current_time());
        await delay(800);
        extension.disable();
        extension.enable();
        await delay(800);
        const prepared = extension._windowColors.has(dark);
        Main.overview.show();
        await delay(800);
        const before = background();
        before.get_parent()._container.layout_manager.stateAdjustment.value = 0.5;
        await delay(100);
        const initial = {prepared, selected: before?._windowStrips.has(dark) ? dark.title : null, visible: before?._windowStrips.get(dark)?.visible,
            opacity: before?._windowStrips.get(dark)?.opacity, color: before?._windowStrips.get(dark)?._color};
        if (!prepared) faults.push('The second workspace color was not prepared before Overview');
        if (!before?._windowStrips.get(dark)?.visible || before._windowStrips.get(dark).opacity !== 255)
            faults.push('The unvisited workspace has no opaque strip');
        away.activate(global.get_current_time());
        await delay(800);
        const bg = background();
        bg.get_parent()._container.layout_manager.stateAdjustment.value = 0.5;
        await delay(100);
        const strip = bg._windowStrips.get(dark);
        const radii = [0, 1, 2, 3].map(corner => strip.get_theme_node().get_border_radius(corner));
        if (radii.some(radius => radius !== 0)) faults.push('The maximized-window strip has rounded corners');
        if (!strip.visible || strip.opacity !== 255 || strip.get_paint_opacity() !== 255)
            faults.push('The second workspace still has no painted strip after activation');
        const [x, y] = strip.get_transformed_position();
        const [width, height] = strip.get_transformed_size();
        const expected = extension._windowColors.get(dark);
        const center = await sampleScreenColor(x + width / 2, y + height / 2);
        if (!expected || ['r', 'g', 'b'].some(key => Math.abs(center[key] - expected[key]) > 2))
            faults.push('The second-workspace strip does not render the window color');
        const style = strip.get_style();
        strip.set_style('background-color: rgb(255, 0, 255);');
        bg.queue_relayout();
        await delay(100);
        const probe = await sampleScreenColor(x + width / 2, y + height / 2);
        strip.set_style(style);
        bg.queue_relayout();
        if (probe.r !== 255 || probe.g !== 0 || probe.b !== 255)
            faults.push('The strip paint is clipped or obscured on the second workspace');
        print('OTHER_WORKSPACE_STRIP ' + JSON.stringify({initial, radii, expected, center, probe, faults}));
        if (faults.length) throw new Error(faults.join('; '));
        return ['Unvisited workspace color is prepared before Overview', 'Square strip corners',
            'Window color and independent strip paint verified on the second workspace'];
    } finally {
        Main.overview.hide();
        dark.change_workspace(home);
        home.activate(global.get_current_time());
        dark.unmaximize();
        light.unmaximize();
        dark.minimize();
        light.minimize();
    }
}
