/* Small WebGL view of a finite block list.
 * Cubes are flat colors. There is no resource-pack model and no world-sized mesh.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MCBE.View3D = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const FACES = [
        { d: [0, 1, 0], shade: 1, corners: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]] },
        { d: [0, -1, 0], shade: 0.55, corners: [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]] },
        { d: [1, 0, 0], shade: 0.82, corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
        { d: [-1, 0, 0], shade: 0.7, corners: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]] },
        { d: [0, 0, 1], shade: 0.9, corners: [[1, 0, 1], [0, 0, 1], [0, 1, 1], [1, 1, 1]] },
        { d: [0, 0, -1], shade: 0.64, corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] },
    ];

    function mesh(blocks) {
        const filled = new Set();
        (blocks || []).forEach(function (block) { filled.add(block.x + ',' + block.y + ',' + block.z); });
        const positions = [];
        const colors = [];
        (blocks || []).forEach(function (block) {
            const rgb = hexRgb(block.color);
            FACES.forEach(function (face) {
                const nx = block.x + face.d[0];
                const ny = block.y + face.d[1];
                const nz = block.z + face.d[2];
                if (filled.has(nx + ',' + ny + ',' + nz)) return;
                const quad = face.corners.map(function (corner) {
                    return [block.x + corner[0], block.y + corner[1], block.z + corner[2]];
                });
                [0, 1, 2, 0, 2, 3].forEach(function (index) {
                    positions.push(quad[index][0], quad[index][1], quad[index][2]);
                    colors.push(rgb[0] * face.shade, rgb[1] * face.shade, rgb[2] * face.shade);
                });
            });
        });
        return {
            positions: positions,
            colors: colors,
            triangles: positions.length / 9,
        };
    }

    function hexRgb(hex) {
        const n = parseInt(String(hex || '#9aa7b2').slice(1), 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }

    function mount(canvas) {
        const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
        if (!gl) return null;
        const program = programOf(gl);
        const posBuf = gl.createBuffer();
        const colorBuf = gl.createBuffer();
        const state = { yaw: 0.7, pitch: 0.55, distance: 24, target: [0, 0, 0], triangles: 0, mesh: null };
        let drag = null;
        canvas.addEventListener('pointerdown', function (event) {
            if (event.button !== 0) return;
            drag = { x: event.clientX, y: event.clientY };
            canvas.setPointerCapture(event.pointerId);
        });
        canvas.addEventListener('pointermove', function (event) {
            if (!drag) return;
            state.yaw += (event.clientX - drag.x) * 0.01;
            state.pitch = Math.max(-1.2, Math.min(1.2, state.pitch + (event.clientY - drag.y) * 0.01));
            drag.x = event.clientX;
            drag.y = event.clientY;
            draw();
        });
        canvas.addEventListener('pointerup', function () { drag = null; });
        canvas.addEventListener('wheel', function (event) {
            event.preventDefault();
            state.distance = Math.max(4, Math.min(180, state.distance * (event.deltaY < 0 ? 0.9 : 1.1)));
            draw();
        }, { passive: false });

        function draw() {
            const width = canvas.clientWidth || canvas.width;
            const height = canvas.clientHeight || canvas.height;
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0.91, 0.88, 0.82, 1);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.DEPTH_TEST);
            gl.useProgram(program.program);
            if (!state.mesh || !state.mesh.triangles) return;
            gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(state.mesh.positions), gl.STATIC_DRAW);
            gl.enableVertexAttribArray(program.pos);
            gl.vertexAttribPointer(program.pos, 3, gl.FLOAT, false, 0, 0);
            gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(state.mesh.colors), gl.STATIC_DRAW);
            gl.enableVertexAttribArray(program.color);
            gl.vertexAttribPointer(program.color, 3, gl.FLOAT, false, 0, 0);
            gl.uniformMatrix4fv(program.mvp, false, mvp(state, canvas.width / Math.max(canvas.height, 1)));
            gl.drawArrays(gl.TRIANGLES, 0, state.mesh.triangles * 3);
        }

        return {
            show: function (blocks) {
                state.mesh = mesh(blocks);
                state.triangles = state.mesh.triangles;
                const box = bounds(blocks);
                state.target = [
                    (box.minX + box.maxX) / 2,
                    (box.minY + box.maxY) / 2,
                    (box.minZ + box.maxZ) / 2,
                ];
                state.distance = Math.max(8, Math.max(box.maxX - box.minX, box.maxY - box.minY, box.maxZ - box.minZ) * 1.8);
                draw();
                return state.triangles;
            },
            resize: draw,
        };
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

    function programOf(gl) {
        const vs = compile(gl, gl.VERTEX_SHADER, 'attribute vec3 aPos; attribute vec3 aColor; uniform mat4 uMvp; varying vec3 vColor; void main(){ gl_Position = uMvp * vec4(aPos, 1.0); vColor = aColor; }');
        const fs = compile(gl, gl.FRAGMENT_SHADER, 'precision mediump float; varying vec3 vColor; void main(){ gl_FragColor = vec4(vColor, 1.0); }');
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        return { program: program, pos: gl.getAttribLocation(program, 'aPos'), color: gl.getAttribLocation(program, 'aColor'), mvp: gl.getUniformLocation(program, 'uMvp') };
    }

    function compile(gl, type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
    }

    function mvp(state, aspect) {
        const cp = Math.cos(state.pitch);
        const sp = Math.sin(state.pitch);
        const cy = Math.cos(state.yaw);
        const sy = Math.sin(state.yaw);
        const eye = [
            state.target[0] + state.distance * cp * sy,
            state.target[1] + state.distance * sp,
            state.target[2] + state.distance * cp * cy,
        ];
        return multiply(perspective(0.9, aspect, 0.1, 500), lookAt(eye, state.target, [0, 1, 0]));
    }

    function perspective(fovy, aspect, near, far) {
        const f = 1 / Math.tan(fovy / 2);
        const nf = 1 / (near - far);
        return [
            f / aspect, 0, 0, 0,
            0, f, 0, 0,
            0, 0, (far + near) * nf, -1,
            0, 0, (2 * far * near) * nf, 0,
        ];
    }

    function lookAt(eye, target, up) {
        let zx = eye[0] - target[0];
        let zy = eye[1] - target[1];
        let zz = eye[2] - target[2];
        let len = Math.hypot(zx, zy, zz) || 1;
        zx /= len; zy /= len; zz /= len;
        let xx = up[1] * zz - up[2] * zy;
        let xy = up[2] * zx - up[0] * zz;
        let xz = up[0] * zy - up[1] * zx;
        len = Math.hypot(xx, xy, xz) || 1;
        xx /= len; xy /= len; xz /= len;
        const yx = zy * xz - zz * xy;
        const yy = zz * xx - zx * xz;
        const yz = zx * xy - zy * xx;
        return [
            xx, yx, zx, 0,
            xy, yy, zy, 0,
            xz, yz, zz, 0,
            -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
            -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
            -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
            1,
        ];
    }

    function multiply(a, b) {
        const out = new Array(16);
        for (let col = 0; col < 4; col++) {
            for (let row = 0; row < 4; row++) {
                out[col * 4 + row] = a[row] * b[col * 4] + a[4 + row] * b[col * 4 + 1] + a[8 + row] * b[col * 4 + 2] + a[12 + row] * b[col * 4 + 3];
            }
        }
        return out;
    }

    return { mesh: mesh, mount: mount };
});
