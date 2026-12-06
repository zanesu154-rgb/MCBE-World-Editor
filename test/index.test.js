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

test('needs-localization follows the world text report rule', async function () {
    const TextIndex = require('../src/text-index');
    assert.equal(TextIndex.needsLocalization('item.bed.black.name'), false);
    assert.equal(TextIndex.needsLocalization('%tile.mod.block.name'), false);
    assert.equal(TextIndex.needsLocalization('12345'), false);
    assert.equal(TextIndex.needsLocalization('§a'), false);
    assert.equal(TextIndex.needsLocalization('minecraft:stone'), false);
    assert.equal(TextIndex.needsLocalization('Spawnpoint_Save'), false);
    assert.equal(TextIndex.needsLocalization('???'), true);
    assert.equal(TextIndex.needsLocalization('欢迎来到村庄'), true);
    assert.equal(TextIndex.needsLocalization('{"rawtext":[{"translate":"item.apple.name"}]}'), true);
    assert.equal(TextIndex.needsLocalization('tp @s 0 64 0'), false);
    assert.equal(TextIndex.needsLocalization('teleport @a 0 80 0'), false);
    assert.equal(TextIndex.needsLocalization('give @s diamond 1'), false);
    assert.equal(TextIndex.needsLocalization('execute as @p run tp @s ~ ~1 ~'), false);
    assert.equal(TextIndex.needsLocalization('function quests/start'), false);
    assert.equal(TextIndex.needsLocalization('title @a title Hello'), false);
    assert.equal(TextIndex.needsLocalization('say 再见'), false);
    assert.equal(TextIndex.needsLocalization('tellraw @a {"rawtext":[{"text":"你好"}]}'), false);
    assert.equal(TextIndex.needsLocalization('scoreboard objectives add kills dummy 击杀数'), true);
    assert.equal(TextIndex.commandMessage('tp @s 0 64 0'), null);
    assert.equal(TextIndex.commandMessage('title @a actionbar 结构中的命令方块').text, '结构中的命令方块');
    const result = await openBuffer('village.mcstructure', build.sampleStructure());
    const sign = textOf(result, 'sign', '欢迎来到村庄');
    const title = textOf(result, 'command', '结构中的命令方块');
    const farewell = textOf(result, 'command', 'say 再见');
    assert.equal(sign.needsLocalization, false);
    assert.equal(textOf(result, 'sign', 'Welcome').needsLocalization, false);
    assert.equal(title.needsLocalization, false);
    assert.equal(farewell.needsLocalization, false);
    assert.equal(textOf(result, 'book', '村志').needsLocalization, true);
    assert.equal(textOf(result, 'item', '村长的剑').needsLocalization, true);
    assert.equal(textOf(result, 'book', '第一页').needsLocalization, false);
    assert.equal(title.langValue, '结构中的命令方块');
    assert.equal(farewell.langValue, '再见');
    assert.equal(textOf(result, 'container', '村长的箱子').needsLocalization, true);
    assert.equal(textOf(result, 'container', '村长的箱子').langKey, undefined);
    assert.equal(textOf(result, 'book', '村志').langKey, undefined);
    assert.ok(sign.langKey);
    assert.ok(textOf(result, 'book', '第一页').langKey);
    TextIndex.applyLang(result.units, sign.langKey, '欢迎回来');
    TextIndex.applyLang(result.units, title.langKey, '新的提示');
    assert.equal(sign.text, '欢迎回来');
    assert.equal(title.stored, 'title @a actionbar 新的提示');
    const parsed = TextIndex.parseLang('# note\n' + farewell.langKey + '=再会\nmissing.key=跳过\n');
    assert.equal(parsed[0].value, '再会');
    assert.equal(TextIndex.applyLang(result.units, parsed[0].key, parsed[0].value), true);
    assert.equal(farewell.stored, 'say 再会');
    assert.match(TextIndex.langFile(result.units), /新的提示/);
    const built = await result.build();
    const again = await openBuffer(built.name, built.bytes);
    assert.equal(textOf(again, 'sign', '欢迎回来').text, '欢迎回来');
    assert.equal(textOf(again, 'command', '新的提示').stored, 'title @a actionbar 新的提示');
});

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

