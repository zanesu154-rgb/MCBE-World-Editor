/* A finite block list for the 3D view.
 * World columns come from the existing subchunk reader. The footprint is the
 * current viewport, cut down to a building-sized box. A structure uses its
 * own palette. Nothing here writes a world or walks every saved chunk.
 */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? { NBT: require('./nbt'), Overview: require('./overview'), Subchunk: require('./subchunk') }
        : root.MCBE;
    const api = factory(deps.NBT, deps.Overview, deps.Subchunk);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.Volume = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT, Overview, Subchunk) {
    'use strict';

    const T = NBT.T;
    const MAX_AXIS = 48;
    const MAX_BLOCKS = 300000;

    function capFootprint(minX, maxX, minZ, maxZ) {
        let clipped = false;
        if (maxX - minX + 1 > MAX_AXIS) { maxX = minX + MAX_AXIS - 1; clipped = true; }
        if (maxZ - minZ + 1 > MAX_AXIS) { maxZ = minZ + MAX_AXIS - 1; clipped = true; }
        return { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ, clipped: clipped };
    }

    function pushBlock(blocks, seen, block, limit) {
        if (!block || Subchunk.isAir(block.name)) return false;
        const key = block.x + ',' + block.y + ',' + block.z;
        if (seen.has(key)) return false;
        if (blocks.length >= limit) return true;
        seen.add(key);
        blocks.push(block);
        return false;
    }

    function named(name, x, y, z) {
        const color = Overview.colorFor(name);
        if (!color) return null;
        return { x: x, y: y, z: z, name: name, color: color };
    }

    function listNumbers(node) {
        if (!node || node.t !== T.LIST) return null;
        if (node.v.et === T.LIST) return node.v.items;
        if (node.v.et === T.INT) return [node.v];
        return null;
    }

    function fromStructure(tags) {
        const tag = (tags || []).find(function (item) { return item.t === T.COMPOUND && NBT.child(item.v, 'structure'); });
        const blocks = [];
        const seen = new Set();
        if (!tag) return { blocks: blocks, clipped: false, kind: 'structure' };
        const root = tag.v;
        const sizeNode = NBT.child(root, 'size');
        const size = sizeNode && sizeNode.t === T.LIST ? sizeNode.v.items : [1, 1, 1];
        const sx = size[0] || 1;
        const sy = size[1] || 1;
        const sz = size[2] || 1;
        const structure = NBT.child(root, 'structure').v;
        const paletteNode = NBT.child(structure, 'palette');
        const def = paletteNode && NBT.child(paletteNode.v, 'default');
        const paletteList = def && NBT.child(def.v, 'block_palette');
        const palette = paletteList && paletteList.t === T.LIST ? paletteList.v.items : [];
        const layers = listNumbers(NBT.child(structure, 'block_indices')) || [];
        const ground = layers[0] && layers[0].items ? layers[0].items : [];
        const footprint = capFootprint(0, sx - 1, 0, sz - 1);
        let clipped = footprint.clipped;
        let skipped = 0;
        if (ground.length) {
            for (let x = footprint.minX; x <= footprint.maxX; x++) {
                for (let z = footprint.minZ; z <= footprint.maxZ; z++) {
                    for (let y = sy - 1; y >= 0; y--) {
                        const paletteIndex = ground[x * sy * sz + y * sz + z];
                        if (paletteIndex == null || paletteIndex < 0) continue;
                        const entry = palette[paletteIndex];
                        const name = entry ? (NBT.str(entry, 'name') || '') : '';
                        const block = named(name, x, y, z);
                        if (!block) continue;
                        if (blocks.length >= MAX_BLOCKS) { skipped++; continue; }
                        pushBlock(blocks, seen, block, MAX_BLOCKS);
                    }
                }
            }
        }
        const positions = def && NBT.child(def.v, 'block_position_data');
        if (positions && positions.t === T.COMPOUND) {
            positions.v.forEach(function (field) {
                const data = NBT.child(field.v, 'block_entity_data');
                if (!data || data.t !== T.COMPOUND) return;
                const n = Number(field.n);
                const pos = Number.isFinite(n) ? indexOf(n, sy, sz) : null;
                const x = pos ? pos.x : NBT.num(data.v, 'x');
                const y = pos ? pos.y : NBT.num(data.v, 'y');
                const z = pos ? pos.z : NBT.num(data.v, 'z');
                if (x == null || y == null || z == null) return;
                if (x < footprint.minX || x > footprint.maxX || z < footprint.minZ || z > footprint.maxZ) { clipped = true; return; }
                const id = NBT.str(data.v, 'id') || '';
                const name = entityName(id);
                const block = named(name, x, y, z);
                if (!block) return;
                if (blocks.length >= MAX_BLOCKS) { skipped++; return; }
                pushBlock(blocks, seen, block, MAX_BLOCKS);
            });
        }
        return finishVolume(blocks, clipped, skipped, footprint, 'structure');
    }

    function indexOf(n, sy, sz) {
        const x = Math.floor(n / (sy * sz));
        const rem = n % (sy * sz);
        return { x: x, y: Math.floor(rem / sz), z: rem % sz };
    }

    function entityName(id) {
        if (id === 'Sign' || id === 'HangingSign') return 'minecraft:oak_sign';
        if (id === 'CommandBlock') return 'minecraft:command_block';
        if (id === 'Chest') return 'minecraft:chest';
        if (!id) return '';
        return id.indexOf(':') >= 0 ? id : 'minecraft:' + id.toLowerCase();
    }

    function cellBlock(storage, x, y, z) {
        const at = (x << 8) | (z << 4) | y;
        if (storage.legacy) {
            const id = storage.blocks[at];
            if (!id) return null;
            return legacyName(id);
        }
        const layers = storage.layers || [storage];
        for (let n = 0; n < layers.length; n++) {
            const paletteIndex = layers[n].indices ? layers[n].indices[at] : 0;
            const block = layers[n].palette[paletteIndex];
            if (block && !Subchunk.isAir(block.name)) return block.name;
        }
        return null;
    }

    const LEGACY = {
        0: 'minecraft:air', 1: 'minecraft:stone', 2: 'minecraft:grass_block', 3: 'minecraft:dirt',
        4: 'minecraft:cobblestone', 5: 'minecraft:oak_planks', 8: 'minecraft:water', 9: 'minecraft:water',
        12: 'minecraft:sand', 17: 'minecraft:oak_log', 18: 'minecraft:oak_leaves',
    };

    function legacyName(id) {
        return LEGACY[id] || (id ? 'legacy:' + id : 'minecraft:air');
    }

    function fromWorld(sections, bounds, dim) {
        const footprint = capFootprint(bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ);
        const columns = new Map();
        const minChunkX = Math.floor(footprint.minX / 16);
        const maxChunkX = Math.floor(footprint.maxX / 16);
        const minChunkZ = Math.floor(footprint.minZ / 16);
        const maxChunkZ = Math.floor(footprint.maxZ / 16);
        for (let cx = minChunkX; cx <= maxChunkX; cx++) {
            for (let cz = minChunkZ; cz <= maxChunkZ; cz++) {
                const group = sections && sections.get(dim + ':' + cx + ':' + cz);
                if (!group || !group.parts) continue;
                group.parts.forEach(function (bytes, index) {
                    let storage;
                    try { storage = Subchunk.decodeSubchunk(bytes); } catch (e) { return; }
                    const base = index * 16;
                    for (let lx = 0; lx < 16; lx++) {
                        const x = cx * 16 + lx;
                        if (x < footprint.minX || x > footprint.maxX) continue;
                        for (let lz = 0; lz < 16; lz++) {
                            const z = cz * 16 + lz;
                            if (z < footprint.minZ || z > footprint.maxZ) continue;
                            const key = x + ',' + z;
                            let column = columns.get(key);
                            if (!column) { column = []; columns.set(key, column); }
                            for (let ly = 0; ly < 16; ly++) {
                                const name = cellBlock(storage, lx, ly, lz);
                                if (!name || Subchunk.isAir(name)) continue;
                                column.push({ x: x, y: base + ly, z: z, name: name });
                            }
                        }
                    }
                });
            }
        }
        const blocks = [];
        const seen = new Set();
        let skipped = 0;
        columns.forEach(function (column) {
            column.sort(function (a, b) { return b.y - a.y; });
            column.forEach(function (cell) {
                if (blocks.length >= MAX_BLOCKS) { skipped++; return; }
                pushBlock(blocks, seen, named(cell.name, cell.x, cell.y, cell.z), MAX_BLOCKS);
            });
        });
        return finishVolume(blocks, footprint.clipped, skipped, footprint, 'world');
    }

    function finishVolume(blocks, clipped, skipped, footprint, kind) {
        let minY = 0;
        let maxY = 0;
        if (blocks.length) {
            minY = blocks[0].y;
            maxY = blocks[0].y;
            blocks.forEach(function (block) {
                if (block.y < minY) minY = block.y;
                if (block.y > maxY) maxY = block.y;
            });
        }
        return {
            blocks: blocks,
            clipped: clipped,
            skipped: skipped,
            kind: kind,
            footprint: footprint,
            bounds: {
                minX: footprint.minX,
                maxX: footprint.maxX,
                minZ: footprint.minZ,
                maxZ: footprint.maxZ,
                minY: minY,
                maxY: maxY,
            },
        };
    }

    return { MAX_AXIS: MAX_AXIS, MAX_BLOCKS: MAX_BLOCKS, capFootprint: capFootprint, fromStructure: fromStructure, fromWorld: fromWorld };
});
