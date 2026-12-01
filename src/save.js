/* Build a new file from edited text. The caller's bytes stay unchanged.
 * LevelDB changes are one appended log batch, then a byte-for-byte reread.
 * A mismatch throws and no archive is produced.
 */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? {
            NBT: require('./nbt'),
            LevelDB: require('./leveldb'),
            Zip: require('./zip'),
            TextIndex: require('./text-index'),
        }
        : root.MCBE;
    const api = factory(deps.NBT, deps.LevelDB, deps.Zip, deps.TextIndex);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.Save = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT, LevelDB, Zip, TextIndex) {
    'use strict';

    const FAIL = '写回核对失败，已中止，不会给出文件';

    function editedName(name) {
        const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        const base = slash >= 0 ? name.slice(slash + 1) : name;
        const dot = base.lastIndexOf('.');
        if (dot <= 0) return base + '-edited';
        return base.slice(0, dot) + '-edited' + base.slice(dot);
    }

    function buildStructure(session) {
        const record = session.record;
        if (!record || !record.dirty) throw new Error('没有修改');
        const bytes = NBT.writeAll(record.tags);
        const again = NBT.writeAll(NBT.readAll(bytes));
        if (!LevelDB.sameBytes(bytes, again)) throw new Error(FAIL);
        return { name: editedName(session.fileName), bytes: bytes, verified: true };
    }

    async function buildWorld(session) {
        const puts = [];
        session.records.forEach(function (rec) {
            if (rec.dirty && rec.key) puts.push({ key: rec.key, value: NBT.writeAll(rec.tags) });
        });
        const outFiles = new Map(session.files);
        if (puts.length) {
            const appended = LevelDB.appendPuts(session.dbFiles, session.dbInfo, puts);
            const check = new Map(session.dbFiles);
            check.set(appended.name, appended.bytes);
            await LevelDB.confirmPuts(check, puts, TextIndex.wantKey);
            outFiles.set(session.rootDir + 'db/' + appended.name, appended.bytes);
        }
        if (session.levelRecord && session.levelRecord.dirty) {
            const body = NBT.writeAll(session.levelRecord.tags);
            const out = new Uint8Array(8 + body.length);
            const view = new DataView(out.buffer);
            view.setInt32(0, session.levelRecord.header || 0, true);
            view.setInt32(4, body.length, true);
            out.set(body, 8);
            const again = NBT.readAll(out.subarray(8));
            const written = NBT.str(again[0].v, 'LevelName');
            const expected = NBT.str(session.levelRecord.tags[0].v, 'LevelName');
            if (written !== expected) throw new Error(FAIL);
            outFiles.set(session.levelPath, out);
            outFiles.set(session.rootDir + 'levelname.txt', new TextEncoder().encode(expected));
        }
        session.files.forEach(function (bytes, name) {
            if (/(^|\/)db\/[^/]+\.ldb$/.test(name) && outFiles.get(name) !== bytes) throw new Error(FAIL);
        });
        if (!puts.length && !(session.levelRecord && session.levelRecord.dirty)) throw new Error('没有修改');
        return { name: editedName(session.fileName), bytes: Zip.pack(outFiles), verified: true };
    }

    async function build(session) {
        if (session.kind === 'structure') return buildStructure(session);
        return buildWorld(session);
    }

    return { build, editedName };
});
