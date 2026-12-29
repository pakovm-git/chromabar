import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';

// Read the effect's texture directly; stage screenshots would force a clean redraw.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const blur = extension._blurActor;
    const effect = blur.get_effects()[0];
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const fixture = new St.Widget({x: blur.x, y: blur.y, width: blur.width, height: blur.height,
        style: 'background-color: black;'});
    const block = new St.Widget({width: 80, height: blur.height, style: 'background-color: white;'});
    fixture.add_child(block);
    extension._backgroundGroup.insert_child_below(fixture, blur);
    const sample = async x => {
        const texture = effect._target.buffers[1].pipeline.get_layer_texture(0);
        const stream = Gio.MemoryOutputStream.new_resizable();
        try {
            const image = await Shell.Screenshot.composite_to_stream(texture, x, 4, 1, 1, 1, null, 0, 0, 1, stream);
            return image.get_pixels()[0];
        } finally { stream.close(null); }
    };
    try {
        Main.overview.show();
        await delay(800);
        block.x = 80;
        await delay(150);
        const lit = await sample(100);
        if (lit < 20) throw new Error(`Moving fixture was not captured: ${lit}`);
        const trails = [];
        for (const x of [180, 280, 380, 480, 580]) {
            block.x = x;
            await delay(100);
            const old = await sample(x - 80);
            trails.push(old);
            if (old > 5) throw new Error(`Stale blur pixels after motion: ${JSON.stringify(trails)}`);
        }
        await delay(200);
        const draws = effect._captures;
        await delay(300);
        if (draws !== undefined && effect._captures !== draws)
            throw new Error('Blur kept capturing after movement stopped');
        return {lit, trails, idleCaptures: draws === undefined ? null : effect._captures - draws};
    } finally {
        fixture.destroy();
        Main.overview.hide();
    }
}