test('structure top view uses the first layer and ignores water', function () {
    const Overview = require('../src/overview');
    const tags = NBT.readAll(build.root([
        build.L('size', build.T.INT, [2, 2, 1]),
        build.C('structure', [
            build.L('block_indices', build.T.LIST, [
                { et: build.T.INT, items: [0, 2, 1, 2] },
                { et: build.T.INT, items: [3, 3, 3, 3] },
            ]),
            build.C('palette', [build.C('default', [
                build.L('block_palette', build.T.COMPOUND, [
                    [build.S('name', 'minecraft:grass_block'), build.C('states', [build.S('snowy', 'false')])],
                    [build.S('name', 'minecraft:stone'), build.C('states', [])],
                    [build.S('name', 'minecraft:air'), build.C('states', [])],
                    [build.S('name', 'minecraft:water'), build.C('states', [])],
                ]),
            ])]),
        ]),
    ]));
    const grid = Overview.structureGrid(tags);
    assert.equal(grid.origin, null);
    assert.deepEqual(grid.cells.map(function (cell) { return [cell.x, cell.z, cell.name]; }), [
        [0, 0, 'minecraft:grass_block'],
        [1, 0, 'minecraft:stone'],
    ]);
    assert.equal(grid.cells[0].states, 'snowy=false');
    const wider = Overview.expandGrid(grid, [{ coord: { x: 4, y: 1, z: 6 } }]);
    assert.equal(wider.maxX, 4);
    assert.equal(wider.maxZ, 6);
});

test('saved range comes from keys, including a subchunk and another dimension', async function () {
    const sign = build.root([build.S('id', 'Sign'), build.I('x', 20), build.I('y', 64), build.I('z', 5), build.C('FrontText', [build.S('Text', '区块里的牌子')])]);
    const over = build.concat([build.i32(1), build.i32(0), Buffer.from([49])]);
    const sub = build.concat([build.i32(1), build.i32(0), Buffer.from([47, 0])]);
    const nether = build.concat([build.i32(4), build.i32(5), build.i32(1), Buffer.from([49])]);
    const player = build.root([
        build.L('Pos', build.T.FLOAT, [18.2, 70, 3.4]),
        build.I('DimensionId', 0),
    ]);
    const level = build.concat([
        Buffer.alloc(8),
        build.root([build.S('LevelName', '范围'), build.I('SpawnX', 16), build.I('SpawnZ', 32)]),
    ]);
    level.writeInt32LE(9, 0);
    level.writeInt32LE(level.length - 8, 4);
    const zipped = build.zipStored([
        { name: 'level.dat', data: level },
        { name: 'db/CURRENT', data: Buffer.from('MANIFEST-000001\n') },
        { name: 'db/MANIFEST-000001', data: build.manifest(1) },
        { name: 'db/000001.log', data: build.logRecord(build.writeBatch(1, [
            { key: over, value: sign },
            { key: sub, value: Buffer.from([1]) },
            { key: nether, value: sign },
            { key: Buffer.from('map_1'), value: Buffer.from([0]) },
            { key: Buffer.from('~local_player'), value: player },
        ])) },
    ]);
    const session = await openBuffer('range.mcworld', zipped);
    assert.equal(session.chunks.length, 2);
    assert.ok(session.chunks.some(function (chunk) { return chunk.dim === 0 && chunk.x === 1 && chunk.z === 0; }));
    assert.ok(session.chunks.some(function (chunk) { return chunk.dim === 1 && chunk.x === 4 && chunk.z === 5; }));
    assert.equal(session.markers.find(function (mark) { return mark.label === '出生点'; }).x, 16);
    assert.equal(session.markers.find(function (mark) { return mark.label === '本地玩家'; }).z, 3);
    assert.equal(session.grid, null);
});

function palette(name) {
    return build.root([build.S('name', name), build.C('states', []), build.I('version', 17959425)]);
}

