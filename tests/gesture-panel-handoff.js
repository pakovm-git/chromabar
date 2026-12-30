import GLib from 'gi://GLib';
import {sampleScreenColor} from './pixels.js';
import {createPanelProbe, delayFirstStripPaint} from './panel-paint-probe.js';

// Replay recognized touchpad input through GNOME's real SwipeTracker handlers.
export async function run(Main, uuid) {
    const extension = Main.extensionManager.lookup(uuid).stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const light = windows.find(window => window.title === 'Chromabar light');
    const dark = windows.find(window => window.title === 'Chromabar dark');
    const tracker = Main.overview._swipeTracker;
    const gesture = tracker._touchpadGesture;
    const controls = Main.overview._overview.controls;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const stamp = () => Math.floor(GLib.get_monotonic_time() / 1000) % 0x100000000;
    const current = () => controls._workspacesDisplay._workspacesViews
        .flatMap(view => (view._workspacesView ?? view)._workspaces ?? [])
        .find(view => view.metaWorkspace === light.get_workspace() && view.monitorIndex === Main.layoutManager.primaryIndex);
    const frames = [];
    let phase = 'prepare';
    let paintId = 0;
    let probe = null;
    let showingId = 0;
    const paintSamples = [];
    const paintPromises = [];
    let lastPaint = 0;
    const swipe = async values => {
        gesture.emit('begin', stamp(), global.screen_width / 2, global.screen_height / 2);
        for (const value of values) {
            gesture.emit('update', stamp(), (value - tracker._progress) * tracker.distance, tracker.distance);
            await delay(45);
        }
        gesture.emit('end', stamp(), tracker.distance);
        await delay(650);
    };
    try {
        Main.overview.hide();
        for (const window of windows.filter(window => window !== light)) window.minimize();
        extension._windowColors.delete(dark);
        dark.unminimize();
        dark.maximize();
        light.unminimize();
        light.maximize();
        light.activate(global.get_current_time());
        await delay(800);
        probe = createPanelProbe(Main, extension);
        await delay(100);
        const baseline = await probe.sample();
        const baselineExpected = extension._windowColors.get(light);
        const baselineScreen = await sampleScreenColor(global.screen_width / 4, Main.panel.height * 0.75);
        if (['r', 'g', 'b'].some(key => Math.abs(baselineScreen[key] - baselineExpected[key]) > 2))
            throw new Error('The desktop baseline is not the window color');
        paintId = global.stage.connect('after-paint', () => {
            const workspace = current();
            const preview = workspace?._windows.find(actor => actor.metaWindow === light)?.window_container;
            const strip = workspace?._background._windowStrips.get(light);
            const progress = workspace?._container.layout_manager.stateAdjustment.value ?? 0;
            const [width, height] = strip?.get_transformed_size() ?? [0, 0];
            const bars = [...(workspace?._background._windowStrips ?? [])].map(([window, actor]) => ({
                title: window.title, color: Boolean(actor._color), opacity: actor.get_paint_opacity(),
                size: actor.get_transformed_size(),
            }));
            frames.push({phase, overview: Main.overview.visible, gesture: controls._stateAdjustment.gestureInProgress,
                progress, controlProgress: controls._stateAdjustment.value,
                fixed: extension._backgroundActor.get_paint_opacity(), handoff: Boolean(extension._panelHandoffId),
                strip: strip?.get_paint_opacity() ?? 0, width, height,
                previewTop: preview?.get_transformed_position()[1] ?? null,
                color: Boolean(strip?._color), bars,
                fixedRect: [...extension._backgroundActor.get_transformed_position(), ...extension._backgroundActor.get_transformed_size()],
                stripRect: strip ? [...strip.get_transformed_position(), ...strip.get_transformed_size()] : null});
            if (Main.overview.visible && progress < 0.03 && probe.effect.paints !== lastPaint) {
                lastPaint = probe.effect.paints;
                const captures = extension._blurActor.get_effects()[0]._captures;
                const frame = frames.length - 1;
                paintPromises.push(probe.sample().then(pixel => paintSamples.push({frame, phase, progress, captures, pixel})));
            }
        });
        showingId = Main.overview.connect('showing', () => {
            if (phase !== 'cancel') return;
            for (const strip of current()._background._windowStrips.values()) delayFirstStripPaint(strip);
        });
        phase = 'cancel';
        await swipe([0.02, 0.04, 0.06, 0.02, 0.001, 0]);
        if (Main.overview.visible || extension._backgroundActor.opacity !== 255)
            throw new Error('Canceling an opening gesture must restore the desktop panel');
        phase = 'enter';
        await swipe([0.02, 0.08, 0.3, 0.7, 1]);
        if (!Main.overview.visible) throw new Error('The input replay did not enter Overview');
        phase = 'leave';
        await swipe([1, 0.9, 0.4, 0.08, 0.006, 0.001, 0]);
        if (Main.overview.visible || extension._backgroundActor.opacity !== 255)
            throw new Error('The closing gesture must restore the desktop panel');
        global.stage.disconnect(paintId);
        paintId = 0;
        await Promise.all(paintPromises);
        const paintExpected = baseline;
        const paintFlashes = paintSamples.filter(sample => ['r', 'g', 'b'].some(key => Math.abs(sample.pixel[key] - paintExpected[key]) > 3));
        const holes = frames.filter(frame => frame.overview && frame.progress < 0.95 && frame.fixed === 0 &&
            (!frame.color || frame.strip === 0 || frame.width <= 0 || frame.height <= 0 ||
                frame.bars.some(bar => !bar.color || bar.opacity === 0 || bar.size[0] <= 0 || bar.size[1] <= 0)));
        const duplicates = frames.filter(frame => frame.overview && frame.progress > 0.001 && frame.fixed > 0 && !frame.handoff);
        const handoffFrames = frames.filter(frame => frame.handoff && frame.fixed > 0);
        const handoffMismatch = handoffFrames.filter(frame => frame.stripRect?.every(Number.isFinite) &&
            frame.fixedRect.some((value, index) => Math.abs(value - frame.stripRect[index]) > 1));
        if (handoffMismatch.length) throw new Error('The one-paint fallback must follow the window geometry: ' + JSON.stringify(handoffMismatch));
        if (handoffFrames.length > 2) throw new Error('The handoff must not keep the fixed panel beyond the first frame of either opening swipe');
        const expected = extension._windowColors.get(light);
        const pixel = await sampleScreenColor(global.screen_width / 4, Main.panel.height / 2);
        print('GESTURE_PANEL_HANDOFF ' + JSON.stringify({frames: frames.length, holes: holes.slice(0, 8),
            duplicates: duplicates.slice(0, 8), first: frames.filter(frame => frame.overview).slice(0, 5), baseline, handoffFrames, paintSamples, paintFlashes, pixel, expected}));
        if (!frames.some(frame => frame.gesture && frame.controlProgress > 0 && frame.controlProgress < 0.01))
            throw new Error('The replay must exercise the first fraction of touchpad progress');
        if (holes.length || duplicates.length || paintFlashes.length || !expected || ['r', 'g', 'b'].some(key => Math.abs(pixel[key] - expected[key]) > 2))
            throw new Error(`Touchpad handoff has ${holes.length} uncovered frames and ${duplicates.length} duplicate-panel frames and ${paintFlashes.length} painted flashes`);
        phase = 'disable';
        gesture.emit('begin', stamp(), global.screen_width / 2, global.screen_height / 2);
        gesture.emit('update', stamp(), 0.02 * tracker.distance, tracker.distance);
        extension.disable();
        if (extension._panelHandoffId || extension._panelHandoffPositionId)
            throw new Error('Disabling must cancel both pending paint callbacks');
        gesture.emit('update', stamp(), -tracker._progress * tracker.distance, tracker.distance);
        gesture.emit('end', stamp(), tracker.distance);
        await delay(650);
        extension.enable();
        await delay(800);
        return ['Touchpad start, pause, reversal and cancellation', 'Painted panel pixels stay continuous with a one-paint-late preview',
            'First-paint fallback follows the window and is released immediately afterward',
            'Window color restored after a closing swipe', 'Disable cancels pending paint callbacks'];
    } finally {
        if (paintId) global.stage.disconnect(paintId);
        probe?.actor.destroy();
        if (showingId) Main.overview.disconnect(showingId);
        if (controls._stateAdjustment.gestureInProgress) tracker._interrupt();
        Main.overview.hide();
        await delay(650);
        for (const window of [dark, light]) {
            window.unmaximize();
            window.minimize();
        }
    }
}
