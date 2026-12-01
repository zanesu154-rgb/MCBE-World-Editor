'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const NBT = require('../src/nbt');
const LevelDB = require('../src/leveldb');
const { indexWorldRecords } = require('../src/text-index');
const { openBuffer } = require('../src/open');
const build = require('./build');

function textOf(result, category, includes) {
    return result.units.find(function (unit) {
        return unit.category === category && unit.text.includes(includes);
    });
}

test('reads a structure and keeps world coordinates', async function () {
    const result = await openBuffer('village.mcstructure', build.sampleStructure());
    const sign = textOf(result, 'sign', '欢迎来到村庄');
    assert.ok(sign);
    assert.equal(sign.coordText, '结构 0, 0, 0；世界 100, 64, -20');
    assert.equal(textOf(result, 'sign', 'Welcome').face, '反面');
    const command = textOf(result, 'command', '结构中的命令方块');
    assert.equal(command.coord.x, 1);
    assert.match(textOf(result, 'container', '村长的箱子').coordText, /世界 102, 64, -20/);
    assert.equal(textOf(result, 'book', '村志').face, '书名');
    assert.equal(textOf(result, 'book', '第一页').face, '成书第 1 页');
    assert.ok(textOf(result, 'item', '村长的剑'));
    assert.ok(textOf(result, 'item', '传家之宝'));
    assert.equal(textOf(result, 'npc', '村长').face, '名字');
    assert.equal(textOf(result, 'npc', '你好').face, '正文');
    assert.equal(textOf(result, 'npc', '告别').face, '按钮 1');
    assert.equal(textOf(result, 'command', 'say 再见').coord.x, 4);
});

test('reads a log-only world without writing it back', async function () {
    const sign = build.root([
        build.S('id', 'HangingSign'),
        build.I('x', 10), build.I('y', 64), build.I('z', -3),
        build.C('FrontText', [build.S('Text', '{"rawtext":[{"text":"吊牌"}]}')]),
    ]);
    const key = build.concat([build.i32(1), build.i32(2), Buffer.from([49])]);
    const mapKey = Buffer.from('map_7', 'utf8');
    const mapValue = build.root([build.S('label', '不要猜这条')]);
    const files = new Map([
        ['CURRENT', Buffer.from('MANIFEST-000001\n')],
        ['MANIFEST-000001', build.manifest(1)],
        ['000001.log', build.logRecord(build.writeBatch(1, [
            { key: key, value: sign },
            { key: mapKey, value: mapValue },
            { key: Buffer.from('terrain-key!!'), value: Buffer.from('skip') },
        ]))],
    ]);
    const zipped = build.zipStored([
        { name: 'level.dat', data: build.levelDat('试炼世界') },
        { name: 'levelname.txt', data: Buffer.from('试炼世界') },
        { name: 'db/CURRENT', data: files.get('CURRENT') },
        { name: 'db/MANIFEST-000001', data: files.get('MANIFEST-000001') },
        { name: 'db/000001.log', data: files.get('000001.log') },
    ]);
    const result = await openBuffer('trial.mcworld', zipped);
    assert.equal(textOf(result, 'world', '试炼世界').text, '试炼世界');
    const hanging = textOf(result, 'sign', '吊牌');
    assert.equal(hanging.rawtext, true);
    assert.equal(hanging.coordText, '10, 64, -3');
    assert.equal(hanging.dimensionLabel, '主世界');
    assert.equal(result.units.some(function (unit) { return unit.text.includes('不要猜'); }), false);
    assert.match(result.mapProbe.note, /1 条 map_/);
    assert.equal(result.mapProbe.parsed, 1);
});

test('a later log record replaces the table value', async function () {
    const key = Buffer.from('actorprefix-test');
    const older = build.root([build.S('identifier', 'minecraft:npc'), build.S('RawtextName', '旧名字')]);
    const newer = build.root([build.S('identifier', 'minecraft:npc'), build.S('RawtextName', '新名字')]);
    const ldb = build.table(key, older);
    const files = new Map([
        ['CURRENT', Buffer.from('MANIFEST-000002\n')],
        ['MANIFEST-000002', build.logRecord(build.concat([
            build.varint(2), build.varint(1),
            build.varint(7), build.varint(0), build.varint(1), build.varint(ldb.length), build.varint(1), Buffer.from([0]), build.varint(1), Buffer.from([0xff]),
            build.varint(4), build.varint(1),
        ]))],
        ['000001.ldb', ldb],
        ['000001.log', build.logRecord(build.writeBatch(2, [{ key: key, value: newer }]))],
    ]);
    const db = await LevelDB.openDb(files, function () { return true; });
    const tags = NBT.readAll(db.entries()[0].value);
    assert.equal(NBT.str(tags[0].v, 'RawtextName'), '新名字');
});

test('lists a book in the player inventory', function () {
    const player = build.root([
        build.L('Inventory', build.T.COMPOUND, [[
            build.B('Slot', 2),
            build.S('Name', 'minecraft:writable_book'),
            build.C('tag', [build.L('pages', build.T.COMPOUND, [[build.S('text', '背包里的草稿')]])]),
        ]]),
    ]);
    const key = Buffer.from('~local_player');
    const result = indexWorldRecords([{ key: key, tags: NBT.readAll(player) }], [], '玩家');
    const page = textOf(result, 'book', '背包里的草稿');
    assert.equal(page.face, '书与笔第 1 页');
    assert.equal(page.coordText, '');
    assert.match(page.where, /玩家物品栏/);
});

