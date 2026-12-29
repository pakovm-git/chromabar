import {chooseColor, panelStyle, topmostMaximized} from '../policy.js';

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

const workspace = {};
function window(overrides = {}) {
    return {
        maximized_horizontally: true,
        maximized_vertically: true,
        minimized: false,
        fullscreen: false,
        located_on_workspace: candidate => candidate === workspace,
        get_monitor: () => 0,
        ...overrides,
    };
}

const maximized = window();
const floating = window({maximized_horizontally: false, maximized_vertically: false});
assert(topmostMaximized([maximized, floating], workspace, 0) === maximized,
    'A floating window must not override a maximized window');
for (const ignored of [
    window({maximized_horizontally: false}),
    window({maximized_vertically: false}),
    window({minimized: true}),
    window({fullscreen: true}),
    window({get_monitor: () => 1}),
    window({located_on_workspace: () => false}),
]) {
    assert(topmostMaximized([maximized, ignored], workspace, 0) === maximized,
        'Tiled, minimized, fullscreen, other-monitor and other-workspace windows must not count');
}
const top = window();
assert(topmostMaximized([maximized, top], workspace, 0) === top, 'Topmost maximized window wins');
assert(topmostMaximized([floating], workspace, 0) === null, 'Floating windows use desktop style');
assert(topmostMaximized([], workspace, 0) === null, 'Empty desktops use desktop style');

const dark = {r: 20, g: 40, b: 60};
const light = {r: 220, g: 230, b: 240};
assert(chooseColor(dark, {r: 155, g: 155, b: 155}) === dark, 'Keep upstream sample selection');
assert(chooseColor({r: 155, g: 155, b: 155}, light) === light, 'Either sample can win');
assert(panelStyle(dark, true).background.includes('background-color: rgb(20, 40, 60)'), 'Maximized window color stays unadjusted');
assert(panelStyle(dark).foreground === 'chromabar-blur-fade-test-light', 'Dark windows get light text');
assert(panelStyle(light).foreground === 'chromabar-blur-fade-test-dark', 'Light windows get dark text');
const darkGradient = panelStyle(dark).background;
assert(darkGradient === panelStyle(dark, false).background, 'Desktop always uses the gradient');
assert(darkGradient.includes('background-gradient-direction: vertical'), 'Desktop gradient is mandatory');
assert(darkGradient.includes('background-gradient-start: rgba(6, 12, 18, 0.3)'), 'Dark wallpaper gradient starts at 30% opacity with the neutral mixture');
assert(panelStyle(light).background.includes('background-gradient-start: rgba(210, 213, 216, 0.3)'),
    'Light wallpaper uses the gray base');
assert(darkGradient.includes('background-gradient-end: rgba(6, 12, 18, 0)'), 'Gradient ends transparent');
assert(panelStyle(dark, true).background.includes('background-gradient-direction: none'), 'Maximized windows use a solid panel');
assert(panelStyle(dark, true).background.includes('background-gradient-start: rgb(20, 40, 60)'), 'Solid gradient start keeps GNOME rendering opaque');
assert(darkGradient.includes('transition-duration: 260ms'), 'Gentle background fade lasts 260 ms');
assert(panelStyle(dark, true).background.includes('box-shadow: inset 0 -0.5px 0 0 rgb(32, 51, 70)'),
    'Dark solid panels get a thin 5% lighter inset separator');
assert(panelStyle(light, true).background.includes('box-shadow: inset 0 -0.5px 0 0 rgb(209, 219, 228)'),
    'Light solid panels get a thin 5% darker inset separator');
for (const maximized of [false, true])
    assert(panelStyle(dark, maximized).background.includes('border: none'),
        'Separators must not add border width to panel layout');
assert(darkGradient.split('}')[0].includes('box-shadow: none'), 'Desktop gradient has no separator');

for (const [color, expected] of [
    [dark, '6, 12, 18'], [light, '210, 213, 216'],
    [{r: 255, g: 0, b: 0}, '77, 0, 0'],
    [{r: 100, g: 20, b: 100}, '30, 6, 30'],
    [{r: 170, g: 255, b: 170}, '195, 221, 195'],
    [{r: 128, g: 128, b: 128}, '38, 38, 38'],
    [{r: 129, g: 129, b: 129}, '183, 183, 183'],
]) {
    assert(panelStyle(color).background.includes(`background-gradient-start: rgba(${expected}, 0.3)`),
        'Every wallpaper uses exactly 60% neutral plus 30% average, without normalization');
}
print('Window selection, uniform neutral wallpaper tint and maximized solid panel passed');
