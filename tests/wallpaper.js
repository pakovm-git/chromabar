import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {panelStyle} from '../policy.js';

// Run in a disposable GNOME session; only its private wallpaper settings are changed.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const saved = ['picture-uri', 'picture-uri-dark', 'picture-options']
        .map(key => [key, settings.get_user_value(key)]);
    const windows = global.get_window_actors().map(actor => actor.meta_window).filter(window => !window.minimized);
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const files = [];
    const checks = [];
    const dark = {r: 20, g: 40, b: 60};
    const light = {r: 220, g: 230, b: 240};
    const busyDark = [{r: 180, g: 20, b: 20}, {r: 20, g: 20, b: 180}];
    const busyLight = [{r: 255, g: 255, b: 255}, {r: 0, g: 255, b: 255}, {r: 255, g: 255, b: 0}];
    const fixtures = [
        {name: 'Calm dark wallpaper', colors: [dark], start: '6, 12, 18'},
        {name: 'Calm light wallpaper', colors: [light], start: '210, 213, 216'},
        {name: 'Vivid single color uses the neutral mixture', colors: [{r: 255, g: 0, b: 0}], start: '77, 0, 0'},
        {name: 'Busy dark strip uses black plus 30% average tint', colors: busyDark, start: '30, 6, 30'},
        {name: 'Busy light strip uses light base plus 30% average tint', colors: busyLight, start: '195, 221, 195'},
        {name: 'Brightness variation uses the same neutral mixture',
            colors: [{r: 0, g: 0, b: 0}, {r: 240, g: 240, b: 240}], start: '36, 36, 36'},
        {name: 'Busy content below the top strip is ignored', colors: [dark], lower: busyLight, start: '6, 12, 18'},
    ];
    try {
        Main.overview.hide();
        for (const window of windows) window.minimize();
        await delay(700);
        const focus = global.display.focus_window;
        for (const fixture of fixtures) {
            const [file, stream] = Gio.File.new_tmp('chromabar-wallpaper-test-XXXXXX.png');
            stream.close(null);
            files.push(file);
            const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 192, 108);
            for (const [colors, y] of [[fixture.colors, 0], [fixture.lower ?? fixture.colors, 16]]) {
                colors.forEach((color, i) => pixbuf.new_subpixbuf(i * 192 / colors.length, y,
                    192 / colors.length, y ? 92 : 16).fill(
                    color.r * 0x1000000 + color.g * 0x10000 + color.b * 0x100 + 255));
            }
            pixbuf.savev(file.get_path(), 'png', [], []);
            settings.set_string('picture-options', 'stretched');
            settings.set_string('picture-uri', file.get_uri());
            settings.set_string('picture-uri-dark', file.get_uri());
            const expected = `background-gradient-start: rgba(${fixture.start}, 0.3)`;
            const start = GLib.get_monotonic_time();
            while (!extension._background?.includes(expected) && GLib.get_monotonic_time() - start < 3_000_000)
                await delay(50);
            if (!extension._background?.includes(expected))
                throw new Error(`${fixture.name}: expected ${expected}, got ${extension._background}`);
            await delay(300);
            const [, gradientStart, gradientEnd] = extension._backgroundActor.get_theme_node().get_background_gradient();
            if (Math.abs(gradientStart.alpha - 76.5) > 0.5 || gradientEnd.alpha !== 0 ||
                !extension._background.includes('background-gradient-direction: vertical'))
                throw new Error(`${fixture.name}: the fade to transparency must remain intact`);
            if (fixture.colors.length === 1 && extension._background !== panelStyle(fixture.colors[0]).background)
                throw new Error('Uniform wallpapers must use their average color');
            if (global.display.focus_window !== focus || Main.overview.visible || extension._hasMaximizedWindow())
                throw new Error('Wallpaper refresh must not need a focus, Overview or maximization change');
            checks.push(fixture.name);
        }
        const client = global.get_window_actors().map(actor => actor.meta_window)
            .find(window => window.title === 'Chromabar dark');
        if (!client) throw new Error('Open tests/windows.js before testing the wallpaper cache');
        for (const key of ['picture-uri', 'picture-uri-dark']) settings.set_string(key, files[3].get_uri());
        const ready = GLib.get_monotonic_time();
        while (!extension._background?.includes('background-gradient-start: rgba(30, 6, 30, 0.3)') &&
            GLib.get_monotonic_time() - ready < 3_000_000) await delay(50);
        if (!extension._background?.includes('background-gradient-start: rgba(30, 6, 30, 0.3)'))
            throw new Error('Busy wallpaper must finish loading before testing its cache');
        const background = extension._background;
        const foreground = extension._foreground;
        const samples = JSON.stringify(extension._backgroundColor);
        client.unminimize();
        client.maximize();
        client.activate(global.get_current_time());
        await delay(700);
        if (JSON.stringify(extension._backgroundColor) !== samples)
            throw new Error('Sampling a maximized window must retain the wallpaper analysis cache');
        Main.overview.show();
        await delay(800);
        if (extension._background !== background || extension._foreground !== null ||
            !extension._blurActor.visible || extension._backgroundActor.opacity !== 0)
            throw new Error('Overview over a maximized window must keep the blur and hide the tint');
        Main.overview.hide();
        await delay(800);
        if (!extension._background.includes('background-gradient-direction: none'))
            throw new Error('Leaving Overview must restore the maximized panel');
        checks.push('Overview over a maximized window shows blur without tint');
        client.unmaximize();
        await delay(30);
        if (extension._background !== background || extension._foreground !== foreground)
            throw new Error('Restore must reuse the tinted wallpaper immediately, before recapture');
        checks.push('Tint analysis survives maximized-window sampling', 'Restore reuses the tinted wallpaper without a full-color flash');
        await delay(700);
        client.minimize();
        return checks;
    } finally {
        for (const [key, value] of saved) {
            if (value === null) settings.reset(key);
            else settings.set_value(key, value);
        }
        await delay(700);
        for (const file of files) file.delete(null);
        for (const window of windows) window.unminimize();
    }
}
