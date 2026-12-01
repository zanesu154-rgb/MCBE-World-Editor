'use strict';

const zlib = require('zlib');
const { T } = require('../src/nbt');

function concat(parts) {
    return Buffer.concat(parts.map(function (part) { return Buffer.isBuffer(part) ? part : Buffer.from(part); }));
}
function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }
function i32(n) { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; }
function str(s) { const body = Buffer.from(s, 'utf8'); return concat([u16(body.length), body]); }

function payload(type, value) {
    if (type === T.BYTE) return Buffer.from([value & 0xff]);
    if (type === T.SHORT) { const b = Buffer.alloc(2); b.writeInt16LE(value); return b; }
    if (type === T.INT) return i32(value);
    if (type === T.LONG) { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(value)); return b; }
    if (type === T.FLOAT) { const b = Buffer.alloc(4); b.writeFloatLE(value); return b; }
    if (type === T.STRING) return str(value);
    if (type === T.LIST) {
        return concat([Buffer.from([value.et]), i32(value.items.length)].concat(value.items.map(function (item) {
            return payload(value.et, item);
        })));
    }
    if (type === T.COMPOUND) {
        return concat(value.map(function (field) {
            return concat([Buffer.from([field.t]), str(field.n), payload(field.t, field.v)]);
        }).concat([Buffer.from([T.END])]));
    }
    throw new Error('test writer missing type ' + type);
}

function root(fields) {
    return concat([Buffer.from([T.COMPOUND]), str(''), payload(T.COMPOUND, fields)]);
}
function C(name, fields) { return { t: T.COMPOUND, n: name, v: fields }; }
function S(name, value) { return { t: T.STRING, n: name, v: value }; }
function I(name, value) { return { t: T.INT, n: name, v: value }; }
function B(name, value) { return { t: T.BYTE, n: name, v: value }; }
function L(name, et, items) { return { t: T.LIST, n: name, v: { et: et, items: items } }; }

