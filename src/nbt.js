/* Little-endian NBT for Bedrock.
 * Read path reimplemented from tianji-turn-addon
 * (MIT, Copyright (c) 2026 zanesu154-rgb). Writing is used only for
 * records the session has edited. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).NBT = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const T = {
        END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6,
        BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12,
    };
    const text = new TextDecoder('utf-8');

    class Reader {
        constructor(bytes, offset) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.p = offset || 0;
        }
        u8() { return this.bytes[this.p++]; }
        i16() { const v = this.view.getInt16(this.p, true); this.p += 2; return v; }
        u16() { const v = this.view.getUint16(this.p, true); this.p += 2; return v; }
        i32() { const v = this.view.getInt32(this.p, true); this.p += 4; return v; }
        i64() { const v = this.view.getBigInt64(this.p, true); this.p += 8; return v; }
        f32() { const v = this.view.getFloat32(this.p, true); this.p += 4; return v; }
        f64() { const v = this.view.getFloat64(this.p, true); this.p += 8; return v; }
        slice(n) {
            const v = this.bytes.subarray(this.p, this.p + n);
            this.p += n;
            return v;
        }
        str() {
            const n = this.u16();
            return text.decode(this.slice(n));
        }
    }

    function readPayload(r, type) {
        switch (type) {
            case T.BYTE: return r.view.getInt8(r.p++);
            case T.SHORT: return r.i16();
            case T.INT: return r.i32();
            case T.LONG: return r.i64();
            case T.FLOAT: return r.f32();
            case T.DOUBLE: return r.f64();
            case T.BYTE_ARRAY: return r.slice(r.i32());
            case T.STRING: return r.str();
            case T.LIST: {
                const et = r.u8();
                const n = r.i32();
                const items = [];
                for (let i = 0; i < n; i++) items.push(readPayload(r, et));
                return { et, items };
            }
            case T.COMPOUND: {
                const fields = [];
                for (;;) {
                    const ct = r.u8();
                    if (ct === T.END) break;
                    fields.push({ t: ct, n: r.str(), v: readPayload(r, ct) });
                }
                return fields;
            }
            case T.INT_ARRAY: {
                const n = r.i32();
                const a = [];
                for (let i = 0; i < n; i++) a.push(r.i32());
                return a;
            }
            case T.LONG_ARRAY: {
                const n = r.i32();
                const a = [];
                for (let i = 0; i < n; i++) a.push(r.i64());
                return a;
            }
            default: throw new Error('未知 NBT 类型 ' + type);
        }
    }

    function readRoot(r) {
        if (r.p >= r.bytes.length) return null;
        const t = r.u8();
        if (t === T.END) return null;
        return { t, n: r.str(), v: readPayload(r, t) };
    }

    /** Consecutive root tags, as stored in a chunk's block-entity record. */
    function readAll(bytes) {
        return readRoots(bytes, Infinity, 0).tags;
    }

    function readRoots(bytes, count, offset) {
        const r = new Reader(bytes, offset || 0);
        const tags = [];
        const limit = count == null ? Infinity : count;
        while (r.p < bytes.length && tags.length < limit) {
            const tag = readRoot(r);
            if (!tag) break;
            tags.push(tag);
        }
        return { tags: tags, offset: r.p };
    }

    function child(compound, name) {
        if (!Array.isArray(compound)) return undefined;
        return compound.find(function (c) { return c.n === name; });
    }

    function str(compound, name) {
        const c = child(compound, name);
        return c && c.t === T.STRING ? c.v : undefined;
    }

    function num(compound, name) {
        const c = child(compound, name);
        if (!c) return undefined;
        if (c.t === T.BYTE || c.t === T.SHORT || c.t === T.INT || c.t === T.FLOAT || c.t === T.DOUBLE) return c.v;
        if (c.t === T.LONG) return Number(c.v);
        return undefined;
    }

    const utf8 = new TextEncoder();

    function concat(parts) {
        let n = 0;
        parts.forEach(function (p) { n += p.length; });
        const out = new Uint8Array(n);
        let o = 0;
        parts.forEach(function (p) { out.set(p, o); o += p.length; });
        return out;
    }

    function numBuf(size, write) {
        const b = new Uint8Array(size);
        write(new DataView(b.buffer));
        return b;
    }

    function writeString(value) {
        const body = utf8.encode(String(value));
        if (body.length > 65535) throw new Error('字符串超过 NBT 上限');
        return concat([numBuf(2, function (view) { view.setUint16(0, body.length, true); }), body]);
    }

    function writePayload(type, value) {
        switch (type) {
            case T.BYTE: return numBuf(1, function (view) { view.setInt8(0, value); });
            case T.SHORT: return numBuf(2, function (view) { view.setInt16(0, value, true); });
            case T.INT: return numBuf(4, function (view) { view.setInt32(0, value, true); });
            case T.LONG: return numBuf(8, function (view) { view.setBigInt64(0, BigInt(value), true); });
            case T.FLOAT: return numBuf(4, function (view) { view.setFloat32(0, value, true); });
            case T.DOUBLE: return numBuf(8, function (view) { view.setFloat64(0, value, true); });
            case T.BYTE_ARRAY:
                return concat([numBuf(4, function (view) { view.setInt32(0, value.length, true); }), value]);
            case T.STRING: return writeString(value);
            case T.LIST:
                return concat([
                    Uint8Array.of(value.et),
                    numBuf(4, function (view) { view.setInt32(0, value.items.length, true); }),
                ].concat(value.items.map(function (item) { return writePayload(value.et, item); })));
            case T.COMPOUND:
                return concat(value.map(function (field) {
                    return concat([Uint8Array.of(field.t), writeString(field.n), writePayload(field.t, field.v)]);
                }).concat([Uint8Array.of(T.END)]));
            case T.INT_ARRAY:
                return concat([numBuf(4, function (view) { view.setInt32(0, value.length, true); })].concat(value.map(function (item) {
                    return numBuf(4, function (view) { view.setInt32(0, item, true); });
                })));
            case T.LONG_ARRAY:
                return concat([numBuf(4, function (view) { view.setInt32(0, value.length, true); })].concat(value.map(function (item) {
                    return numBuf(8, function (view) { view.setBigInt64(0, BigInt(item), true); });
                })));
            default: throw new Error('无法写回 NBT 类型 ' + type);
        }
    }

    function writeAll(tags) {
        return concat(tags.map(function (tag) {
            return concat([Uint8Array.of(tag.t), writeString(tag.n || ''), writePayload(tag.t, tag.v)]);
        }));
    }

    return { T, readAll, readRoots, writeAll, child, str, num };
});
