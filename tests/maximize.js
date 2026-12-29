import GLib from 'gi://GLib';

// Run with tests/windows.js in a disposable GNOME Shell 51 session with
// animations enabled. This counts work, not frame times. Use the same module
// with the unmodified extension to obtain a baseline.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const actor = global.get_window_actors().find(a => a.meta_window.title === 'Chromabar dark');
    if (!actor) throw new Error('Open tests/windows.js first');
    if (!Main.wm._resizing?.has) throw new Error('Cannot observe resize effects on this Shell');
    const window = actor.meta_window;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    Main.overview.hide();
    await delay(700);
    window.unmaximize();
    window.activate(global.get_current_time());
    await delay(500);

    const counts = {captures: 0, duringResize: 0, labelWalks: 0, animatedMaximizes: 0};
    const sample = extension._sampleActor;
    const labels = extension._panelLabels;
    extension._sampleActor = function (...args) {
        counts.captures++;
        if (Main.wm._resizing.has(actor)) counts.duringResize++;
        return sample.apply(this, args);
    };
    extension._panelLabels = function (...args) {
        if (!args.length) counts.labelWalks++;
        return labels.apply(this, args);
    };
    try {
        for (let i = 0; i < 5; i++) {
            window.maximize();
            await delay(75);
            if (Main.wm._resizing.has(actor)) counts.animatedMaximizes++;
            await delay(625);
            if (extension._color?.r !== 20) throw new Error('Unexpected maximized color');
            window.unmaximize();
            await delay(700);
        }
        return counts;
    } finally {
        extension._sampleActor = sample;
        extension._panelLabels = labels;
    }
}