test('writes an edited sign and world name, and leaves other bytes alone', async function () {
    const keep = build.root([
        build.S('id', 'Sign'), build.I('x', 1), build.I('y', 2), build.I('z', 3),
        build.C('FrontText', [build.S('Text', '不要动')]),
    ]);
    const change = build.root([
        build.S('id', 'Sign'), build.I('x', 8), build.I('y', 9), build.I('z', 10),
        build.C('FrontText', [build.S('Text', '{"rawtext":[{"text":"旧句子","color":"red"}]}')]),
    ]);
    const keepKey = build.concat([build.i32(0), build.i32(0), Buffer.from([49])]);
    const changeKey = build.concat([build.i32(1), build.i32(1), Buffer.from([49])]);
    const log = build.logRecord(build.writeBatch(1, [
        { key: keepKey, value: keep },
        { key: changeKey, value: change },
    ]));
    const ldb = Buffer.from([9, 9, 9, 9]);
    const zipped = build.zipStored([
        { name: 'level.dat', data: build.levelDat('旧世界') },
        { name: 'levelname.txt', data: Buffer.from('旧世界') },
        { name: 'db/CURRENT', data: Buffer.from('MANIFEST-000001\n') },
        { name: 'db/MANIFEST-000001', data: build.manifest(1) },
        { name: 'db/000001.log', data: log },
        { name: 'db/000099.ldb', data: ldb },
    ]);
    const session = await openBuffer('trial.mcworld', zipped);
    const originalLog = Buffer.from(session.files.get('db/000001.log'));
    const sign = textOf(session, 'sign', '旧句子');
    session.edit(sign.id, '新句子');
    const world = textOf(session, 'world', '旧世界');
    session.edit(world.id, '新世界');
    const built = await session.build();
    assert.equal(built.verified, true);
    assert.equal(built.name, 'trial-edited.mcworld');
    assert.deepEqual(Buffer.from(session.files.get('db/000001.log')), originalLog);
    const again = await openBuffer(built.name, built.bytes);
    const updated = textOf(again, 'sign', '新句子');
    assert.equal(updated.rawtext, true);
    assert.match(updated.stored, /"color":"red"/);
    assert.ok(textOf(again, 'sign', '不要动'));
    assert.equal(textOf(again, 'world', '新世界').text, '新世界');
    const { unzip } = require('../src/zip');
    const packed = await unzip(built.bytes);
    assert.deepEqual(Buffer.from(packed.get('db/000099.ldb')), ldb);
    assert.equal(new TextDecoder().decode(packed.get('levelname.txt')), '新世界');
});

test('aborts the download when the reread does not match', async function () {
    const sign = build.root([
        build.S('id', 'Sign'), build.I('x', 1), build.I('y', 1), build.I('z', 1),
        build.C('FrontText', [build.S('Text', '原句')]),
    ]);
    const key = build.concat([build.i32(0), build.i32(0), Buffer.from([49])]);
    const zipped = build.zipStored([
        { name: 'level.dat', data: build.levelDat('世界') },
        { name: 'db/CURRENT', data: Buffer.from('MANIFEST-000001\n') },
        { name: 'db/MANIFEST-000001', data: build.manifest(1) },
        { name: 'db/000001.log', data: build.logRecord(build.writeBatch(1, [{ key: key, value: sign }])) },
    ]);
    const session = await openBuffer('trial.mcworld', zipped);
    session.edit(textOf(session, 'sign', '原句').id, '改过');
    const real = LevelDB.confirmPuts;
    let packed = 0;
    const Zip = require('../src/zip');
    const pack = Zip.pack;
    Zip.pack = function () { packed++; return pack.apply(Zip, arguments); };
    LevelDB.confirmPuts = async function () { throw new Error('写回核对失败，已中止，不会给出文件'); };
    await assert.rejects(session.build(), /核对失败/);
    assert.equal(packed, 0);
    LevelDB.confirmPuts = real;
    Zip.pack = pack;
});

test('keeps an NPC command when only the button label changes', async function () {
    const session = await openBuffer('village.mcstructure', build.sampleStructure());
    const button = textOf(session, 'npc', '告别');
    session.edit(button.id, '谢谢');
    const built = await session.build();
    const again = await openBuffer(built.name, built.bytes);
    assert.equal(textOf(again, 'npc', '谢谢').text, '谢谢');
    assert.equal(textOf(again, 'command', 'say 再见').text, 'say 再见');
    assert.equal(textOf(again, 'command', '结构中的命令方块').text, 'title @a actionbar 结构中的命令方块');
});

test('rejects an overlong book page before anything is marked dirty', async function () {
    const session = await openBuffer('village.mcstructure', build.sampleStructure());
    const page = textOf(session, 'book', '第一页');
    assert.throws(function () { session.edit(page.id, '页'.repeat(257)); }, /256/);
    assert.equal(session.record.dirty, false);
    await assert.rejects(session.build(), /没有修改/);
});

test('reads a zlib compressed table block', async function () {
    const key = Buffer.from('k');
    const value = Buffer.from('zlib-ok');
    const files = new Map([
        ['CURRENT', Buffer.from('MANIFEST-000001\n')],
        ['MANIFEST-000001', build.logRecord(build.concat([
            build.varint(2), build.varint(2),
            build.varint(7), build.varint(0), build.varint(1), build.varint(1), build.varint(1), Buffer.from([0]), build.varint(1), Buffer.from([1]),
        ]))],
        ['000001.ldb', build.compressedTable(key, value)],
    ]);
    const db = await LevelDB.openDb(files, function () { return true; });
    assert.equal(Buffer.from(db.entries()[0].value).toString(), 'zlib-ok');
});
