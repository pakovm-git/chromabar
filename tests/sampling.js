import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {panelStyle} from '../policy.js';

// Run with tests/windows.js in a disposable GNOME Wayland session.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.title === 'Chromabar dark');
    const light = windows.find(window => window.title === 'Chromabar light');
    if (!dark || !light) throw new Error('Open tests/windows.js first');
    const actions = Gio.DBusActionGroup.get(Gio.DBus.session, 'org.chromabar.RuntimeTest', '/org/chromabar/RuntimeTest');
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const recolor = color => actions.activate_action('dark', new GLib.Variant('s', color));
    const expect = (color, label, maximized = true) => {
        const expected = panelStyle(color, maximized);
        if (extension._background !== expected.background || extension._foreground !== expected.foreground)
            throw new Error(`${label}: got ${JSON.stringify(extension._color)}, expected ${JSON.stringify(color)}`);
        checks.push(label);
    };
    const checks = [];
    let timer = 0;
    const update = extension._update;
    try {
        Main.overview.hide();
        dark.change_workspace(global.workspace_manager.get_active_workspace());
        light.change_workspace(dark.get_workspace());
        dark.move_to_monitor(Main.layoutManager.primaryIndex);
        light.move_to_monitor(Main.layoutManager.primaryIndex);
        light.minimize();
        dark.unminimize();
        dark.maximize();
        dark.activate(global.get_current_time());
        await delay(800);
        recolor('rgb(20,40,60)');
        await delay(400);
        expect({r: 20, g: 40, b: 60}, 'Initial maximized window');
        light.unmaximize();
        light.unminimize();
        const monitor = Main.layoutManager.primaryMonitor;
        light.move_resize_frame(false, monitor.x, monitor.y + Main.panel.height, monitor.width, 200);
        light.activate(global.get_current_time());
        await delay(700);
        expect({r: 20, g: 40, b: 60}, 'Floating window covering both sample points is ignored');
        const focus = global.display.focus_window;
        recolor('rgb(90,30,120)');
        await delay(500);
        expect({r: 90, g: 30, b: 120}, 'Covered maximized content refreshes without a shell trigger');
        if (global.display.focus_window !== focus) throw new Error('Content refresh must not move focus');
        const actor = dark.get_compositor_private();
        const dimmer = new Clutter.BrightnessContrastEffect();
        dimmer.set_brightness(-0.5);
        actor.add_effect(dimmer);
        try {
            extension._queueUpdate();
            await delay(400);
            expect({r: 90, g: 30, b: 120}, 'Compositor dimming from modal dialogs cannot affect the source color');
        } finally {
            actor.remove_effect(dimmer);
        }
        let samples = 0;
        extension._update = function () {
            samples++;
            return update.call(this);
        };
        actions.activate_action('light', new GLib.Variant('s', 'rgb(200,30,10)'));
        await delay(350);
        if (samples) throw new Error('Floating-window redraws must not schedule color captures');
        checks.push('Floating-window redraws do not trigger sampling');
        let frames = 0;
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            recolor(++frames % 2 ? 'rgb(20,40,60)' : 'rgb(90,30,120)');
            return GLib.SOURCE_CONTINUE;
        });
        await delay(1100);
        GLib.source_remove(timer);
        timer = 0;
        if (samples < 3 || samples > 12)
            throw new Error(`Continuous damage must refresh without starvation at at most 10 Hz: ${samples} updates`);
        checks.push(`Continuous redraws keep updating: ${samples} updates in 1.1 seconds`);
        recolor('rgb(20,40,60)');
        await delay(500);
        expect({r: 20, g: 40, b: 60}, 'Final redraw is not lost');
        const idleSamples = samples;
        await delay(250);
        if (samples !== idleSamples) throw new Error('Sampling must stop when redraws stop');
        checks.push('No idle polling after redraws stop');
        dark.minimize();
        light.minimize();
        await delay(700);
        const wallpaper = await extension._sampleBackground();
        expect(wallpaper, 'Offscreen wallpaper matches the unobstructed desktop', false);
        const wallpaperAverage = JSON.stringify(extension._backgroundColor);
        light.unminimize();
        light.activate(global.get_current_time());
        await delay(700);
        expect(wallpaper, 'Floating window cannot contaminate wallpaper matching', false);
        if (JSON.stringify(extension._backgroundColor) !== wallpaperAverage)
            throw new Error('Floating windows must not contaminate the wallpaper analysis grid');
        checks.push('Floating window cannot contaminate top-strip analysis');
        return checks;
    } finally {
        if (timer) GLib.source_remove(timer);
        extension._update = update;
        recolor('rgb(20,40,60)');
        actions.activate_action('light', new GLib.Variant('s', 'rgb(220,230,240)'));
        light.minimize();
        dark.unminimize();
        dark.maximize();
        dark.activate(global.get_current_time());
    }
}
