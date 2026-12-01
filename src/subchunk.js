/* Surface colors from Bedrock subchunks.
 * Versions 8 and 9 use a block-name palette. Version 1 is the older numeric
 * block-id layout; only a short public id list is mapped, unknown ids still
 * get a color. Anything else stays empty. Not a resource-pack renderer.
 */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? { NBT: require('./nbt'), Overview: require('./overview') }
        : root.MCBE;
    const api = factory(deps.NBT, deps.Overview);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.Subchunk = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT, Overview) {
    'use strict';

    function isAir(name) {
        const id = String(name || '').replace(/^minecraft:/, '');
        return id === 'air' || id === 'cave_air' || id === 'void_air';
    }

    function readStorage(bytes, offset) {
        if (offset >= bytes.length) throw new Error('子区块被截断');
        const bits = bytes[offset];
        offset += 1;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let indices = null;
        if (bits > 16) throw new Error('子区块位数 ' + bits);
        if (bits > 0) {
            const perWord = Math.floor(32 / bits);
            const words = Math.ceil(4096 / perWord);
            indices = new Uint16Array(4096);
            const mask = bits === 16 ? 0xffff : (1 << bits) - 1;
            for (let i = 0; i < 4096; i++) {
                const word = Math.floor(i / perWord);
                const shift = (i % perWord) * bits;
                indices[i] = (view.getUint32(offset + word * 4, true) >>> shift) & mask;
            }
            offset += words * 4;
        }
        if (offset + 4 > bytes.length) throw new Error('子区块调色板被截断');
        const paletteSize = view.getInt32(offset, true);
        offset += 4;
        if (paletteSize < 1 || paletteSize > 4096) throw new Error('子区块调色板大小 ' + paletteSize);
        const read = NBT.readRoots(bytes, paletteSize, offset);
        if (read.tags.length !== paletteSize) throw new Error('子区块调色板不完整');
        const palette = read.tags.map(function (tag) {
            const fields = tag.v;
            const states = NBT.child(fields, 'states');
            const stateText = states && states.t === NBT.T.COMPOUND
                ? states.v.map(function (field) { return field.n + '=' + field.v; }).join(', ')
                : '';
            return { name: NBT.str(fields, 'name') || '', states: stateText };
        });
        return { bits: bits, indices: indices, palette: palette, offset: read.offset };
    }

    const LEGACY_NAMES = {
        0: 'minecraft:air',
        1: 'minecraft:stone',
        2: 'minecraft:grass_block',
        3: 'minecraft:dirt',
        4: 'minecraft:cobblestone',
        5: 'minecraft:oak_planks',
        8: 'minecraft:water',
        9: 'minecraft:water',
        10: 'minecraft:lava',
        12: 'minecraft:sand',
        17: 'minecraft:oak_log',
        18: 'minecraft:oak_leaves',
        24: 'minecraft:sandstone',
    };

    function decodeLegacy(bytes) {
        if (bytes.length < 1 + 4096) throw new Error('旧子区块太短');
        return { legacy: true, blocks: bytes.subarray(1, 1 + 4096) };
    }

    function legacyName(id) {
        if (LEGACY_NAMES[id]) return LEGACY_NAMES[id];
        return id ? 'legacy:' + id : 'minecraft:air';
    }

    function decodeSubchunk(bytes) {
        if (!bytes || bytes.length < 2) throw new Error('空的子区块');
        const version = bytes[0];
        if (version === 1) return decodeLegacy(bytes);
        if (version !== 8 && version !== 9) throw new Error('不支持的子区块版本 ' + version);
        let offset = 1;
        let storages = 1;
        if (version === 9) {
            storages = bytes[1];
            offset = 2;
            if (!storages) throw new Error('子区块没有存储层');
        }
        return readStorage(bytes, offset);
    }

    function sectionShift(group, dim) {
        let maxIndex = 0;
        group.parts.forEach(function (_bytes, index) { if (index > maxIndex) maxIndex = index; });
        if (dim === 0 && ((group.version != null && group.version >= 22) || maxIndex > 15)) return -4;
        return 0;
    }

    function sample(group, dim) {
        if (!group || !group.parts || !group.parts.size) return { columns: null, failed: true };
        const shift = sectionShift(group, dim);
        const decoded = [];
        let ok = 0;
        group.parts.forEach(function (bytes, index) {
            try {
                decoded.push({ index: index, storage: decodeSubchunk(bytes) });
                ok++;
            } catch (e) {
                decoded.push({ index: index, error: true });
            }
        });
        if (!ok) return { columns: null, failed: true };
        decoded.sort(function (a, b) { return b.index - a.index; });
        const columns = new Array(256);
        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) {
                let found = null;
                for (let s = 0; s < decoded.length && !found; s++) {
                    const layer = decoded[s];
                    if (!layer.storage) continue;
                    const base = (layer.index + shift) * 16;
                    for (let y = 15; y >= 0; y--) {
                        const storage = layer.storage;
                        const at = (x << 8) | (z << 4) | y;
                        let name = '';
                        let states = '';
                        if (storage.legacy) {
                            name = legacyName(storage.blocks[at]);
                        } else {
                            const paletteIndex = storage.indices ? storage.indices[at] : 0;
                            const block = storage.palette[paletteIndex];
                            if (!block) continue;
                            name = block.name;
                            states = block.states;
                        }
                        if (isAir(name)) continue;
                        const color = Overview.colorFor(name) || '#9aa7b2';
                        found = { x: x, z: z, y: base + y, name: name, states: states, color: color };
                        break;
                    }
                }
                columns[z * 16 + x] = found;
            }
        }
        for (let z = 1; z < 16; z++) {
            for (let x = 0; x < 16; x++) {
                const here = columns[z * 16 + x];
                const north = columns[(z - 1) * 16 + x];
                if (here && north && north.y > here.y) here.color = shade(here.color, 0.84);
            }
        }
        return { columns: columns, failed: false };
    }

    function shade(hex, factor) {
        const n = parseInt(hex.slice(1), 16);
        const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
        const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
        const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
        return '#' + [r, g, b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
    }

    function cachedSample(cache, sections, chunk) {
        const id = chunk.dim + ':' + chunk.x + ':' + chunk.z;
        if (cache.has(id)) return cache.get(id);
        let result;
        try {
            result = sample(sections ? sections.get(id) : null, chunk.dim);
        } catch (e) {
            result = { columns: null, failed: true };
        }
        if (!result.failed && (!result.columns || result.columns.every(function (column) { return !column; }))) {
            result = { columns: null, failed: true };
        }
        cache.set(id, result);
        return result;
    }

    return { decodeSubchunk, sample, cachedSample, isAir };
});
