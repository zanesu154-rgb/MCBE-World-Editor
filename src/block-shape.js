/* Block shapes for a small 3D view.
 * The groups match the usual model kinds: full cube, slab, stair, fence,
 * wall, plate, and a crossed plant. The boxes are original. No Mojang
 * model or texture is stored here. A missing shape stays a colored cube.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.BlockShape = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function idOf(name) {
        return String(name || '').replace(/^minecraft:/, '');
    }

    function shapeOf(name) {
        const id = idOf(name);
        if (!id || id === 'air' || id === 'cave_air' || id === 'void_air' || id === 'barrier' || id === 'light_block' || id === 'structure_void') return 'skip';
        if (/_stairs$/.test(id) || id === 'oak_stairs') return 'stairs';
        if (/_slab$/.test(id) || id === 'wooden_slab' || id === 'stone_slab') return 'slab';
        if (id === 'fence' || /_fence$/.test(id)) return 'fence';
        if (/_wall$/.test(id)) return 'wall';
        if (/_pressure_plate$/.test(id) || id === 'wooden_pressure_plate' || id === 'stone_pressure_plate' || id === 'unpowered_repeater' || id === 'unpowered_comparator' || id === 'repeater' || id === 'comparator' || id === 'redstone_wire' || id === 'daylight_detector' || id === 'daylight_detector_inverted') return 'plate';
        if (id === 'chain') return 'chain';
        if (/carpet$/.test(id)) return 'carpet';
        if (id === 'tallgrass' || id === 'double_plant' || id === 'deadbush' || /_flower$/.test(id) || /sapling$/.test(id) || id === 'fern' || id === 'short_grass' || id === 'tall_grass' || id === 'yellow_flower' || id === 'red_flower') return 'cross';
        if (id === 'grass_path' || id === 'dirt_path' || id === 'farmland') return 'path';
        return 'cube';
    }

    function boxes(shape) {
        if (shape === 'slab') return [[[0, 0, 0], [1, 0.5, 1]]];
        if (shape === 'stairs') return [[[0, 0, 0], [1, 0.5, 1]], [[0, 0.5, 0], [1, 1, 0.5]]];
        if (shape === 'plate') return [[[0.0625, 0, 0.0625], [0.9375, 0.0625, 0.9375]]];
        if (shape === 'carpet') return [[[0, 0, 0], [1, 0.0625, 1]]];
        if (shape === 'path') return [[[0, 0, 0], [1, 0.9375, 1]]];
        if (shape === 'chain') return [[[0.40625, 0, 0.40625], [0.59375, 1, 0.59375]]];
        if (shape === 'fence') return [[[0.375, 0, 0.375], [0.625, 1, 0.625]], [[0, 0.375, 0.4375], [1, 0.5625, 0.5625]], [[0.4375, 0.375, 0], [0.5625, 0.5625, 1]]];
        if (shape === 'wall') return [[[0.25, 0, 0.25], [0.75, 1, 0.75]], [[0, 0.25, 0.3125], [1, 0.75, 0.6875]], [[0.3125, 0.25, 0], [0.6875, 0.75, 1]]];
        return [[[0, 0, 0], [1, 1, 1]]];
    }

    return { shapeOf: shapeOf, boxes: boxes };
});
