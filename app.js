(function () {
    'use strict';
    const status = document.getElementById('status');
    const summary = document.getElementById('summary');
    const tools = document.getElementById('tools');
    const filters = document.getElementById('filters');
    const q = document.getElementById('q');
    const body = document.querySelector('#list tbody');
    const drop = document.getElementById('drop');
    const fileInput = document.getElementById('file');
    const save = document.getElementById('save');
    let result = null;
    let active = 'all';

    function setStatus(text) { status.textContent = text; }

    function counts(units) {
        const map = new Map();
        units.forEach(function (unit) {
            map.set(unit.categoryLabel, (map.get(unit.categoryLabel) || 0) + 1);
        });
        return map;
    }

    function renderFilters() {
        filters.innerHTML = '';
        const labels = ['全部'].concat(Array.from(counts(result.units).keys()));
        labels.forEach(function (label) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label === '全部' ? '全部 ' + result.units.length : label + ' ' + counts(result.units).get(label);
            button.setAttribute('aria-pressed', String((label === '全部' ? 'all' : label) === active));
            button.addEventListener('click', function () {
                active = label === '全部' ? 'all' : label;
                renderFilters();
                renderRows();
            });
            filters.appendChild(button);
        });
    }

    function visibleUnits() {
        const query = q.value.trim().toLowerCase();
        return result.units.filter(function (unit) {
            if (active !== 'all' && unit.categoryLabel !== active) return false;
            if (!query) return true;
            return [unit.categoryLabel, unit.where, unit.coordText, unit.dimensionLabel, unit.text, unit.face]
                .join('\n').toLowerCase().includes(query);
        }).slice(0, 2000);
    }

    function renderRows() {
        const units = visibleUnits();
        body.replaceChildren();
        if (!result.units.length) {
            const row = document.createElement('tr');
            const cell = document.createElement('td');
            cell.colSpan = 4;
            cell.className = 'empty';
            cell.textContent = '没有找到告示牌、成书、NPC、命令或其它列出的文字。';
            row.appendChild(cell);
            body.appendChild(row);
            return;
        }
        units.forEach(function (unit) {
            const row = document.createElement('tr');
            [unit.categoryLabel + (unit.face ? ' · ' + unit.face : ''), unit.where || '', [unit.dimensionLabel, unit.coordText].filter(Boolean).join(' ')].forEach(function (value) {
                const cell = document.createElement('td');
                cell.textContent = value;
                row.appendChild(cell);
            });
            const textCell = document.createElement('td');
            const input = document.createElement('textarea');
            input.value = unit.text;
            input.setAttribute('aria-label', unit.categoryLabel + ' ' + (unit.face || ''));
            if (unit.edited) input.classList.add('edited');
            const error = document.createElement('div');
            error.className = 'row-error';
            input.addEventListener('change', function () {
                try {
                    result.edit(unit.id, input.value);
                    input.classList.toggle('edited', !!unit.edited);
                    error.textContent = '';
                    refreshSave();
                } catch (e) {
                    error.textContent = e.message || String(e);
                }
            });
            textCell.append(input);
            if (unit.rawtext) {
                const tag = document.createElement('span');
                tag.className = 'tag';
                tag.textContent = 'rawtext';
                textCell.appendChild(tag);
            }
            textCell.appendChild(error);
            row.appendChild(textCell);
            body.appendChild(row);
        });
    }

    function show(indexed) {
        result = indexed;
        active = 'all';
        q.value = '';
        const bits = [indexed.kind === 'structure' ? '结构' : '世界', indexed.name, indexed.units.length + ' 条文字'];
        if (indexed.db) bits.push('数据库键 ' + indexed.db.keys + ' 条');
        summary.hidden = false;
        summary.innerHTML = '';
        const line = document.createElement('p');
        line.textContent = bits.join(' · ') + (indexed.units.length > 2000 ? ' · 表里先显示前 2000 条' : '');
        summary.appendChild(line);
        if (indexed.mapProbe && indexed.mapProbe.note) {
            const note = document.createElement('p');
            note.className = 'note';
            note.textContent = indexed.mapProbe.note;
            summary.appendChild(note);
        }
        indexed.warnings.forEach(function (warning) {
            const note = document.createElement('p');
            note.className = 'note';
            note.textContent = warning;
            summary.appendChild(note);
        });
        tools.hidden = false;
        save.hidden = false;
        refreshSave();
        renderFilters();
        renderRows();
        setStatus('可以改文字。下载前会把写回的数据再读一遍，对不上就不给文件。');
    }

    function refreshSave() {
        const n = result.units.filter(function (unit) { return unit.edited; }).length;
        save.disabled = n === 0;
        save.textContent = n ? '下载改过的副本（' + n + '）' : '下载改过的副本';
    }

    function download(built) {
        const blob = new Blob([built.bytes]);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = built.name;
        link.click();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    }

    async function openFile(file) {
        setStatus('正在读取 ' + file.name + ' …');
        summary.hidden = true;
        tools.hidden = true;
        save.hidden = true;
        body.replaceChildren();
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            show(await MCBE.openBuffer(file.name, bytes));
        } catch (e) {
            setStatus(e.message || String(e));
        }
    }

    save.addEventListener('click', async function () {
        if (!result) return;
        save.disabled = true;
        setStatus('正在写回并核对… 请先备份，不要在游戏开着这份世界时替换。');
        try {
            const built = await result.build();
            download(built);
            setStatus('核对通过，已下载 ' + built.name + '。原文件没有被修改。');
        } catch (e) {
            setStatus(e.message || String(e));
        }
        refreshSave();
    });
    fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) openFile(fileInput.files[0]);
    });
    q.addEventListener('input', function () { if (result) renderRows(); });
    ['dragover', 'dragenter'].forEach(function (name) {
        drop.addEventListener(name, function (event) {
            event.preventDefault();
            drop.classList.add('over');
        });
    });
    ['dragleave', 'drop'].forEach(function (name) {
        drop.addEventListener(name, function (event) {
            event.preventDefault();
            drop.classList.remove('over');
        });
    });
    drop.addEventListener('drop', function (event) {
        const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        if (file) openFile(file);
    });
})();
