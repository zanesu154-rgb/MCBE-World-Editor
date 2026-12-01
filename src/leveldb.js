/* Mojang LevelDB reader, plus a log-only append for edited records.
 *
 * On-disk layout is the public LevelDB log + table format. Mojang stores
 * table blocks with compression type 0 (none), 2 (zlib), or 4 (raw deflate).
 * The read order — CURRENT, MANIFEST, .ldb tables, then .log replay, keeping
 * the highest sequence — follows tianji-turn-addon (MIT,
 * Copyright (c) 2026 zanesu154-rgb).
 * Writes never replace .ldb tables. They append one WriteBatch to the
 * current log, which is how LevelDB itself records new values.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).LevelDB = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const BLOCK = 32768;
    const HEADER = 7;
    const inflate = (root.MCBE && root.MCBE.inflate) || require('./inflate').inflate;

    function readVarint(bytes, p) {
        let result = 0;
        let shift = 0;
        while (p < bytes.length && shift <= 35) {
            const byte = bytes[p++];
            result += (byte & 0x7f) * Math.pow(2, shift);
            if ((byte & 0x80) === 0) return [result, p];
            shift += 7;
        }
        throw new Error('varint 截断');
    }

    function u32(bytes, p) {
        return (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0;
    }

    function u64(bytes, p) {
        return BigInt(u32(bytes, p)) | (BigInt(u32(bytes, p + 4)) << 32n);
    }

    function latin1(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return s;
    }

    function hex(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
        return s;
    }

    const CRC_TABLE = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1;
        CRC_TABLE[i] = c >>> 0;
    }

    function crc32c(bytes, init) {
        let c = ((init || 0) ^ 0xffffffff) >>> 0;
        for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    }

    function maskCrc(c) {
        return ((((c >>> 15) | (c << 17)) >>> 0) + 0xa282ead8) >>> 0;
    }

    function readLog(bytes) {
        const records = [];
        let pending = null;
        let p = 0;
        while (p + HEADER <= bytes.length) {
            const left = BLOCK - (p % BLOCK);
            if (left < HEADER) { p += left; continue; }
            const len = bytes[p + 4] | (bytes[p + 5] << 8);
            const type = bytes[p + 6];
            if (type === 0 && len === 0) { p += left; continue; }
            if (p + HEADER + len > bytes.length) break;
            const data = bytes.subarray(p + HEADER, p + HEADER + len);
            if (type === 1) records.push(data);
            else if (type === 2) pending = [data];
            else if (type === 3) { if (pending) pending.push(data); }
            else if (type === 4 && pending) {
                pending.push(data);
                const total = pending.reduce(function (a, x) { return a + x.length; }, 0);
                const all = new Uint8Array(total);
                let o = 0;
                pending.forEach(function (x) { all.set(x, o); o += x.length; });
                records.push(all);
                pending = null;
            }
            p += HEADER + len;
        }
        return { records: records, end: p };
    }

    function parseWriteBatch(rec) {
        if (rec.length < 12) return [];
        const seq = u64(rec, 0);
        const count = u32(rec, 8);
        const ops = [];
        let p = 12;
        for (let i = 0; i < count && p < rec.length; i++) {
            const type = rec[p++];
            let keyLen;
            [keyLen, p] = readVarint(rec, p);
            const key = rec.subarray(p, p + keyLen);
            p += keyLen;
            let value = null;
            if (type === 1) {
                let valueLen;
                [valueLen, p] = readVarint(rec, p);
                value = rec.subarray(p, p + valueLen);
                p += valueLen;
            }
            ops.push({ seq: seq + BigInt(i), type: type, key: key, value: value });
        }
        return ops;
    }

    function parseManifest(bytes) {
        const files = new Map();
        let logNumber = 0;
        let prevLogNumber = 0;
        let lastSeq = 0n;
        readLog(bytes).records.forEach(function (rec) {
            let p = 0;
            while (p < rec.length) {
                let tag;
                [tag, p] = readVarint(rec, p);
                if (tag === 1) {
                    let n;
                    [n, p] = readVarint(rec, p);
                    p += n;
                } else if (tag === 2) {
                    [logNumber, p] = readVarint(rec, p);
                } else if (tag === 3) {
                    [, p] = readVarint(rec, p);
                } else if (tag === 4) {
                    let v;
                    [v, p] = readVarint(rec, p);
                    lastSeq = BigInt(v);
                } else if (tag === 5) {
                    let n;
                    [, p] = readVarint(rec, p);
                    [n, p] = readVarint(rec, p);
                    p += n;
                } else if (tag === 6) {
                    let num;
                    [, p] = readVarint(rec, p);
                    [num, p] = readVarint(rec, p);
                    files.delete(num);
                } else if (tag === 7) {
                    let num;
                    let n;
                    [, p] = readVarint(rec, p);
                    [num, p] = readVarint(rec, p);
                    [, p] = readVarint(rec, p);
                    [n, p] = readVarint(rec, p);
                    p += n;
                    [n, p] = readVarint(rec, p);
                    p += n;
                    files.set(num, true);
                } else if (tag === 9) {
                    [prevLogNumber, p] = readVarint(rec, p);
                } else {
                    throw new Error('MANIFEST 中未知字段 ' + tag);
                }
            }
        });
        return { files: files, logNumber: logNumber, prevLogNumber: prevLogNumber, lastSeq: lastSeq };
    }

    function blockEntries(block) {
        const restarts = u32(block, block.length - 4);
        const end = block.length - 4 - restarts * 4;
        const out = [];
        let p = 0;
        let lastKey = new Uint8Array(0);
        while (p < end) {
            let shared;
            let rest;
            let vlen;
            [shared, p] = readVarint(block, p);
            [rest, p] = readVarint(block, p);
            [vlen, p] = readVarint(block, p);
            const key = new Uint8Array(shared + rest);
            key.set(lastKey.subarray(0, shared));
            key.set(block.subarray(p, p + rest), shared);
            p += rest;
            out.push({ key: key, value: block.subarray(p, p + vlen) });
            p += vlen;
            lastKey = key;
        }
        return out;
    }

    async function readBlock(bytes, offset, size) {
        const data = bytes.subarray(offset, offset + size);
        const ctype = bytes[offset + size];
        if (ctype === 0) return data;
        if (ctype === 2) return inflate(data, 'deflate');
        if (ctype === 4) return inflate(data, 'deflate-raw');
        throw new Error('不支持的压缩类型 ' + ctype);
    }

    async function readTable(bytes, onEntry, onBlock) {
        let p = bytes.length - 48;
        [, p] = readVarint(bytes, p);
        [, p] = readVarint(bytes, p);
        let offset;
        let size;
        [offset, p] = readVarint(bytes, p);
        [size, p] = readVarint(bytes, p);
        const index = blockEntries(await readBlock(bytes, offset, size));
        if (onBlock) onBlock(0, index.length);
        for (let i = 0; i < index.length; i++) {
            let q = 0;
            let o;
            let s;
            [o, q] = readVarint(index[i].value, q);
            [s, q] = readVarint(index[i].value, q);
            const entries = blockEntries(await readBlock(bytes, o, s));
            for (let j = 0; j < entries.length; j++) {
                const ik = entries[j].key;
                const userKey = ik.subarray(0, ik.length - 8);
                const tag = u64(ik, ik.length - 8);
                onEntry(userKey, tag >> 8n, Number(tag & 0xffn), entries[j].value);
                if (onBlock && (j & 511) === 511) onBlock(i, index.length);
            }
            if (onBlock) onBlock(i + 1, index.length);
            await new Promise(function (resolve) { setTimeout(resolve, 0); });
        }
    }

    function describeProgress(info) {
        const names = {
            '打开': '打开文件',
            '开始': '准备读取',
            '数据表': '读取数据表',
            '日志': '读取日志',
            '文字': '整理文字',
            '地表': '绘制地表',
            '完成': '完成',
        };
        const stage = names[info.stage] || info.stage || '读取';
        const keys = info.keys || 0;
        const chunks = info.chunks || 0;
        if (info.total == null) return stage + '：已看到 ' + keys + ' 个键，' + chunks + ' 个区块';
        if (info.stage === '地表') return stage + '：' + (info.done || 0) + ' / ' + info.total + ' 个区块';
        if (info.stage === '文字') return stage + '：' + (info.done || 0) + ' / ' + info.total + ' 条记录';
        return stage + '：' + (info.done || 0) + ' / ' + info.total + '，已看到 ' + keys + ' 个键，' + chunks + ' 个区块';
    }

    /**
     * @param {Map<string, Uint8Array>} files db/ filenames, no directory prefix
     * @param {(key: Uint8Array) => boolean} [filter]
     */
    async function openDb(files, filter, options) {
        const signal = options && options.signal;
        const onProgress = options && options.onProgress;
        function tick(info) {
            if (signal && signal.aborted) {
                const error = new Error('已取消');
                error.name = 'AbortError';
                throw error;
            }
            if (onProgress) onProgress(info);
        }
        let keysSeen = 0;
        const columnRefs = new Map();
        function snapshot(stage, done, total) {
            tick({ stage: stage, done: done, total: total, keys: keysSeen, chunks: columnRefs.size });
        }
        snapshot('开始', 0, null);
        const currentBytes = files.get('CURRENT');
        if (!currentBytes) throw new Error('db/CURRENT 缺失');
        const current = new TextDecoder().decode(currentBytes).trim();
        if (!files.has(current)) throw new Error('找不到 ' + current);
        const man = parseManifest(files.get(current));
        const latest = new Map();
        const chunkLatest = new Map();
        const terrainLatest = new Map();
        let maxSeq = man.lastSeq;

        function put(key, seq, type, value) {
            keysSeen++;
            if (seq > maxSeq) maxSeq = seq;
            const chunk = chunkFromKey(key);
            if (chunk) {
                const id = hex(key);
                const prev = chunkLatest.get(id);
                if (!prev || seq > prev.seq) {
                    if (prev && prev.type === 1) {
                        const left = (columnRefs.get(prev.columnId) || 1) - 1;
                        if (left <= 0) columnRefs.delete(prev.columnId);
                        else columnRefs.set(prev.columnId, left);
                    }
                    const columnId = chunk.dim + ':' + chunk.x + ':' + chunk.z;
                    chunkLatest.set(id, { seq: seq, type: type, chunk: chunk, columnId: columnId });
                    if (type === 1) columnRefs.set(columnId, (columnRefs.get(columnId) || 0) + 1);
                }
                const terrain = terrainFromKey(key, chunk);
                if (terrain) {
                    const old = terrainLatest.get(id);
                    if (!old || seq > old.seq) {
                        terrainLatest.set(id, {
                            seq: seq,
                            type: type,
                            terrain: terrain,
                            value: type === 1 && value ? value.slice() : null,
                        });
                    }
                }
            }
            if (filter && !filter(key)) return;
            const id = hex(key);
            const old = latest.get(id);
            if (!old || seq > old.seq) {
                latest.set(id, {
                    seq: seq,
                    type: type,
                    key: key.slice(),
                    value: value ? value.slice() : null,
                });
            }
        }

        const tableNums = Array.from(man.files.keys());
        for (let t = 0; t < tableNums.length; t++) {
            await new Promise(function (resolve) { setTimeout(resolve, 0); });
            const num = tableNums[t];
            const name = String(num).padStart(6, '0') + '.ldb';
            const alt = String(num).padStart(6, '0') + '.sst';
            const table = files.get(name) || files.get(alt);
            if (!table) throw new Error('缺少数据文件 ' + name);
            await readTable(table, put, function (done, total) { snapshot('数据表', done, total); });
        }

        const logs = [];
        files.forEach(function (_bytes, name) {
            const m = /^(\d+)\.log$/.exec(name);
            if (!m) return;
            const num = parseInt(m[1], 10);
            if (num >= man.logNumber || (man.prevLogNumber && num === man.prevLogNumber)) logs.push([num, name]);
        });
        logs.sort(function (a, b) { return a[0] - b[0]; });
        for (let i = 0; i < logs.length; i++) {
            snapshot('日志', keysSeen, null);
            await new Promise(function (resolve) { setTimeout(resolve, 0); });
            const records = readLog(files.get(logs[i][1])).records;
            for (let r = 0; r < records.length; r++) {
                const ops = parseWriteBatch(records[r]);
                for (let k = 0; k < ops.length; k++) {
                    const op = ops[k];
                    put(op.key, op.seq, op.type, op.value);
                    if ((keysSeen & 255) === 0) snapshot('日志', keysSeen, null);
                }
                if ((r & 7) === 7) {
                    snapshot('日志', keysSeen, null);
                    await new Promise(function (resolve) { setTimeout(resolve, 0); });
                }
            }
            snapshot('日志', keysSeen, null);
        }

        snapshot('完成', keysSeen, keysSeen || null);
        const live = [];
        latest.forEach(function (e) { if (e.type === 1) live.push(e); });
        const chunks = [];
        const seenChunks = new Set();
        chunkLatest.forEach(function (entry) {
            if (entry.type !== 1) return;
            const id = entry.chunk.dim + ':' + entry.chunk.x + ':' + entry.chunk.z;
            if (seenChunks.has(id)) return;
            seenChunks.add(id);
            chunks.push(entry.chunk);
        });
        const sections = new Map();
        terrainLatest.forEach(function (entry) {
            if (entry.type !== 1 || !entry.value) return;
            const id = entry.terrain.chunk.dim + ':' + entry.terrain.chunk.x + ':' + entry.terrain.chunk.z;
            let group = sections.get(id);
            if (!group) {
                group = { version: null, parts: new Map() };
                sections.set(id, group);
            }
            if (entry.terrain.tag === 44 && entry.value.length) group.version = entry.value[0];
            if (entry.terrain.tag === 47) group.parts.set(entry.terrain.sub, entry.value);
        });
        return {
            info: {
                manifest: current,
                tables: man.files.size,
                keys: live.length,
                logs: logs.length,
                lastSeq: maxSeq,
                logNumber: man.logNumber,
                currentLog: logs.length ? logs[logs.length - 1][1] : null,
            },
            entries: function () { return live; },
            chunks: chunks,
            sections: sections,
        };
    }

    function terrainFromKey(key, chunk) {
        const indexed = key.length === 10 || key.length === 14;
        const tag = key[key.length - (indexed ? 2 : 1)];
        if (tag !== 44 && tag !== 47) return null;
        const raw = indexed ? key[key.length - 1] : null;
        return { chunk: chunk, tag: tag, sub: raw == null ? null : (raw << 24) >> 24 };
    }

    function startsWithAscii(key, text) {
        if (key.length < text.length) return false;
        for (let i = 0; i < text.length; i++) if (key[i] !== text.charCodeAt(i)) return false;
        return true;
    }

    function chunkFromKey(key) {
        if (key.length !== 9 && key.length !== 10 && key.length !== 13 && key.length !== 14) return null;
        if (startsWithAscii(key, 'map_') || startsWithAscii(key, 'player_') || startsWithAscii(key, '~local_player')) return null;
        const view = new DataView(key.buffer, key.byteOffset, key.byteLength);
        const x = view.getInt32(0, true);
        const z = view.getInt32(4, true);
        const dim = key.length >= 13 ? view.getInt32(8, true) : 0;
        if (Math.abs(x) > 30000000 || Math.abs(z) > 30000000) return null;
        return { x: x, z: z, dim: dim };
    }

    function writeVarint(arr, n) {
        let v = n;
        if (v < 0 || !Number.isSafeInteger(v)) throw new Error('键或值太长');
        while (v >= 0x80) { arr.push((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
        arr.push(v);
    }

    function encodeWriteBatch(seq, puts) {
        const arr = [];
        const s = BigInt(seq);
        for (let i = 0; i < 8; i++) arr.push(Number((s >> BigInt(8 * i)) & 0xffn));
        const n = puts.length;
        arr.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24);
        puts.forEach(function (put) {
            arr.push(1);
            writeVarint(arr, put.key.length);
            for (let i = 0; i < put.key.length; i++) arr.push(put.key[i]);
            writeVarint(arr, put.value.length);
            for (let i = 0; i < put.value.length; i++) arr.push(put.value[i]);
        });
        return Uint8Array.from(arr);
    }

    function encodeLogRecord(existingLength, payload) {
        const out = [];
        let pos = existingLength;
        let off = 0;
        let first = true;
        while (true) {
            let left = BLOCK - (pos % BLOCK);
            if (left < HEADER) {
                for (let i = 0; i < left; i++) out.push(0);
                pos += left;
                left = BLOCK;
            }
            const avail = left - HEADER;
            const n = Math.min(avail, payload.length - off);
            const last = off + n === payload.length;
            const type = first && last ? 1 : first ? 2 : last ? 4 : 3;
            const chunk = payload.subarray(off, off + n);
            const crc = maskCrc(crc32c(chunk, crc32c(Uint8Array.of(type))));
            out.push(crc & 0xff, (crc >>> 8) & 0xff, (crc >>> 16) & 0xff, crc >>> 24, n & 0xff, n >>> 8, type);
            for (let i = 0; i < chunk.length; i++) out.push(chunk[i]);
            pos += HEADER + n;
            off += n;
            first = false;
            if (last) break;
        }
        return Uint8Array.from(out);
    }

    function sameBytes(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    /** Append puts to the current log. Does not rewrite .ldb files. */
    function appendPuts(files, info, puts) {
        if (!puts.length) return null;
        let name = info.currentLog;
        let base = name ? (files.get(name) || new Uint8Array(0)) : new Uint8Array(0);
        if (!name) name = String(info.logNumber).padStart(6, '0') + '.log';
        base = base.subarray(0, readLog(base).end);
        const rec = encodeLogRecord(base.length, encodeWriteBatch(info.lastSeq + 1n, puts));
        const out = new Uint8Array(base.length + rec.length);
        out.set(base, 0);
        out.set(rec, base.length);
        return { name: name, bytes: out };
    }

    async function confirmPuts(files, puts, filter) {
        const db = await openDb(files, filter);
        const live = new Map();
        db.entries().forEach(function (entry) { live.set(hex(entry.key), entry.value); });
        for (let i = 0; i < puts.length; i++) {
            if (!sameBytes(live.get(hex(puts[i].key)), puts[i].value)) {
                throw new Error('写回核对失败，已中止，不会给出文件');
            }
        }
    }

    return { openDb, appendPuts, confirmPuts, chunkFromKey, describeProgress, latin1, sameBytes };
});
