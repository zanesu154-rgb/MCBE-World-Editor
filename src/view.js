/* Map zoom and pan. Screen position is translate + point * scale, origin at the top left. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).View = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function zoomAt(view, cursorX, cursorY, factor) {
        const current = view && view.scale ? view.scale : 1;
        const next = Math.max(0.25, Math.min(8, current * factor));
        const k = next / current;
        const x = view && view.x ? view.x : 0;
        const y = view && view.y ? view.y : 0;
        return {
            scale: next,
            x: cursorX - (cursorX - x) * k,
            y: cursorY - (cursorY - y) * k,
        };
    }

    function pan(view, dx, dy) {
        return {
            scale: view && view.scale ? view.scale : 1,
            x: (view && view.x ? view.x : 0) + dx,
            y: (view && view.y ? view.y : 0) + dy,
        };
    }

    return { zoomAt, pan };
});