function filledSubchunk(name) {
    const entry = palette(name);
    const words = 128;
    const buf = Buffer.alloc(3 + words * 4 + 4 + entry.length);
    buf[0] = 8;
    buf[1] = 1;
    buf[2] = 1 << 1;
    buf.writeInt32LE(1, 3 + words * 4);
    entry.copy(buf, 7 + words * 4);
    return buf;
}

test('samples the top non-air block and leaves a broken chunk blank', async function () {
    const Subchunk = require('../src/subchunk');
    const grass = filledSubchunk('minecraft:grass_block');
    const decoded = Subchunk.decodeSubchunk(grass);
    assert.equal(decoded.palette[0].name, 'minecraft:grass_block');
    const version9 = Buffer.concat([Buffer.from([9, 1, 4]), grass.subarray(2)]);
    assert.equal(Subchunk.decodeSubchunk(version9).palette[0].name, 'minecraft:grass_block');
    assert.equal(Subchunk.decodeSubchunk(version9).version, 9);
    assert.throws(function () { Subchunk.decodeSubchunk(Buffer.from([1, 0, 0])); }, /太短/);
    assert.throws(function () { Subchunk.decodeSubchunk(Buffer.from([3, 0, 0])); }, /版本/);

    const sign = build.root([
        build.S('id', 'Sign'), build.I('x', 0), build.I('y', 79), build.I('z', 0),
        build.C('FrontText', [build.S('Text', '钉在草地上')]),
    ]);
    const sectionKey = build.concat([build.i32(0), build.i32(0), Buffer.from([47, 4])]);
    const versionKey = build.concat([build.i32(0), build.i32(0), Buffer.from([44])]);
    const brokenKey = build.concat([build.i32(3), build.i32(0), Buffer.from([47, 4])]);
    const bareKey = build.concat([build.i32(4), build.i32(0), Buffer.from([49])]);
    const zipped = build.zipStored([
        { name: 'level.dat', data: build.levelDat('地表') },
        { name: 'db/CURRENT', data: Buffer.from('MANIFEST-000001\n') },
        { name: 'db/MANIFEST-000001', data: build.manifest(1) },
        { name: 'db/000001.log', data: build.logRecord(build.writeBatch(1, [
            { key: versionKey, value: Buffer.from([22]) },
            { key: sectionKey, value: grass },
            { key: brokenKey, value: Buffer.from([1, 2, 3]) },
            { key: bareKey, value: sign },
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([49])]), value: sign },
        ])) },
    ]);
    const session = await openBuffer('surface.mcworld', zipped);
    const cache = new Map();
    const colored = Subchunk.cachedSample(cache, session.sections, { dim: 0, x: 0, z: 0 });
    assert.equal(colored.failed, false);
    assert.equal(colored.columns[0].name, 'minecraft:grass_block');
    assert.equal(colored.columns[0].y, 79);
    assert.equal(Subchunk.cachedSample(cache, session.sections, { dim: 0, x: 0, z: 0 }), colored);
    const broken = Subchunk.cachedSample(cache, session.sections, { dim: 0, x: 3, z: 0 });
    assert.equal(broken.columns, null);
    assert.equal(broken.failed, true);
    const bare = Subchunk.cachedSample(cache, session.sections, { dim: 0, x: 4, z: 0 });
    assert.equal(bare.columns, null);
    assert.equal(textOf(session, 'sign', '钉在草地上').coord.y, 79);
    assert.equal(session.units.some(function (unit) { return unit.category === 'map'; }), false);
});

function diskLayer(bits, names, paint) {
    const entries = names.map(function (name) { return palette(name); });
    const parts = [Buffer.from([(bits << 1) & 0xfe])];
    if (bits > 0) {
        const perWord = Math.floor(32 / bits);
        const words = Buffer.alloc(Math.ceil(4096 / perWord) * 4);
        const view = new DataView(words.buffer, words.byteOffset, words.byteLength);
        for (let i = 0; i < 4096; i++) {
            const value = paint ? paint(i) : 0;
            if (!value) continue;
            const word = Math.floor(i / perWord);
            const shift = (i % perWord) * bits;
            view.setUint32(word * 4, (view.getUint32(word * 4, true) | (value << shift)) >>> 0, true);
        }
        const count = Buffer.alloc(4);
        count.writeInt32LE(entries.length, 0);
        parts.push(words, count);
    }
    entries.forEach(function (entry) { parts.push(entry); });
    return Buffer.concat(parts);
}

