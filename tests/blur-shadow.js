import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

// Move a real decorated window; compare cached blur before and after a clean redraw.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const blur = extension._blurActor;
    const effect = blur.get_effects()[0];
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const window = global.get_window_actors().map(actor => actor.meta_window)
        .find(window => window.title === 'Chromabar shadow');
    if (!window) throw new Error('Open tests/shadow-window.js first');
    const monitor = Main.layoutManager.primaryMonitor;
    const sample = async x => {
        const texture = effect._target.buffers[1].pipeline.get_layer_texture(0);
        const stream = Gio.MemoryOutputStream.new_resizable();
        try {
            const image = await Shell.Screenshot.composite_to_stream(texture, x, blur.height - 8, 1, 1, 1, null, 0, 0, 1, stream);
            return [...image.get_pixels()].slice(0, 3);
        } finally { stream.close(null); }
    };
    Main.overview.hide();
    await delay(800);
    const differences = [];
    for (const [from, to] of [[100, 700], [700, 100], [100, 600], [600, 100]]) {
        window.move_frame(true, monitor.x + from, monitor.y + Main.panel.height);
        await delay(150);
        window.move_frame(true, monitor.x + to, monitor.y + Main.panel.height);
        await delay(150);
        const before = await sample(from + 100);
        blur.queue_redraw();
        await delay(100);
        const clean = await sample(from + 100);
        const difference = Math.max(...before.map((value, i) => Math.abs(value - clean[i])));
        differences.push(difference);
    }
    if (differences.some(value => value > 3))
        throw new Error(`Window shadow left stale blur pixels: ${JSON.stringify(differences)}`);
    return {differences};
}
