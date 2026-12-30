import GLib from 'gi://GLib';
import {sampleScreenColor} from './pixels.js';

export async function run(Main, uuid) {
    const window = global.get_window_actors().map(actor => actor.meta_window)
        .find(item => item.title === 'Chromabar shadow');
    if (!window) throw new Error('Open tests/shadow-window.js first');
    const extension = Main.extensionManager.lookup(uuid).stateObj;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const view = () => Main.overview._overview.controls._workspacesDisplay._workspacesViews
        .flatMap(item => (item._workspacesView ?? item)._workspaces ?? [])
        .find(item => item.metaWorkspace === window.get_workspace() && item.monitorIndex === Main.layoutManager.primaryIndex);
    const rows = [];
    try {
        Main.overview.hide();
        window.unminimize();
        window.maximize();
        window.activate(global.get_current_time());
        await delay(800);
        Main.overview.show();
        await delay(800);
        for (const progress of [0.25, 0.5, 0.75]) {
            view()._container.layout_manager.stateAdjustment.value = progress;
            await delay(100);
            const strip = view()._background._windowStrips.get(window);
            const [x, y] = strip.get_transformed_position();
            const [width, height] = strip.get_transformed_size();
            const preview = view()._windows.find(actor => actor.metaWindow === window);
            const [px, py] = preview.window_container.get_transformed_position();
            const [pw] = preview.window_container.get_transformed_size();
            const bounds = preview.boundingBox;
            const frame = window.get_frame_rect();
            const frameTop = py + (frame.y - bounds.y) * pw / bounds.width;
            if (Math.abs(y + height - frameTop) > 0.1 || Math.abs(x - px) > 0.1)
                throw new Error('The traveling strip must meet the decorated window frame without a gap');
            const pixels = [];
            for (const offset of [-2, -1, 0, 1, 2])
                pixels.push(await sampleScreenColor(x + width / 4, frameTop + offset));
            const expected = extension._windowColors.get(window);
            if (!expected || expected.r < 180 || pixels.some(pixel => Math.min(pixel.r, pixel.g, pixel.b) < 128))
                throw new Error('Overview background or a dark shadow separates the light strip and window: ' + JSON.stringify(pixels));
            rows.push({progress, frameTop, stripBottom: y + height, pixels});
        }
        view()._container.layout_manager.stateAdjustment.value = 1;
        await delay(100);
        const strip = view()._background._windowStrips.get(window);
        if (strip.opacity !== 0 || strip.get_transformed_size()[1] > 0.01)
            throw new Error('The decorated window must have no residual bar or separator in completed Overview');
        print('WINDOW_STRIP_JOIN ' + JSON.stringify(rows));
        return ['Decorated light window has no rendered gap at three transition phases',
            'No strip or separator remains at full Overview'];
    } finally {
        Main.overview.hide();
        await delay(800);
        window.unmaximize();
        window.minimize();
    }
}
