/* Read-only text index for Bedrock worlds and structures.
 * Field names follow the Bedrock save format documented by the MIT
 * tianji-turn-addon reader. Nothing here rewrites text into translation keys.
 */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? { NBT: require('./nbt'), LevelDB: require('./leveldb') }
        : root.MCBE;
    const api = factory(deps.NBT, deps.LevelDB);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.TextIndex = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT, LevelDB) {
    'use strict';

    const T = NBT.T;
    const CATEGORY = {
        sign: '告示牌',
        book: '成书',
        npc: 'NPC',
        command: '命令',
        container: '容器名',
        item: '物品',
        world: '世界名',
    };

    function isSignId(id) {
        return typeof id === 'string' && /sign$/i.test(id);
    }

    function visible(stored) {
        if (typeof stored !== 'string') return { text: '', rawtext: false };
        const trimmed = stored.trim();
        if (!/^\{\s*"rawtext"/.test(trimmed)) return { text: stored, rawtext: false };
        try {
            const json = JSON.parse(stored);
            if (!json || !Array.isArray(json.rawtext)) return { text: stored, rawtext: false };
            const text = json.rawtext.map(function (part) {
                if (!part || typeof part !== 'object') return '';
                if (typeof part.text === 'string') return part.text;
                if (typeof part.translate === 'string') return part.translate;
                return '';
            }).join('');
            return { text: text || stored, rawtext: true };
        } catch (e) {
            return { text: stored, rawtext: false };
        }
    }

    function worthwhile(text) {
        if (typeof text !== 'string') return false;
        const plain = text.replace(/§./g, '').trim();
        if (!plain) return false;
        if (/^(?:\(+DATA\))?$/.test(plain)) return false;
        if (/^[\w.:-]+$/.test(plain) && /[_:]/.test(plain)) return false;
        return true;
    }

    function coord(compound) {
        const x = NBT.num(compound, 'x');
        const y = NBT.num(compound, 'y');
        const z = NBT.num(compound, 'z');
        if (x == null || y == null || z == null) return null;
        return { x: x, y: y, z: z };
    }

    function posList(compound) {
        const pos = NBT.child(compound, 'Pos');
        if (!pos || pos.t !== T.LIST || pos.v.items.length < 3) return null;
        return {
            x: Math.floor(Number(pos.v.items[0])),
            y: Math.floor(Number(pos.v.items[1])),
            z: Math.floor(Number(pos.v.items[2])),
        };
    }

    function dimName(id) {
        if (id == null) return '';
        if (id === 0) return '主世界';
        if (id === 1) return '下界';
        if (id === 2) return '末地';
        return '维度 ' + id;
    }

    function Index(meta) {
        this.meta = meta;
        this.units = [];
        this.warnings = [];
    }
    Index.prototype.add = function (unit) {
        const shown = visible(unit.stored);
        if (unit.category !== 'command' && unit.category !== 'world' && !worthwhile(shown.text) && !shown.rawtext) return;
        if ((unit.category === 'command' || unit.category === 'world') && !String(unit.stored || '').trim()) return;
        unit.text = shown.text;
        unit.rawtext = shown.rawtext;
        unit.categoryLabel = CATEGORY[unit.category] || unit.category;
        this.units.push(unit);
    };

    function pushSign(index, compound, place) {
        const at = place.coord || coord(compound);
        [['FrontText', '正面'], ['BackText', '反面']].forEach(function (side) {
            const node = NBT.child(compound, side[0]);
            if (!node || node.t !== T.COMPOUND) return;
            const stored = NBT.str(node.v, 'Text') || NBT.str(node.v, 'FilteredText');
            if (!stored) return;
            index.add(Object.assign({ category: 'sign', face: side[1], stored: stored }, place, { coord: at }));
        });
        const legacy = NBT.str(compound, 'Text');
        if (legacy) index.add(Object.assign({ category: 'sign', face: '旧格式', stored: legacy }, place, { coord: at }));
    }

    function walkItem(index, item, place, slotLabel) {
        if (!item || !Array.isArray(item)) return;
        const name = NBT.str(item, 'Name') || '';
        const tag = NBT.child(item, 'tag');
        if (!tag || tag.t !== T.COMPOUND) return;
        const display = NBT.child(tag.v, 'display');
        if (display && display.t === T.COMPOUND) {
            const dn = NBT.str(display.v, 'Name');
            if (dn) index.add(Object.assign({ category: 'item', face: '名称', stored: dn, item: name }, place, { slot: slotLabel }));
            const lore = NBT.child(display.v, 'Lore');
            if (lore && lore.t === T.LIST) {
                lore.v.items.forEach(function (line, i) {
                    const stored = lore.v.et === T.STRING ? line : (line && line.s);
                    if (!stored) return;
                    index.add(Object.assign({ category: 'item', face: '描述 ' + (i + 1), stored: stored, item: name }, place, { slot: slotLabel }));
                });
            }
        }
        const title = NBT.str(tag.v, 'title');
        if (title) index.add(Object.assign({ category: 'book', face: '书名', stored: title, item: name }, place, { slot: slotLabel }));
        const pages = NBT.child(tag.v, 'pages');
        if (pages && pages.t === T.LIST) {
            const written = name === 'minecraft:written_book';
            pages.v.items.forEach(function (page, i) {
                let stored = '';
                if (pages.v.et === T.STRING) stored = page;
                else if (pages.v.et === T.COMPOUND) stored = NBT.str(page, 'text') || '';
                if (!stored) return;
                index.add(Object.assign({
                    category: 'book',
                    face: (written ? '成书' : '书与笔') + '第 ' + (i + 1) + ' 页',
                    stored: stored,
                    item: name,
                }, place, { slot: slotLabel }));
            });
        }
        const nested = NBT.child(tag.v, 'Items');
        if (nested && nested.t === T.LIST && nested.v.et === T.COMPOUND) {
            nested.v.items.forEach(function (inner, i) {
                walkItem(index, inner, place, (slotLabel ? slotLabel + '.' : '') + '内' + i);
            });
        }
    }

    function walkItemsOn(index, compound, place) {
        ['Items', 'Armor', 'Mainhand', 'Offhand', 'ChestItems', 'Inventory', 'EnderChestInventory', 'PlayerUIItems'].forEach(function (field) {
            const list = NBT.child(compound, field);
            if (!list || list.t !== T.LIST || list.v.et !== T.COMPOUND) return;
            list.v.items.forEach(function (item, i) {
                const slot = NBT.child(item, 'Slot');
                walkItem(index, item, place, field + '[' + (slot ? slot.v : i) + ']');
            });
        });
        ['Item', 'item', 'Item1', 'Item2', 'Item3', 'Item4', 'book'].forEach(function (field) {
            const node = NBT.child(compound, field);
            if (node && node.t === T.COMPOUND) walkItem(index, node.v, place, field);
        });
    }

    function walkBlock(index, compound, place) {
        const id = NBT.str(compound, 'id') || '';
        const here = Object.assign({}, place, { block: id, coord: place.coord || coord(compound) });
        if (isSignId(id)) pushSign(index, compound, here);
        if (id === 'CommandBlock') {
            const command = NBT.str(compound, 'Command');
            if (command) index.add(Object.assign({ category: 'command', face: '命令方块', stored: command }, here));
        }
        const custom = NBT.str(compound, 'CustomName');
        if (custom && !isSignId(id)) {
            index.add(Object.assign({
                category: 'container',
                face: id === 'CommandBlock' ? '命令方块名称' : '名称',
                stored: custom,
            }, here));
        }
        walkItemsOn(index, compound, here);
    }

    function walkActor(index, compound, place) {
        const ident = NBT.str(compound, 'identifier') || '';
        const here = Object.assign({}, place, {
            block: ident,
            coord: place.coord || posList(compound) || coord(compound),
        });
        const dim = NBT.num(compound, 'DimensionId');
        if (here.dimension == null && dim != null) here.dimension = dim;
        const npc = ident === 'minecraft:npc' || ['RawtextName', 'InterativeText', 'Actions'].some(function (k) {
            return NBT.str(compound, k) != null;
        });
        if (npc) {
            const name = NBT.str(compound, 'RawtextName') || NBT.str(compound, 'CustomName');
            if (name) index.add(Object.assign({ category: 'npc', face: '名字', stored: name }, here));
            const body = NBT.str(compound, 'InterativeText');
            if (body) index.add(Object.assign({ category: 'npc', face: '正文', stored: body }, here));
            const actions = NBT.str(compound, 'Actions');
            if (actions) {
                try {
                    const parsed = JSON.parse(actions);
                    if (Array.isArray(parsed)) {
                        parsed.forEach(function (action, i) {
                            if (!action || typeof action !== 'object') return;
                            if (action.button_name) index.add(Object.assign({ category: 'npc', face: '按钮 ' + (i + 1), stored: String(action.button_name) }, here));
                            if (Array.isArray(action.data)) {
                                action.data.forEach(function (step, j) {
                                    if (step && step.cmd_line) {
                                        index.add(Object.assign({ category: 'command', face: 'NPC 按钮命令 ' + (i + 1) + '.' + (j + 1), stored: String(step.cmd_line) }, here));
                                    }
                                });
                            }
                        });
                    }
                } catch (e) {
                    index.warnings.push('NPC Actions 不是 JSON，已跳过按钮');
                }
            }
        }
        const command = NBT.str(compound, 'Command');
        if (command) index.add(Object.assign({ category: 'command', face: ident === 'minecraft:command_block_minecart' ? '命令方块矿车' : '命令', stored: command }, here));
        const custom = NBT.str(compound, 'CustomName');
        if (custom && !npc) index.add(Object.assign({ category: 'container', face: '名字', stored: custom }, here));
        walkItemsOn(index, compound, here);
    }

    function structureOrigin(root) {
        const origin = NBT.child(root, 'structure_world_origin');
        if (!origin || origin.t !== T.LIST || origin.v.items.length < 3) return null;
        return { x: origin.v.items[0], y: origin.v.items[1], z: origin.v.items[2] };
    }

    function structureSize(root) {
        const size = NBT.child(root, 'size');
        if (!size || size.t !== T.LIST || size.v.items.length < 3) return null;
        return size.v.items;
    }

    function indexFromPositionKey(key, size) {
        const n = Number(key);
        if (!size || !Number.isFinite(n)) return null;
        const sy = size[1];
        const sz = size[2];
        if (!sy || !sz) return null;
        const x = Math.floor(n / (sy * sz));
        const rem = n % (sy * sz);
        return { x: x, y: Math.floor(rem / sz), z: rem % sz };
    }

    function indexStructureTags(tags, sourceName) {
        const index = new Index({ kind: 'structure', name: sourceName });
        tags.forEach(function (tag) {
            if (tag.t !== T.COMPOUND) return;
            const root = tag.v;
            const structure = NBT.child(root, 'structure');
            if (!structure || structure.t !== T.COMPOUND) return;
            const origin = structureOrigin(root);
            const size = structureSize(root);
            const placeBase = { source: sourceName, origin: origin, dimension: null };
            const entities = NBT.child(structure.v, 'entities');
            if (entities && entities.t === T.LIST && entities.v.et === T.COMPOUND) {
                entities.v.items.forEach(function (entity, i) {
                    walkActor(index, entity, Object.assign({ holder: '结构实体 ' + (i + 1) }, placeBase));
                });
            }
            const palette = NBT.child(structure.v, 'palette');
            const def = palette && palette.t === T.COMPOUND && NBT.child(palette.v, 'default');
            const positions = def && def.t === T.COMPOUND && NBT.child(def.v, 'block_position_data');
            if (positions && positions.t === T.COMPOUND) {
                positions.v.forEach(function (entry) {
                    const data = entry.t === T.COMPOUND && NBT.child(entry.v, 'block_entity_data');
                    if (!data || data.t !== T.COMPOUND) return;
                    const at = coord(data.v) || indexFromPositionKey(entry.n, size);
                    walkBlock(index, data.v, Object.assign({ holder: '结构方块', coord: at }, placeBase));
                });
            }
        });
        return finish(index);
    }

    function chunkInfo(key) {
        if (key.length !== 9 && key.length !== 13) return null;
        const view = new DataView(key.buffer, key.byteOffset, key.byteLength);
        const tag = key[key.length - 1];
        if (tag !== 49 && tag !== 50) return null;
        return {
            tag: tag,
            dimension: key.length === 13 ? view.getInt32(8, true) : 0,
        };
    }

    function startsWith(key, text) {
        if (key.length < text.length) return false;
        for (let i = 0; i < text.length; i++) if (key[i] !== text.charCodeAt(i)) return false;
        return true;
    }

    function classifyKey(key) {
        if (startsWith(key, 'structuretemplate')) return 'structure';
        if (startsWith(key, '~local_player') || startsWith(key, 'player_')) return 'player';
        if (startsWith(key, 'actorprefix')) return 'actor';
        if (startsWith(key, 'map_')) return 'map';
        const chunk = chunkInfo(key);
        if (!chunk) return null;
        return chunk.tag === 49 ? 'block' : 'actor';
    }

    function wantKey(key) {
        return classifyKey(key) != null;
    }

    function indexWorldRecords(records, levelTags, sourceName) {
        const index = new Index({ kind: 'world', name: sourceName });
        const mapKeys = [];
        if (levelTags && levelTags[0] && levelTags[0].t === T.COMPOUND) {
            const name = NBT.str(levelTags[0].v, 'LevelName');
            if (name) index.add({ category: 'world', face: '世界名称', stored: name, source: sourceName, holder: 'level.dat', coord: null, dimension: null });
        }
        records.forEach(function (rec) {
            const kind = classifyKey(rec.key);
            if (kind === 'map') {
                mapKeys.push(rec);
                return;
            }
            if (kind === 'structure') {
                const nested = indexStructureTags(rec.tags, LevelDB.latin1(rec.key).slice('structuretemplate'.length).replace(/^_/, ''));
                nested.units.forEach(function (unit) {
                    unit.holder = '存档结构 ' + nested.name + (unit.holder ? ' / ' + unit.holder : '');
                    index.units.push(unit);
                });
                index.warnings.push.apply(index.warnings, nested.warnings);
                return;
            }
            const info = chunkInfo(rec.key);
            const place = {
                source: sourceName,
                dimension: info ? info.dimension : null,
                holder: kind === 'player' ? '玩家物品栏' : (kind === 'block' ? '方块' : '实体'),
                origin: null,
            };
            rec.tags.forEach(function (tag) {
                if (tag.t !== T.COMPOUND) return;
                if (kind === 'block') walkBlock(index, tag.v, place);
                else walkActor(index, tag.v, place);
            });
        });
        const probe = probeMaps(mapKeys);
        return finish(index, probe);
    }

    function probeMaps(records) {
        let parsed = 0;
        records.forEach(function (rec) {
            try {
                if (rec.value && NBT.readAll(rec.value).length) parsed++;
            } catch (e) { /* 解析不了就只计数，不猜字段 */ }
        });
        return {
            count: records.length,
            parsed: parsed,
            note: records.length
                ? '看到 ' + records.length + ' 条 map_ 记录（其中 ' + parsed + ' 条能读成 NBT）。阶段 1 不摘地图标记上的文字：没有用真实存档核对字段，不猜测格式。'
                : '',
        };
    }

    function finish(index, mapProbe) {
        index.units.forEach(function (unit) {
            const local = unit.coord;
            const origin = unit.origin;
            unit.dimensionLabel = dimName(unit.dimension);
            if (!local) {
                unit.where = unit.holder || '';
                unit.coordText = '';
                return;
            }
            const localText = local.x + ', ' + local.y + ', ' + local.z;
            if (origin) {
                unit.coordText = '结构 ' + localText + '；世界 ' + (origin.x + local.x) + ', ' + (origin.y + local.y) + ', ' + (origin.z + local.z);
            } else {
                unit.coordText = localText;
            }
            unit.where = [unit.holder, unit.block, unit.slot].filter(Boolean).join(' · ');
        });
        return {
            name: index.meta.name,
            kind: index.meta.kind,
            units: index.units,
            warnings: index.warnings,
            mapProbe: mapProbe || { count: 0, parsed: 0, note: '' },
        };
    }

    return { indexStructureTags, indexWorldRecords, wantKey, CATEGORY };
});