function version9Subchunk(sectionY, layers) {
    return Buffer.concat([Buffer.from([9, layers.length, sectionY & 0xff])].concat(layers));
}

test('colors a Bedrock 26.60 version 9 subchunk and leaves an unknown version blank', async function () {
    const Subchunk = require('../src/subchunk');
    const grass = diskLayer(1, ['minecraft:air', 'minecraft:grass_block'], function (i) {
        return (i & 15) === 15 ? 1 : 0;
    });
    const water = diskLayer(0, ['minecraft:water']);
    const surface = version9Subchunk(4, [grass, water]);
    const decoded = Subchunk.decodeSubchunk(surface);
    assert.equal(decoded.version, 9);
    assert.equal(decoded.sectionY, 4);
    assert.equal(decoded.layers[1].palette[0].name, 'minecraft:water');
    const flat = version9Subchunk(4, [diskLayer(0, ['minecraft:grass_block'])]);
    assert.equal(Subchunk.decodeSubchunk(flat).bits, 0);
    const stone = version9Subchunk(-4, [diskLayer(0, ['minecraft:stone'])]);
    const sampled = Subchunk.sample({
        version: 42,
        parts: new Map([[4, surface], [-4, stone]]),
    }, 0);
    assert.equal(sampled.failed, false);
    assert.equal(sampled.columns[0].name, 'minecraft:grass_block');
    assert.equal(sampled.columns[0].y, 79);
    const blank = Subchunk.sample({ version: 42, parts: new Map([[4, Buffer.from([10, 1, 4])]]) }, 0);
    assert.equal(blank.columns, null);
    assert.equal(blank.failed, true);

    const zipped = build.zipStored([
        { name: 'level.dat', data: build.levelDat('26.60') },
        { name: 'db/CURRENT', data: Buffer.from('MANIFEST-000001\n') },
        { name: 'db/MANIFEST-000001', data: build.manifest(1) },
        { name: 'db/000001.log', data: build.logRecord(build.writeBatch(1, [
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([44])]), value: Buffer.from([42]) },
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([47, 4])]), value: surface },
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([47, 0xfc])]), value: stone },
            { key: build.concat([build.i32(1), build.i32(0), Buffer.from([44])]), value: Buffer.from([42]) },
            { key: build.concat([build.i32(1), build.i32(0), Buffer.from([47, 4])]), value: Buffer.from([10, 1, 4]) },
        ])) },
    ]);
    const session = await openBuffer('release-26-60.mcworld', zipped);
    const group = session.sections.get('0:0:0');
    assert.equal(group.parts.has(-4), true);
    assert.equal(group.parts.has(252), false);
    const colored = Subchunk.sample(group, 0);
    assert.equal(colored.columns[0].name, 'minecraft:grass_block');
    assert.equal(colored.columns[0].y, 79);
    const unknown = Subchunk.cachedSample(new Map(), session.sections, { dim: 0, x: 1, z: 0 });
    assert.equal(unknown.failed, true);
    assert.equal(unknown.columns, null);
});

