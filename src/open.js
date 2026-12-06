/* Open a local .mcworld, .mctemplate, or .mcstructure.
 * build() returns a new file; the bytes passed in are not modified. */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? {
            NBT: require('./nbt'),
            LevelDB: require('./leveldb'),
            Zip: require('./zip'),
            TextIndex: require('./text-index'),
            Save: require('./save'),
            Overview: require('./overview'),
        }
        : root.MCBE;
    const api = factory(deps.NBT, deps.LevelDB, deps.Zip, deps.TextIndex, deps.Save, deps.Overview);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.openBuffer = api.openBuffer;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT, LevelDB, Zip, TextIndex, Save, Overview) {
    'use strict';

    function shortestLevelDat(files) {
        let best = null;
        files.forEach(function (_bytes, name) {
            if (!/(^|\/)level\.dat$/.test(name)) return;
            if (!best || name.length < best.length) best = name;
        });
        return best;
    }

    async function openWorldFiles(files, sourceName, options) {
        const levelPath = shortestLevelDat(files);
        if (!levelPath) throw new Error('没有找到 level.dat，这不是世界存档');
        const rootDir = levelPath.replace(/level\.dat$/, '');
        const dbFiles = new Map();
        files.forEach(function (bytes, name) {
            if (!name.startsWith(rootDir + 'db/')) return;
            const rest = name.slice((rootDir + 'db/').length);
            if (!rest || rest.includes('/')) return;
            dbFiles.set(rest, bytes);
        });
        if (!dbFiles.size) throw new Error('存档里没有 db 文件夹');
        let levelName = sourceName.replace(/\.(mcworld|mctemplate|zip)$/i, '');
        const levelNameFile = files.get(rootDir + 'levelname.txt');
        if (levelNameFile) {
            const text = new TextDecoder().decode(levelNameFile).trim();
            if (text) levelName = text;
        }
        const db = await LevelDB.openDb(dbFiles, TextIndex.wantKey, options);
        const entries = db.entries();
        const records = [];
        for (let i = 0; i < entries.length; i++) {
            if (options && options.signal && options.signal.aborted) throw new Error('已取消');
            if (options && options.onProgress && i % 250 === 0) {
                options.onProgress({
                    stage: '文字',
                    done: i,
                    total: entries.length,
                    keys: db.info.keys,
                    chunks: (db.chunks || []).length,
                });
            }
            if (i % 250 === 0) await new Promise(function (resolve) { setTimeout(resolve, 0); });
            const entry = entries[i];
            const rec = { key: entry.key, value: entry.value, tags: [] };
            if (entry.key.length >= 4 && entry.key[0] === 109 && entry.key[1] === 97 && entry.key[2] === 112 && entry.key[3] === 95) {
                records.push(rec);
                continue;
            }
            try { rec.tags = NBT.readAll(entry.value); }
            catch (e) { rec.error = e.message; }
            records.push(rec);
        }
        if (options && options.onProgress) {
            options.onProgress({
                stage: '文字',
                done: entries.length,
                total: entries.length,
                keys: db.info.keys,
                chunks: (db.chunks || []).length,
            });
        }
        let levelTags = [];
        let headerFromDat = true;
        try {
            levelTags = NBT.readAll(files.get(levelPath).subarray(8));
            if (!levelTags.length) throw new Error('empty');
        } catch (e) {
            try { levelTags = NBT.readAll(files.get(levelPath)); headerFromDat = false; }
            catch (e2) { throw new Error('level.dat 无法解析'); }
        }
        const headerView = new DataView(files.get(levelPath).buffer, files.get(levelPath).byteOffset, Math.min(8, files.get(levelPath).byteLength));
        const levelRecord = { tags: levelTags, dirty: false, key: null, levelDat: true, header: headerFromDat && headerView.byteLength >= 4 ? headerView.getInt32(0, true) : 0 };
        const indexed = TextIndex.indexWorldRecords(records, levelRecord, levelName);
        indexed.files = files;
        indexed.dbFiles = dbFiles;
        indexed.records = records;
        indexed.levelPath = levelPath;
        indexed.rootDir = rootDir;
        indexed.fileName = sourceName;
        indexed.dbInfo = db.info;
        indexed.chunks = db.chunks || [];
        indexed.sections = db.sections || new Map();
        indexed.markers = Overview.markers(levelRecord.tags, records);
        indexed.grid = null;
        indexed.edit = function (id, text) { return TextIndex.edit(indexed.units, id, text); };
        indexed.build = function () { return Save.build(indexed); };
        indexed.db = db.info;
        indexed.warnings = indexed.warnings.concat(records.filter(function (r) { return r.error; }).map(function (r) {
            return '有一条记录无法解析：' + r.error;
        }));
        return indexed;
    }

    async function openBuffer(fileName, bytes, options) {
        if (options && options.signal && options.signal.aborted) throw new Error('已取消');
        if (options && options.onProgress) options.onProgress({ stage: '打开', done: 0, total: null, keys: 0, chunks: 0 });
        const lower = fileName.toLowerCase();
        if (lower.endsWith('.mcstructure')) {
            let tags;
            try { tags = NBT.readAll(bytes); }
            catch (e) { throw new Error('结构文件无法解析'); }
            if (!tags.length) throw new Error('结构文件是空的');
            const name = fileName.replace(/^.*[\\/]/, '').replace(/\.mcstructure$/i, '');
            const record = { tags: tags, dirty: false, key: null };
            const indexed = TextIndex.indexStructureTags(tags, name, record);
            indexed.fileName = fileName.replace(/^.*[\\/]/, '');
            indexed.chunks = [];
            indexed.markers = [];
            indexed.grid = Overview.expandGrid(Overview.structureGrid(tags), indexed.units);
            indexed.structureTags = tags;
            indexed.edit = function (id, text) { return TextIndex.edit(indexed.units, id, text); };
            indexed.build = function () { return Save.build(indexed); };
            return indexed;
        }
        const files = await Zip.unzip(bytes);
        return openWorldFiles(files, fileName.replace(/^.*[\\/]/, ''), options);
    }

    return { openBuffer, openWorldFiles };
});
