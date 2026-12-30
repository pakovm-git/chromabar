import GLib from 'gi://GLib';
import {sampleScreenColor} from './pixels.js';

// Inspect real compositor frames, rather than forcing workspace progress values.
export async function run(Main, uuid) {
    const extension = Main.extensionManager.lookup(uuid).stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.title === 'Chromabar dark');
    const light = windows.find(window => window.title === 'Chromabar light');
    if (!dark || !light) throw new Error('Open tests/windows.js first');
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const frames = [];
    let stage = 'enter';
    let id = 0;
    let hiddenId = 0;
    const pixelChecks = [];
    const pixels = [];
    try {
        Main.overview.hide();
        light.minimize();
        dark.maximize();
        dark.activate(global.get_current_time());
        await delay(800);
        id = global.stage.connect('after-paint', () => {
            const workspace = Main.overview._overview.controls._workspacesDisplay._workspacesViews
                .flatMap(view => (view._workspacesView ?? view)._workspaces ?? [])
                .find(view => view.metaWorkspace === dark.get_workspace() &&
                    view.monitorIndex === Main.layoutManager.primaryIndex);
            const preview = workspace?._windows.find(window => window.metaWindow === dark)?.window_container;
            const top = preview?.get_transformed_position()[1];
            const bottom = Main.panel.get_transformed_position()[1] + Main.panel.height;
            const strip = workspace?._background._windowStrips.get(dark);
            const stripBottom = strip?.opacity > 0 ?
                strip.get_transformed_position()[1] + strip.get_transformed_size()[1] : null;
            frames.push({stage, overview: Main.overview.visible, opacity: extension._backgroundActor.opacity,
                windowTop: top ?? null, panelBottom: bottom, source: extension._sourceWindow?.title ?? null,
                background: extension._backgroundActor.get_style(), blur: extension._blurActor.visible,
                stripBottom, stripOpacity: strip?.opacity ?? 0});
        });
        hiddenId = Main.overview.connect('hidden', () => {
            if (Main.overview._shown) return;
            pixelChecks.push((async () => {
                const expected = extension._windowColors.get(dark);
                const monitor = Main.layoutManager.primaryMonitor;
                for (let i = 0; i < 6; i++) {
                    const actual = await sampleScreenColor(monitor.x + monitor.width / 4,
                        monitor.y + Main.panel.height / 2);
                    pixels.push({actual, expected});
                    await delay(35);
                }
            })());
        });
        Main.overview.show();
        await delay(800);
        stage = 'leave';
        Main.overview.hide();
        await delay(900);
        stage = 'reverse';
        Main.overview.show();
        await delay(70);
        Main.overview.hide();
        await delay(70);
        Main.overview.show();
        await delay(800);
        stage = 'leave';
        Main.overview.hide();
        await delay(900);
        await Promise.all(pixelChecks);
        Main.overview.disconnect(hiddenId);
        hiddenId = 0;
        global.stage.disconnect(id);
        id = 0;
        const duplicates = frames.filter(frame => frame.overview && frame.windowTop > frame.panelBottom + 2 && frame.opacity > 0);
        const holes = frames.filter(frame => frame.stage === 'leave' && !frame.overview && frame.opacity !== 255);
        const changes = frames.filter(frame => frame.source !== dark.title);
        const detached = frames.filter(frame => frame.stripBottom !== null && frame.windowTop !== null &&
            Math.abs(frame.stripBottom - frame.windowTop) > 1);
        const flashes = pixels.filter(pixel => !pixel.expected ||
            ['r', 'g', 'b'].some(key => Math.abs(pixel.actual[key] - pixel.expected[key]) > 2));
        print('FOLLOW_TRANSITION_FRAMES ' + JSON.stringify({frames: frames.length,
            duplicates: duplicates.slice(0, 5), holes: holes.slice(0, 5), changes: changes.slice(0, 5),
            detached: detached.slice(0, 5), pixelChecks: pixels.length, flashes: flashes.slice(0, 5)}));
        if (duplicates.length || holes.length || changes.length || detached.length || flashes.length)
            throw new Error(`Follow Window has ${duplicates.length} duplicate bars, ${holes.length} handoff gaps, ${changes.length} source changes, ${detached.length} detached-strip frames and ${flashes.length} pixel flashes`);
        if (!frames.some(frame => frame.overview) || !frames.some(frame => !frame.overview))
            throw new Error('Both sides of the actual Overview transition must be observed');
        return ['Only the window-attached strip is visible while the preview is away from the panel',
            'The opaque desktop panel is restored before the workspace card disappears',
            'Rendered panel color remains opaque after normal and reversed Overview exits'];
    } finally {
        if (id) global.stage.disconnect(id);
        if (hiddenId) Main.overview.disconnect(hiddenId);
        Main.overview.hide();
        dark.unmaximize();
        dark.minimize();
    }
}
