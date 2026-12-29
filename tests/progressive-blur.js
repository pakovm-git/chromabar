// Run in a disposable GNOME session; pixel checks exercise the actual compositor.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {sampleScreenColor} from './pixels.js';

export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const blur = extension._blurActor;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const monitor = Main.layoutManager.primaryMonitor;
    const fixture = new Clutter.Actor({x: blur.x, y: blur.y,
        width: monitor.width, height: Main.panel.height, reactive: false});
    for (let x = 0; x < monitor.width; x += 4)
        fixture.add_child(new St.Widget({x, width: 4, height: Main.panel.height,
            style: `background-color: ${x % 8 ? 'white' : 'black'};`}));
    const boxes = [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox];
    const opacities = boxes.map(box => box.opacity);
    const tintVisible = extension._backgroundActor.visible;
    const panelHeight = Main.panel.height;
    const workArea = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(Main.layoutManager.primaryIndex);
    const sample = y => sampleScreenColor(monitor.x + 98, monitor.y + y);
    extension._backgroundGroup.insert_child_below(fixture, blur);
    try {
        boxes.forEach(box => box.opacity = 0);
        Main.overview.show();
        await delay(1000);
        extension._backgroundActor.hide();
        blur.hide();
        await delay(100);
        const sharpBlack = await sample(1);
        const sharpWhite = await sampleScreenColor(monitor.x + 102, monitor.y + 1);
        const contrast = sharpWhite.r - sharpBlack.r;
        if (contrast < 20) throw new Error('Test pattern has insufficient contrast');
        blur.show();
        await delay(100);
        const top = await sample(1);
        const middle = await sample(Math.floor(Main.panel.height / 2));
        const bottom = await sample(Main.panel.height - 2);
        print('PROGRESSIVE_PIXELS '+JSON.stringify({sharpBlack, sharpWhite, top, middle, bottom, height: Main.panel.height}));
        if (top.r - sharpBlack.r < contrast * 0.3 || Math.abs(bottom.r - sharpBlack.r) > contrast * 0.1 ||
            middle.r < bottom.r || middle.r > top.r + contrast * 0.1)
            throw new Error(`Expected strong top blur and clear bottom: ${JSON.stringify({top, middle, bottom})}`);
        if (Main.panel.height !== panelHeight)
            throw new Error('Blur changed the panel height');
        const area = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(Main.layoutManager.primaryIndex);
        if ([area.x, area.y, area.width, area.height].some((value, i) => value !==
            [workArea.x, workArea.y, workArea.width, workArea.height][i]))
            throw new Error('Blur changed the work area');
        return {sharpBlack, sharpWhite, top, middle, bottom, panelHeight, mapped: blur.mapped};
    } finally {
        extension._backgroundActor.visible = tintVisible;
        boxes.forEach((box, i) => box.opacity = opacities[i]);
        fixture.destroy();
        Main.overview.hide();
    }
}