test('markers stay local and png stays within the side limit', async function () {
    const Markers = require('../src/markers');
    const Export = require('../src/export');
    const memory = {
        store: {},
        getItem: function (key) { return this.store[key] || null; },
        setItem: function (key, value) { this.store[key] = value; },
    };
    Markers.add(memory, { id: 'a', file: 'trial.mcworld', name: '农田', x: 10, z: -4, dim: 0 });
    Markers.add(memory, { id: 'b', file: 'other.mcworld', name: '农田', x: 1, z: 1, dim: 0 });
    assert.equal(Markers.forFile(memory, 'trial.mcworld').length, 1);
    assert.equal(Markers.find(Markers.forFile(memory, 'trial.mcworld'), '农').z, -4);
    const rect = Export.corners(2, 2, 0, 0);
    assert.equal(rect.width, 3);
    assert.equal(rect.height, 3);
    assert.throws(function () { Export.corners(0, 0, 2048, 0); }, /2048/);
    const seen = Export.viewportRect({ mode: 'world', minX: 0, minZ: 0, block: 1 }, { scale: 1, x: 0, y: 0 }, 100, 40);
    assert.equal(seen.width, 100);
    assert.equal(seen.height, 40);
    assert.equal(seen.clipped, false);
    const zoomed = Export.viewportRect({ mode: 'world', minX: 2, minZ: -1, block: 2 }, { scale: 2, x: 0, y: 0 }, 80, 40);
    assert.equal(zoomed.minX, 32);
    assert.equal(zoomed.width, 20);
    assert.equal(zoomed.height, 10);
    const clipped = Export.viewportRect({ mode: 'world', minX: 0, minZ: 0, block: 1 }, { scale: 1, x: 0, y: 0 }, 3000, 10);
    assert.equal(clipped.width, 2048);
    assert.equal(clipped.clipped, true);
    assert.equal(Export.capRect(Export.blockRect(0, 0, 10, 4)).width, 11);
    const box = Export.blockRect(0, 0, 4, 4);
    assert.equal(Export.containsBlock(box, 0, 4), true);
    assert.equal(Export.containsBlock(box, 5, 0), false);
    assert.equal(Export.containsBlock(box, null, 0), false);
    const table = Export.csv([{
        categoryLabel: '告示牌', face: '正面', where: '方块', dimensionLabel: '主世界',
        coord: { x: 1, y: 2, z: 3 }, text: '他说"你好"',
    }]);
    assert.match(table, /他说""你好""/);
    assert.doesNotMatch(table, /农田/);
    const image = await Export.png(Export.corners(0, 0, 1, 0), function (x) { return x === 0 ? '#5f8f3e' : '#f7f3ea'; });
    assert.equal(image[0], 137);
    assert.equal(image[1], 80);
    assert.equal(image[2], 78);
    assert.equal(image[3], 71);
    const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
    assert.equal(view.getUint32(16), 2);
    assert.equal(view.getUint32(20), 1);
});

test('an old numeric subchunk can be colored and its sign can still be edited', async function () {
    const Subchunk = require('../src/subchunk');
    const legacy = Buffer.alloc(1 + 4096);
    legacy[0] = 1;
    legacy.fill(1, 1);
    const decoded = Subchunk.decodeSubchunk(legacy);
    assert.equal(decoded.legacy, true);
    const group = { version: 8, parts: new Map([[2, legacy]]) };
    const surface = Subchunk.sample(group, 0);
    assert.equal(surface.columns[0].name, 'minecraft:stone');
    assert.equal(surface.columns[0].y, 47);
    const sign = build.root([
        build.S('id', 'Sign'), build.I('x', 1), build.I('y', 47), build.I('z', 1),
        build.C('FrontText', [build.S('Text', '旧档告示')]),
    ]);
    const zipped = build.zipStored([
        { name: 'level.dat', data: build.levelDat('旧档') },
        { name: 'db/CURRENT', data: Buffer.from('MANIFEST-000001\n') },
        { name: 'db/MANIFEST-000001', data: build.manifest(1) },
        { name: 'db/000001.log', data: build.logRecord(build.writeBatch(1, [
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([44])]), value: Buffer.from([8]) },
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([47, 2])]), value: legacy },
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([49])]), value: sign },
        ])) },
    ]);
    const session = await openBuffer('legacy.mcworld', zipped);
    session.edit(textOf(session, 'sign', '旧档告示').id, '改过的旧档');
    const built = await session.build();
    const again = await openBuffer(built.name, built.bytes);
    assert.equal(textOf(again, 'sign', '改过的旧档').text, '改过的旧档');
});

