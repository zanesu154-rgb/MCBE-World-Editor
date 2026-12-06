/* A finite block list for the 3D view.
 * The footprint is the whole selection. When that is wider than the mesh
 * budget, blocks are grouped into larger cubes that still tile the footprint,
 * so neighboring samples share a face instead of leaving a gap.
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

    function sampleStep(minX, maxX, minZ, maxZ) {
        const width = Math.max(1, maxX - minX + 1);
        const depth = Math.max(1, maxZ - minZ + 1);
        let step = Math.max(1, Math.ceil(Math.max(width, depth) / MAX_AXIS));
        while (Math.ceil(width / step) * Math.ceil(depth / step) * 96 > MAX_BLOCKS) step++;
        return {
            minX: minX,
            maxX: maxX,
            minZ: minZ,
            maxZ: maxZ,
            stepX: step,
            stepZ: step,
            step: step,
            thinned: step > 1,
        };
    }

    function inFootprint(footprint, x, z) {
        return x >= footprint.minX && x <= footprint.maxX && z >= footprint.minZ && z <= footprint.maxZ;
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
        const footprint = sampleStep(0, sx - 1, 0, sz - 1);
        let clipped = false;
        let skipped = 0;
        if (ground.length) {
            for (let x = footprint.minX; x <= footprint.maxX; x++) {
                for (let z = footprint.minZ; z <= footprint.maxZ; z++) {
                    if (!inFootprint(footprint, x, z)) continue;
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
                if (!inFootprint(footprint, x, z)) return;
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
        return collectWorld(sections, bounds, dim, null);
    }

    function fromWorldAsync(sections, bounds, dim, onProgress) {
        return collectWorld(sections, bounds, dim, onProgress || function () {});
    }

    function collectWorld(sections, bounds, dim, onProgress) {
        const footprint = sampleStep(bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ);
        const step = footprint.step;
        const cells = new Map();
        const jobs = [];
        const minChunkX = Math.floor(footprint.minX / 16);
        const maxChunkX = Math.floor(footprint.maxX / 16);
        const minChunkZ = Math.floor(footprint.minZ / 16);
        const maxChunkZ = Math.floor(footprint.maxZ / 16);
        for (let cx = minChunkX; cx <= maxChunkX; cx++) {
            for (let cz = minChunkZ; cz <= maxChunkZ; cz++) jobs.push([cx, cz]);
        }
        let skipped = 0;
        function take(x, y, z, name) {
            if (!inFootprint(footprint, x, z) || !name || Subchunk.isAir(name)) return;
            const ix = Math.floor((x - footprint.minX) / step);
            const iz = Math.floor((z - footprint.minZ) / step);
            const iy = Math.floor(y / step);
            const key = ix + ',' + iy + ',' + iz;
            const prev = cells.get(key);
            if (!prev || y >= prev.y) cells.set(key, { ix: ix, iy: iy, iz: iz, y: y, name: name });
        }
        function readChunk(cx, cz) {
            const group = sections && sections.get(dim + ':' + cx + ':' + cz);
            if (!group || !group.parts) return;
            group.parts.forEach(function (bytes, index) {
                let storage;
                try { storage = Subchunk.decodeSubchunk(bytes); } catch (e) { return; }
                const base = index * 16;
                for (let lx = 0; lx < 16; lx++) {
                    const x = cx * 16 + lx;
                    if (x < footprint.minX || x > footprint.maxX) continue;
                    for (let lz = 0; lz < 16; lz++) {
                        const z = cz * 16 + lz;
                        if (!inFootprint(footprint, x, z)) continue;
                        for (let ly = 0; ly < 16; ly++) {
                            take(x, base + ly, z, cellBlock(storage, lx, ly, lz));
                        }
                    }
                }
            });
        }
        function emit() {
            const blocks = [];
            const seen = new Set();
            cells.forEach(function (cell) {
                if (blocks.length >= MAX_BLOCKS) { skipped++; return; }
                const block = named(
                    cell.name,
                    footprint.minX + cell.ix * step,
                    cell.iy * step,
                    footprint.minZ + cell.iz * step
                );
                if (!block) return;
                block.size = step;
                pushBlock(blocks, seen, block, MAX_BLOCKS);
            });
            const volume = finishVolume(blocks, false, skipped, footprint, 'world');
            volume.step = step;
            return volume;
        }
        if (!onProgress) {
            jobs.forEach(function (job) { readChunk(job[0], job[1]); });
            return emit();
        }
        return new Promise(function (resolve) {
            let index = 0;
            function next() {
                const end = Math.min(jobs.length, index + 2);
                for (; index < end; index++) readChunk(jobs[index][0], jobs[index][1]);
                onProgress(index, jobs.length);
                if (index < jobs.length) setTimeout(next, 0);
                else resolve(emit());
            }
            next();
        });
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
            thinned: !!footprint.thinned,
            stepX: footprint.stepX || 1,
            stepZ: footprint.stepZ || 1,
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

    return {
        MAX_AXIS: MAX_AXIS,
        MAX_BLOCKS: MAX_BLOCKS,
        sampleStep: sampleStep,
        fromStructure: fromStructure,
        fromWorld: fromWorld,
        fromWorldAsync: fromWorldAsync,
    };
});
