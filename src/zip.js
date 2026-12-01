/* Minimal ZIP reader for .mcworld / .mctemplate. Stored and deflate only. */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).Zip = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const inflate = (root.MCBE && root.MCBE.inflate) || require('./inflate').inflate;

    function findEocd(bytes) {
        const start = Math.max(0, bytes.length - (65535 + 22));
        for (let i = bytes.length - 22; i >= start; i--) {
            if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
                return i;
            }
        }
        return -1;
    }

    function u16(view, p) { return view.getUint16(p, true); }
    function u32(view, p) { return view.getUint32(p, true); }

    async function unzip(bytes) {
        if (bytes.length < 22) throw new Error('不是压缩包');
        const eocd = findEocd(bytes);
        if (eocd < 0) throw new Error('不是压缩包');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const count = u16(view, eocd + 10);
        const dirOffset = u32(view, eocd + 16);
        if (dirOffset === 0xffffffff || count === 0xffff) throw new Error('这个压缩包使用 ZIP64，阶段 1 还不能读');
        const files = new Map();
        let p = dirOffset;
        for (let i = 0; i < count; i++) {
            if (u32(view, p) !== 0x02014b50) throw new Error('压缩包目录损坏');
            const method = u16(view, p + 10);
            const compSize = u32(view, p + 20);
            const nameLen = u16(view, p + 28);
            const extraLen = u16(view, p + 30);
            const commentLen = u16(view, p + 32);
            const localOffset = u32(view, p + 42);
            if (compSize === 0xffffffff || localOffset === 0xffffffff) throw new Error('这个压缩包使用 ZIP64，阶段 1 还不能读');
            const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
            p += 46 + nameLen + extraLen + commentLen;
            if (!name || name.endsWith('/')) continue;
            if (name.split('/').some(function (part) { return part === '..'; })) throw new Error('压缩包路径不合法');
            if (u32(view, localOffset) !== 0x04034b50) throw new Error('压缩包本地文件头损坏');
            const localName = u16(view, localOffset + 26);
            const localExtra = u16(view, localOffset + 28);
            const dataStart = localOffset + 30 + localName + localExtra;
            const compressed = bytes.subarray(dataStart, dataStart + compSize);
            let data;
            if (method === 0) data = compressed;
            else if (method === 8) data = await inflate(compressed, 'deflate-raw');
            else throw new Error('不支持的压缩方式 ' + method);
            files.set(name.replace(/\\/g, '/'), data);
        }
        return files;
    }

    function u16b(n) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; }
    function u32b(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; }
    function join(parts) {
        let n = 0;
        parts.forEach(function (p) { n += p.length; });
        const out = new Uint8Array(n);
        let o = 0;
        parts.forEach(function (p) { out.set(p, o); o += p.length; });
        return out;
    }

    /** New archive. Stored entries only; the original file is not modified. */
    function pack(files) {
        const locals = [];
        const centrals = [];
        let offset = 0;
        files.forEach(function (data, name) {
            const nameBytes = new TextEncoder().encode(name);
            const local = join([
                u32b(0x04034b50), u16b(20), u16b(0), u16b(0), u16b(0), u16b(0),
                u32b(0), u32b(data.length), u32b(data.length), u16b(nameBytes.length), u16b(0), nameBytes, data,
            ]);
            const central = join([
                u32b(0x02014b50), u16b(20), u16b(20), u16b(0), u16b(0), u16b(0), u16b(0),
                u32b(0), u32b(data.length), u32b(data.length), u16b(nameBytes.length), u16b(0), u16b(0),
                u16b(0), u16b(0), u32b(0), u32b(offset), nameBytes,
            ]);
            locals.push(local);
            centrals.push(central);
            offset += local.length;
        });
        const centralBytes = join(centrals);
        const eocd = join([
            u32b(0x06054b50), u16b(0), u16b(0), u16b(files.size), u16b(files.size),
            u32b(centralBytes.length), u32b(offset), u16b(0),
        ]);
        return join(locals.concat([centralBytes, eocd]));
    }

    return { unzip, pack };
});
