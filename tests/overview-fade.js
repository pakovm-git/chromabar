import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// Run in a disposable GNOME session; Overview fades out only the tint, keeping blur and theme text.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar@pakovm-git').stateObj;
    const followWindow = extension.metadata['overview-strip-mode'] === 'window-follow';
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const animations = settings.get_boolean('enable-animations');
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    Main.overview.hide();
    await delay(800);
    const normal = extension._background;
    const foreground = extension._foreground;
    const check = () => {
        if (extension._backgroundActor.opacity !== (Main.overview.visible ? 0 : 255) || extension._backgroundActor.get_transition('opacity') ||
            extension._background !== normal || extension._foreground !== (Main.overview.visible ? null : foreground) ||
            !normal.includes(', 0.3);') || !extension._blurActor.visible)
            throw new Error('Overview must hide the tint and retain blur with Shell theme foreground');
    };
    try {
        for (const enabled of [true, false]) {
            settings.set_boolean('enable-animations', enabled);
            for (const action of [() => Main.overview.show(), () => Main.overview.hide()]) {
                action();
                await delay(100);
                if (enabled && !followWindow && (extension._backgroundActor.opacity <= 0 || extension._backgroundActor.opacity >= 255))
                    throw new Error('Overview tint must fade smoothly in both directions');
                if (followWindow && Main.overview.visible && extension._backgroundActor.opacity !== 0)
                    throw new Error('Follow Window must not animate a second fixed tint');
                await delay(700);
                check();
            }
        }
        settings.set_boolean('enable-animations', true);
        Main.overview.show();
        await delay(70);
        Main.overview.hide();
        await delay(70);
        Main.overview.show();
        await delay(800);
        check();
        return ['Overview has zero tint with full blur and Shell theme foreground', 'Desktop tint fades back on exit',
            'Rapid reversals and reduced motion preserve the default appearance'];
    } finally {
        Main.overview.hide();
        settings.set_boolean('enable-animations', animations);
    }
}