test('a cached dimension is ready without reading the world again, and zoom keeps the cursor point', function () {
    const Subchunk = require('../src/subchunk');
    const View = require('../src/view');
    const cache = new Map();
    const chunks = [{ dim: 0, x: 0, z: 0 }, { dim: 1, x: 2, z: 3 }];
    assert.equal(Subchunk.dimensionCached(cache, chunks, 0), false);
    cache.set('0:0:0', { columns: [], failed: true });
    assert.equal(Subchunk.dimensionCached(cache, chunks, 0), true);
    assert.equal(Subchunk.dimensionCached(cache, chunks, 1), false);
    const before = { scale: 2, x: 10, y: -4 };
    const cursorX = 30;
    const cursorY = 18;
    const worldX = (cursorX - before.x) / before.scale;
    const worldY = (cursorY - before.y) / before.scale;
    const after = View.zoomAt(before, cursorX, cursorY, 1.5);
    assert.equal((cursorX - after.x) / after.scale, worldX);
    assert.equal((cursorY - after.y) / after.scale, worldY);
    assert.equal(View.pan(after, 5, -2).x, after.x + 5);
    assert.equal(View.zoomAt({ scale: 8, x: 0, y: 0 }, 0, 0, 2).scale, 8);
    const far = View.gridForZoom(0.2);
    const mid = View.gridForZoom(2);
    const close = View.gridForZoom(10);
    assert.equal(far.blockGrid, false);
    assert.ok(far.chunkStep > 1);
    assert.equal(far.screenWeight, 1);
    assert.equal(mid.chunkStep, 1);
    assert.equal(mid.blockGrid, false);
    assert.equal(close.chunkStep, 1);
    assert.equal(close.blockGrid, true);
    assert.ok(close.screenWeight > mid.screenWeight);
    assert.equal(View.gridShown(null), true);
    assert.equal(View.gridShown('1'), true);
    assert.equal(View.gridShown('0'), false);
});

test('scan progress reports keys before the total is known, and a table total once it is', async function () {
    const LevelDB = require('../src/leveldb');
    assert.match(LevelDB.describeProgress({ stage: '日志', done: 4, total: null, keys: 4, chunks: 1 }), /已看到 4 个键，1 个区块/);
    assert.match(LevelDB.describeProgress({ stage: '地表', done: 2, total: 10 }), /2 \/ 10 个区块/);
    const logEvents = [];
    const files = new Map([
        ['CURRENT', Buffer.from('MANIFEST-000001\n')],
        ['MANIFEST-000001', build.manifest(1)],
        ['000001.log', build.logRecord(build.writeBatch(1, [
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([49])]), value: Buffer.from([1]) },
        ]))],
    ]);
    await LevelDB.openDb(files, function () { return true; }, { onProgress: function (info) { logEvents.push(info); } });
    assert.ok(logEvents.some(function (info) { return info.stage === '日志' && info.total == null && info.keys >= 1; }));
    assert.equal(logEvents[0].stage, '开始');
    assert.equal(logEvents[0].total, null);

    const tableEvents = [];
    const key = Buffer.from('k');
    const value = Buffer.from('zlib-ok');
    const tables = new Map([
        ['CURRENT', Buffer.from('MANIFEST-000001\n')],
        ['MANIFEST-000001', build.logRecord(build.concat([
            build.varint(2), build.varint(2),
            build.varint(7), build.varint(0), build.varint(1), build.varint(1), build.varint(1), Buffer.from([0]), build.varint(1), Buffer.from([1]),
        ]))],
        ['000001.ldb', build.compressedTable(key, value)],
    ]);
    await LevelDB.openDb(tables, function () { return true; }, { onProgress: function (info) { tableEvents.push(info); } });
    const blocks = tableEvents.filter(function (info) { return info.stage === '数据表' && info.total != null; });
    assert.ok(blocks.length >= 1);
    assert.equal(blocks[blocks.length - 1].done, blocks[blocks.length - 1].total);
    assert.ok(blocks[blocks.length - 1].keys >= 1);
});

