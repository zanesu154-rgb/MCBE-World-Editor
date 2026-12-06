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
    const cancel = document.getElementById('cancel');
    const progressWrap = document.getElementById('progress-wrap');
    const loadProgress = document.getElementById('load-progress');
    const progressLabel = document.getElementById('progress-label');
    const save = document.getElementById('save');
    const view = document.getElementById('view');
    const editor = document.getElementById('editor');
    const mapViewport = document.getElementById('map-viewport');
    const caption = document.getElementById('view-caption');
    const dims = document.getElementById('dims');
    const clearFocus = document.getElementById('clear-focus');
    const gridToggle = document.getElementById('grid-toggle');
    const rowEditor = document.getElementById('row-editor');
    const rowEditorMeta = document.getElementById('row-editor-meta');
    const rowEditorText = document.getElementById('row-editor-text');
    const rowEditorSave = document.getElementById('row-editor-save');
    const rowEditorClose = document.getElementById('row-editor-close');
    const rowEditorError = document.getElementById('row-editor-error');
    const langOpen = document.getElementById('lang-open');
    const langWindow = document.getElementById('lang-window');
    const langEditor = document.getElementById('lang-editor');
    const langApply = document.getElementById('lang-apply');
    const langExport = document.getElementById('lang-export');
    const langFile = document.getElementById('lang-file');
    const langClose = document.getElementById('lang-close');
    const mode2d = document.getElementById('mode-2d');
    const mode3d = document.getElementById('mode-3d');
    const packFile = document.getElementById('pack-file');
    const view3dCanvas = document.getElementById('view3d');
    const canvas = document.getElementById('map');
    const gridCanvas = document.getElementById('map-grid');
    const hover = document.getElementById('hover');
    const markerName = document.getElementById('marker-name');
    const markerX = document.getElementById('marker-x');
    const markerZ = document.getElementById('marker-z');
    const markerAdd = document.getElementById('marker-add');
    const markerQuery = document.getElementById('marker-q');
    const markerList = document.getElementById('marker-list');
    const pngView = document.getElementById('png-view');
    const selectModeButton = document.getElementById('select-mode');
    const pngSelection = document.getElementById('png-selection');
    const clearSelectionButton = document.getElementById('clear-selection');
    const csvButton = document.getElementById('csv');
    let result = null;
    let active = 'all';
    let hits = [];
    let userMarkers = [];
    let openUnitId = null;
    let gridOn = true;
    let selectMode = false;
    let exportRect = null;
    try { gridOn = MCBE.View.gridShown(localStorage.getItem('mcbe-show-grid')); } catch (e) { gridOn = true; }

    function setStatus(text) { status.textContent = text; }

    function showProgress(info) {
        progressWrap.hidden = false;
        progressLabel.textContent = MCBE.LevelDB.describeProgress(info || {});
        if (!info || info.total == null) loadProgress.removeAttribute('value');
        else {
            loadProgress.max = info.total || 1;
            loadProgress.value = info.done || 0;
        }
    }

    function hideProgress() { progressWrap.hidden = true; }

    function counts(units) {
        const map = new Map();
        units.forEach(function (unit) {
            map.set(unit.categoryLabel, (map.get(unit.categoryLabel) || 0) + 1);
        });
        return map;
    }

    function renderFilters() {
        filters.innerHTML = '';
        const labels = ['全部', '需要汉化'].concat(Array.from(counts(result.units).keys()));
        const needsCount = result.units.filter(function (unit) { return unit.needsLocalization; }).length;
        labels.forEach(function (label) {
            const button = document.createElement('button');
            button.type = 'button';
            const key = label === '全部' ? 'all' : label === '需要汉化' ? 'needs' : label;
            if (label === '全部') button.textContent = '全部 ' + result.units.length;
            else if (label === '需要汉化') button.textContent = '需要汉化 ' + needsCount;
            else button.textContent = label + ' ' + counts(result.units).get(label);
            button.setAttribute('aria-pressed', String(key === active));
            button.addEventListener('click', function () {
                active = key;
                renderFilters();
                renderRows();
            });
            filters.appendChild(button);
        });
    }

    function visibleUnits() {
        const query = q.value.trim().toLowerCase();
        return result.units.filter(function (unit) {
            if (active === 'needs' && !unit.needsLocalization) return false;
            if (active !== 'all' && active !== 'needs' && unit.categoryLabel !== active) return false;
            if (result.focus && result.focus.kind === 'cell') {
                if (!unit.coord || unit.coord.x !== result.focus.x || unit.coord.z !== result.focus.z) return false;
                if (result.focus.dim != null && unit.dimension != null && unit.dimension !== result.focus.dim) return false;
            }
            if (result.focus && result.focus.kind === 'chunk') {
                if (!unit.coord) return false;
                if (Math.floor(unit.coord.x / 16) !== result.focus.cx || Math.floor(unit.coord.z / 16) !== result.focus.cz) return false;
                if (unit.dimension != null && unit.dimension !== result.focus.dim) return false;
            }
            if (exportRect && !unitInSelection(unit)) return false;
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
            cell.textContent = result.focus ? '这一格没有列出的文字。' : '没有找到告示牌、成书、NPC、命令或其它列出的文字。';
            row.appendChild(cell);
            body.appendChild(row);
            return;
        }
        units.forEach(function (unit) {
            const row = document.createElement('tr');
            row.dataset.id = unit.id;
            if (rowMatchesFocus(unit)) row.classList.add('row-selected');
            if (unit.id === openUnitId) row.classList.add('row-open');
            [unit.categoryLabel + (unit.face ? ' · ' + unit.face : ''), unit.where || '', [unit.dimensionLabel, unit.coordText].filter(Boolean).join(' ')].forEach(function (value) {
                const cell = document.createElement('td');
                cell.textContent = value;
                row.appendChild(cell);
            });
            const textCell = document.createElement('td');
            const preview = document.createElement('div');
            preview.className = 'cell-preview' + (unit.edited ? ' edited' : '');
            preview.textContent = unit.text;
            textCell.appendChild(preview);
            if (unit.rawtext) {
                const tag = document.createElement('span');
                tag.className = 'tag';
                tag.textContent = 'rawtext';
                textCell.appendChild(tag);
            }
            row.appendChild(textCell);
            row.addEventListener('click', function () { openEditor(unit); });
            body.appendChild(row);
        });
        const selected = body.querySelector('.row-selected');
        if (selected) selected.scrollIntoView({ block: 'nearest' });
    }

    function openEditor(unit) {
        openUnitId = unit.id;
        rowEditor.hidden = false;
        rowEditorMeta.textContent = [unit.categoryLabel, unit.face, unit.where, unit.dimensionLabel, unit.coordText].filter(Boolean).join(' · ');
        rowEditorText.value = unit.text;
        const command = unit.category === 'command';
        rowEditorText.classList.toggle('command-line', command);
        rowEditorText.wrap = command ? 'off' : 'soft';
        rowEditorError.textContent = '';
        body.querySelectorAll('tr').forEach(function (row) {
            row.classList.toggle('row-open', row.dataset.id === unit.id);
        });
        rowEditor.scrollIntoView({ block: 'nearest' });
    }

    function closeEditor() {
        openUnitId = null;
        rowEditor.hidden = true;
        rowEditorText.value = '';
        rowEditorError.textContent = '';
        body.querySelectorAll('tr.row-open').forEach(function (row) { row.classList.remove('row-open'); });
    }

    function saveOpenEditor() {
        if (!result || !openUnitId) return;
        const unit = result.units.find(function (item) { return item.id === openUnitId; });
        if (!unit) return;
        try {
            result.edit(unit.id, rowEditorText.value);
            rowEditorError.textContent = '';
            refreshSave();
            renderRows();
            openEditor(unit);
        } catch (e) {
            rowEditorError.textContent = e.message || String(e);
        }
    }

    let view3d = null;
    let packIndex = null;
    let packImages = new Map();

    function setFlatView() {
        mapViewport.classList.remove('mode-3d');
        view3dCanvas.hidden = true;
        if (view3d) view3d.stop();
        mode2d.setAttribute('aria-pressed', 'true');
        mode3d.setAttribute('aria-pressed', 'false');
    }

    async function showSolidView() {
        if (!result) return;
        let volume;
        if (result.grid) {
            volume = MCBE.Volume.fromStructure(result.structureTags || []);
            if (exportRect) volume = clipVolumeToRect(volume, exportRect);
        } else {
            const bounds = exportRect || currentViewRect();
            if (!bounds) return;
            showProgress({ stage: '三维', done: 0, total: 1 });
            progressLabel.textContent = '正在生成三维网格…';
            volume = await MCBE.Volume.fromWorldAsync(result.sections || new Map(), bounds, result.dim, function (done, total) {
                progressWrap.hidden = false;
                loadProgress.max = total || 1;
                loadProgress.value = done || 0;
                progressLabel.textContent = '正在生成三维网格：' + done + ' / ' + total + ' 个区块';
            });
            hideProgress();
        }
        const packView = !volume.thinned && packIndex ? await texturesFor(volume.blocks) : null;
        mapViewport.classList.add('mode-3d');
        view3dCanvas.hidden = false;
        mode2d.setAttribute('aria-pressed', 'false');
        mode3d.setAttribute('aria-pressed', 'true');
        if (!view3d) view3d = MCBE.View3D.mount(view3dCanvas);
        if (!view3d) {
            setStatus('这台浏览器没有可用的 WebGL，三维视图打不开。二维地图还在。');
            setFlatView();
            return;
        }
        view3d.show(volume.blocks, packView);
        const box = volume.bounds;
        const where = exportRect ? '框选' : (result.grid ? '结构' : '当前视口');
        let message = '三维' + where + '：X ' + box.minX + '–' + box.maxX + '，Y ' + box.minY + '–' + box.maxY + '，Z ' + box.minZ + '–' + box.maxZ + '。画出 ' + volume.blocks.length + ' 个非空气方块。';
        if (volume.thinned) message += '范围太大，用简化实心网格，每 ' + volume.stepX + ' 格一块，相邻的块连在一起。贴图不会铺到这块简化网格上。';
        else if (packView) message += '小范围使用方块外形，贴图已打开（' + packView.used + ' 张）。没有对应贴图的面仍是方块颜色。';
        else message += '小范围使用方块外形，表面是方块颜色。选择自己的资源包后可以贴上贴图。';
        if (volume.skipped) message += '超过上限，跳过了 ' + volume.skipped + ' 个方块。';
        message += '点画面锁定鼠标。WASD 移动，空格上升，Shift 下降，滚轮前进后退，Esc 放开鼠标。';
        setStatus(message);
    }

    function clipVolumeToRect(volume, rect) {
        const blocks = volume.blocks.filter(function (block) {
            return block.x >= rect.minX && block.x <= rect.maxX && block.z >= rect.minZ && block.z <= rect.maxZ;
        });
        let minY = 0;
        let maxY = 0;
        blocks.forEach(function (block, index) {
            if (!index || block.y < minY) minY = block.y;
            if (!index || block.y > maxY) maxY = block.y;
        });
        return {
            blocks: blocks,
            skipped: volume.skipped,
            thinned: volume.thinned,
            stepX: volume.stepX,
            stepZ: volume.stepZ,
            bounds: { minX: rect.minX, maxX: rect.maxX, minZ: rect.minZ, maxZ: rect.maxZ, minY: minY, maxY: maxY },
        };
    }

    function show(indexed) {
        setFlatView();
        result = indexed;
        result.focus = null;
        result.dim = 0;
        active = 'all';
        q.value = '';
        closeEditor();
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
        editor.hidden = false;
        save.hidden = false;
        indexed.mapTransforms = new Map();
        indexed.dimViews = new Map();
        try { userMarkers = MCBE.Markers.forFile(localStorage, indexed.fileName || indexed.name); }
        catch (e) { userMarkers = []; }
        renderMarkers();
        refreshSave();
        renderFilters();
        renderRows();
        const coloring = drawView();
        if (coloring && coloring.then) {
            setStatus('文字已经列出，可以先看、先改。地表还在绘制。');
            return coloring;
        }
        finishLoad();
    }

    function finishLoad() {
        hideProgress();
        if (readController) readController = null;
        if (mapViewport.classList.contains('mode-3d')) return;
        setStatus('可以改文字。下载前会把写回的数据再读一遍，对不上就不给文件。');
    }

    function mapKey() {
        return result && result.grid ? 'structure' : result.dim;
    }

    function transformFor(key) {
        if (!result.mapTransforms) result.mapTransforms = new Map();
        if (!result.mapTransforms.has(key)) result.mapTransforms.set(key, { scale: 1, x: 0, y: 0 });
        return result.mapTransforms.get(key);
    }

    function applyMapTransform() {
        if (!result) return;
        const t = transformFor(mapKey());
        canvas.style.transform = 'translate(' + t.x + 'px,' + t.y + 'px) scale(' + t.scale + ')';
        paintGrid();
    }

    function paintGrid() {
        if (!gridCanvas || !mapViewport) return;
        const width = mapViewport.clientWidth;
        const height = mapViewport.clientHeight;
        if (gridCanvas.width !== width) gridCanvas.width = width;
        if (gridCanvas.height !== height) gridCanvas.height = height;
        const ctx = gridCanvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        if (gridOn && result && result.viewMap && result.viewMap.mode === 'world' && width >= 2 && height >= 2) drawChunkGrid();
        paintExportRect();
    }

    function drawChunkGrid() {
        const width = gridCanvas.width;
        const height = gridCanvas.height;
        const ctx = gridCanvas.getContext('2d');
        if (!result || !result.viewMap) return;
        const map = result.viewMap;
        const t = transformFor(mapKey());
        const scale = t.scale || 1;
        const plan = MCBE.View.gridForZoom(map.block * scale);
        const x0 = (0 - t.x) / scale;
        const x1 = (width - t.x) / scale;
        const y0 = (0 - t.y) / scale;
        const y1 = (height - t.y) / scale;
        ctx.lineWidth = plan.screenWeight;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        strokeWorldLines(ctx, map, t, plan.chunkStep * 16, x0, x1, y0, y1, width, height);
        ctx.stroke();
        if (!plan.blockGrid) return;
        ctx.lineWidth = plan.blockWeight;
        ctx.strokeStyle = 'rgba(28, 25, 21, 0.28)';
        ctx.beginPath();
        strokeWorldLines(ctx, map, t, 1, x0, x1, y0, y1, width, height);
        ctx.stroke();
    }

    function strokeWorldLines(ctx, map, t, stepBlocks, x0, x1, y0, y1, width, height) {
        const scale = t.scale || 1;
        const originX = map.minX * 16;
        const originZ = map.minZ * 16;
        const limitX = originX + x1 / map.block;
        const limitZ = originZ + y1 / map.block;
        for (let blockX = alignedStart(originX, x0 / map.block, stepBlocks); blockX <= limitX; blockX += stepBlocks) {
            const screenX = Math.round(t.x + (blockX - originX) * map.block * scale) + 0.5;
            if (screenX < -2 || screenX > width + 2) continue;
            ctx.moveTo(screenX, 0);
            ctx.lineTo(screenX, height);
        }
        for (let blockZ = alignedStart(originZ, y0 / map.block, stepBlocks); blockZ <= limitZ; blockZ += stepBlocks) {
            const screenY = Math.round(t.y + (blockZ - originZ) * map.block * scale) + 0.5;
            if (screenY < -2 || screenY > height + 2) continue;
            ctx.moveTo(0, screenY);
            ctx.lineTo(width, screenY);
        }
    }

    function alignedStart(origin, viewOffsetBlocks, step) {
        const world = origin + viewOffsetBlocks;
        return origin + Math.ceil((world - origin) / step) * step;
    }

    function blockOrigin(map) {
        const span = map.mode === 'structure' ? 1 : 16;
        return { x: map.minX * span, z: map.minZ * span };
    }

    function blockFromEvent(event) {
        const box = mapViewport.getBoundingClientRect();
        const t = transformFor(mapKey());
        const scale = t.scale || 1;
        const map = result.viewMap;
        const origin = blockOrigin(map);
        const cx = (event.clientX - box.left - t.x) / scale;
        const cy = (event.clientY - box.top - t.y) / scale;
        return {
            x: Math.floor(origin.x + cx / map.block),
            z: Math.floor(origin.z + cy / map.block),
        };
    }

    function paintExportRect() {
        if (!exportRect || !gridCanvas || !result || !result.viewMap) return;
        const map = result.viewMap;
        const t = transformFor(mapKey());
        const scale = t.scale || 1;
        const origin = blockOrigin(map);
        const x = t.x + (exportRect.minX - origin.x) * map.block * scale;
        const y = t.y + (exportRect.minZ - origin.z) * map.block * scale;
        const w = exportRect.width * map.block * scale;
        const h = exportRect.height * map.block * scale;
        const ctx = gridCanvas.getContext('2d');
        ctx.save();
        ctx.fillStyle = 'rgba(194, 65, 12, 0.22)';
        ctx.strokeStyle = '#c2410c';
        ctx.lineWidth = 2;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x + 1, y + 1, Math.max(w - 2, 1), Math.max(h - 2, 1));
        ctx.restore();
    }

    function showSavedDimension(saved) {
        canvas.width = saved.width;
        canvas.height = saved.height;
        canvas.getContext('2d').drawImage(saved.image, 0, 0);
        hits = saved.hits.slice();
        result.viewMap = saved.viewMap;
        caption.textContent = saved.caption;
        paintUserMarkers();
        paintSelection();
        applyMapTransform();
        finishLoad();
    }

    function refreshSave() {
        const n = result.units.filter(function (unit) { return unit.edited; }).length;
        save.disabled = n === 0;
        save.textContent = n ? '下载改过的副本（' + n + '）' : '下载改过的副本';
    }

    function download(built) {
        downloadBytes(built.bytes, built.name);
    }

    markerAdd.addEventListener('click', function () {
        if (!result) return;
        const name = markerName.value.trim();
        const x = Number(markerX.value);
        const z = Number(markerZ.value);
        if (!name || !Number.isInteger(x) || !Number.isInteger(z)) {
            setStatus('标记需要名称和整数坐标');
            return;
        }
        const marker = {
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            file: result.fileName || result.name,
            name: name,
            dim: result.grid ? 0 : result.dim,
            x: x,
            z: z,
        };
        try { MCBE.Markers.add(localStorage, marker); }
        catch (e) { setStatus('这台浏览器不能保存标记'); return; }
        userMarkers = MCBE.Markers.forFile(localStorage, marker.file);
        markerName.value = '';
        renderMarkers();
        drawView();
        setStatus('已保存标记「' + name + '」。它只在这台浏览器里，没有写进存档。');
    });
    markerQuery.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        const marker = MCBE.Markers.find(userMarkers, markerQuery.value);
        if (!marker) { setStatus('没有找到这个标记'); return; }
        jumpTo(marker);
    });
    function currentViewRect() {
        if (!result || !result.viewMap) return null;
        return MCBE.Export.viewportRect(result.viewMap, transformFor(mapKey()), mapViewport.clientWidth, mapViewport.clientHeight);
    }

    async function exportPng(rect, label) {
        const dim = result.grid ? 0 : result.dim;
        const bytes = await MCBE.Export.png(rect, function (x, z) {
            return result.grid ? MCBE.Export.structureColor(result.grid, x, z) : MCBE.Export.worldColor(result, x, z, dim);
        });
        const base = (result.fileName || result.name || 'map').replace(/\.[^.]+$/, '');
        downloadBytes(bytes, base + '-' + rect.minX + '_' + rect.minZ + '.png', 'image/png');
        const clipped = rect.clipped ? '。长边超过 ' + MCBE.Export.MAX_SIDE + '，已从起点裁掉多余部分' : '';
        setStatus('已导出' + label + ' ' + rect.width + ' × ' + rect.height + '，一像素一方块，图上没有文字' + clipped + '。');
    }

    pngView.addEventListener('click', async function () {
        if (!result) return;
        try {
            const rect = currentViewRect();
            if (!rect) return;
            await exportPng(rect, '当前视口');
        } catch (e) {
            setStatus(e.message || String(e));
        }
    });
    selectModeButton.addEventListener('click', function () {
        selectMode = !selectMode;
        selectModeButton.setAttribute('aria-pressed', selectMode ? 'true' : 'false');
        canvas.classList.toggle('selecting', selectMode);
        setStatus(selectMode ? '框选已开。在地图上拖一块矩形，再导出选区。Ctrl 拖动仍然是平移。' : '框选已关。单击仍然选中格子。');
    });
    clearSelectionButton.addEventListener('click', function () {
        if (!exportRect) return;
        clearMapSelection();
    });
    pngSelection.addEventListener('click', async function () {
        if (!result || !exportRect) return;
        try {
            await exportPng(MCBE.Export.capRect(exportRect), '选区');
        } catch (e) {
            setStatus(e.message || String(e));
        }
    });
    csvButton.addEventListener('click', function () {
        if (!result) return;
        const base = (result.fileName || result.name || 'texts').replace(/\.[^.]+$/, '');
        downloadBytes(new TextEncoder().encode(MCBE.Export.csv(result.units)), base + '-texts.csv', 'text/csv');
        setStatus('已下载文字清单。长句在 CSV 里，不在 PNG 上。');
    });
    let readController = null;
    let colorToken = 0;
    async function openFile(file) {
        if (readController) readController.abort();
        colorToken++;
        const controller = new AbortController();
        readController = controller;
        showProgress({ stage: '打开', done: 0, total: null, keys: 0, chunks: 0 });
        setStatus('正在读取 ' + file.name + ' …');
        summary.hidden = true;
        tools.hidden = true;
        editor.hidden = true;
        save.hidden = true;
        view.hidden = true;
        body.replaceChildren();
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (controller.signal.aborted) throw new Error('已取消');
            await show(await MCBE.openBuffer(file.name, bytes, {
                signal: controller.signal,
                onProgress: showProgress,
            }));
        } catch (e) {
            colorToken++;
            hideProgress();
            if (readController === controller) readController = null;
            setStatus(e.message === '已取消' ? '已取消，没有打开不完整的存档。' : (e.message || String(e)));
        }
    }
    cancel.addEventListener('click', function () {
        if (readController) readController.abort();
    });

    function paintCell(x, z, color, bounds, cell) {
        const ctx = canvas.getContext('2d');
        const px = (x - bounds.minX) * cell;
        const py = (z - bounds.minZ) * cell;
        ctx.fillStyle = color;
        ctx.fillRect(px, py, Math.max(cell - 1, 1), Math.max(cell - 1, 1));
        hits.push({ px: px, py: py, w: cell, h: cell, x: x, z: z });
    }

    function drawView() {
        view.hidden = false;
        clearFocus.hidden = !result.focus;
        hits = [];
        const ctx = canvas.getContext('2d');
        if (result.grid) {
            dims.innerHTML = '';
            const grid = result.grid;
            const cols = Math.max(grid.maxX - grid.minX + 1, 1);
            const rows = Math.max(grid.maxZ - grid.minZ + 1, 1);
            if (cols > 400 || rows > 400) {
                caption.textContent = '结构太大，这一阶段不把整张俯视画出来。';
                canvas.width = 320;
                canvas.height = 80;
                ctx.fillStyle = '#ebe4d8';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                return;
            }
            const cell = Math.max(8, Math.min(28, Math.floor(560 / Math.max(cols, rows))));
            canvas.width = cols * cell;
            canvas.height = rows * cell;
            ctx.fillStyle = '#ebe4d8';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            const known = new Map();
            grid.cells.forEach(function (block) { known.set(block.x + ',' + block.z, block); });
            for (let x = grid.minX; x <= grid.maxX; x++) {
                for (let z = grid.minZ; z <= grid.maxZ; z++) {
                    const block = known.get(x + ',' + z);
                    paintCell(x, z, block ? block.color : '#f7f3ea', grid, cell);
                    hits[hits.length - 1].block = block || null;
                }
            }
            const dots = new Map();
            result.units.forEach(function (unit) {
                if (!unit.coord) return;
                const key = unit.coord.x + ',' + unit.coord.z;
                if (!dots.has(key)) dots.set(key, []);
                dots.get(key).push(unit);
            });
            dots.forEach(function (list, key) {
                const parts = key.split(',');
                const px = (Number(parts[0]) - grid.minX) * cell + cell / 2;
                const py = (Number(parts[1]) - grid.minZ) * cell + cell / 2;
                ctx.fillStyle = '#8c3d2a';
                ctx.beginPath();
                ctx.arc(px, py, Math.max(3, cell / 5), 0, Math.PI * 2);
                ctx.fill();
                hits.push({ px: px - 6, py: py - 6, w: 12, h: 12, x: Number(parts[0]), z: Number(parts[1]), text: list.length });
            });
            result.viewMap = { mode: 'structure', minX: grid.minX, minZ: grid.minZ, cell: cell, block: cell };
            applyMapTransform();
            paintUserMarkers();
            caption.textContent = grid.origin
                ? '结构俯视（第一层非空气）。格子是结构内坐标。世界原点 ' + grid.origin.x + ', ' + grid.origin.y + ', ' + grid.origin.z + '。'
                : '结构俯视。没有世界坐标，原点是结构内 (0, 0)。';
            return;
        }
        const token = ++colorToken;
        const present = new Set();
        (result.chunks || []).forEach(function (chunk) { present.add(chunk.dim); });
        (result.markers || []).forEach(function (mark) { present.add(mark.dim); });
        const dimIds = Array.from(present).sort(function (a, b) { return a - b; });
        if (!dimIds.length) dimIds.push(0);
        if (dimIds.indexOf(result.dim) < 0) result.dim = dimIds.indexOf(0) >= 0 ? 0 : dimIds[0];
        const countsByDim = new Map();
        (result.chunks || []).forEach(function (chunk) {
            countsByDim.set(chunk.dim, (countsByDim.get(chunk.dim) || 0) + 1);
        });
        dims.innerHTML = '';
        dimIds.forEach(function (dim) {
            const button = document.createElement('button');
            button.type = 'button';
            const name = dim === 0 ? '主世界' : dim === 1 ? '下界' : dim === 2 ? '末地' : '维度 ' + dim;
            button.textContent = name + ' ' + (countsByDim.get(dim) || 0);
            button.setAttribute('aria-pressed', String(dim === result.dim));
            button.addEventListener('click', function () { result.dim = dim; result.focus = null; drawView(); renderRows(); });
            dims.appendChild(button);
        });
        const list = (result.chunks || []).filter(function (chunk) { return chunk.dim === result.dim; });
        if (!list.length) {
            caption.textContent = '这个维度没有已保存的区块。还没有地表颜色。';
            canvas.width = 320;
            canvas.height = 80;
            ctx.fillStyle = '#ebe4d8';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            applyMapTransform();
            finishLoad();
            return;
        }
        let minX = list[0].x;
        let maxX = list[0].x;
        let minZ = list[0].z;
        let maxZ = list[0].z;
        list.forEach(function (chunk) {
            minX = Math.min(minX, chunk.x);
            maxX = Math.max(maxX, chunk.x);
            minZ = Math.min(minZ, chunk.z);
            maxZ = Math.max(maxZ, chunk.z);
        });
        const cols = maxX - minX + 1;
        const rows = maxZ - minZ + 1;
        if (result.dimViews && result.dimViews.has(result.dim)) {
            showSavedDimension(result.dimViews.get(result.dim));
            return;
        }
        if (cols > 800 || rows > 800) {
            caption.textContent = '已保存 ' + list.length + ' 个区块，跨度太大，这一阶段不铺开整张范围图。';
            canvas.width = 320;
            canvas.height = 80;
            finishLoad();
            return;
        }
        const cell = Math.max(16, Math.min(64, Math.floor(640 / Math.max(cols, rows))));
        canvas.width = cols * cell;
        canvas.height = rows * cell;
        ctx.fillStyle = '#ebe4d8';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const bounds = { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
        if (!result.surfaceCache) result.surfaceCache = new Map();
        result.viewMap = { mode: 'world', minX: minX, minZ: minZ, cell: cell, block: cell / 16 };
        const dim = result.dim;
        applyMapTransform();
        showProgress({ stage: '地表', done: 0, total: list.length, chunks: list.length });
        return colorSurface();

        async function colorSurface() {
        let uncolored = 0;
        for (let i = 0; i < list.length; i++) {
            if (token !== colorToken) return;
            if (readController && readController.signal.aborted) {
                caption.textContent = '已取消上色。文字列表仍然可用。';
                hideProgress();
                if (readController) readController = null;
                setStatus('已取消上色。文字列表仍然可用。');
                return;
            }
            const chunk = list[i];
            const sample = MCBE.Subchunk.cachedSample(result.surfaceCache, result.sections, chunk);
            const originX = (chunk.x - minX) * cell;
            const originY = (chunk.z - minZ) * cell;
            if (!sample.columns) {
                uncolored++;
                paintCell(chunk.x, chunk.z, '#f7f3ea', bounds, cell);
                hits[hits.length - 1].chunk = chunk;
            } else {
                const block = cell / 16;
                for (let z = 0; z < 16; z++) {
                    for (let x = 0; x < 16; x++) {
                        const column = sample.columns[z * 16 + x];
                        const px = originX + x * block;
                        const py = originY + z * block;
                        ctx.fillStyle = column ? column.color : '#f7f3ea';
                        ctx.fillRect(px, py, Math.max(block, 1), Math.max(block, 1));
                        hits.push({
                            px: px,
                            py: py,
                            w: block,
                            h: block,
                            x: chunk.x * 16 + x,
                            z: chunk.z * 16 + z,
                            column: column,
                            chunk: chunk,
                        });
                    }
                }
            }
            if ((i & 7) === 7 || i === list.length - 1) {
                showProgress({ stage: '地表', done: i + 1, total: list.length, chunks: list.length });
                caption.textContent = MCBE.LevelDB.describeProgress({ stage: '地表', done: i + 1, total: list.length });
                await new Promise(function (resolve) { setTimeout(resolve, 0); });
            }
        }
        if (token !== colorToken || result.dim !== dim) return;
        const pins = result.units.filter(function (unit) {
            return unit.coord && (unit.dimension == null || unit.dimension === result.dim)
                && (unit.category === 'sign' || unit.category === 'book' || unit.category === 'npc');
        });
        const grouped = new Map();
        pins.forEach(function (unit) {
            const key = unit.coord.x + ',' + unit.coord.z;
            if (!grouped.has(key)) grouped.set(key, []);
            grouped.get(key).push(unit);
        });
        grouped.forEach(function (group, key) {
            const parts = key.split(',');
            const x = Number(parts[0]);
            const z = Number(parts[1]);
            const px = (Math.floor(x / 16) - minX) * cell + ((x & 15) + 0.5) * (cell / 16);
            const py = (Math.floor(z / 16) - minZ) * cell + ((z & 15) + 0.5) * (cell / 16);
            ctx.fillStyle = '#8c3d2a';
            ctx.beginPath();
            ctx.arc(px, py, Math.max(3, cell / 28), 0, Math.PI * 2);
            ctx.fill();
            hits.push({ px: px - 5, py: py - 5, w: 10, h: 10, x: x, z: z, pin: group.length, dim: result.dim });
        });
        (result.markers || []).filter(function (mark) { return mark.dim === result.dim; }).forEach(function (mark) {
            const px = (Math.floor(mark.x / 16) - minX) * cell + ((mark.x & 15) + 0.5) * (cell / 16);
            const py = (Math.floor(mark.z / 16) - minZ) * cell + ((mark.z & 15) + 0.5) * (cell / 16);
            ctx.fillStyle = mark.kind === 'player' ? '#2f6f4e' : '#2458a6';
            ctx.fillRect(px - 3, py - 3, 6, 6);
        });
        if (!result.dimViews) result.dimViews = new Map();
        const image = document.createElement('canvas');
        image.width = canvas.width;
        image.height = canvas.height;
        image.getContext('2d').drawImage(canvas, 0, 0);
        const captionText = '地表：' + list.length + ' 个区块，其中 ' + uncolored + ' 个未能上色（留空）。文字钉在告示牌、成书和 NPC 上。';
        result.dimViews.set(dim, {
            width: canvas.width,
            height: canvas.height,
            image: image,
            hits: hits.slice(),
            viewMap: result.viewMap,
            caption: captionText,
        });
        paintUserMarkers();
        paintSelection();
        caption.textContent = captionText;
        if (token === colorToken) finishLoad();
        }
    }

    function markerPixel(x, z) {
        const map = result.viewMap;
        if (!map) return null;
        if (map.mode === 'structure') {
            if (x < map.minX || z < map.minZ) return null;
            return { px: (x - map.minX) * map.cell + map.cell / 2, py: (z - map.minZ) * map.cell + map.cell / 2 };
        }
        const cx = Math.floor(x / 16);
        const cz = Math.floor(z / 16);
        const lx = ((x % 16) + 16) % 16;
        const lz = ((z % 16) + 16) % 16;
        return {
            px: (cx - map.minX) * map.cell + (lx + 0.5) * map.block,
            py: (cz - map.minZ) * map.cell + (lz + 0.5) * map.block,
        };
    }

    function paintUserMarkers() {
        const ctx = canvas.getContext('2d');
        const radius = Math.max(9, result.viewMap && result.viewMap.block ? result.viewMap.block * 0.85 : 9);
        userMarkers.forEach(function (marker) {
            if (!result.grid && marker.dim !== result.dim) return;
            const at = markerPixel(marker.x, marker.z);
            if (!at) return;
            ctx.beginPath();
            ctx.fillStyle = '#1d4f91';
            ctx.arc(at.px, at.py, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#fffdf8';
            ctx.stroke();
            ctx.font = 'bold 14px "Segoe UI", "Noto Sans SC", sans-serif';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 4;
            ctx.strokeText(marker.name, at.px + radius + 4, at.py);
            ctx.fillStyle = '#1d4f91';
            ctx.fillText(marker.name, at.px + radius + 4, at.py);
            hits.push({
                px: at.px - radius,
                py: at.py - radius,
                w: radius * 2 + 12 + marker.name.length * 14,
                h: radius * 2,
                x: marker.x,
                z: marker.z,
                marker: marker,
                dim: marker.dim,
            });
        });
    }

    function selectionBox() {
        if (!result || !result.focus || !result.viewMap || result.viewMap.mode !== 'world') return null;
        const map = result.viewMap;
        if (result.focus.kind === 'chunk') {
            return {
                px: (result.focus.cx - map.minX) * map.cell,
                py: (result.focus.cz - map.minZ) * map.cell,
                w: map.cell,
                h: map.cell,
            };
        }
        const x = result.focus.x;
        const z = result.focus.z;
        const cx = Math.floor(x / 16);
        const cz = Math.floor(z / 16);
        const lx = ((x % 16) + 16) % 16;
        const lz = ((z % 16) + 16) % 16;
        return {
            px: (cx - map.minX) * map.cell + lx * map.block,
            py: (cz - map.minZ) * map.cell + lz * map.block,
            w: map.block,
            h: map.block,
        };
    }

    function paintSelection() {
        const box = selectionBox();
        if (!box) return;
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.strokeStyle = '#c2410c';
        ctx.lineWidth = Math.max(3, box.w / 5);
        ctx.strokeRect(box.px + 1, box.py + 1, Math.max(box.w - 2, 1), Math.max(box.h - 2, 1));
        ctx.fillStyle = 'rgba(194, 65, 12, 0.28)';
        ctx.fillRect(box.px, box.py, box.w, box.h);
        ctx.restore();
    }

    function showSelection() {
        const saved = result && result.dimViews && result.dimViews.get(result.dim);
        if (saved && result.viewMap && result.viewMap.mode === 'world') {
            canvas.getContext('2d').drawImage(saved.image, 0, 0);
            hits = saved.hits.slice();
        }
        paintUserMarkers();
        paintSelection();
    }

    function rowMatchesFocus(unit) {
        if (!result.focus || !unit.coord) return false;
        if (result.focus.kind === 'chunk') {
            if (Math.floor(unit.coord.x / 16) !== result.focus.cx || Math.floor(unit.coord.z / 16) !== result.focus.cz) return false;
        } else if (unit.coord.x !== result.focus.x || unit.coord.z !== result.focus.z) return false;
        if (result.focus.dim != null && unit.dimension != null && unit.dimension !== result.focus.dim) return false;
        return true;
    }

    function renderMarkers() {
        markerList.innerHTML = '';
        userMarkers.forEach(function (marker) {
            const item = document.createElement('li');
            const jump = document.createElement('button');
            jump.type = 'button';
            jump.textContent = marker.name + ' ' + marker.x + ', ' + marker.z;
            jump.addEventListener('click', function () { jumpTo(marker); });
            const del = document.createElement('button');
            del.type = 'button';
            del.textContent = '删除';
            del.addEventListener('click', function () {
                MCBE.Markers.remove(localStorage, marker.id);
                userMarkers = MCBE.Markers.forFile(localStorage, result.fileName || result.name);
                renderMarkers();
                drawView();
            });
            item.append(jump, del);
            markerList.appendChild(item);
        });
    }

    function jumpTo(marker) {
        if (!result.grid) result.dim = marker.dim;
        result.focus = { kind: 'cell', x: marker.x, z: marker.z, dim: result.grid ? null : marker.dim };
        drawView();
        renderRows();
        document.getElementById('list').scrollIntoView({ block: 'nearest' });
        setStatus('已跳到 ' + marker.name + '（' + marker.x + ', ' + marker.z + '）');
    }

    function downloadBytes(bytes, name, type) {
        const blob = new Blob([bytes], { type: type || 'application/octet-stream' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = name;
        link.click();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    }

    function hitAt(event) {
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) * (canvas.width / rect.width);
        const y = (event.clientY - rect.top) * (canvas.height / rect.height);
        for (let i = hits.length - 1; i >= 0; i--) {
            const hit = hits[i];
            if (x >= hit.px && y >= hit.py && x < hit.px + hit.w && y < hit.py + hit.h) return hit;
        }
        return null;
    }

    canvas.addEventListener('mousemove', function (event) {
        const hit = hitAt(event);
        if (!hit) { hover.textContent = ''; return; }
        if (hit.column) {
            hover.textContent = hit.column.name + (hit.column.states ? '（' + hit.column.states + '）' : '') + ' · ' + hit.x + ', ' + hit.column.y + ', ' + hit.z;
        } else if (hit.block) {
            hover.textContent = hit.block.name + (hit.block.states ? '（' + hit.block.states + '）' : '') + ' · ' + hit.x + ', ' + hit.block.y + ', ' + hit.z;
        }         else if (hit.pin) {
            hover.textContent = '文字 · ' + hit.x + ', ' + hit.z + ' · ' + hit.pin + ' 条';
        } else if (hit.marker) {
            hover.textContent = '标记 · ' + hit.marker.name + ' · ' + hit.x + ', ' + hit.z;
        } else if (hit.chunk) {
            hover.textContent = '区块 ' + hit.chunk.x + ', ' + hit.chunk.z + ' · 方块约 ' + (hit.chunk.x * 16) + ', ' + (hit.chunk.z * 16);
        } else if (result.grid) {
            hover.textContent = '结构内 ' + hit.x + ', ' + hit.z + (hit.text ? ' · ' + hit.text + ' 条文字' : ' · 空');
        } else hover.textContent = '';
    });
    let suppressClick = false;
    let drag = null;
    let selectDrag = null;
    canvas.addEventListener('pointerdown', function (event) {
        if (!result || event.button !== 0) return;
        if (event.ctrlKey) {
            drag = { x: event.clientX, y: event.clientY };
            suppressClick = false;
            canvas.setPointerCapture(event.pointerId);
            event.preventDefault();
            return;
        }
        if (!selectMode || !result.viewMap) return;
        const block = blockFromEvent(event);
        selectDrag = { x: block.x, z: block.z, sx: event.clientX, sy: event.clientY, moved: false };
        suppressClick = true;
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
    });
    canvas.addEventListener('pointermove', function (event) {
        if (selectDrag && result && result.viewMap) {
            if (Math.abs(event.clientX - selectDrag.sx) + Math.abs(event.clientY - selectDrag.sy) >= 4) selectDrag.moved = true;
            if (!selectDrag.moved) return;
            if (!selectDrag.announced) {
                selectDrag.announced = true;
                setStatus('文字列表只显示框里的方块。清除选区后恢复全部。');
            }
            const block = blockFromEvent(event);
            exportRect = MCBE.Export.blockRect(selectDrag.x, selectDrag.z, block.x, block.z);
            pngSelection.disabled = false;
            clearSelectionButton.disabled = false;
            paintGrid();
            refreshSelectionViews();
            return;
        }
        if (!drag || !result) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (dx || dy) suppressClick = true;
        drag.x = event.clientX;
        drag.y = event.clientY;
        const key = mapKey();
        result.mapTransforms.set(key, MCBE.View.pan(transformFor(key), dx, dy));
        applyMapTransform();
    });
    canvas.addEventListener('pointerup', function () { drag = null; selectDrag = null; });
    canvas.addEventListener('pointercancel', function () { drag = null; selectDrag = null; });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(function () { paintGrid(); }).observe(mapViewport);
    mapViewport.addEventListener('wheel', function (event) {
        if (!result) return;
        event.preventDefault();
        const box = mapViewport.getBoundingClientRect();
        const key = mapKey();
        result.mapTransforms.set(key, MCBE.View.zoomAt(
            transformFor(key),
            event.clientX - box.left,
            event.clientY - box.top,
            event.deltaY < 0 ? 1.12 : 1 / 1.12
        ));
        applyMapTransform();
    }, { passive: false });
    canvas.addEventListener('click', function (event) {
        if (event.ctrlKey || selectMode || suppressClick) { suppressClick = false; return; }
        const hit = hitAt(event);
        if (!hit || !result) return;
        if (hit.marker) jumpTo(hit.marker);
        else if (hit.pin) result.focus = { kind: 'cell', x: hit.x, z: hit.z, dim: hit.dim };
        else if (hit.column) result.focus = { kind: 'cell', x: hit.x, z: hit.z, dim: hit.chunk.dim };
        else if (hit.chunk) result.focus = { kind: 'chunk', dim: hit.chunk.dim, cx: hit.chunk.x, cz: hit.chunk.z };
        else result.focus = { kind: 'cell', x: hit.x, z: hit.z };
        clearFocus.hidden = false;
        renderRows();
        showSelection();
    });
    clearFocus.addEventListener('click', function () {
        if (!result) return;
        result.focus = null;
        clearFocus.hidden = true;
        renderRows();
        showSelection();
    });
    async function canvasFromPng(bytes) {
        const blob = new Blob([bytes], { type: 'image/png' });
        const image = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext('2d').drawImage(image, 0, 0);
        return canvas;
    }

    async function texturesFor(blocks) {
        if (!packIndex) return null;
        const images = new Map();
        const needed = new Set();
        blocks.forEach(function (block) {
            const faces = packIndex.faces(block.name);
            if (!faces) return;
            ['up', 'down', 'side'].forEach(function (face) {
                if (faces[face]) needed.add(faces[face]);
            });
        });
        const keys = Array.from(needed);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (packImages.has(key)) {
                if (packImages.get(key)) images.set(key, packImages.get(key));
                continue;
            }
            try {
                const canvas = await canvasFromPng(packIndex.bytes(key));
                packImages.set(key, canvas);
                images.set(key, canvas);
            } catch (e) {
                packImages.set(key, null);
            }
        }
        if (!images.size) return null;
        return {
            used: images.size,
            faces: function (name) {
                const faces = packIndex.faces(name);
                if (!faces) return null;
                const up = images.get(faces.up) ? faces.up : null;
                const down = images.get(faces.down) ? faces.down : null;
                const side = images.get(faces.side) ? faces.side : null;
                if (!up && !down && !side) return null;
                return { up: up || side || down, down: down || side || up, side: side || up || down };
            },
            image: function (key) { return images.get(key) || null; },
        };
    }

    packFile.addEventListener('change', async function () {
        const file = packFile.files && packFile.files[0];
        packFile.value = '';
        if (!file) return;
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const files = await MCBE.Zip.unzip(bytes);
            packIndex = MCBE.PackTextures.index(files);
            packImages = new Map();
            setStatus('已读取你自己的资源包，里面有 ' + packIndex.imageCount + ' 张图片。小范围三维会贴上能对上的方块贴图，没有的面仍用方块颜色。大范围仍是实心网格。这个包不会被保存。');
            if (mapViewport.classList.contains('mode-3d')) showSolidView();
        } catch (e) {
            setStatus(e.message || String(e));
        }
    });
    mode2d.addEventListener('click', function () { setFlatView(); });
    mode3d.addEventListener('click', function () { showSolidView(); });
    gridToggle.setAttribute('aria-pressed', gridOn ? 'true' : 'false');
    gridToggle.addEventListener('click', function () {
        gridOn = !gridOn;
        gridToggle.setAttribute('aria-pressed', gridOn ? 'true' : 'false');
        try { localStorage.setItem('mcbe-show-grid', gridOn ? '1' : '0'); } catch (e) { /* 这台浏览器不记住网格开关 */ }
        paintGrid();
    });
    rowEditorSave.addEventListener('click', saveOpenEditor);
    rowEditorClose.addEventListener('click', closeEditor);

    function unitInSelection(unit) {
        if (!exportRect) return true;
        if (!unit.coord) return false;
        if (!result.grid && unit.dimension != null && result.dim != null && unit.dimension !== result.dim) return false;
        return MCBE.Export.containsBlock(exportRect, unit.coord.x, unit.coord.z);
    }

    function refreshSelectionViews() {
        if (!result) return;
        renderRows();
        if (langWindow.open) renderLang();
    }

    function clearMapSelection() {
        exportRect = null;
        pngSelection.disabled = true;
        clearSelectionButton.disabled = true;
        paintGrid();
        refreshSelectionViews();
        setStatus('已清除选区，文字列表恢复全部。');
    }

    function langRows() {
        return result ? result.units.filter(function (unit) { return unit.langKey && unitInSelection(unit); }) : [];
    }

    function renderLang() {
        langEditor.value = MCBE.TextIndex.langFile(langRows());
    }

    function langValues() {
        const values = new Map();
        MCBE.TextIndex.parseLang(langEditor.value).forEach(function (row) { values.set(row.key, row.value); });
        return values;
    }

    function applyLangValues(values) {
        let applied = 0;
        let skipped = 0;
        values.forEach(function (value, key) {
            try {
                if (MCBE.TextIndex.applyLang(result.units, key, value)) applied++;
                else skipped++;
            } catch (e) {
                skipped++;
                setStatus(e.message || String(e));
            }
        });
        refreshSave();
        renderRows();
        return { applied: applied, skipped: skipped };
    }

    langOpen.addEventListener('click', function () {
        if (!result) return;
        renderLang();
        if (typeof langWindow.showModal === 'function') langWindow.showModal();
        else langWindow.hidden = false;
    });
    langClose.addEventListener('click', function () {
        if (typeof langWindow.close === 'function' && langWindow.open) langWindow.close();
        else langWindow.hidden = true;
    });
    langApply.addEventListener('click', function () {
        if (!result) return;
        const done = applyLangValues(langValues());
        setStatus('已把 ' + done.applied + ' 条译文写回世界文字。下载副本仍用侧栏按钮。');
    });
    langExport.addEventListener('click', function () {
        if (!result) return;
        const base = (result.fileName || result.name || 'texts').replace(/\.[^.]+$/, '');
        downloadBytes(new TextEncoder().encode(langEditor.value), base + '.lang', 'text/plain');
        setStatus('已导出编辑器里的 .lang。写回这些译文才会改世界文字。');
    });
    langFile.addEventListener('change', async function () {
        const file = langFile.files && langFile.files[0];
        langFile.value = '';
        if (!file || !result) return;
        langEditor.value = await file.text();
        setStatus('已用文件替换编辑器里的 .lang。写回这些译文才会改世界文字。');
    });
    const editorResize = document.getElementById('editor-resize');
    editorResize.addEventListener('pointerdown', function (event) {
        event.preventDefault();
        const startX = event.clientX;
        const startW = editor.getBoundingClientRect().width;
        function move(ev) {
            const next = Math.min(Math.round(window.innerWidth * 0.72), Math.max(260, startW + (startX - ev.clientX)));
            document.documentElement.style.setProperty('--editor-width', next + 'px');
        }
        function up(ev) {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            const width = Math.round(editor.getBoundingClientRect().width);
            try { localStorage.setItem('mcbe-editor-width', String(width)); } catch (e) { /* 这台浏览器不保存宽度 */ }
            void ev;
        }
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    });
    try {
        const savedWidth = Number(localStorage.getItem('mcbe-editor-width'));
        if (savedWidth >= 260 && savedWidth <= 1200) document.documentElement.style.setProperty('--editor-width', savedWidth + 'px');
    } catch (e) { /* 没有已保存的宽度 */ }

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
