/* Small 3D view of a finite block list.
 * Geometry is built once. Three.js only moves the camera after that.
 * Without a resource pack, block colors stay on the vertices.
 * A pack chosen from disk can add face textures. No Mojang texture is stored here.
 */
(function (root, factory) {
    const Shape = (typeof module === 'object' && module.exports) ? require('./block-shape') : root.MCBE.BlockShape;
    const api = factory(Shape);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.View3D = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shape) {
    'use strict';

    const FLY_BLOCKS_PER_SECOND = 7;
    const WHEEL_BLOCKS = 1.2;

    function mesh(blocks, facesOf) {
        if (!blocks || !blocks.length) return { positions: [], colors: [], triangles: 0 };
        if (facesOf && (blocks[0].size || 1) === 1 && Shape) return meshTextured(blocks, facesOf);
        const step = blocks[0].size || 1;
        if (step === 1 && Shape) {
            const cubes = [];
            const shaped = [];
            blocks.forEach(function (block) {
                const shape = Shape.shapeOf(block.name);
                if (shape === 'skip') return;
                if (shape === 'cube') cubes.push(block);
                else shaped.push(block);
            });
            const built = cubes.length ? greedy(cubes) : { positions: [], colors: [], triangles: 0 };
            shaped.forEach(function (block) { addShape(built, block, Shape.shapeOf(block.name)); });
            if (built.triangles || shaped.length) return built;
        }
        return greedy(blocks);
    }

    function addShape(built, block, shape) {
        if (shape === 'cross') {
            addCross(built.positions, built.colors, block);
            built.triangles = built.positions.length / 9;
            return;
        }
        Shape.boxes(shape).forEach(function (box) {
            addBox(built.positions, built.colors, block.x, block.y, block.z, box[0], box[1], block.color);
        });
        built.triangles = built.positions.length / 9;
    }

    function addCross(positions, colors, block) {
        const rgb = hexRgb(block.color);
        [[0, 0, 0.5, 1, 1, 0.5], [0.5, 0, 0, 0.5, 1, 1]].forEach(function (quad, index) {
            const shade = index ? 0.85 : 1;
            const corners = [
                [block.x + quad[0], block.y + quad[1], block.z + quad[2]],
                [block.x + quad[3], block.y + quad[1], block.z + (index ? quad[2] : quad[5])],
                [block.x + quad[3], block.y + quad[4], block.z + quad[5]],
                [block.x + quad[0], block.y + quad[4], block.z + (index ? quad[5] : quad[2])],
            ];
            [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2].forEach(function (corner) {
                positions.push(corners[corner][0], corners[corner][1], corners[corner][2]);
                colors.push(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade);
            });
        });
    }

    function addBox(positions, colors, x, y, z, from, to, hex) {
        const rgb = hexRgb(hex);
        const faces = [
            { shade: 1, corners: [[from[0], to[1], from[2]], [to[0], to[1], from[2]], [to[0], to[1], to[2]], [from[0], to[1], to[2]]] },
            { shade: 0.55, corners: [[from[0], from[1], to[2]], [to[0], from[1], to[2]], [to[0], from[1], from[2]], [from[0], from[1], from[2]]] },
            { shade: 0.82, corners: [[to[0], from[1], from[2]], [to[0], from[1], to[2]], [to[0], to[1], to[2]], [to[0], to[1], from[2]]] },
            { shade: 0.7, corners: [[from[0], from[1], to[2]], [from[0], from[1], from[2]], [from[0], to[1], from[2]], [from[0], to[1], to[2]]] },
            { shade: 0.9, corners: [[to[0], from[1], to[2]], [from[0], from[1], to[2]], [from[0], to[1], to[2]], [to[0], to[1], to[2]]] },
            { shade: 0.64, corners: [[from[0], from[1], from[2]], [to[0], from[1], from[2]], [to[0], to[1], from[2]], [from[0], to[1], from[2]]] },
        ];
        faces.forEach(function (face) {
            [0, 1, 2, 0, 2, 3].forEach(function (index) {
                const corner = face.corners[index];
                positions.push(x + corner[0], y + corner[1], z + corner[2]);
                colors.push(rgb[0] * face.shade, rgb[1] * face.shade, rgb[2] * face.shade);
            });
        });
    }

    function greedy(blocks) {
        if (!blocks || !blocks.length) return { positions: [], colors: [], triangles: 0 };
        const step = blocks[0].size || 1;
        let minX = blocks[0].x;
        let minY = blocks[0].y;
        let minZ = blocks[0].z;
        blocks.forEach(function (block) {
            if (block.x < minX) minX = block.x;
            if (block.y < minY) minY = block.y;
            if (block.z < minZ) minZ = block.z;
        });
        const color = new Map();
        let nx = 0;
        let ny = 0;
        let nz = 0;
        blocks.forEach(function (block) {
            const ix = Math.round((block.x - minX) / step);
            const iy = Math.round((block.y - minY) / step);
            const iz = Math.round((block.z - minZ) / step);
            color.set(ix + ',' + iy + ',' + iz, block.color);
            if (ix + 1 > nx) nx = ix + 1;
            if (iy + 1 > ny) ny = iy + 1;
            if (iz + 1 > nz) nz = iz + 1;
        });
        function at(ix, iy, iz) {
            if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return null;
            return color.get(ix + ',' + iy + ',' + iz) || null;
        }
        const positions = [];
        const colors = [];
        const dims = [nx, ny, nz];
        const origin = [minX, minY, minZ];
        for (let d = 0; d < 3; d++) {
            const u = (d + 1) % 3;
            const v = (d + 2) % 3;
            const maskW = dims[u];
            const maskH = dims[v];
            for (let plane = 0; plane <= dims[d]; plane++) {
                const mask = new Array(maskW * maskH);
                for (let j = 0; j < maskH; j++) {
                    for (let i = 0; i < maskW; i++) {
                        const pos = [0, 0, 0];
                        pos[u] = i;
                        pos[v] = j;
                        pos[d] = plane - 1;
                        const here = plane > 0 ? at(pos[0], pos[1], pos[2]) : null;
                        pos[d] = plane;
                        const there = plane < dims[d] ? at(pos[0], pos[1], pos[2]) : null;
                        if (here && here !== there) mask[j * maskW + i] = here + '|+';
                        else if (there && there !== here) mask[j * maskW + i] = there + '|-';
                        else mask[j * maskW + i] = null;
                    }
                }
                for (let j = 0; j < maskH; j++) {
                    for (let i = 0; i < maskW; ) {
                        const paint = mask[j * maskW + i];
                        if (!paint) { i++; continue; }
                        let w = 1;
                        while (i + w < maskW && mask[j * maskW + i + w] === paint) w++;
                        let h = 1;
                        while (j + h < maskH) {
                            let same = true;
                            for (let k = 0; k < w; k++) {
                                if (mask[(j + h) * maskW + i + k] !== paint) { same = false; break; }
                            }
                            if (!same) break;
                            h++;
                        }
                        for (let hj = 0; hj < h; hj++) {
                            for (let wk = 0; wk < w; wk++) mask[(j + hj) * maskW + i + wk] = null;
                        }
                        const back = paint.endsWith('|-');
                        emitQuad(positions, colors, d, back ? -1 : 1, i, j, plane, w, h, paint.slice(0, -2), step, origin, u, v);
                        i += w;
                    }
                }
            }
        }
        return { positions: positions, colors: colors, triangles: positions.length / 9 };
    }

    function emitQuad(positions, colors, d, sign, i, j, slice, w, h, hex, step, origin, u, v) {
        const shade = sign > 0 ? [1, 0.82, 0.9][d] : [0.55, 0.7, 0.64][d];
        const rgb = hexRgb(hex);
        const plane = slice * step + origin[d];
        const p = [0, 0, 0];
        const corners = [[0, 0], [w, 0], [w, h], [0, h]];
        const quad = corners.map(function (corner) {
            p[d] = plane;
            p[u] = (i + corner[0]) * step + origin[u];
            p[v] = (j + corner[1]) * step + origin[v];
            return [p[0], p[1], p[2]];
        });
        const order = sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        order.forEach(function (index) {
            positions.push(quad[index][0], quad[index][1], quad[index][2]);
            colors.push(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade);
        });
    }

    function hexRgb(hex) {
        const n = parseInt(String(hex || '#9aa7b2').slice(1), 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }

    function meshTextured(blocks, facesOf) {
        const buckets = new Map();
        function emit(key, x, y, z, r, g, b, u, v) {
            const id = key || '';
            let part = buckets.get(id);
            if (!part) {
                part = { key: key || null, positions: [], colors: [], uvs: key ? [] : null };
                buckets.set(id, part);
            }
            part.positions.push(x, y, z);
            part.colors.push(r, g, b);
            if (key) part.uvs.push(u, v);
        }
        const cubes = [];
        const shaped = [];
        blocks.forEach(function (block) {
            const shape = Shape.shapeOf(block.name);
            if (shape === 'skip') return;
            if (shape === 'cube') cubes.push(block);
            else shaped.push(block);
        });
        if (cubes.length) greedyTextured(cubes, facesOf, emit);
        shaped.forEach(function (block) {
            addShapeTextured(emit, block, Shape.shapeOf(block.name), facesOf(block.name));
        });
        const parts = [];
        let triangles = 0;
        buckets.forEach(function (part) {
            if (!part.positions.length) return;
            triangles += part.positions.length / 9;
            parts.push(part);
        });
        return { parts: parts, triangles: triangles, positions: [], colors: [] };
    }

    function faceToken(cell, d, positive) {
        if (!cell) return null;
        const tex = d === 1 ? (positive ? cell.up : cell.down) : cell.side;
        if (tex) return 'tex\t' + tex;
        return cell.color;
    }

    function greedyTextured(blocks, facesOf, emit) {
        let minX = blocks[0].x;
        let minY = blocks[0].y;
        let minZ = blocks[0].z;
        blocks.forEach(function (block) {
            if (block.x < minX) minX = block.x;
            if (block.y < minY) minY = block.y;
            if (block.z < minZ) minZ = block.z;
        });
        const cells = new Map();
        let nx = 0;
        let ny = 0;
        let nz = 0;
        blocks.forEach(function (block) {
            const ix = block.x - minX;
            const iy = block.y - minY;
            const iz = block.z - minZ;
            const faces = facesOf(block.name);
            cells.set(ix + ',' + iy + ',' + iz, {
                color: block.color,
                up: faces && faces.up || null,
                down: faces && faces.down || null,
                side: faces && faces.side || null,
            });
            if (ix + 1 > nx) nx = ix + 1;
            if (iy + 1 > ny) ny = iy + 1;
            if (iz + 1 > nz) nz = iz + 1;
        });
        function at(ix, iy, iz) {
            if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return null;
            return cells.get(ix + ',' + iy + ',' + iz) || null;
        }
        const dims = [nx, ny, nz];
        const origin = [minX, minY, minZ];
        for (let d = 0; d < 3; d++) {
            const u = (d + 1) % 3;
            const v = (d + 2) % 3;
            const maskW = dims[u];
            const maskH = dims[v];
            for (let plane = 0; plane <= dims[d]; plane++) {
                const mask = new Array(maskW * maskH);
                for (let j = 0; j < maskH; j++) {
                    for (let i = 0; i < maskW; i++) {
                        const pos = [0, 0, 0];
                        pos[u] = i;
                        pos[v] = j;
                        pos[d] = plane - 1;
                        const here = plane > 0 ? at(pos[0], pos[1], pos[2]) : null;
                        pos[d] = plane;
                        const there = plane < dims[d] ? at(pos[0], pos[1], pos[2]) : null;
                        const hereTok = faceToken(here, d, true);
                        const thereTok = faceToken(there, d, false);
                        if (hereTok && hereTok !== thereTok) mask[j * maskW + i] = hereTok + '|+';
                        else if (thereTok && thereTok !== hereTok) mask[j * maskW + i] = thereTok + '|-';
                        else mask[j * maskW + i] = null;
                    }
                }
                for (let j = 0; j < maskH; j++) {
                    for (let i = 0; i < maskW; ) {
                        const paint = mask[j * maskW + i];
                        if (!paint) { i++; continue; }
                        let w = 1;
                        while (i + w < maskW && mask[j * maskW + i + w] === paint) w++;
                        let h = 1;
                        while (j + h < maskH) {
                            let same = true;
                            for (let k = 0; k < w; k++) {
                                if (mask[(j + h) * maskW + i + k] !== paint) { same = false; break; }
                            }
                            if (!same) break;
                            h++;
                        }
                        for (let hj = 0; hj < h; hj++) {
                            for (let wk = 0; wk < w; wk++) mask[(j + hj) * maskW + i + wk] = null;
                        }
                        const back = paint.endsWith('|-');
                        emitTexturedQuad(emit, d, back ? -1 : 1, i, j, plane, w, h, paint.slice(0, -2), origin, u, v);
                        i += w;
                    }
                }
            }
        }
    }

    function emitTexturedQuad(emit, d, sign, i, j, slice, w, h, paint, origin, u, v) {
        const shade = sign > 0 ? [1, 0.82, 0.9][d] : [0.55, 0.7, 0.64][d];
        const key = paint.indexOf('tex\t') === 0 ? paint.slice(4) : null;
        const rgb = key ? [shade, shade, shade] : hexRgb(paint).map(function (channel) { return channel * shade; });
        const plane = slice + origin[d];
        const p = [0, 0, 0];
        const corners = [[0, 0], [w, 0], [w, h], [0, h]];
        const quad = corners.map(function (corner) {
            p[d] = plane;
            p[u] = i + corner[0] + origin[u];
            p[v] = j + corner[1] + origin[v];
            return { xyz: [p[0], p[1], p[2]], uv: [corner[0], corner[1]] };
        });
        const order = sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        order.forEach(function (index) {
            const corner = quad[index];
            emit(key, corner.xyz[0], corner.xyz[1], corner.xyz[2], rgb[0], rgb[1], rgb[2], corner.uv[0], corner.uv[1]);
        });
    }

    function addShapeTextured(emit, block, shape, faces) {
        const tint = {
            up: faces && faces.up || null,
            down: faces && faces.down || null,
            side: faces && faces.side || null,
        };
        if (shape === 'cross') {
            emitCross(emit, block, tint.side || tint.up);
            return;
        }
        Shape.boxes(shape).forEach(function (box) {
            emitBox(emit, block, box[0], box[1], tint);
        });
    }

    function emitCross(emit, block, key) {
        [[0, 0, 0.5, 1, 1, 0.5], [0.5, 0, 0, 0.5, 1, 1]].forEach(function (quad, index) {
            const shade = index ? 0.85 : 1;
            const rgb = key ? [shade, shade, shade] : hexRgb(block.color).map(function (channel) { return channel * shade; });
            const corners = [
                { xyz: [block.x + quad[0], block.y + quad[1], block.z + quad[2]], uv: [0, 0] },
                { xyz: [block.x + quad[3], block.y + quad[1], block.z + (index ? quad[2] : quad[5])], uv: [1, 0] },
                { xyz: [block.x + quad[3], block.y + quad[4], block.z + quad[5]], uv: [1, 1] },
                { xyz: [block.x + quad[0], block.y + quad[4], block.z + (index ? quad[5] : quad[2])], uv: [0, 1] },
            ];
            [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2].forEach(function (corner) {
                const point = corners[corner];
                emit(key, point.xyz[0], point.xyz[1], point.xyz[2], rgb[0], rgb[1], rgb[2], point.uv[0], point.uv[1]);
            });
        });
    }

    function emitBox(emit, block, from, to, tint) {
        const faces = [
            { key: tint.up, shade: 1, uv: function (c) { return [c[0], c[2]]; }, corners: [[from[0], to[1], from[2]], [to[0], to[1], from[2]], [to[0], to[1], to[2]], [from[0], to[1], to[2]]] },
            { key: tint.down, shade: 0.55, uv: function (c) { return [c[0], c[2]]; }, corners: [[from[0], from[1], to[2]], [to[0], from[1], to[2]], [to[0], from[1], from[2]], [from[0], from[1], from[2]]] },
            { key: tint.side, shade: 0.82, uv: function (c) { return [c[2], c[1]]; }, corners: [[to[0], from[1], from[2]], [to[0], from[1], to[2]], [to[0], to[1], to[2]], [to[0], to[1], from[2]]] },
            { key: tint.side, shade: 0.7, uv: function (c) { return [c[2], c[1]]; }, corners: [[from[0], from[1], to[2]], [from[0], from[1], from[2]], [from[0], to[1], from[2]], [from[0], to[1], to[2]]] },
            { key: tint.side, shade: 0.9, uv: function (c) { return [c[0], c[1]]; }, corners: [[to[0], from[1], to[2]], [from[0], from[1], to[2]], [from[0], to[1], to[2]], [to[0], to[1], to[2]]] },
            { key: tint.side, shade: 0.64, uv: function (c) { return [c[0], c[1]]; }, corners: [[from[0], from[1], from[2]], [to[0], from[1], from[2]], [to[0], to[1], from[2]], [from[0], to[1], from[2]]] },
        ];
        const rgb = hexRgb(block.color);
        faces.forEach(function (face) {
            const tinted = face.key ? [face.shade, face.shade, face.shade] : [rgb[0] * face.shade, rgb[1] * face.shade, rgb[2] * face.shade];
            [0, 1, 2, 0, 2, 3].forEach(function (index) {
                const corner = face.corners[index];
                const uv = face.uv(corner);
                emit(face.key, block.x + corner[0], block.y + corner[1], block.z + corner[2], tinted[0], tinted[1], tinted[2], uv[0], uv[1]);
            });
        });
    }

    function mount(canvas) {
        const lib = typeof THREE !== 'undefined' ? THREE : null;
        if (!lib) return null;
        if (lib.ColorManagement) lib.ColorManagement.enabled = false;
        let renderer;
        try {
            renderer = new lib.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
        } catch (e) {
            return null;
        }
        renderer.setClearColor(0xe8e0d1, 1);
        if (lib.LinearSRGBColorSpace) renderer.outputColorSpace = lib.LinearSRGBColorSpace;
        const scene = new lib.Scene();
        const camera = new lib.PerspectiveCamera(60, 1, 0.05, 4000);
        let drawn = [];
        const state = { yaw: 0, pitch: -0.35, eye: [0, 8, 16], triangles: 0, uploads: 0 };
        const held = {};
        let running = false;
        let last = 0;
        canvas.addEventListener('click', function () {
            if (!running) return;
            if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
        });
        document.addEventListener('mousemove', function (event) {
            if (!running || document.pointerLockElement !== canvas) return;
            state.yaw += event.movementX * 0.002;
            state.pitch = Math.max(-1.45, Math.min(1.45, state.pitch - event.movementY * 0.002));
        });
        window.addEventListener('keydown', function (event) {
            if (event.code === 'Escape' && document.pointerLockElement === canvas) {
                document.exitPointerLock();
                return;
            }
            if (!running || typing(event.target)) return;
            if (!moveCode(event.code)) return;
            held[event.code] = true;
            event.preventDefault();
        });
        window.addEventListener('keyup', function (event) {
            if (moveCode(event.code)) held[event.code] = false;
        });
        canvas.addEventListener('wheel', function (event) {
            if (!running) return;
            event.preventDefault();
            event.stopPropagation();
            const look = facing(state.yaw, state.pitch);
            const notches = event.deltaMode === 1 ? event.deltaY : event.deltaY / 100;
            const step = -notches * WHEEL_BLOCKS;
            state.eye[0] += look[0] * step;
            state.eye[1] += look[1] * step;
            state.eye[2] += look[2] * step;
        }, { passive: false });

        function draw() {
            const width = canvas.clientWidth || canvas.width || 1;
            const height = canvas.clientHeight || canvas.height || 1;
            const ratio = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
            const bufW = Math.floor(width * ratio);
            const bufH = Math.floor(height * ratio);
            if (canvas.width !== bufW || canvas.height !== bufH) {
                renderer.setPixelRatio(ratio);
                renderer.setSize(width, height, false);
                camera.aspect = width / Math.max(height, 1);
                camera.updateProjectionMatrix();
            }
            const look = facing(state.yaw, state.pitch);
            camera.position.set(state.eye[0], state.eye[1], state.eye[2]);
            camera.up.set(0, 1, 0);
            camera.lookAt(state.eye[0] + look[0], state.eye[1] + look[1], state.eye[2] + look[2]);
            renderer.render(scene, camera);
        }

        function upload(built, pack) {
            drawn.forEach(function (mesh) {
                scene.remove(mesh);
                mesh.geometry.dispose();
                if (mesh.material.map) mesh.material.map.dispose();
                mesh.material.dispose();
            });
            drawn = [];
            state.uploads++;
            state.triangles = built.triangles || 0;
            const parts = built.parts || [{ key: null, positions: built.positions, colors: built.colors, uvs: null }];
            parts.forEach(function (part) {
                if (!part.positions || !part.positions.length) return;
                const geometry = new lib.BufferGeometry();
                geometry.setAttribute('position', new lib.Float32BufferAttribute(part.positions, 3));
                geometry.setAttribute('color', new lib.Float32BufferAttribute(part.colors, 3));
                if (part.uvs && part.uvs.length) geometry.setAttribute('uv', new lib.Float32BufferAttribute(part.uvs, 2));
                const image = part.key && pack ? pack.image(part.key) : null;
                let map = null;
                if (image) {
                    map = new lib.CanvasTexture(image);
                    map.wrapS = map.wrapT = lib.RepeatWrapping;
                    map.magFilter = lib.NearestFilter;
                    map.minFilter = lib.NearestFilter;
                    map.generateMipmaps = false;
                    if (lib.LinearSRGBColorSpace) map.colorSpace = lib.LinearSRGBColorSpace;
                    map.needsUpdate = true;
                }
                const material = new lib.MeshBasicMaterial({
                    vertexColors: true,
                    side: lib.DoubleSide,
                    map: map,
                    alphaTest: map ? 0.5 : 0,
                    toneMapped: false,
                });
                const mesh = new lib.Mesh(geometry, material);
                scene.add(mesh);
                drawn.push(mesh);
            });
        }

        function tick(now) {
            if (!running) return;
            if (!last) last = now;
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            stepEye(state, held, dt);
            draw();
            requestAnimationFrame(tick);
        }

        return {
            show: function (blocks, pack) {
                upload(mesh(blocks, pack && pack.faces), pack);
                const box = bounds(blocks);
                const span = Math.max(box.maxX - box.minX, box.maxZ - box.minZ, 8);
                state.eye = [(box.minX + box.maxX) / 2, box.maxY + 6, box.maxZ + span * 0.35];
                state.yaw = 0;
                state.pitch = -0.4;
                const already = running;
                running = true;
                last = 0;
                draw();
                if (!already) requestAnimationFrame(tick);
                return state.triangles;
            },
            stop: function () {
                running = false;
                if (document.pointerLockElement === canvas) document.exitPointerLock();
            },
            resize: draw,
            uploads: function () { return state.uploads; },
        };
    }

    function moveCode(code) {
        return code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' || code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight';
    }

    function typing(target) {
        if (!target || !target.tagName) return false;
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    function facing(yaw, pitch) {
        const cp = Math.cos(pitch);
        return [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    }

    function stepEye(state, held, dt) {
        const look = facing(state.yaw, state.pitch);
        const right = [Math.cos(state.yaw), 0, Math.sin(state.yaw)];
        let mx = 0;
        let my = 0;
        let mz = 0;
        if (held.KeyW) { mx += look[0]; my += look[1]; mz += look[2]; }
        if (held.KeyS) { mx -= look[0]; my -= look[1]; mz -= look[2]; }
        if (held.KeyD) { mx += right[0]; mz += right[2]; }
        if (held.KeyA) { mx -= right[0]; mz -= right[2]; }
        if (held.Space) my += 1;
        if (held.ShiftLeft || held.ShiftRight) my -= 1;
        const len = Math.hypot(mx, my, mz);
        if (!len) return;
        const dist = FLY_BLOCKS_PER_SECOND * dt;
        state.eye[0] += mx / len * dist;
        state.eye[1] += my / len * dist;
        state.eye[2] += mz / len * dist;
    }

    function bounds(blocks) {
        const box = { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 };
        if (!blocks || !blocks.length) return box;
        box.minX = box.maxX = blocks[0].x;
        box.minY = box.maxY = blocks[0].y;
        box.minZ = box.maxZ = blocks[0].z;
        blocks.forEach(function (block) {
            box.minX = Math.min(box.minX, block.x);
            box.maxX = Math.max(box.maxX, block.x + 1);
            box.minY = Math.min(box.minY, block.y);
            box.maxY = Math.max(box.maxY, block.y + 1);
            box.minZ = Math.min(box.minZ, block.z);
            box.maxZ = Math.max(box.maxZ, block.z + 1);
        });
        return box;
    }

    return {
        mesh: mesh,
        mount: mount,
        flyBlocksPerSecond: FLY_BLOCKS_PER_SECOND,
        wheelBlocks: WHEEL_BLOCKS,
        flyDelta: function (yaw, pitch, held, seconds) {
            const state = { yaw: yaw, pitch: pitch, eye: [0, 0, 0] };
            stepEye(state, held, seconds);
            return state.eye;
        },
    };
});
