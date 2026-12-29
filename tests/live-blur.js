// Run in a disposable GNOME session with animations enabled.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {sampleScreenColor} from './pixels.js';

export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    if (extension._hasMaximizedWindow())
        throw new Error('Run live-blur.js without a maximized window on the panel monitor');
    const blur = extension._blurActor;
    const tintVisible = extension._backgroundActor.visible;
    const effects = [...blur.get_effects(), ...blur.get_children().flatMap(child => child.get_effects())];
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const checks = [];
    const monitor = Main.layoutManager.primaryMonitor;
    const stripes = new Clutter.Actor({x: blur.x, y: blur.y,
        width: monitor.width, height: Main.panel.height, reactive: false});
    const bands = [];
    for (let x = 0; x < monitor.width; x += 4) {
        const band = new St.Widget({x, width: 4, height: Main.panel.height,
            style: `background-color: ${x % 8 ? 'white' : 'black'};`});
        stripes.add_child(band);
        if (!(x % 8)) bands.push(band);
    }
    extension._backgroundGroup.insert_child_below(stripes, blur);
    const sample = () => sampleScreenColor(monitor.x + 98, monitor.y + Main.panel.height / 4);
    const assertVisible = () => {
        if (!blur.mapped || blur.get_paint_opacity() !== 255 || effects.some(effect => !effect.enabled))
            throw new Error('Live blur disappeared or faded with the Overview tint');
    };
    try {
        Main.overview.hide();
        await delay(800);
        assertVisible();
        Main.overview.show();
        await delay(100);
        assertVisible();
        checks.push('Blur stays visible while entering Overview');
        await delay(800);
        assertVisible();
        if (extension._backgroundActor.opacity !== 0)
            throw new Error('Overview must hide the color tint');
        checks.push('Overview retains blur with no color tint');

        extension._backgroundActor.hide();
        for (const effect of effects) effect.enabled = false;
        await delay(150);
        const sharp = await sample();
        const white = await sampleScreenColor(monitor.x + 102, monitor.y + Main.panel.height / 4);
        const contrast = white.r - sharp.r;
        if (contrast < 20) throw new Error('Test pattern has insufficient contrast');
        for (const effect of effects) effect.enabled = true;
        await delay(150);
        const blurred = await sample();
        if (blurred.r - sharp.r < contrast * 0.15)
            throw new Error(`Backdrop was not blurred: ${JSON.stringify({sharp, blurred})}`);
        checks.push({check: 'Native backdrop blur changes rendered pixels', sharp, blurred});
        for (const band of bands) band.set_style('background-color: red;');
        await delay(200);
        const changed = await sample();
        if (changed.r - blurred.r < contrast * 0.15 || Math.abs(changed.g - blurred.g) > contrast * 0.1)
            throw new Error(`Backdrop redraw did not refresh live blur: ${JSON.stringify({blurred, changed})}`);
        checks.push({check: 'Underlying damage refreshes blur without polling', changed});

        Main.overview.hide();
        await delay(100);
        assertVisible();
        Main.overview.show();
        await delay(100);
        assertVisible();
        Main.overview.hide();
        await delay(800);
        assertVisible();
        checks.push('Blur survives exit and rapid Overview reversals');
        return checks;
    } finally {
        extension._backgroundActor.visible = tintVisible;
        for (const effect of effects) effect.enabled = true;
        stripes.destroy();
        Main.overview.hide();
    }
}
