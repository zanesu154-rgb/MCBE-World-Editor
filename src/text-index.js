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

    /* Same gate as tianji-turn-addon's world text report (MIT): skip keys,
     * formatting-only marks, numbers, and technical ids. A rawtext/translate
     * JSON blob is still included, because those fields show the key itself. */
    function isLikelyKey(text) {
        if (typeof text !== 'string') return false;
        const plain = text.trim();
        if (!plain || /\s/.test(plain) || plain.includes('§')) return false;
        if (/[぀-ヿ㐀-䶿一-鿿가-힯]/.test(plain)) return false;
        if (!/^[\p{L}\p{N}_\-:]+(\.[\p{L}\p{N}_\-:]+)+$/u.test(plain)) return false;
        if (/^[\d.]+$/.test(plain)) return false;
        if (/\.(png|jpe?g|tga|json|js|mjs|ogg|wav|fsb|mcfunction|lang|material)$/i.test(plain)) return false;
        return plain.split('.').filter(function (seg) { return /\p{L}/u.test(seg); }).length >= 2;
    }

    function isTranslationKey(text) {
        if (typeof text === 'string' && /^\s*%[A-Za-z]/.test(text) && isLikelyKey(text.trim().slice(1))) return true;
        return isLikelyKey(text);
    }

    function isPunctText(text) {
        const plain = String(text).replace(/§./g, '').replace(/\s+/g, '');
        return /^[?!？！.。…‽¿¡~～]{1,12}$/.test(plain) && /[?!？！…‽]|\.\.\./.test(plain);
    }

    function passesGate(text) {
        if (typeof text !== 'string' || isTranslationKey(text)) return false;
        const plain = text.replace(/§./g, '').replace(/@(?:[aeprsvn]|initiator)\b(?:\[[^\]]*\])?/g, ' ').trim();
        if (!(/\p{L}/u.test(plain) || isPunctText(plain))) return false;
        if (/^[\w.:-]+$/.test(plain) && /[_:]/.test(plain)) return false;
        return true;
    }

    /* Display text inside a command, matching the addon world pass:
       title / tellraw / titleraw / say / tell carry player text.
       tp, give, function and the rest do not. */
    const COMMAND_WORDS = {
        execute: 1, title: 1, titleraw: 1, tellraw: 1, say: 1, tell: 1, msg: 1, w: 1, me: 1,
        scoreboard: 1, tp: 1, teleport: 1, give: 1, clear: 1, effect: 1, summon: 1, kill: 1,
        function: 1, setblock: 1, fill: 1, clone: 1, gamemode: 1, gamerule: 1, playsound: 1,
        particle: 1, tag: 1, replaceitem: 1, enchant: 1, xp: 1, weather: 1, time: 1,
        difficulty: 1, spawnpoint: 1, event: 1, dialogue: 1, camera: 1, structure: 1,
        scriptevent: 1, tickingarea: 1, fog: 1, hud: 1, damage: 1, ride: 1, loot: 1,
        schedule: 1, playanimation: 1, inputpermission: 1, ability: 1, music: 1, stopsound: 1,
        testfor: 1, place: 1, spreadplayers: 1, recipe: 1,
    };

    function skipWs(text, index) {
        while (index < text.length && /\s/.test(text[index])) index++;
        return index;
    }

    function readTarget(text, index) {
        if (text[index] === '@') {
            index++;
            while (index < text.length && /[A-Za-z_]/.test(text[index])) index++;
            if (text[index] === '[') {
                let depth = 0;
                for (; index < text.length; index++) {
                    if (text[index] === '[') depth++;
                    else if (text[index] === ']') { depth--; if (!depth) { index++; break; } }
                }
            }
            return index;
        }
        while (index < text.length && !/\s/.test(text[index])) index++;
        return index;
    }

    function isCommandString(text) {
        if (typeof text !== 'string') return false;
        let body = text.trim();
        if (body[0] === '/') body = body.slice(1).trim();
        const word = (body.split(/\s/)[0] || '').toLowerCase();
        return !!COMMAND_WORDS[word];
    }

    function commandBody(cmd) {
        const source = String(cmd);
        let index = skipWs(source, 0);
        if (source[index] === '/') index++;
        for (let guard = 0; guard < 8; guard++) {
            const word = (source.slice(index).split(/\s/)[0] || '').toLowerCase();
            if (word !== 'execute') return { body: source.slice(index), offset: index };
            let depth = 0;
            let inString = false;
            let found = -1;
            for (let at = index + 7; at < source.length; at++) {
                const ch = source[at];
                if (inString) { if (ch === '\\') at++; else if (ch === '"') inString = false; continue; }
                if (ch === '"') { inString = true; continue; }
                if (ch === '[' || ch === '{') depth++;
                else if (ch === ']' || ch === '}') depth--;
                else if (depth === 0 && /\s/.test(source[at - 1] || ' ') && source.slice(at, at + 3).toLowerCase() === 'run' && /\s/.test(source[at + 3] || ' ')) {
                    found = at + 3;
                    break;
                }
            }
            if (found < 0) return null;
            index = skipWs(source, found);
            if (source[index] === '/') index++;
        }
        return null;
    }

    function commandMessage(cmd) {
        if (!isCommandString(cmd)) return null;
        const located = commandBody(cmd);
        if (!located) return null;
        const body = located.body;
        const offset = located.offset;
        const wordEnd = body.search(/\s/);
        const kw = (wordEnd < 0 ? body : body.slice(0, wordEnd)).toLowerCase();
        let index = wordEnd < 0 ? body.length : skipWs(body, wordEnd);
        function pack(text, textAt, write) {
            const shown = String(text).replace(/\s+$/, '');
            if (!shown) return null;
            const abs = offset + textAt;
            return {
                text: shown,
                write: write || function (next) { return cmd.slice(0, abs) + next + cmd.slice(abs + shown.length); },
            };
        }
        if (kw === 'title') {
            const targetEnd = readTarget(body, index);
            index = skipWs(body, targetEnd);
            const subEnd = body.slice(index).search(/\s/);
            const sub = (subEnd < 0 ? body.slice(index) : body.slice(index, index + subEnd)).toLowerCase();
            if (sub !== 'title' && sub !== 'subtitle' && sub !== 'actionbar') return null;
            const textAt = skipWs(body, index + sub.length);
            const text = body.slice(textAt);
            if (!text.trim() || text.trim()[0] === '{') return null;
            return pack(text, textAt);
        }
        if (kw === 'say' || kw === 'me') return pack(body.slice(index), index);
        if (kw === 'tell' || kw === 'msg' || kw === 'w') {
            const targetEnd = readTarget(body, index);
            const textAt = skipWs(body, targetEnd);
            return pack(body.slice(textAt), textAt);
        }
        if (kw === 'tellraw' || kw === 'titleraw') {
            const targetEnd = readTarget(body, index);
            index = skipWs(body, targetEnd);
            if (kw === 'titleraw') {
                const subEnd = body.slice(index).search(/\s/);
                const sub = (subEnd < 0 ? body.slice(index) : body.slice(index, index + subEnd)).toLowerCase();
                if (sub !== 'title' && sub !== 'subtitle' && sub !== 'actionbar') return null;
                index = skipWs(body, index + sub.length);
            }
            const jsonText = body.slice(index).trim();
            let data;
            try { data = JSON.parse(jsonText); } catch (e) { return null; }
            const nodes = data && Array.isArray(data.rawtext) ? data.rawtext.filter(function (part) {
                return part && typeof part.text === 'string' && part.text.trim();
            }) : [];
            if (nodes.length !== 1) return null;
            const text = nodes[0].text;
            const abs = offset + index;
            const jsonEnd = abs + jsonText.length;
            return {
                text: text,
                write: function (next) {
                    nodes[0].text = next;
                    return cmd.slice(0, abs) + JSON.stringify(data) + cmd.slice(jsonEnd);
                },
            };
        }
        if (kw === 'scoreboard') {
            const match = /^objectives\s+add\s+\S+\s+\S+\s+(.+)$/i.exec(body.slice(index));
            if (!match) return null;
            return { text: match[1].replace(/^"|"$/g, '').trim(), write: null };
        }
        return null;
    }

    function needsLocalization(text, category) {
        if (category === 'command' || isCommandString(text)) {
            const message = commandMessage(text);
            if (!message || message.write) return false;
            return passesGate(message.text);
        }
        if (category === 'sign' || category === 'npc') return false;
        return passesGate(text);
    }

    function markLiteral(unit) {
        if (unit.langKey || unit.category === 'sign' || unit.category === 'npc' || unit.face === '命令方块名称') {
            unit.needsLocalization = false;
            return;
        }
        if (unit.category === 'book' && /^成书第/.test(unit.face || '')) {
            unit.needsLocalization = false;
            return;
        }
        if (unit.category === 'command') {
            const message = commandMessage(unit.stored);
            unit.needsLocalization = !!(message && !message.write && passesGate(message.text));
            return;
        }
        unit.needsLocalization = passesGate(visible(unit.stored).text);
    }

    function langBase(unit) {
        const coord = unit.coord || { x: 'x', y: 'y', z: 'z' };
        const dim = unit.dimension == null ? 'd' : String(unit.dimension);
        let face = 'text';
        if (unit.category === 'sign') face = unit.face === '反面' ? 'back' : unit.face === '旧格式' ? 'legacy' : 'front';
        else if (unit.category === 'book') {
            const page = /第\s*(\d+)\s*页/.exec(unit.face || '');
            face = page ? 'p' + page[1] : 'page';
        } else if (unit.category === 'npc') {
            if (unit.face === '名字') face = 'name';
            else if (unit.face === '正文') face = 'text';
            else {
                const button = /按钮\s*(\d+)/.exec(unit.face || '');
                face = button ? 'button' + button[1] : 'text';
            }
        }
        return 'world.' + unit.category + '.' + dim + '_' + coord.x + '_' + coord.y + '_' + coord.z + '.' + face;
    }

    function langSpec(unit) {
        if (unit.category === 'command') {
            const message = commandMessage(unit.stored);
            if (!message || !message.write || !passesGate(message.text)) return null;
            return { value: message.text };
        }
        const keyed = unit.category === 'sign'
            || (unit.category === 'book' && /^成书第/.test(unit.face || ''))
            || (unit.category === 'npc' && unit.face !== '命令');
        if (!keyed) return null;
        const shown = visible(unit.stored).text;
        if (!passesGate(shown)) return null;
        return { value: shown };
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
        unit.needsLocalization = needsLocalization(unit.stored, unit.category);
        unit.categoryLabel = CATEGORY[unit.category] || unit.category;
        this.units.push(unit);
    };

    function bindField(field, record) {
        return function (next) { field.v = next; record.dirty = true; };
    }

    function stringField(compound, name) {
        const field = NBT.child(compound, name);
        return field && field.t === T.STRING ? field : null;
    }

    function pushSign(index, compound, place) {
        const at = place.coord || coord(compound);
        [['FrontText', '正面'], ['BackText', '反面']].forEach(function (side) {
            const node = NBT.child(compound, side[0]);
            if (!node || node.t !== T.COMPOUND) return;
            const field = stringField(node.v, 'Text') || stringField(node.v, 'FilteredText');
            if (!field) return;
            index.add(Object.assign({ category: 'sign', face: side[1], stored: field.v, setStored: bindField(field, place.record) }, place, { coord: at }));
        });
        const legacy = stringField(compound, 'Text');
        if (legacy) index.add(Object.assign({ category: 'sign', face: '旧格式', stored: legacy.v, setStored: bindField(legacy, place.record) }, place, { coord: at }));
    }

    function walkItem(index, item, place, slotLabel) {
        if (!item || !Array.isArray(item)) return;
        const name = NBT.str(item, 'Name') || '';
        const tag = NBT.child(item, 'tag');
        if (!tag || tag.t !== T.COMPOUND) return;
        const display = NBT.child(tag.v, 'display');
        if (display && display.t === T.COMPOUND) {
            const nameField = stringField(display.v, 'Name');
            if (nameField) index.add(Object.assign({ category: 'item', face: '名称', stored: nameField.v, setStored: bindField(nameField, place.record), item: name }, place, { slot: slotLabel }));
            const lore = NBT.child(display.v, 'Lore');
            if (lore && lore.t === T.LIST && lore.v.et === T.STRING) {
                lore.v.items.forEach(function (line, i) {
                    if (!line) return;
                    index.add(Object.assign({
                        category: 'item',
                        face: '描述 ' + (i + 1),
                        stored: line,
                        setStored: function (next) { lore.v.items[i] = next; place.record.dirty = true; },
                        item: name,
                    }, place, { slot: slotLabel }));
                });
            }
        }
        const title = stringField(tag.v, 'title');
        if (title) index.add(Object.assign({ category: 'book', face: '书名', stored: title.v, setStored: bindField(title, place.record), limit: 'title', item: name }, place, { slot: slotLabel }));
        const pages = NBT.child(tag.v, 'pages');
        if (pages && pages.t === T.LIST) {
            const written = name === 'minecraft:written_book';
            pages.v.items.forEach(function (page, i) {
                let stored = '';
                let setStored = null;
                if (pages.v.et === T.STRING) {
                    stored = page;
                    setStored = function (next) { pages.v.items[i] = next; place.record.dirty = true; };
                } else if (pages.v.et === T.COMPOUND) {
                    const field = stringField(page, 'text');
                    if (!field) return;
                    stored = field.v;
                    setStored = bindField(field, place.record);
                }
                if (!stored) return;
                index.add(Object.assign({
                    category: 'book',
                    face: (written ? '成书' : '书与笔') + '第 ' + (i + 1) + ' 页',
                    stored: stored,
                    setStored: setStored,
                    limit: 'page',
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
        const command = stringField(compound, 'Command');
        if (id === 'CommandBlock' && command) {
            index.add(Object.assign({ category: 'command', face: '命令方块', stored: command.v, setStored: bindField(command, here.record) }, here));
        }
        const custom = stringField(compound, 'CustomName');
        if (custom && !isSignId(id)) {
            index.add(Object.assign({
                category: 'container',
                face: id === 'CommandBlock' ? '命令方块名称' : '名称',
                stored: custom.v,
                setStored: bindField(custom, here.record),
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
            const nameField = stringField(compound, 'RawtextName') || stringField(compound, 'CustomName');
            if (nameField) index.add(Object.assign({ category: 'npc', face: '名字', stored: nameField.v, setStored: bindField(nameField, here.record) }, here));
            const body = stringField(compound, 'InterativeText');
            if (body) index.add(Object.assign({ category: 'npc', face: '正文', stored: body.v, setStored: bindField(body, here.record) }, here));
            const actions = stringField(compound, 'Actions');
            if (actions) {
                try {
                    const parsed = JSON.parse(actions.v);
                    if (Array.isArray(parsed)) {
                        const write = function () { actions.v = JSON.stringify(parsed); here.record.dirty = true; };
                        parsed.forEach(function (action, i) {
                            if (!action || typeof action !== 'object') return;
                            if (action.button_name) {
                                index.add(Object.assign({
                                    category: 'npc',
                                    face: '按钮 ' + (i + 1),
                                    stored: String(action.button_name),
                                    setStored: function (next) { parsed[i].button_name = next; write(); },
                                }, here));
                            }
                            if (Array.isArray(action.data)) {
                                action.data.forEach(function (step, j) {
                                    if (step && step.cmd_line) {
                                        index.add(Object.assign({
                                            category: 'command',
                                            face: 'NPC 按钮命令 ' + (i + 1) + '.' + (j + 1),
                                            stored: String(step.cmd_line),
                                            setStored: function (next) { parsed[i].data[j].cmd_line = next; write(); },
                                        }, here));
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
        const command = stringField(compound, 'Command');
        if (command) index.add(Object.assign({ category: 'command', face: ident === 'minecraft:command_block_minecart' ? '命令方块矿车' : '命令', stored: command.v, setStored: bindField(command, here.record) }, here));
        const custom = stringField(compound, 'CustomName');
        if (custom && !npc) index.add(Object.assign({ category: 'container', face: '名字', stored: custom.v, setStored: bindField(custom, here.record) }, here));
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

    function indexStructureTags(tags, sourceName, record) {
        record = record || { tags: tags, dirty: false, key: null };
        const index = new Index({ kind: 'structure', name: sourceName });
        tags.forEach(function (tag) {
            if (tag.t !== T.COMPOUND) return;
            const root = tag.v;
            const structure = NBT.child(root, 'structure');
            if (!structure || structure.t !== T.COMPOUND) return;
            const origin = structureOrigin(root);
            const size = structureSize(root);
            const placeBase = { source: sourceName, origin: origin, dimension: null, record: record };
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
        const result = finish(index);
        result.record = record;
        return result;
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

    function levelRecordOf(levelTags) {
        if (levelTags && levelTags.levelDat) return levelTags;
        return { tags: levelTags || [], dirty: false, key: null, levelDat: true, header: 0 };
    }

    function indexWorldRecords(records, levelTags, sourceName) {
        const index = new Index({ kind: 'world', name: sourceName });
        const levelRecord = levelRecordOf(levelTags);
        const mapKeys = [];
        if (levelRecord.tags[0] && levelRecord.tags[0].t === T.COMPOUND) {
            const field = stringField(levelRecord.tags[0].v, 'LevelName');
            if (field) {
                index.add({
                    category: 'world',
                    face: '世界名称',
                    stored: field.v,
                    setStored: bindField(field, levelRecord),
                    source: sourceName,
                    holder: 'level.dat',
                    coord: null,
                    dimension: null,
                    record: levelRecord,
                });
            }
        }
        records.forEach(function (rec) {
            const kind = classifyKey(rec.key);
            if (kind === 'map') {
                mapKeys.push(rec);
                return;
            }
            if (kind === 'structure') {
                const nested = indexStructureTags(rec.tags, LevelDB.latin1(rec.key).slice('structuretemplate'.length).replace(/^_/, ''), rec);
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
                record: rec,
            };
            rec.tags.forEach(function (tag) {
                if (tag.t !== T.COMPOUND) return;
                if (kind === 'block') walkBlock(index, tag.v, place);
                else walkActor(index, tag.v, place);
            });
        });
        const probe = probeMaps(mapKeys);
        const result = finish(index, probe);
        result.levelRecord = levelRecord;
        return result;
    }

    function storeEdited(previous, next) {
        if (typeof previous !== 'string' || !/^\s*\{/.test(previous) || !/"rawtext"/.test(previous)) return next;
        let json;
        try { json = JSON.parse(previous); } catch (e) { return next; }
        if (!json || !Array.isArray(json.rawtext)) return next;
        const parts = json.rawtext.filter(function (part) {
            return part && (typeof part.text === 'string' || typeof part.translate === 'string');
        });
        if (parts.length !== 1) throw new Error('这段文字有多段 rawtext，为避免拆开格式，这次没有写入');
        if (typeof parts[0].text === 'string') parts[0].text = next;
        else parts[0].translate = next;
        return JSON.stringify(json);
    }

    function chars(text) { return Array.from(text).length; }

    function assertLimit(unit, text) {
        if (unit.limit === 'title' && chars(text) > 16) throw new Error('书名最多 16 个字符');
        if (unit.limit === 'page' && (chars(text) > 256 || text.split('\n').length > 14)) {
            throw new Error('成书每页最多 256 个字符、14 行');
        }
    }

    function edit(units, id, text) {
        const unit = units.find(function (item) { return item.id === id; });
        if (!unit || !unit.setStored) throw new Error('这条不能修改');
        if (text === unit.text) return unit;
        assertLimit(unit, text);
        const stored = storeEdited(unit.stored, text);
        unit.setStored(stored);
        unit.stored = stored;
        const shown = visible(stored);
        unit.text = shown.text;
        unit.rawtext = shown.rawtext;
        if (unit.langKey) {
            if (unit.category === 'command') {
                const message = commandMessage(stored);
                if (message) unit.langValue = message.text;
            } else unit.langValue = shown.text;
        }
        markLiteral(unit);
        unit.edited = true;
        return unit;
    }

    function applyLang(units, key, value) {
        const unit = units.find(function (item) { return item.langKey === key; });
        if (!unit) return false;
        if (unit.category === 'command') {
            const message = commandMessage(unit.stored);
            if (!message || !message.write) throw new Error('这条命令的文字换不回去');
            const stored = message.write(value);
            unit.setStored(stored);
            unit.stored = stored;
            const shown = visible(stored);
            unit.text = shown.text;
            unit.rawtext = shown.rawtext;
            unit.langValue = value;
            markLiteral(unit);
            unit.edited = true;
            return true;
        }
        edit(units, unit.id, value);
        unit.langValue = unit.text;
        return true;
    }

    function escapeLang(value) {
        return String(value).replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
    }

    function unescapeLang(value) {
        return String(value).replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
    }

    function langFile(units) {
        const lines = units.filter(function (unit) { return unit.langKey; }).map(function (unit) {
            return unit.langKey + '=' + escapeLang(unit.langValue);
        });
        return lines.join('\n') + (lines.length ? '\n' : '');
    }

    function parseLang(text) {
        const rows = [];
        String(text).split(/\r?\n/).forEach(function (line) {
            const trimmed = line.trim();
            if (!trimmed || trimmed[0] === '#') return;
            const eq = line.indexOf('=');
            if (eq <= 0) return;
            rows.push({ key: line.slice(0, eq).trim(), value: unescapeLang(line.slice(eq + 1)) });
        });
        return rows;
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
        index.units.forEach(function (unit, i) {
            unit.id = i;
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
        const used = Object.create(null);
        index.units.forEach(function (unit) {
            const spec = langSpec(unit);
            if (!spec) return;
            let key = langBase(unit);
            let n = 2;
            while (used[key]) { key = langBase(unit) + '_' + n; n++; }
            used[key] = true;
            unit.langKey = key;
            unit.langValue = spec.value;
        });
        index.units.forEach(markLiteral);
        return {
            name: index.meta.name,
            kind: index.meta.kind,
            units: index.units,
            warnings: index.warnings,
            mapProbe: mapProbe || { count: 0, parsed: 0, note: '' },
        };
    }

    return {
        indexStructureTags, indexWorldRecords, wantKey, edit, isTranslationKey, needsLocalization,
        commandMessage, applyLang, langFile, parseLang, CATEGORY,
    };
});
