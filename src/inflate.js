/* zlib inflate for Mojang LevelDB blocks and zip entries. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).inflate = api.inflate;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    async function inflate(bytes, kind) {
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            const zlib = require('zlib');
            const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const out = kind === 'deflate-raw' ? zlib.inflateRawSync(buf) : zlib.inflateSync(buf);
            return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
        }
        const ds = new DecompressionStream(kind);
        const stream = new Blob([bytes]).stream().pipeThrough(ds);
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    return { inflate };
});
