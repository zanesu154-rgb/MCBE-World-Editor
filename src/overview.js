/* Top-down structure grid and saved-chunk index.
 * Colors are a small name table for orientation, not a resource-pack render.
 * No 3D and no terrain sampling.
 */
(function (root, factory) {
    const NBT = (typeof module === 'object' && module.exports) ? require('./nbt') : root.MCBE.NBT;
    const api = factory(NBT);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.Overview = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT) {
    'use strict';

    const T = NBT.T;

    function colorFor(name) {
        const id = String(name || '').replace(/^minecraft:/, '');
        if (!id || id === 'air' || id === 'cave_air' || id === 'void_air') return null;
        if (/water/.test(id)) return '#3d7ea6';
        if (/lava/.test(id)) return '#c45a28';
        if (/grass|leaves|moss|azalea/.test(id)) return '#5f8f3e';
        if (/log|wood|planks|chest|barrel|sign|bookshelf/.test(id)) return '#8d5a34';
        if (/sand|sandstone/.test(id)) return '#d9c48a';
        if (/command/.test(id)) return '#c4554a';
        if (/stone|cobble|deepslate|ore|brick/.test(id)) return '#8e8e8e';
        let hash = 0;
        for (let i = 0; i < id.length; i++) hash = (hash * 33 + id.charCodeAt(i)) >>> 0;
        return ['#9aa7b2', '#b7a089', '#7f9a84', '#a9899a', '#8f8a72'][hash % 5];
    }

    function statesText(compound) {
        const states = NBT.child(compound, 'states');
        if (!states || states.t !== T.COMPOUND) return '';
        return states.v.map(function (field) { return field.n + '=' + field.v; }).join(', ');
    }

    function listNumbers(node) {
        if (!node || node.t !== T.LIST) return null;
        if (node.v.et === T.LIST) return node.v.items;
        if (node.v.et === T.INT) return [node.v];
        return null;
    }

    function structureGrid(tags) {
        const tag = (tags || []).find(function (item) { return item.t === T.COMPOUND && NBT.child(item.v, 'structure'); });
        if (!tag) return { cells: [], texts: [], minX: 0, maxX: 0, minZ: 0, maxZ: 0, origin: null };
        const root = tag.v;
        const sizeNode = NBT.child(root, 'size');
        const size = sizeNode && sizeNode.t === T.LIST ? sizeNode.v.items : [1, 1, 1];
        const sx = size[0] || 1;
        const sy = size[1] || 1;
        const sz = size[2] || 1;
        const originNode = NBT.child(root, 'structure_world_origin');
        const origin = originNode && originNode.t === T.LIST && originNode.v.items.length >= 3
            ? { x: originNode.v.items[0], y: originNode.v.items[1], z: originNode.v.items[2] }
            : null;
        const structure = NBT.child(root, 'structure').v;
        const indicesNode = NBT.child(structure, 'block_indices');
        const layers = listNumbers(indicesNode) || [];
        const ground = layers[0] && layers[0].items ? layers[0].items : [];
        const paletteNode = NBT.child(structure, 'palette');
        const def = paletteNode && NBT.child(paletteNode.v, 'default');
        const paletteNodeList = def && NBT.child(def.v, 'block_palette');
        const palette = paletteNodeList && paletteNodeList.t === T.LIST ? paletteNodeList.v.items : [];
        const cells = [];
        for (let x = 0; x < sx; x++) {
            for (let z = 0; z < sz; z++) {
                for (let y = sy - 1; y >= 0; y--) {
                    const index = x * sy * sz + y * sz + z;
                    const paletteIndex = ground[index];
                    if (paletteIndex == null || paletteIndex < 0) continue;
                    const entry = palette[paletteIndex];
                    const name = entry ? (NBT.str(entry, 'name') || '') : '';
                    const color = colorFor(name);
                    if (!color) continue;
                    cells.push({
                        x: x,
                        y: y,
                        z: z,
                        name: name || '未知方块',
                        states: entry ? statesText(entry) : '',
                        color: color,
                    });
                    break;
                }
            }
        }
        return {
            cells: cells,
            minX: 0,
            maxX: sx - 1,
            minZ: 0,
            maxZ: sz - 1,
            origin: origin,
        };
    }

    function expandGrid(grid, units) {
        let minX = grid.minX;
        let maxX = grid.maxX;
        let minZ = grid.minZ;
        let maxZ = grid.maxZ;
        (units || []).forEach(function (unit) {
            if (!unit.coord) return;
            minX = Math.min(minX, unit.coord.x);
            maxX = Math.max(maxX, unit.coord.x);
            minZ = Math.min(minZ, unit.coord.z);
            maxZ = Math.max(maxZ, unit.coord.z);
        });
        return { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ, cells: grid.cells, origin: grid.origin };
    }

    function markers(levelTags, records) {
        const out = [];
        const root = levelTags && levelTags[0] && levelTags[0].t === T.COMPOUND ? levelTags[0].v : null;
        if (root && NBT.num(root, 'SpawnX') != null && NBT.num(root, 'SpawnZ') != null) {
            out.push({ kind: 'spawn', dim: 0, x: NBT.num(root, 'SpawnX'), z: NBT.num(root, 'SpawnZ'), label: '出生点' });
        }
        (records || []).forEach(function (rec) {
            if (!rec.key || rec.key.length < 13 || !rec.tags || !rec.tags[0]) return;
            const prefix = '~local_player';
            for (let i = 0; i < prefix.length; i++) if (rec.key[i] !== prefix.charCodeAt(i)) return;
            const pos = NBT.child(rec.tags[0].v, 'Pos');
            if (!pos || pos.t !== T.LIST || pos.v.items.length < 3) return;
            const dim = NBT.num(rec.tags[0].v, 'DimensionId');
            out.push({
                kind: 'player',
                dim: dim == null ? 0 : dim,
                x: Math.floor(Number(pos.v.items[0])),
                z: Math.floor(Number(pos.v.items[2])),
                label: '本地玩家',
            });
        });
        return out;
    }

    return { colorFor, structureGrid, expandGrid, markers };
});
