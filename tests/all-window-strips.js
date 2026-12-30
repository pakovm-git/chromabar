import GLib from 'gi://GLib';
import St from 'gi://St';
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
    const view = workspace => Main.overview._overview.controls._workspacesDisplay._workspacesViews
        .flatMap(item => (item._workspacesView ?? item)._workspaces ?? [])
        .find(item => item.metaWorkspace === workspace && item.monitorIndex === Main.layoutManager.primaryIndex);
    const check = async window => {
        view(window.get_workspace())._container.layout_manager.stateAdjustment.value = 0.5;
        await delay(100);
        const workspace = view(window.get_workspace());
        const strip = workspace._background._windowStrips.get(window);
        if (!strip?.visible || strip.opacity !== 255 || strip.reactive)
            throw new Error('Each maximized preview needs its own opaque, non-interactive strip during the transition');
        const preview = workspace._windows.find(actor => actor.metaWindow === window).window_container;
        const [px, py] = preview.get_transformed_position();
        const [pw] = preview.get_transformed_size();
        const [x, y] = strip.get_transformed_position();
        const [width, height] = strip.get_transformed_size();
        const expectedHeight = Main.panel.height * pw / window.get_frame_rect().width * 0.5;
        if ([x - px, width - pw, y + height - py, height - expectedHeight].some(value => Math.abs(value) > 0.1))
            throw new Error('Incorrect window-strip geometry: ' + JSON.stringify({x,y,width,height,px,py,pw,expectedHeight}));
        const node = strip.get_theme_node();
        if ([0, 1, 2, 3].some(corner => node.get_border_radius(corner) !== 0) ||
            node.get_border_width(St.Side.BOTTOM) !== 0 || !node.get_box_shadow()?.inset)
            throw new Error('Each square strip must retain its inset separator without adding layout space');
        const pixel = await sampleScreenColor(x + width / 2, y + height / 2);
        const expected = extension._windowColors.get(window);
        if (!expected || ['r', 'g', 'b'].some(key => Math.abs(pixel[key] - expected[key]) > 2))
            throw new Error('Window-strip color differs: ' + JSON.stringify({pixel, expected}));
        return {window: window.title, height, expectedHeight, pixel};
    };
    try {
        Main.overview.hide();
        for (const window of [dark, light]) {
            window.change_workspace(home);
            window.unminimize();
            window.maximize();
        }
        light.activate(global.get_current_time());
        await delay(800);
        Main.overview.show();
        await delay(800);
        const strips = view(home)._background._windowStrips;
        if (strips.size !== 2 || !strips.has(light) || !strips.has(dark)) throw new Error('Both maximized windows must carry strips');
        const originals = new Map(strips);
        const pixels = [await check(light)];
        dark.raise();
        await delay(200);
        if (strips.size !== 2 || [...originals].some(([window, strip]) => strips.get(window) !== strip))
            throw new Error('Restacking must retain each window strip');
        pixels.push(await check(dark));
        light.raise();
        await delay(200);
        if (strips.size !== 2 || [...originals].some(([window, strip]) => strips.get(window) !== strip))
            throw new Error('Changing the active window must retain both strips');
        light.change_workspace(away);
        away.activate(global.get_current_time());
        await delay(800);
        if (view(home)._background._windowStrips.size !== 1 || view(away)._background._windowStrips.size !== 1)
            throw new Error('Moving one window must leave the other window strip on its original workspace');
        pixels.push(await check(light));
        light.change_workspace(home);
        home.activate(global.get_current_time());
        await delay(800);
        for (const action of ['unmaximize', 'maximize', 'minimize', 'unminimize', 'make_fullscreen', 'unmake_fullscreen']) {
            light[action]();
            await delay(600);
            const excluded = ['unmaximize', 'minimize', 'make_fullscreen'].includes(action);
            if (view(home)._background._windowStrips.size !== (excluded ? 1 : 2) ||
                view(home)._background._windowStrips.has(light) === excluded ||
                !view(home)._background._windowStrips.has(dark))
                throw new Error('Strip eligibility failed after ' + action);
        }
        await check(light);
        view(home)._container.layout_manager.stateAdjustment.value = 1;
        await delay(100);
        for (const finished of view(home)._background._windowStrips.values())
            if (finished.get_transformed_size()[1] > 0.01 || finished.opacity !== 0)
                throw new Error('No strip or separator may remain in completed Overview');
        let destroyed = 0;
        for (const strip of view(home)._background._windowStrips.values())
            strip.connect('destroy', () => destroyed++);
        extension._seamlessOverview.disable();
        if (destroyed !== 2) throw new Error('Disabling must destroy every traveling strip');
        extension._seamlessOverview.enable();
        print('ALL_WINDOW_STRIPS ' + JSON.stringify(pixels));
        return ['Every maximized window retains its own strip and color regardless of focus',
            'Strip shrinks to zero, with no separator left in completed Overview', 'Cross-workspace moves',
            'Maximize, minimize and fullscreen eligibility', 'All strips removed on disable'];
    } finally {
        Main.overview.hide();
        await delay(800);
        light.change_workspace(home);
        home.activate(global.get_current_time());
        for (const window of [dark, light]) {
            window.unmake_fullscreen();
            window.unmaximize();
            window.minimize();
        }
    }
}
