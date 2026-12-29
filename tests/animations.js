import GLib from 'gi://GLib';
import {panelStyle} from '../policy.js';

// Run in a disposable two-monitor GNOME session with animations enabled.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.get_title() === 'Chromabar dark');
    const light = windows.find(window => window.get_title() === 'Chromabar light');
    if (!dark || !light) throw new Error('Open tests/windows.js first');
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const screenColor = () => extension._sampleBackground();
    let wallpaper;
    const checkColor = async (label, maximized) => {
        const expected = panelStyle(maximized ? {r: 20, g: 40, b: 60} : wallpaper,
            maximized);
        if (extension._background !== expected.background || extension._foreground !== expected.foreground)
            throw new Error(`${label}: got ${JSON.stringify(extension._color)}, expected ${JSON.stringify(maximized ? {r: 20, g: 40, b: 60} : wallpaper)}`);
        const node = extension._backgroundActor.get_theme_node();
        if (maximized && node.get_background_color().alpha !== 255)
            throw new Error(`${label}: GNOME renders the solid panel transparent`);
        const [, start, end] = node.get_background_gradient();
        if (!maximized && (Math.abs(start.alpha - 76.5) > 0.5 || end.alpha !== 0))
            throw new Error(`${label}: GNOME must render an 30%-to-transparent gradient`);
        return label;
    };
    const workspace = dark.get_workspace();
    const wasMaximized = light.maximized_horizontally && light.maximized_vertically;
    const wasMinimized = light.minimized;
    const checks = [];
    const sampleWindow = extension._sampleWindow;
    let duringResize = 0;
    extension._sampleWindow = function (window) {
        if ([dark, light].some(client => Main.wm._resizing?.has(client.get_compositor_private())))
            duringResize++;
        return sampleWindow.call(this, window);
    };
    try {
        Main.overview.hide();
        light.minimize();
        dark.minimize();
        await delay(700);
        wallpaper = await screenColor();
        dark.unminimize();
        dark.unmaximize();
        dark.activate(global.get_current_time());
        await delay(700);
        extension._queueUpdate();
        await delay(150);
        dark.maximize();
        await delay(30);
        if (!extension._background?.includes('background-gradient-direction: none'))
            throw new Error('Maximize must make the panel solid immediately');
        await delay(120);
        const color = JSON.stringify(extension._color);
        if (![JSON.stringify(wallpaper), JSON.stringify({r: 20, g: 40, b: 60})].includes(color))
            throw new Error(`Maximize must not sample transparent animation pixels: ${color}`);
        await delay(550);
        checks.push(await checkColor('Maximize with animations', true));
        dark.unmaximize();
        await delay(30);
        if (!extension._background?.includes('background-gradient-direction: vertical'))
            throw new Error('Unmaximize must restore the gradient immediately');
        await delay(670);
        checks.push(await checkColor('Unmaximize with animations', false));
        dark.maximize();
        await delay(700);
        checks.push(await checkColor('Repeat maximize', true));
        if (duringResize) throw new Error('Window sampled during the maximize effect');
        light.unminimize();
        light.maximize();
        light.activate(global.get_current_time());
        await delay(700);
        light.unmaximize();
        await delay(700);
        checks.push(await checkColor('Restore over another maximized window', true));
        if (duringResize) throw new Error('Sampled the underlying window during restore');
        light.minimize();
        dark.activate(global.get_current_time());
        await delay(500);
        const empty = global.workspace_manager.append_new_workspace(false, global.get_current_time());
        empty.activate(global.get_current_time());
        await delay(700);
        checks.push(await checkColor('Animated workspace switch', false));
        workspace.activate(global.get_current_time());
        await delay(700);
        checks.push(await checkColor('Return to maximized workspace', true));
        Main.overview.show();
        await delay(700);
        Main.overview.hide();
        await delay(700);
        checks.push(await checkColor('Return from Overview', true));
        return checks;
    } finally {
        extension._sampleWindow = sampleWindow;
        Main.overview.hide();
        workspace.activate(global.get_current_time());
        if (wasMaximized) light.maximize();
        else light.unmaximize();
        if (!wasMinimized) light.unminimize();
    }
}
