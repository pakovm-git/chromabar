import GLib from 'gi://GLib';
import St from 'gi://St';
import {panelStyle} from '../policy.js';

// Run in a disposable GNOME session; repeat at the desired monitor scales.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    Main.overview.hide();
    await delay(700);
    const queue = extension._queueUpdate;
    extension._queueUpdate = () => {};
    if (extension._updateTimeout) GLib.source_remove(extension._updateTimeout);
    extension._updateTimeout = 0;
    try {
        extension._applyStyle(panelStyle({r: 20, g: 40, b: 60}));
        await delay(400);
        const height = Main.panel.height;
        const workspace = global.workspace_manager.get_active_workspace();
        const workArea = () => workspace.get_work_area_for_monitor(Main.layoutManager.primaryIndex);
        const top = workArea().y;
        for (const solid of [true, false, true]) {
            extension._applyStyle(panelStyle({r: 20, g: 40, b: 60}, solid));
            for (const wait of [30, 300]) {
                await delay(wait);
                if (Main.panel.height !== height || workArea().y !== top)
                    throw new Error(`Separator changed panel height/work area: ${height} -> ${Main.panel.height}`);
            }
            if (extension._backgroundActor.get_theme_node().get_border_width(St.Side.BOTTOM) !== 0)
                throw new Error('Separator must not add a layout border');
        }
        const layer = extension._backgroundActor;
        const group = extension._backgroundGroup;
        const panel = Main.panel;
        const aligned = () => {
            const [x, y] = layer.get_transformed_position();
            const [px, py] = panel.get_transformed_position();
            return x === px && y === py && layer.width === panel.width && layer.height === panel.height;
        };
        if (!aligned() || group.height !== 0 || group.reactive || layer.reactive)
            throw new Error('Background must cover the panel without input or layout space');
        const siblings = panel.get_parent().get_children();
        if (siblings.indexOf(group) !== siblings.indexOf(panel) - 1)
            throw new Error('Background must be immediately below the panel');
        const oldY = panel.translation_y;
        const oldOpacity = panel.opacity;
        try {
            panel.translation_y = oldY - 3;
            panel.opacity = 150;
            await delay(50);
            if (!aligned() || group.opacity !== 150)
                throw new Error('Background must track panel translation and opacity');
        } finally {
            panel.translation_y = oldY;
            panel.opacity = oldOpacity;
        }
        let changes = 0;
        const id = Main.panel.connect('style-changed', () => changes++);
        try {
            extension._applyStyle(panelStyle({r: 48, g: 40, b: 60}, true));
            await delay(350);
            if (changes) throw new Error(`Background change restyled the panel ${changes} times`);
        } finally {
            Main.panel.disconnect(id);
        }
        extension._setBackground(null);
        const original = Main.panel.get_style();
        const other = 'padding-right: 1px';
        try {
            Main.panel.set_style(other);
            extension._setBackground(extension._background);
            if (Main.panel.get_style() !== other)
                throw new Error('Existing inline style was overwritten');
            extension._setBackground(null);
            if (Main.panel.get_style() !== other)
                throw new Error('Removing the background lost an unrelated declaration');
        } finally {
            Main.panel.set_style(original);
            extension._setBackground(extension._background);
        }
        Main.overview.show();
        await delay(700);
        if (Main.panel.height !== height) throw new Error('Overview must keep the same panel height');
        return [`Panel remains ${height}px through solid/gradient/Overview`, 'Work area stays fixed',
            'Existing panel style is preserved', 'Layer tracks panel without intercepting input',
            'Background changes leave the panel style intact'];
    } finally {
        Main.overview.hide();
        extension._queueUpdate = queue;
        queue.call(extension);
    }
}