function varint(n) {
    const out = [];
    let v = n;
    while (v >= 0x80) { out.push((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
    out.push(v);
    return Buffer.from(out);
}

function logRecord(payloadBytes) {
    const header = Buffer.alloc(7);
    header.writeUInt16LE(payloadBytes.length, 4);
    header[6] = 1;
    return concat([header, payloadBytes]);
}

function writeBatch(seq, puts) {
    const head = Buffer.alloc(12);
    head.writeBigUInt64LE(BigInt(seq), 0);
    head.writeUInt32LE(puts.length, 8);
    return concat([head].concat(puts.map(function (put) {
        return concat([Buffer.from([1]), varint(put.key.length), put.key, varint(put.value.length), put.value]);
    })));
}

function manifest(logNumber) {
    return logRecord(concat([
        varint(2), varint(logNumber),
        varint(4), varint(0),
    ]));
}

function dataBlock(userKey, value, seq) {
    const tag = Buffer.alloc(8);
    tag[0] = 1;
    tag[1] = Number(BigInt(seq) & 0xffn);
    const key = concat([userKey, tag]);
    const entry = concat([varint(0), varint(key.length), varint(value.length), key, value]);
    return concat([entry, u32(0), u32(1)]);
}

function indexBlock(lastKey, offset, size) {
    const handle = concat([varint(offset), varint(size)]);
    const entry = concat([varint(0), varint(lastKey.length), varint(handle.length), lastKey, handle]);
    return concat([entry, u32(0), u32(1)]);
}

function table(userKey, value) {
    const data = dataBlock(userKey, value, 1);
    const meta = u32(0);
    const lastKey = concat([userKey, Buffer.from([1, 1, 0, 0, 0, 0, 0, 0])]);
    const indexOffset = data.length + 1 + meta.length + 1;
    const index = indexBlock(lastKey, 0, data.length);
    const footer = Buffer.alloc(48);
    let p = 0;
    const metaHandle = concat([varint(data.length + 1), varint(meta.length)]);
    const indexHandle = concat([varint(indexOffset), varint(index.length)]);
    metaHandle.copy(footer, p); p += metaHandle.length;
    indexHandle.copy(footer, p);
    return concat([data, Buffer.from([0]), meta, Buffer.from([0]), index, Buffer.from([0]), footer]);
}

function compressedTable(userKey, value) {
    const raw = dataBlock(userKey, value, 3);
    const data = zlib.deflateSync(raw);
    const meta = u32(0);
    const lastKey = concat([userKey, Buffer.from([1, 3, 0, 0, 0, 0, 0, 0])]);
    const indexOffset = data.length + 1 + meta.length + 1;
    const index = indexBlock(lastKey, 0, data.length);
    const footer = Buffer.alloc(48);
    let p = 0;
    const metaHandle = concat([varint(data.length + 1), varint(meta.length)]);
    const indexHandle = concat([varint(indexOffset), varint(index.length)]);
    metaHandle.copy(footer, p); p += metaHandle.length;
    indexHandle.copy(footer, p);
    return concat([data, Buffer.from([2]), meta, Buffer.from([0]), index, Buffer.from([0]), footer]);
}

function zipStored(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    entries.forEach(function (entry) {
        const name = Buffer.from(entry.name, 'utf8');
        const data = entry.data;
        const local = concat([
            u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
            u32(0), u32(data.length), u32(data.length), u16(name.length), u16(0), name, data,
        ]);
        const central = concat([
            u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
            u32(0), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
            u16(0), u16(0), u32(0), u32(offset), name,
        ]);
        locals.push(local);
        centrals.push(central);
        offset += local.length;
    });
    const centralStart = offset;
    const centralBytes = concat(centrals);
    const eocd = concat([
        u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
        u32(centralBytes.length), u32(centralStart), u16(0),
    ]);
    return concat(locals.concat([centralBytes, eocd]));
}

function signSide(text) {
    return [S('Text', text)];
}

function sampleStructure() {
    const sign = [C('FrontText', signSide('欢迎来到村庄')), C('BackText', signSide('Welcome')), S('id', 'Sign'), I('x', 0), I('y', 0), I('z', 0)];
    const cmd = [S('Command', 'title @a actionbar 结构中的命令方块'), S('id', 'CommandBlock'), I('x', 1), I('y', 0), I('z', 0)];
    const chest = [S('CustomName', '村长的箱子'), S('id', 'Chest'), I('x', 2), I('y', 0), I('z', 0),
        L('Items', T.COMPOUND, [[
            B('Count', 1), S('Name', 'minecraft:written_book'), B('Slot', 0),
            C('tag', [
                S('title', '村志'),
                L('pages', T.COMPOUND, [[S('text', '第一页'), S('text', '')]]),
                C('display', [S('Name', '村长的剑'), L('Lore', T.STRING, ['传家之宝'])]),
            ]),
        ]])];
    const npc = [
        S('identifier', 'minecraft:npc'), S('RawtextName', '村长'), S('InterativeText', '你好，旅行者'),
        S('Actions', JSON.stringify([{ button_name: '告别', data: [{ cmd_line: 'say 再见' }] }])),
        L('Pos', T.FLOAT, [4.2, 1, 5.8]),
    ];
    return root([
        I('format_version', 1),
        L('size', T.INT, [3, 2, 1]),
        C('structure', [
            L('entities', T.COMPOUND, [npc]),
            C('palette', [C('default', [
                C('block_position_data', [
                    C('0', [C('block_entity_data', sign)]),
                    C('2', [C('block_entity_data', cmd)]),
                    C('4', [C('block_entity_data', chest)]),
                ]),
            ])]),
        ]),
        L('structure_world_origin', T.INT, [100, 64, -20]),
    ]);
}

function levelDat(name) {
    const body = root([S('LevelName', name)]);
    const head = Buffer.alloc(8);
    head.writeInt32LE(9, 0);
    head.writeInt32LE(body.length, 4);
    return concat([head, body]);
}

module.exports = {
    T, C, S, I, B, L, root, concat, i32, u32, varint, logRecord, writeBatch, manifest,
    table, compressedTable, zipStored, sampleStructure, levelDat,
};