test('a cancelled key scan does not return a partial world', async function () {
    const LevelDB = require('../src/leveldb');
    const files = new Map([
        ['CURRENT', Buffer.from('MANIFEST-000001\n')],
        ['MANIFEST-000001', build.manifest(1)],
        ['000001.log', build.logRecord(build.writeBatch(1, [
            { key: build.concat([build.i32(0), build.i32(0), Buffer.from([49])]), value: Buffer.from([1]) },
        ]))],
    ]);
    const stopped = new AbortController();
    stopped.abort();
    await assert.rejects(LevelDB.openDb(files, function () { return true; }, { signal: stopped.signal }), /已取消/);
    let stages = 0;
    await LevelDB.openDb(files, function () { return false; }, { onProgress: function () { stages++; } });
    assert.ok(stages >= 2);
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

test('3D volume stays inside the current view or one structure', function () {
    const Volume = require('../src/volume');
    const View3D = require('../src/view3d');
    const NBT = require('../src/nbt');
    const wide = Volume.sampleStep(0, 100, 0, 80);
    assert.equal(wide.minX, 0);
    assert.equal(wide.maxX, 100);
    assert.equal(wide.maxZ, 80);
    assert.ok(wide.stepX > 1);
    assert.equal(wide.thinned, true);
    const structure = Volume.fromStructure(NBT.readAll(build.sampleStructure()));
    assert.equal(structure.blocks.length, 3);
    assert.ok(structure.blocks.some(function (block) { return block.x === 0 && block.name === 'minecraft:oak_sign'; }));
    assert.ok(structure.blocks.length <= Volume.MAX_BLOCKS);
    const bytes = Buffer.alloc(1 + 4096);
    bytes[0] = 1;
    bytes[1 + ((1 << 8) | (0 << 4) | 0)] = 1;
    const upper = Buffer.alloc(1 + 4096);
    upper[0] = 1;
    upper[1 + ((1 << 8) | (0 << 4) | 2)] = 5;
    const sections = new Map();
    sections.set('0:0:0', { parts: new Map([[0, bytes], [1, upper]]) });
    const world = Volume.fromWorld(sections, { minX: 1, maxX: 1, minZ: 0, maxZ: 0 }, 0);
    const ys = world.blocks.map(function (block) { return block.y; }).sort(function (a, b) { return a - b; });
    assert.deepEqual(ys, [0, 18]);
    assert.equal(world.blocks[0].x, 1);
    assert.equal(world.bounds.minX, 1);
    assert.equal(world.bounds.maxX, 1);
    assert.equal(world.skipped, 0);
    const outside = Volume.fromWorld(sections, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, 0);
    assert.equal(outside.blocks.length, 0);
    const far = Volume.fromWorld(sections, { minX: 20, maxX: 22, minZ: 0, maxZ: 2 }, 0);
    assert.equal(far.blocks.length, 0);
    const edge = Buffer.alloc(1 + 4096);
    edge[0] = 1;
    edge[1] = 12;
    const farChunk = Buffer.alloc(1 + 4096);
    farChunk[0] = 1;
    farChunk[1 + ((4 << 8) | (0 << 4) | 0)] = 12;
    const island = new Map();
    island.set('0:0:0', { parts: new Map([[0, edge]]) });
    island.set('0:6:0', { parts: new Map([[0, farChunk]]) });
    const spread = Volume.fromWorld(island, { minX: 0, maxX: 100, minZ: 0, maxZ: 0 }, 0);
    const xs = spread.blocks.map(function (block) { return block.x; });
    assert.equal(spread.bounds.minX, 0);
    assert.equal(spread.bounds.maxX, 100);
    assert.equal(spread.thinned, true);
    assert.ok(xs.indexOf(0) >= 0);
    assert.ok(spread.blocks.some(function (block) { return block.x <= 100 && block.x + block.size > 100; }));
    const row = [];
    for (let i = 0; i < 4; i++) row.push({ x: i, y: 0, z: 0, size: 1, color: '#5f8f3e' });
    const joined = View3D.mesh(row);
    assert.ok(joined.triangles > 0);
    assert.ok(joined.triangles < 24);
    const Shape = require('../src/block-shape');
    assert.equal(Shape.shapeOf('minecraft:oak_stairs'), 'stairs');
    assert.equal(Shape.shapeOf('minecraft:tallgrass'), 'cross');
    assert.equal(Shape.shapeOf('minecraft:fence'), 'fence');
    assert.equal(Shape.shapeOf('minecraft:grass'), 'cube');
    assert.ok(Math.abs(View3D.flyBlocksPerSecond - 7) < 0.001);
    assert.ok(Math.abs(View3D.wheelBlocks - 1.2) < 0.001);
    const Pack = require('../src/pack-textures');
    const packFiles = new Map();
    packFiles.set('blocks.json', Buffer.from(JSON.stringify({
        grass: { textures: { up: 'demo_top', down: 'demo_top', side: 'demo_side' } },
        stone: { textures: 'stone' },
    })));
    packFiles.set('textures/terrain_texture.json', Buffer.from(JSON.stringify({
        texture_data: {
            demo_top: { textures: 'textures/blocks/demo_top' },
            demo_side: { textures: 'textures/blocks/demo_side' },
            stone: { textures: 'textures/blocks/stone' },
        },
    })));
    packFiles.set('textures/blocks/demo_top.png', Buffer.from([1]));
    packFiles.set('textures/blocks/demo_side.png', Buffer.from([2]));
    packFiles.set('textures/blocks/stone.png', Buffer.from([3]));
    packFiles.set('textures/blocks/planks.png', Buffer.from([4]));
    const pack = Pack.index(packFiles);
    const grass = pack.faces('minecraft:grass');
    assert.equal(grass.up, 'textures/blocks/demo_top.png');
    assert.equal(grass.side, 'textures/blocks/demo_side.png');
    assert.ok(pack.bytes(grass.up));
    assert.equal(pack.faces('stone').side, 'textures/blocks/stone.png');
    assert.equal(pack.faces('minecraft:planks').up, 'textures/blocks/planks.png');
    assert.equal(pack.faces('missing'), null);
    const textured = View3D.mesh([
        { x: 0, y: 0, z: 0, size: 1, name: 'minecraft:stone', color: '#888888' },
        { x: 1, y: 0, z: 0, size: 1, name: 'minecraft:stone', color: '#888888' },
    ], function () { return { up: 'top.png', down: 'top.png', side: 'side.png' }; });
    const top = textured.parts.find(function (part) { return part.key === 'top.png'; });
    assert.ok(top && top.uvs && top.uvs.some(function (value) { return value >= 1.9; }));
    const flower = View3D.mesh([
        { x: 3, y: 1, z: 3, size: 1, name: 'minecraft:tallgrass', color: '#44aa44' },
    ], function () { return null; });
    assert.ok(flower.parts.some(function (part) { return part.key === null && part.positions.length > 0; }));
    const walked = View3D.flyDelta(0, 0, { KeyW: true }, 1);
    assert.ok(Math.abs(Math.hypot(walked[0], walked[1], walked[2]) - View3D.flyBlocksPerSecond) < 0.001);
    const rose = View3D.flyDelta(0, 0, { Space: true }, 1);
    assert.ok(Math.abs(rose[1] - View3D.flyBlocksPerSecond) < 0.001);
    const dropped = View3D.flyDelta(0, 0, { ShiftLeft: true }, 1);
    assert.ok(Math.abs(dropped[1] + View3D.flyBlocksPerSecond) < 0.001);
    const slab = View3D.mesh([{ x: 2, y: 5, z: 3, size: 1, name: 'minecraft:stone_slab', color: '#888888' }]);
    let slabMax = -Infinity;
    for (let i = 1; i < slab.positions.length; i += 3) slabMax = Math.max(slabMax, slab.positions[i]);
    assert.ok(slabMax <= 5.5 + 0.001);
    assert.ok(slab.triangles > 0);
    const mesh = View3D.mesh(structure.blocks);
    assert.ok(mesh.triangles > 0);
    assert.equal(mesh.triangles < structure.blocks.length * 12, true);
});
