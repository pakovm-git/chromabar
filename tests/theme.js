import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

// Run in a disposable GNOME session with private settings.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const saved = settings.get_user_value('color-scheme');
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const queue = extension._queueUpdate;
    let changed = null;
    let refreshDelays = [];
    const observed = St.Settings.get().connect('notify::color-scheme', () => {
        changed = GLib.get_monotonic_time();
    });
    extension._queueUpdate = function () {
        if (changed !== null && !this._themeTimeout)
            refreshDelays.push((GLib.get_monotonic_time() - changed) / 1000);
        queue.call(this);
    };
    try {
        Main.overview.hide();
        await delay(800);
        settings.set_string('color-scheme', settings.get_string('color-scheme') === 'prefer-dark'
            ? 'prefer-light' : 'prefer-dark');
        await delay(1400);
        if (!refreshDelays.length) throw new Error('Theme change must refresh automatically');
        if (refreshDelays.some(ms => ms < 740))
            throw new Error(`Theme refresh must wait for the screen transition: ${refreshDelays}`);
        refreshDelays = [];
        St.Settings.get().notify('color-scheme');
        await delay(250);
        St.Settings.get().notify('color-scheme');
        await delay(300);
        if (!extension._themeTimeout) throw new Error('Repeated notifications must restart the delay');
        await delay(700);
        if (extension._themeTimeout || !refreshDelays.length || refreshDelays.some(ms => ms < 740))
            throw new Error('Repeated theme changes must coalesce into a delayed refresh');
        St.Settings.get().notify('color-scheme');
        extension.disable();
        St.Settings.get().notify('color-scheme');
        if (extension._themeTimeout) throw new Error('Disable must cancel the timer and disconnect the hook');
        extension.enable();
        return ['Native color-scheme change refreshes automatically', 'Waits at least 750 ms',
            'Repeated notifications coalesce', 'Disable cancels the timer and disconnects the hook'];
    } finally {
        St.Settings.get().disconnect(observed);
        if (saved === null) settings.reset('color-scheme');
        else settings.set_value('color-scheme', saved);
        extension._queueUpdate = queue;
        if (!extension._windowColors) extension.enable();
    }
}
