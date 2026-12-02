/* PNG of a block rectangle, one pixel per block, and a text-list CSV.
 * The picture is only the surface color. Sentences are not drawn on it.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.Export = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_SIDE = 2048;
    const EMPTY = '#f7f3ea';

    function blockRect(x1, z1, x2, z2) {
        const nums = [x1, z1, x2, z2].map(function (value) { return Number(value); });
        if (nums.some(function (value) { return !Number.isInteger(value); })) throw new Error('两个角都要是整数坐标');
        const minX = Math.min(nums[0], nums[2]);
        const maxX = Math.max(nums[0], nums[2]);
        const minZ = Math.min(nums[1], nums[3]);
        const maxZ = Math.max(nums[1], nums[3]);
        return { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ, width: maxX - minX + 1, height: maxZ - minZ + 1, clipped: false };
    }

    function containsBlock(rect, x, z) {
        if (!rect || x == null || z == null || Number.isNaN(Number(x)) || Number.isNaN(Number(z))) return false;
        return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
    }

    function capRect(rect) {
        let maxX = rect.maxX;
        let maxZ = rect.maxZ;
        let clipped = false;
        if (rect.width > MAX_SIDE) { maxX = rect.minX + MAX_SIDE - 1; clipped = true; }
        if (rect.height > MAX_SIDE) { maxZ = rect.minZ + MAX_SIDE - 1; clipped = true; }
        const next = blockRect(rect.minX, rect.minZ, maxX, maxZ);
        next.clipped = clipped;
        return next;
    }

    function corners(x1, z1, x2, z2) {
        const rect = blockRect(x1, z1, x2, z2);
        if (rect.width > MAX_SIDE || rect.height > MAX_SIDE) {
            throw new Error('边长超过 ' + MAX_SIDE + '，请缩小范围');
        }
        return rect;
    }

    function viewportRect(map, transform, viewWidth, viewHeight) {
        const scale = transform && transform.scale ? transform.scale : 1;
        const tx = transform && transform.x ? transform.x : 0;
        const ty = transform && transform.y ? transform.y : 0;
        const span = map.mode === 'structure' ? 1 : 16;
        const originX = map.minX * span;
        const originZ = map.minZ * span;
        const x0 = (0 - tx) / scale;
        const y0 = (0 - ty) / scale;
        const x1 = (viewWidth - tx) / scale;
        const y1 = (viewHeight - ty) / scale;
        const minX = Math.floor(originX + x0 / map.block);
        const minZ = Math.floor(originZ + y0 / map.block);
        let maxX = Math.ceil(originX + x1 / map.block) - 1;
        let maxZ = Math.ceil(originZ + y1 / map.block) - 1;
        if (maxX < minX) maxX = minX;
        if (maxZ < minZ) maxZ = minZ;
        return capRect(blockRect(minX, minZ, maxX, maxZ));
    }

    function csvCell(value) {
        const text = value == null ? '' : String(value);
        if (/[",\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
        return text;
    }

    function csv(units) {
        const rows = [['种类', '位置', '维度', 'x', 'y', 'z', '文字']];
        units.forEach(function (unit) {
            rows.push([
                unit.categoryLabel + (unit.face ? ' · ' + unit.face : ''),
                unit.where || '',
                unit.dimensionLabel || '',
                unit.coord ? unit.coord.x : '',
                unit.coord ? unit.coord.y : '',
                unit.coord ? unit.coord.z : '',
                unit.text || '',
            ].map(csvCell).join(','));
        });
        return '\uFEFF' + rows[0].map(csvCell).join(',') + '\n' + rows.slice(1).join('\n') + '\n';
    }

    function hexByte(hex, shift) {
        return (parseInt(hex.slice(1), 16) >> shift) & 255;
    }

    function pixels(rect, colorAt) {
        const rgba = new Uint8Array(rect.width * rect.height * 3);
        for (let z = 0; z < rect.height; z++) {
            for (let x = 0; x < rect.width; x++) {
                const color = colorAt(rect.minX + x, rect.minZ + z) || EMPTY;
                const at = (z * rect.width + x) * 3;
                rgba[at] = hexByte(color, 16);
                rgba[at + 1] = hexByte(color, 8);
                rgba[at + 2] = hexByte(color, 0);
            }
        }
        return rgba;
    }

    function crc32(bytes) {
        let c = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
            c ^= bytes[i];
            for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
        }
        return (c ^ 0xffffffff) >>> 0;
    }

    function u32be(n) {
        const out = new Uint8Array(4);
        new DataView(out.buffer).setUint32(0, n, false);
        return out;
    }

    function concat(parts) {
        let n = 0;
        parts.forEach(function (part) { n += part.length; });
        const out = new Uint8Array(n);
        let offset = 0;
        parts.forEach(function (part) { out.set(part, offset); offset += part.length; });
        return out;
    }

    function chunk(type, data) {
        const name = new TextEncoder().encode(type);
        const body = concat([name, data]);
        return concat([u32be(data.length), body, u32be(crc32(body))]);
    }

    async function deflate(bytes) {
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            return new Uint8Array(require('zlib').deflateSync(Buffer.from(bytes)));
        }
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function png(rect, colorAt) {
        const rgb = pixels(rect, colorAt);
        const raw = new Uint8Array(rect.height * (1 + rect.width * 3));
        for (let z = 0; z < rect.height; z++) {
            const from = z * rect.width * 3;
            raw.set(rgb.subarray(from, from + rect.width * 3), z * (1 + rect.width * 3) + 1);
        }
        const ihdr = new Uint8Array(13);
        const view = new DataView(ihdr.buffer);
        view.setUint32(0, rect.width);
        view.setUint32(4, rect.height);
        ihdr[8] = 8;
        ihdr[9] = 2;
        const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
        return concat([
            signature,
            chunk('IHDR', ihdr),
            chunk('IDAT', await deflate(raw)),
            chunk('IEND', new Uint8Array(0)),
        ]);
    }

    function worldColor(session, x, z, dim) {
        if (!session.sections || !session.sections.size && !(session.surfaceCache && session.surfaceCache.size)) return '#f7f3ea';
        if (!session.surfaceCache) session.surfaceCache = new Map();
        const chunkX = Math.floor(x / 16);
        const chunkZ = Math.floor(z / 16);
        const sample = rootMCBE().Subchunk.cachedSample(session.surfaceCache, session.sections, { dim: dim, x: chunkX, z: chunkZ });
        if (!sample.columns) return '#f7f3ea';
        const localX = ((x % 16) + 16) % 16;
        const localZ = ((z % 16) + 16) % 16;
        const column = sample.columns[localZ * 16 + localX];
        return column ? column.color : '#f7f3ea';
    }

    function rootMCBE() {
        return (typeof module === 'object' && module.exports) ? { Subchunk: require('./subchunk') } : globalThis.MCBE;
    }

    function structureColor(grid, x, z) {
        const cell = (grid.cells || []).find(function (item) { return item.x === x && item.z === z; });
        return cell ? cell.color : '#f7f3ea';
    }

    return { MAX_SIDE: MAX_SIDE, blockRect: blockRect, capRect: capRect, containsBlock: containsBlock, corners: corners, viewportRect: viewportRect, csv: csv, png: png, pixels: pixels, worldColor: worldColor, structureColor: structureColor };
});
