import Gtk from 'gi://Gtk?version=4.0';
const app = new Gtk.Application({application_id: 'org.chromabar.ShadowTest'});
app.connect('activate', () => {
    const window = new Gtk.ApplicationWindow({application: app, title: 'Chromabar shadow',
        default_width: 400, default_height: 300});
    window.set_titlebar(new Gtk.HeaderBar());
    window.present();
});
app.run([]);
