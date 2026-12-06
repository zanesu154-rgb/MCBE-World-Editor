/* Reads block texture names from a resource pack the user picked.
 * The pack stays in memory for this page. Nothing from it is saved.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.PackTextures = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function norm(name) {
        return String(name || '').replace(/\\/g, '/').replace(/^\//, '').toLowerCase();
    }

    function readJson(files, suffix) {
        let found = null;
        files.forEach(function (bytes, name) {
            const path = norm(name);
            if (path !== suffix && !path.endsWith('/' + suffix)) return;
            if (!found || path.length < found.path.length) found = { path: path, bytes: bytes };
        });
        if (!found) return null;
        try {
            const text = new TextDecoder().decode(found.bytes).replace(/^\uFEFF/, '');
            return JSON.parse(text);
        } catch (e) {
            return null;
        }
    }

    function firstTexture(value) {
        if (!value) return null;
        if (typeof value === 'string') return value;
        if (Array.isArray(value)) return firstTexture(value[0]);
        if (typeof value === 'object') return firstTexture(value.path || value.textures);
        return null;
    }

    function pngPath(value) {
        let path = norm(value);
        if (!path) return null;
        if (!path.endsWith('.png')) path += '.png';
        return path;
    }

    function index(files) {
        const pngs = new Map();
        files.forEach(function (bytes, name) {
            const path = norm(name);
            if (path.endsWith('.png')) pngs.set(path, bytes);
        });
        const blocks = readJson(files, 'blocks.json');
        const terrain = readJson(files, 'textures/terrain_texture.json');
        const textureData = terrain && terrain.texture_data;

        function findFile(path) {
            const png = pngPath(path);
            if (!png) return null;
            if (pngs.has(png)) return png;
            const base = png.split('/').pop();
            let match = null;
            pngs.forEach(function (bytes, key) {
                if (match) return;
                if (key === base || key.endsWith('/' + base)) match = key;
            });
            return match;
        }

        function fileForName(textureName) {
            const data = textureData && textureData[textureName];
            const listed = data && firstTexture(data.textures);
            if (listed) {
                const file = findFile(listed);
                if (file) return file;
            }
            return findFile(textureName) || findFile('textures/blocks/' + textureName) || findFile('textures/block/' + textureName);
        }

        function loose(id) {
            return findFile(id) || findFile('textures/blocks/' + id) || findFile('textures/block/' + id);
        }

        function faces(blockName) {
            const id = String(blockName || '').replace(/^minecraft:/, '');
            if (!id) return null;
            const entry = blocks && (blocks[id] || blocks['minecraft:' + id]);
            const spec = entry && entry.textures;
            if (typeof spec === 'string') {
                const file = fileForName(spec);
                return file ? { up: file, down: file, side: file } : null;
            }
            if (spec && typeof spec === 'object') {
                const sideName = spec.side || spec.east || spec.west || spec.north || spec.south || spec.all;
                const up = fileForName(spec.up || spec.top || sideName || spec.all);
                const down = fileForName(spec.down || spec.bottom || sideName || spec.all) || up;
                const side = fileForName(sideName) || up;
                if (!up && !down && !side) return null;
                return { up: up || side || down, down: down || side || up, side: side || up || down };
            }
            const up = loose(id + '_top') || loose(id);
            const side = loose(id + '_side') || loose(id);
            const down = loose(id + '_bottom') || loose(id + '_down') || ((id === 'grass' || id === 'grass_block') ? loose('dirt') : null) || loose(id);
            if (!up && !side && !down) return null;
            return { up: up || side || down, down: down || side || up, side: side || up || down };
        }

        return {
            faces: faces,
            bytes: function (key) { return key ? pngs.get(key) || null : null; },
            imageCount: pngs.size,
        };
    }

    return { index: index };
});
