import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

// Run in a disposable GNOME session; theme fixtures represent light/dark Overview styling.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const descendants = actor => [actor, ...actor.get_children().flatMap(descendants)];
    const label = descendants(Main.panel.statusArea.dateMenu).find(actor => actor instanceof St.Label);
    const icon = descendants(Main.panel.statusArea.quickSettings).find(actor => actor instanceof St.Icon);
    const dot = descendants(Main.panel.statusArea.activities).find(actor => actor.has_style_class_name?.('workspace-dot'));
    if (!label || !icon || !dot) throw new Error('Expected panel text, icon and workspace dot');
    const colors = () => [
        ['text', label.get_theme_node().get_foreground_color().to_string()],
        ['icon', icon.get_theme_node().get_foreground_color().to_string()],
        ['workspace dot', dot.get_theme_node().get_background_color().to_string()],
    ];
    const [file, stream] = Gio.File.new_tmp('chromabar-overview-test-XXXXXX.css');
    stream.close(null);
    const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
    let loaded = false;
    const checks = [];
    try {
        for (const [name, foreground] of [['Light', '#222226'], ['Dark', '#fafafb']]) {
            extension.disable();
            if (loaded) theme.unload_stylesheet(file);
            file.replace_contents(new TextEncoder().encode(`
                #panel:overview .panel-button { color: ${foreground}; }
                #panel:overview .panel-button#panelActivities .workspace-dot { background-color: ${foreground}; }
            `), null, false, Gio.FileCreateFlags.NONE, null);
            theme.load_stylesheet(file);
            loaded = true;
            Main.overview.show();
            await delay(700);
            const expected = colors();
            Main.overview.hide();
            await delay(700);
            extension.enable();
            await delay(700);
            const background = extension._background;
            const desktopForeground = extension._foreground;
            Main.overview.show();
            await delay(700);
            for (const [index, [kind, actual]] of colors().entries()) {
                if (actual !== expected[index][1])
                    throw new Error(`${name} Overview ${kind}: expected theme color ${expected[index][1]}, got ${actual}`);
            }
            if (extension._foreground !== null || extension._background !== background || label.clutter_text.get_transition('color'))
                throw new Error('Overview must release the foreground override without changing the wallpaper tint');
            if (extension._backgroundActor.get_paint_opacity() !== 0 ||
                Main.panel.get_theme_node().get_background_color().alpha !== 0)
                throw new Error('Overview must show blur without a color tint');
            extension.disable();
            extension.enable();
            await delay(700);
            if (extension._foreground !== null || extension._background !== background ||
                colors().some(([, actual], index) => actual !== expected[index][1]))
                throw new Error('Enabling inside Overview must use the Shell theme foreground');
            checks.push(`${name} Shell theme text, icons and workspace dots; Overview tint hidden`);
            Main.overview.hide();
            await delay(700);
            if (extension._foreground !== desktopForeground)
                throw new Error('Leaving Overview must restore the desktop foreground');
        }
        return checks;
    } finally {
        Main.overview.hide();
        if (!extension._windowColors) extension.enable();
        if (loaded) theme.unload_stylesheet(file);
        file.delete(null);
    }
}
