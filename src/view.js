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

    /* Grid spacing follows Blocktopograph's tile edges: a line every
       1, 2, 4, 8, or 16 chunks, chosen from how large a block is on
       screen. The line stays about one pixel until the view is close,
       then thickens. A lighter line per block waits until a block is
       large enough to see on its own. */
    function gridForZoom(pixelsPerBlock) {
        const block = Math.max(Number(pixelsPerBlock) || 0, 0);
        const chunk = block * 16;
        let chunkStep = 1;
        if (chunk < 3) chunkStep = 16;
        else if (chunk < 6) chunkStep = 8;
        else if (chunk < 12) chunkStep = 4;
        else if (chunk < 24) chunkStep = 2;
        const screenWeight = chunk >= 48 ? Math.min(2.5, chunk / 48) : 1;
        return {
            chunkStep: chunkStep,
            screenWeight: screenWeight,
            blockGrid: block >= 8,
            blockWeight: 1,
        };
    }

    function gridShown(stored) {
        return stored !== '0';
    }

    return { zoomAt, pan, gridForZoom, gridShown };
});
