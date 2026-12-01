/* Local place markers. They stay in the browser and are never written into the world. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.Markers = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const KEY = 'mcbe-world-editor-markers';

    function readAll(storage) {
        try {
            const parsed = JSON.parse(storage.getItem(KEY) || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function writeAll(storage, markers) {
        storage.setItem(KEY, JSON.stringify(markers));
    }

    function forFile(storage, file) {
        return readAll(storage).filter(function (marker) { return marker.file === file; });
    }

    function add(storage, marker) {
        const all = readAll(storage).filter(function (item) { return item.id !== marker.id; });
        all.push(marker);
        writeAll(storage, all);
        return marker;
    }

    function remove(storage, id) {
        writeAll(storage, readAll(storage).filter(function (marker) { return marker.id !== id; }));
    }

    function find(markers, query) {
        const text = String(query || '').trim().toLowerCase();
        if (!text) return null;
        return markers.find(function (marker) {
            return marker.name.toLowerCase().indexOf(text) >= 0
                || String(marker.x) === text
                || String(marker.z) === text
                || (marker.x + ',' + marker.z) === text.replace(/\s/g, '');
        }) || null;
    }

    return { forFile: forFile, add: add, remove: remove, find: find };
});
