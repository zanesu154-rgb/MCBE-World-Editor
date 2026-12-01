/* Surface colors from Bedrock subchunks.
 * Version 9 is what current worlds write, including 26.60: a layer count,
 * the section's own Y, then storages whose header stores bits in the high
 * 7 bits. Version 8 is the same without that Y byte. Version 1 is the older
 * numeric block-id layout; only a short public id list is mapped, unknown
 * ids still get a color. Any other version stays empty.
 * Not a resource-pack renderer.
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
        const header = bytes[offset];
        offset += 1;
        if ((header & 1) !== 0) throw new Error('子区块使用运行时编号');
        const bits = header >> 1;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let indices = null;
        if (bits > 16) throw new Error('子区块位数 ' + bits);
        if (bits > 0) {
            const perWord = Math.floor(32 / bits);
            const words = Math.ceil(4096 / perWord);
            if (offset + words * 4 > bytes.length) throw new Error('子区块被截断');
            indices = new Uint16Array(4096);
            const mask = bits === 16 ? 0xffff : (1 << bits) - 1;
            for (let i = 0; i < 4096; i++) {
                const word = Math.floor(i / perWord);
                const shift = (i % perWord) * bits;
                indices[i] = (view.getUint32(offset + word * 4, true) >>> shift) & mask;
            }
            offset += words * 4;
        }
        let paletteSize = 1;
        if (bits > 0) {
            if (offset + 4 > bytes.length) throw new Error('子区块调色板被截断');
            paletteSize = view.getInt32(offset, true);
            offset += 4;
            if (paletteSize < 1 || paletteSize > 4096) throw new Error('子区块调色板大小 ' + paletteSize);
        }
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
        if (version === 9 && bytes.length < 3) throw new Error('子区块被截断');
        const storages = bytes[1];
        if (!storages) throw new Error('子区块没有存储层');
        let offset = 2;
        let sectionY = null;
        if (version === 9) {
            sectionY = (bytes[2] << 24) >> 24;
            offset = 3;
        }
        const layers = [];
        for (let i = 0; i < storages; i++) {
            const layer = readStorage(bytes, offset);
            layers.push(layer);
            offset = layer.offset;
        }
        const first = layers[0];
        return {
            version: version,
            sectionY: sectionY,
            layers: layers,
            bits: first.bits,
            indices: first.indices,
            palette: first.palette,
        };
    }

    function sample(group) {
        if (!group || !group.parts || !group.parts.size) return { columns: null, failed: true };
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
                    const base = layer.index * 16;
                    for (let y = 15; y >= 0 && !found; y--) {
                        const storage = layer.storage;
                        const at = (x << 8) | (z << 4) | y;
                        let name = '';
                        let states = '';
                        if (storage.legacy) {
                            name = legacyName(storage.blocks[at]);
                            if (isAir(name)) continue;
                        } else {
                            const layers = storage.layers || [storage];
                            let hit = null;
                            for (let n = 0; n < layers.length && !hit; n++) {
                                const paletteIndex = layers[n].indices ? layers[n].indices[at] : 0;
                                const block = layers[n].palette[paletteIndex];
                                if (!block || isAir(block.name)) continue;
                                hit = block;
                            }
                            if (!hit) continue;
                            name = hit.name;
                            states = hit.states;
                        }
                        const color = Overview.colorFor(name) || '#9aa7b2';
                        found = { x: x, z: z, y: base + y, name: name, states: states, color: color };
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

    function dimensionCached(cache, chunks, dim) {
        let ready = true;
        (chunks || []).forEach(function (chunk) {
            if (!chunk || chunk.dim !== dim) return;
            if (!cache || !cache.has(chunk.dim + ':' + chunk.x + ':' + chunk.z)) ready = false;
        });
        return ready;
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

    return { decodeSubchunk, sample, cachedSample, dimensionCached, isAir };
});
