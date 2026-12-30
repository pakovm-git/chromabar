export function topmostMaximized(windows, workspace, monitor) {
    return [...windows].reverse().find(window => isMaximized(window, workspace, monitor)) ?? null;
}

export function isMaximized(window, workspace, monitor) {
    return window.maximized_horizontally && window.maximized_vertically &&
        !window.minimized && !window.fullscreen &&
        window.located_on_workspace(workspace) && window.get_monitor() === monitor;
}

export function chooseColor(first, second) {
    const distance = c => Math.abs(c.r - 155) + Math.abs(c.g - 155) + Math.abs(c.b - 155);
    return distance(first) > distance(second) ? first : second;
}

function isLight(color) {
    return 0.299 * color.r + 0.587 * color.g + 0.114 * color.b > 128;
}

export function panelStyle(color, maximized = false) {
    const base = isLight(color) ? 240 : 0;
    const adjusted = maximized ? color : Object.fromEntries(Object.entries(color).map(([key, value]) =>
        [key, Math.round(base * 0.6 + value * 0.3)]));
    const darkText = isLight(adjusted);
    const foreground = darkText ? 'chromabar-dark' : 'chromabar-light';
    const separator = `rgb(${[color.r, color.g, color.b].map(value =>
        Math.round(value * 0.95 + (darkText ? 0 : 255) * 0.05)).join(', ')})`;
    const {r, g, b} = adjusted;
    const bg = `rgb(${r}, ${g}, ${b})`;
    const background = `
    background-color: ${maximized ? bg : 'transparent'};
    background-gradient-direction: ${maximized ? 'none' : 'vertical'};
    background-gradient-start: ${maximized ? bg : `rgba(${r}, ${g}, ${b}, 0.3)`};
    background-gradient-end: rgba(${r}, ${g}, ${b}, 0);
    transition-duration: 260ms;
    box-shadow: ${maximized ? `inset 0 -0.5px 0 0 ${separator}` : 'none'};
    border: none;
`.trim();
    return {background, foreground};
}
