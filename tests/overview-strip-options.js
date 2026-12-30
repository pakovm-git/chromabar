import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {sampleScreenColor} from './pixels.js';

// Run with tests/windows.js in a disposable GNOME Wayland session.
export async function run(Main, uuid, mode) {
    const extension = Main.extensionManager.lookup(uuid).stateObj;
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const animations = settings.get_boolean('enable-animations');
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.title === 'Chromabar dark');
    const light = windows.find(window => window.title === 'Chromabar light');
    if (!dark || !light) throw new Error('Open tests/windows.js first');
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const workspaces = () => Main.overview._overview.controls._workspacesDisplay._workspacesViews
        .flatMap(view => (view._workspacesView ?? view)._workspaces ?? []);
    const current = () => workspaces().find(workspace => workspace.metaWorkspace === dark.get_workspace() &&
        workspace.monitorIndex === Main.layoutManager.primaryIndex);
    const stripFor = bg => mode === 'window-follow' ?
        [...bg._windowStrips.values()][0] : bg._strip;
    const windowFor = bg => mode === 'window-follow' ?
        [...bg._windowStrips.keys()][0] : bg._stripWindow;
    const phase = async value => {
        current()._container.layout_manager.stateAdjustment.value = value;
        await delay(80);
    };
    const checkOverview = () => {
        const bg = current()._background;
        if (mode === 'window-follow') {
            if (!stripFor(bg)?.visible || stripFor(bg).opacity !== 0 || stripFor(bg).get_transformed_size()[1] > 0.01)
                throw new Error('The traveling strip must shrink completely away in completed Overview');
        } else if (bg._strip.opacity !== 0 || bg._bridge?.visible) {
            throw new Error('A fading strip or bridge remains in completed Overview');
        }
        if (extension._backgroundActor.opacity !== 0 || extension._foreground !== null || !extension._blurActor.visible)
            throw new Error('The fixed panel must remain blur-only with Shell theme foreground');
    };
    const near = (a, b) => Math.abs(a - b) < 1;
    const geometry = async () => {
        const workspace = current();
        const bg = workspace._background;
        const strip = stripFor(bg);
        if (!strip.mapped || strip.opacity <= 0 || strip.reactive)
            throw new Error('The strip must start visible and non-interactive');
        const [x, y] = strip.get_transformed_position();
        const [width, height] = strip.get_transformed_size();
        let visibleHeight;
        if (mode === 'window-follow') {
            const preview = workspace._windows.find(window => window.metaWindow === windowFor(bg)).window_container;
            const [px, py] = preview.get_transformed_position();
            const [pw] = preview.get_transformed_size();
            if (!near(x, px) || !near(width, pw) || !near(y + height, py) || height <= 0)
                throw new Error(`Strip detached from window preview: ${JSON.stringify({x,y,width,height,px,py,pw})}`);
            if (!near(height, Main.panel.height * pw / windowFor(bg).get_frame_rect().width *
                (1 - workspace._container.layout_manager.stateAdjustment.value)))
                throw new Error('The strip must scale with its miniature and reach zero height in Overview');
            visibleHeight = height;
        } else {
            visibleHeight = height * Main.panel.height / Main.layoutManager.primaryMonitor.height;
        }
        if (mode === 'gap-fill') {
            const bridge = bg._bridge;
            const [bx, by] = bridge.get_transformed_position();
            const [bw, bh] = bridge.get_transformed_size();
            const monitor = Main.layoutManager.primaryMonitor;
            if (!bridge.visible || bridge.reactive || !near(bx, monitor.x) ||
                !near(by, monitor.y + Main.panel.height) || !near(bw, monitor.width) || !near(by + bh, y))
                throw new Error(`Bridge must exactly fill the opening gap: ${JSON.stringify({bx,by,bw,bh,y})}`);
        }
        const opacity = strip.opacity;
        strip.opacity = 255;
        await delay(50);
        const pixel = await sampleScreenColor(x + width / 2, y + visibleHeight / 2);
        strip.opacity = opacity;
        const expected = extension._windowColors.get(windowFor(bg));
        if (['r', 'g', 'b'].some(key => Math.abs(pixel[key] - expected[key]) > 2))
            throw new Error(`Strip color differs from maximized panel: ${JSON.stringify({pixel,expected})}`);
        return {x, y, width, visibleHeight, opacity, pixel};
    };
    try {
        Main.overview.hide();
        light.minimize();
        dark.maximize();
        dark.activate(global.get_current_time());
        await delay(800);
        Main.overview.show();
        await delay(800);
        checkOverview();
        await phase(0.05);
        const early = await geometry();
        await phase(0.2);
        if (mode !== 'window-follow' && current()._background._strip.opacity !== 0)
            throw new Error('Fast Fade and Gap Fill must disappear in the first fifth of the zoom');
        if (mode === 'window-follow') {
            await phase(0.5);
            const middle = await geometry();
            if (middle.opacity !== 255 || Math.abs(middle.visibleHeight / middle.width / (early.visibleHeight / early.width) - 0.5 / 0.95) > 0.01)
                throw new Error('The strip must stay opaque while its height interpolates to zero');
        }
        await phase(0.05);
        if (stripFor(current()._background).opacity !== early.opacity)
            throw new Error('Reversing the gesture must restore the same strip opacity');
        await phase(1);
        checkOverview();
        if (mode === 'window-follow') {
            const home = dark.get_workspace();
            const away = global.workspace_manager.get_workspace_by_index(home.index() === 0 ? 1 : 0) ??
                global.workspace_manager.append_new_workspace(false, global.get_current_time());
            dark.change_workspace(away);
            away.activate(global.get_current_time());
            await delay(600);
            checkOverview();
            await phase(0.5);
            await geometry();
            await phase(1);
            dark.change_workspace(home);
            home.activate(global.get_current_time());
            await delay(600);
            checkOverview();
        }
        dark.unmaximize();
        await delay(400);
        if ((mode === 'window-follow' ? current()._background._windowStrips.size > 0 : current()._background._strip.visible)) throw new Error('Floating windows must have no strip');
        light.unminimize();
        light.maximize();
        light.activate(global.get_current_time());
        await delay(800);
        await phase(0.05);
        await geometry();
        await phase(1);
        Main.overview.hide();
        await delay(70);
        Main.overview.show();
        await delay(800);
        checkOverview();
        settings.set_boolean('enable-animations', false);
        Main.overview.hide();
        await delay(400);
        Main.overview.show();
        await delay(400);
        checkOverview();
        const strip = stripFor(current()._background);
        let destroyed = false;
        strip.connect('destroy', () => { destroyed = true; });
        extension._seamlessOverview.disable();
        if (!destroyed || Main.overview._overview.controls.get_children()
            .some(child => child.name === 'chromabar-overview-gap-bridge'))
            throw new Error('Disabling must remove all strip and bridge actors');
        extension._seamlessOverview.enable();
        return {mode, early, checks: [mode === 'window-follow' ? 'One traveling strip shrinks to zero, including after workspace moves' : 'No fading strip remains at animation end', 'Native geometry and rendered color',
            'Gesture reversal', 'Floating and uncached maximized windows', 'Rapid Overview reversal',
            'Reduced motion', 'Live disable removes overlays', 'Fixed panel remains blur-only']};
    } finally {
        Main.overview.hide();
        dark.unmaximize();
        light.unmaximize();
        dark.minimize();
        light.minimize();
        settings.set_boolean('enable-animations', animations);
    }
}
