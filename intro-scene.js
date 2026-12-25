// The 3D lab behind the intro and the main menu, built from simple shapes with three.js.
// Everything on stage is a function of the clock `t`, so the intro can be paused, skipped or
// jumped to any moment. menu.js owns the page around it (speech bubble, buttons, panels).
{
    const { Vector3, Color, Group, Mesh, Matrix4, Quaternion, Euler } = THREE;

    // ---- Script: when things happen, in seconds ----
    const CUE = {
        talk1: 3.4, screen: 7.6, click: 9.3, expired: 10.7, talk2: 13.2,
        phone: 16.4, grab: 17.9, message: 19.0, talk3: 23.6, stand: 26.8, walk: 27.5, arrive: 31.9, menu: 33.4
    };
    const LINES = [
        { from: 3.8, to: 7.5, at: 'head', text: 'Okay, finished with the build prep, just need to slice!' },
        { from: 13.6, to: 16.3, at: 'head', text: "Uh-oh, that's not good." },
        { from: 16.7, to: 18.2, at: 'phone', text: 'Bzzzt!' },
        { from: 24.0, to: 26.7, at: 'head', text: "Uh-oh, that's not good." }
    ];
    // Sounds, by their names in sounds.js. The footsteps follow his feet instead.
    const SOUNDS = [
        { at: CUE.expired, name: 'siren' }, { at: CUE.talk2 + 0.1, name: 'gasp' },
        { at: CUE.phone + 0.2, name: 'phone' }, { at: CUE.talk3 + 0.1, name: 'gasp' }
    ];
    // Christmas extra: a Santa hat, and a greeting on the menu. Set to false to take both away.
    const CHRISTMAS = true;
    const GREETING = 'Merry Christmas! Friends of the yellow stairs! Hope this little game helps you explain what you do all day to your family, or pass the time if they start talking politics.\n-Much love, Sam';

    // A tap jumps to the next of these
    const BEATS = [CUE.talk1, CUE.screen, CUE.talk2, CUE.phone, CUE.message, CUE.talk3, CUE.stand, CUE.menu];

    const clamp01 = v => Math.max(0, Math.min(1, v));
    const mix = (a, b, k) => a + (b - a) * k;
    const ramp = (t, a, b) => { const k = clamp01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
    const between = (t, a, b, soft = 0.25) => ramp(t, a, a + soft) * (1 - ramp(t, b - soft, b));

    // ---- Building blocks ----
    // Collects coloured shapes and joins them into one mesh, so a whole room costs one draw call
    class Kit {
        constructor() { this.positions = []; this.colours = []; }
        add(geometry, colour, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1]) {
            const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
            g.applyMatrix4(new Matrix4().compose(
                new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz)));
            const c = new Color(colour), p = g.attributes.position.array;
            for (let i = 0; i < p.length; i += 3) {
                this.positions.push(p[i], p[i + 1], p[i + 2]);
                this.colours.push(c.r, c.g, c.b);
            }
            return this;
        }
        box(colour, size, at, turn) { return this.add(new THREE.BoxGeometry(...size), colour, at, turn); }
        tube(colour, top, bottom, height, at, turn, sides = 8) {
            return this.add(new THREE.CylinderGeometry(top, bottom, height, sides), colour, at, turn);
        }
        blob(colour, radius, at, stretch, detail = 1) {
            return this.add(new THREE.IcosahedronGeometry(radius, detail), colour, at, undefined, stretch);
        }
        mesh(shadows = true) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
            g.computeVertexNormals(); // no shared corners, so every face stays flat
            const mesh = new Mesh(g, Kit.material);
            mesh.castShadow = mesh.receiveShadow = shadows;
            return mesh;
        }
    }
    Kit.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

    function picture(width, height, draw) {
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        const redraw = state => { ctx.clearRect(0, 0, width, height); draw(ctx, state); texture.needsUpdate = true; };
        redraw();
        return { texture, redraw };
    }
    const glowing = (width, height, texture, extra) =>
        new Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, ...extra }));

    const FONT = 'Bahnschrift, "DIN Alternate", "Roboto Condensed", "Segoe UI", system-ui, sans-serif';
    function wrap(ctx, text, x, y, width, lineHeight) {
        let line = '';
        for (const word of text.split(' ')) {
            if (line && ctx.measureText(`${line} ${word}`).width > width) { ctx.fillText(line, x, y); y += lineHeight; line = word; }
            else line = line ? `${line} ${word}` : word;
        }
        ctx.fillText(line, x, y);
        return y;
    }

    // ---- Colours ----
    const C = {
        wall: '#2f7f7c', wallLow: '#24625f', floor: '#c9b8a4', tile: '#bba892', skirting: '#17403f',
        wood: '#e0a368', woodDark: '#b97a45', metal: '#8d979a', dark: '#2a2f33', black: '#15181a', white: '#f4f1ea',
        shade: '#d9d5cc', yellow: '#ffd21f', orange: '#f0803c', green: '#4f9d4a', red: '#d8432f',
        skin: '#f0b792', skinShade: '#dd9c78', ear: '#e39a7e', hair: '#392b23', hairMid: '#4f3d32', hairLight: '#725c4b', brow: '#443229', trousers: '#4a3b57', shirt: '#dcdcec', coat: '#fbfaf5'
    };

    // ---- The room ----
    const DESK = { x: -1.42, z: 0, top: 0.75 };
    const SCREEN = { x: -1.13, y: 1.2, w: 0.96, h: 0.6 };
    const PRINTER = { x: 4.2, front: -0.7 };
    const WINDOW = { x: 3.82, y: 1.28, w: 1.06, h: 0.84 };

    function buildRoom() {
        const k = new Kit();
        k.box(C.floor, [16, 0.2, 9], [1.5, -0.1, 2]);
        for (let x = -6; x < 9; x += 1.5) for (let z = -2; z < 6; z += 1.5) {
            if ((Math.round(x / 1.5) + Math.round(z / 1.5)) % 2) k.box(C.tile, [1.48, 0.012, 1.48], [x + 0.75, 0, z + 0.3]);
        }
        // Walls: back, left, right
        k.box(C.wall, [11.6, 3.4, 0.2], [1.6, 1.7, -2.5]).box(C.wallLow, [11.6, 1, 0.04], [1.6, 0.5, -2.39]);
        k.box(C.yellow, [11.6, 0.05, 0.05], [1.6, 1.02, -2.39]).box(C.skirting, [11.6, 0.14, 0.06], [1.6, 0.07, -2.37]);
        k.box(C.wall, [0.2, 3.4, 5], [7.4, 1.7, -0.1]).box(C.wallLow, [0.04, 1, 5], [7.29, 0.5, -0.1]).box(C.yellow, [0.05, 0.05, 5], [7.29, 1.02, -0.1]);

        // Window frame (the dusk outside is a separate glowing picture)
        k.box(C.white, [2.1, 0.09, 0.14], [-1.9, 2.72, -2.36]).box(C.white, [2.2, 0.09, 0.24], [-1.9, 1.38, -2.32]);
        for (const x of [-2.9, -1.9, -0.9]) k.box(C.white, [0.08, 1.34, 0.12], [x, 2.05, -2.36]);

        // Desk
        k.box(C.wood, [0.92, 0.06, 1.9], [DESK.x, DESK.top - 0.03, 0]);
        for (const z of [-0.88, 0.88]) k.box(C.woodDark, [0.8, 0.7, 0.05], [DESK.x, 0.35, z]);
        k.box(C.woodDark, [0.05, 0.45, 1.75], [DESK.x + 0.36, 0.48, 0]);
        // Monitor
        k.box(C.black, [0.05, SCREEN.h + 0.07, SCREEN.w + 0.07], [SCREEN.x + 0.035, SCREEN.y, 0]);
        k.box(C.dark, [0.05, 0.3, 0.12], [SCREEN.x + 0.09, 0.9, 0]).box(C.dark, [0.24, 0.025, 0.36], [SCREEN.x + 0.05, 0.765, 0]);
        // Keyboard, mouse, mug, papers, lamp
        k.box(C.dark, [0.17, 0.02, 0.46], [-1.72, 0.765, 0.02], [0, 0, 0.05]);
        for (let r = 0; r < 4; r++) for (let n = 0; n < 10; n++) k.box(C.shade, [0.028, 0.012, 0.034], [-1.78 + r * 0.038, 0.778 + r * 0.002, -0.17 + n * 0.043]);
        k.tube(C.orange, 0.045, 0.04, 0.1, [-1.5, 0.8, -0.52]).add(new THREE.TorusGeometry(0.03, 0.01, 4, 8), C.orange, [-1.5, 0.8, -0.575], [0, Math.PI / 2, 0]);
        k.tube('#3b2216', 0.038, 0.038, 0.004, [-1.5, 0.851, -0.52]);
        k.box(C.white, [0.22, 0.02, 0.3], [-1.35, 0.76, 0.72], [0, 0.2, 0]).box(C.shade, [0.22, 0.02, 0.3], [-1.35, 0.78, 0.72], [0, -0.05, 0]);
        k.tube(C.yellow, 0.07, 0.08, 0.02, [-1.15, 0.76, -0.78]).tube(C.yellow, 0.012, 0.012, 0.42, [-1.15, 0.97, -0.78]);
        k.tube(C.yellow, 0.03, 0.1, 0.13, [-1.24, 1.17, -0.74], [0, 0, -0.7]);
        // Failed test prints
        k.tube(C.metal, 0.05, 0.05, 0.03, [-1.12, 0.765, 0.62], [0, 0, 0], 10).box(C.metal, [0.07, 0.07, 0.07], [-1.2, 0.785, 0.5], [0, 0.5, 0]);

        // Shelves with powder jars
        for (const y of [1.45, 1.95]) k.box(C.wood, [1.7, 0.05, 0.32], [0.75, y, -2.24]);
        const jars = [C.orange, C.white, C.metal, C.yellow, C.metal, C.red];
        jars.forEach((c, i) => {
            const x = 0.08 + i * 0.26, y = i % 2 ? 1.475 : 1.975;
            k.tube(c, 0.08, 0.08, 0.2, [x, y + 0.1, -2.24]).tube(C.dark, 0.085, 0.085, 0.04, [x, y + 0.21, -2.24]);
        });
        for (let i = 0; i < 5; i++) k.box([C.red, C.white, C.green, C.yellow, C.trousers][i], [0.05, 0.27, 0.2], [1.15 + i * 0.06, 2.11, -2.24], [0, 0, i === 4 ? 0.2 : 0]);
        // Cabinet below
        k.box(C.shade, [1.7, 0.9, 0.5], [0.75, 0.45, -2.12]).box(C.white, [0.82, 0.8, 0.02], [0.33, 0.46, -1.86]).box(C.white, [0.82, 0.8, 0.02], [1.17, 0.46, -1.86]);
        k.box(C.dark, [0.03, 0.16, 0.03], [0.68, 0.55, -1.84]).box(C.dark, [0.03, 0.16, 0.03], [0.82, 0.55, -1.84]);
        k.box(C.metal, [0.34, 0.22, 0.28], [0.3, 1.01, -2.12]).box(C.dark, [0.24, 0.1, 0.01], [0.3, 1.03, -1.975]);

        // Argon bottles, powder drums, plant
        for (const [x, c] of [[2.05, C.green], [2.42, C.green]]) {
            k.tube(c, 0.15, 0.15, 1.35, [x, 0.7, -2.1]).tube(C.dark, 0.05, 0.15, 0.16, [x, 1.45, -2.1]).tube(C.metal, 0.04, 0.04, 0.12, [x, 1.58, -2.1]);
        }
        k.box(C.metal, [0.8, 0.04, 0.04], [2.23, 1.05, -1.93]);
        for (const [x, z] of [[6.1, -1.7], [6.65, -1.35], [6.3, -0.95]]) {
            k.tube(C.yellow, 0.24, 0.24, 0.62, [x, 0.32, z], [0, 0, 0], 10).tube(C.dark, 0.25, 0.25, 0.05, [x, 0.64, z], [0, 0, 0], 10).tube(C.dark, 0.245, 0.245, 0.07, [x, 0.34, z], [0, 0, 0], 10);
        }
        k.tube(C.orange, 0.2, 0.14, 0.34, [-3.75, 0.17, -1.95]);
        for (let i = 0; i < 9; i++) {
            const a = i * 2.4, lean = 0.25 + (i % 3) * 0.22;
            k.add(new THREE.ConeGeometry(0.09, 0.75, 4), i % 2 ? C.green : '#3b7f3c',
                [-3.75 + Math.sin(a) * lean * 0.45, 0.72 - lean * 0.15, -1.95 + Math.cos(a) * lean * 0.45],
                [Math.cos(a) * lean, 0, -Math.sin(a) * lean], [1, 1, 0.4]);
        }
        // Ceiling lamp over the desk
        k.box(C.dark, [0.02, 0.5, 0.02], [-1.4, 3.2, 0]).box(C.dark, [1.5, 0.08, 0.26], [-1.4, 2.96, 0]);
        // Clock
        k.tube(C.dark, 0.23, 0.23, 0.05, [0.75, 2.62, -2.37], [Math.PI / 2, 0, 0], 14).tube(C.white, 0.2, 0.2, 0.06, [0.75, 2.62, -2.365], [Math.PI / 2, 0, 0], 14);
        k.box(C.black, [0.02, 0.11, 0.01], [0.72, 2.58, -2.33], [0, 0, -0.75]).box(C.black, [0.015, 0.16, 0.01], [0.75, 2.7, -2.33]);
        return k.mesh();
    }

    const buildLeftWall = () => new Kit().box(C.wall, [0.2, 3.4, 5], [-4.3, 1.7, -0.1])
        .box(C.wallLow, [0.04, 1, 5], [-4.19, 0.5, -0.1]).box(C.yellow, [0.05, 0.05, 5], [-4.19, 1.02, -0.1]).mesh();

    function buildPrinter() {
        const k = new Kit(), { x, front } = PRINTER, w = WINDOW;
        const depth = 1.3, mid = front - depth / 2, left = x - 1.15, right = x + 1.15, top = 2.1;
        const wl = w.x - w.w / 2, wr = w.x + w.w / 2, wb = w.y - w.h / 2, wt = w.y + w.h / 2;
        // Housing, as panels around the chamber opening
        const panel = (colour, x0, x1, y0, y1) => k.box(colour, [x1 - x0, y1 - y0, 0.3], [(x0 + x1) / 2, (y0 + y1) / 2, front - 0.15]);
        k.box(C.dark, [2.24, 0.12, depth - 0.06], [x, 0.06, mid]);
        panel(C.white, left, right, 0.12, wb);
        panel(C.white, left, wl, wb, wt);
        panel(C.white, wr, right, wb, wt);
        panel(C.white, left, right, wt, top);
        k.box(C.white, [0.08, top - 0.12, depth], [left + 0.04, top / 2 + 0.06, mid]).box(C.white, [0.08, top - 0.12, depth], [right - 0.04, top / 2 + 0.06, mid]);
        k.box(C.white, [2.3, 0.08, depth], [x, top - 0.04, mid]);
        k.box(C.yellow, [2.31, 0.09, 0.02], [x, 0.62, front + 0.005]).box(C.yellow, [0.02, 0.09, depth], [left - 0.005, 0.62, mid]);
        k.box(C.shade, [1.0, 0.4, 0.02], [x - 0.55, 0.34, front + 0.008]).box(C.shade, [1.0, 0.4, 0.02], [x + 0.55, 0.34, front + 0.008]);
        // Chamber
        const back = front - 1.1, floor = wb + 0.05, cm = (front + back) / 2;
        k.box('#59636a', [w.w + 0.2, w.h + 0.3, 0.04], [w.x, w.y, back]);
        k.box('#4b545a', [0.04, w.h + 0.3, 1], [wl - 0.05, w.y, cm]).box('#4b545a', [0.04, w.h + 0.3, 1], [wr + 0.05, w.y, cm]);
        k.box('#394147', [w.w + 0.2, 0.04, 1], [w.x, wt + 0.06, cm]).box('#6b767c', [w.w + 0.2, 0.04, 1.05], [w.x, floor - 0.03, cm]);
        k.box('#b9bdbd', [0.7, 0.02, 0.62], [w.x, floor, cm]);
        k.box(C.metal, [0.09, 0.1, 0.72], [w.x - 0.43, floor + 0.06, cm]).box(C.dark, [0.05, 0.03, 0.72], [w.x - 0.43, floor, cm]);
        k.tube(C.dark, 0.12, 0.09, 0.09, [w.x, wt, cm]);
        // Door frame, hinges, handle
        const f = 0.07;
        k.box(C.dark, [w.w + f * 2, f, 0.07], [w.x, wt + f / 2, front + 0.02]).box(C.dark, [w.w + f * 2, f, 0.07], [w.x, wb - f / 2, front + 0.02]);
        k.box(C.dark, [f, w.h, 0.07], [wl - f / 2, w.y, front + 0.02]).box(C.dark, [f, w.h, 0.07], [wr + f / 2, w.y, front + 0.02]);
        k.box(C.metal, [0.045, 0.34, 0.05], [wr + 0.035, w.y, front + 0.1]);
        // Control panel, emergency stop, light tower
        k.box(C.dark, [0.52, 0.4, 0.06], [x + 0.78, 1.42, front + 0.03]);
        k.tube(C.yellow, 0.075, 0.075, 0.03, [x + 0.78, 1.06, front + 0.015], [Math.PI / 2, 0, 0], 10).tube(C.red, 0.055, 0.045, 0.06, [x + 0.78, 1.06, front + 0.06], [Math.PI / 2, 0, 0], 10);
        k.tube(C.metal, 0.02, 0.02, 0.14, [right - 0.2, top + 0.07, mid]).tube(C.red, 0.055, 0.055, 0.1, [right - 0.2, top + 0.19, mid]).tube(C.orange, 0.055, 0.055, 0.1, [right - 0.2, top + 0.3, mid]);
        k.tube(C.dark, 0.06, 0.06, 0.03, [right - 0.2, top + 0.47, mid]);
        k.tube(C.metal, 0.09, 0.09, 1.2, [left + 0.35, top + 0.55, mid], [0, 0, 0], 8);
        const group = new Group();
        group.add(k.mesh());

        const lamp = new Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 8), new THREE.MeshBasicMaterial({ color: '#4dff8a' }));
        lamp.position.set(right - 0.2, top + 0.405, mid);
        const glass = new Mesh(new THREE.PlaneGeometry(w.w, w.h), new THREE.MeshBasicMaterial({ color: '#d8ff5a', transparent: true, opacity: 0.13, depthWrite: false }));
        glass.position.set(w.x, w.y, front + 0.01);

        // The layer waiting to be scanned: the same green outline as in the game
        const ring = new THREE.Shape([[-0.2, -0.2], [-0.05, -0.2], [-0.05, 0.05], [0.2, 0.05], [0.2, 0.2], [-0.2, 0.2]].map(p => new THREE.Vector2(...p)));
        ring.holes.push(new THREE.Path([[-0.18, -0.18], [-0.18, 0.18], [0.18, 0.18], [0.18, 0.07], [-0.07, 0.07], [-0.07, -0.18]].map(p => new THREE.Vector2(...p))));
        const outline = new Mesh(new THREE.ShapeGeometry(ring), new THREE.MeshBasicMaterial({ color: '#3dff8b', side: THREE.DoubleSide }));
        outline.rotation.x = Math.PI / 2;
        outline.position.set(w.x, floor + 0.013, cm);

        const beam = new Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 5).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#ff5b3a', transparent: true }));
        const spot = new Mesh(new THREE.CircleGeometry(0.02, 10), new THREE.MeshBasicMaterial({ color: '#ff7a4a' }));
        spot.rotation.x = -Math.PI / 2;
        group.add(lamp, glass, outline, beam, spot);
        const source = new Vector3(w.x, wt, cm), hit = new Vector3(), dir = new Vector3();
        const down = new Vector3(0, -1, 0);
        // Point the beam at a place on the bed; u and v run from -1 to 1
        const aim = (u, v, power) => {
            hit.set(w.x + u * 0.19, floor + 0.016, cm + v * 0.19);
            spot.position.copy(hit);
            dir.subVectors(hit, source);
            beam.position.copy(source);
            beam.scale.set(1 + power * 2, dir.length(), 1 + power * 2);
            beam.quaternion.setFromUnitVectors(down, dir.normalize());
            beam.material.opacity = 0.3 + power * 0.7;
            spot.material.color.set(power > 0.3 ? '#fff6d8' : '#ff7a4a');
            beam.material.color.set(power > 0.5 ? '#fff3c0' : '#ff5b3a');
            spot.scale.setScalar(1 + power * 3);
        };
        return { group, aim, lamp, centre: new Vector3(w.x, floor + 0.3, cm), bed: new Vector3(w.x, floor, cm) };
    }

    // ---- Pictures on screens and signs ----
    const SW = 1024, SH = 640, SLICE_BUTTON = { x: 790, y: 548, w: 206, h: 68 };
    function drawSlicer(ctx, state = { progress: -1 }) {
        ctx.fillStyle = '#dfe6e6'; ctx.fillRect(0, 0, SW, SH);
        const sky = ctx.createLinearGradient(0, 50, 0, SH);
        sky.addColorStop(0, '#b9d3d6'); sky.addColorStop(1, '#eef4f2');
        ctx.fillStyle = sky; ctx.fillRect(0, 50, 762, SH - 50);
        ctx.fillStyle = '#24312f'; ctx.fillRect(0, 0, SW, 50);
        ctx.fillStyle = '#fff'; ctx.font = `600 24px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.fillText('Build prep: bracket_final_v7_FINAL', 22, 26);
        // Build plate and part, in a simple slanted projection
        const at = (x, y, z) => [380 + (x - y) * 1.5, 420 + (x + y) * 0.62 - z * 1.5];
        const face = (colour, points) => {
            ctx.fillStyle = colour; ctx.beginPath();
            points.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...at(...p)));
            ctx.closePath(); ctx.fill();
        };
        face('#8b999b', [[-120, -120, 0], [120, -120, 0], [120, 120, 0], [-120, 120, 0]]);
        face('#6d7b7d', [[-120, 120, 0], [120, 120, 0], [120, 120, -14], [-120, 120, -14]]);
        face('#5d6a6c', [[120, -120, 0], [120, 120, 0], [120, 120, -14], [120, -120, -14]]);
        ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
        for (let n = -80; n <= 80; n += 40) {
            ctx.beginPath(); ctx.moveTo(...at(n, -120, 0)); ctx.lineTo(...at(n, 120, 0)); ctx.moveTo(...at(-120, n, 0)); ctx.lineTo(...at(120, n, 0)); ctx.stroke();
        }
        const block = (x0, x1, y0, y1, z0, z1) => {
            face('#ffb070', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
            face('#f0803c', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]);
            face('#c55f22', [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]);
        };
        block(-75, -35, -60, 60, 0, 150);
        block(-35, 75, -60, 60, 0, 40);
        ctx.fillStyle = '#7a3a12';
        const [hx, hy] = at(30, 0, 40);
        ctx.beginPath(); ctx.ellipse(hx, hy, 44, 19, 0, 0, Math.PI * 2); ctx.fill();
        // Side panel
        ctx.fillStyle = '#f7f9f8'; ctx.fillRect(762, 50, SW - 762, SH - 50);
        ctx.fillStyle = '#24312f'; ctx.font = `600 24px ${FONT}`; ctx.fillText('Print settings', 790, 92);
        [['Laser', '200 W'], ['Speed', '800 mm/s'], ['Layer', '30 µm'], ['Layers', '1,842'], ['Supports', 'Done'], ['Checks', 'Passed']].forEach(([a, b], i) => {
            const y = 148 + i * 56;
            ctx.fillStyle = '#e4eae9'; ctx.fillRect(790, y - 21, 206, 42);
            ctx.fillStyle = '#4d5a59'; ctx.font = `20px ${FONT}`; ctx.fillText(a, 802, y + 1);
            ctx.fillStyle = '#17191a'; ctx.textAlign = 'right'; ctx.fillText(b, 986, y + 1); ctx.textAlign = 'left';
        });
        const b = SLICE_BUTTON;
        ctx.fillStyle = state.progress >= 0 ? '#a7b2b0' : '#12a05c'; ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 10); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `700 34px ${FONT}`; ctx.textAlign = 'center';
        ctx.fillText(state.progress >= 0 ? 'Slicing…' : 'Slice', b.x + b.w / 2, b.y + b.h / 2 + 2);
        if (state.progress >= 0) {
            ctx.fillStyle = '#fff'; ctx.fillRect(40, 580, 680, 26);
            ctx.fillStyle = '#12a05c'; ctx.fillRect(40, 580, 680 * state.progress, 26);
        }
    }
    function drawPopup(ctx) {
        ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(16, 16, 704, 384);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 704, 384);
        ctx.fillStyle = '#d8301f'; ctx.fillRect(0, 0, 704, 84);
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.fillStyle = '#fff'; ctx.font = `700 50px ${FONT}`; ctx.fillText('Warning', 32, 45);
        ctx.fillText('×', 646, 42);
        ctx.fillStyle = '#ffd21f'; ctx.beginPath(); ctx.moveTo(112, 124); ctx.lineTo(192, 262); ctx.lineTo(32, 262); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#17191a'; ctx.font = `700 92px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('!', 112, 216);
        ctx.textAlign = 'left'; ctx.font = `700 66px ${FONT}`;
        ctx.fillText('Slicer license', 222, 160); ctx.fillText('expired!', 222, 232);
        ctx.fillStyle = '#d4dad9'; ctx.fillRect(492, 298, 180, 60);
        ctx.fillStyle = '#17191a'; ctx.font = `600 34px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('OK', 582, 330);
    }
    const PW = 480, PH = 960;
    function drawPhone(ctx, state = 'off') {
        ctx.fillStyle = state === 'off' ? '#0c1012' : '#e9efe9'; ctx.fillRect(0, 0, PW, PH);
        if (state === 'off') return;
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
        ctx.fillStyle = '#24625f'; ctx.fillRect(0, 0, PW, 150);
        ctx.fillStyle = '#ffd21f'; ctx.beginPath(); ctx.arc(72, 90, 38, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#17191a'; ctx.font = `700 44px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('B', 72, 106);
        ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `700 46px ${FONT}`; ctx.fillText('The boss', 128, 106);
        let y = 180;
        const bubble = text => {
            ctx.font = `600 46px ${FONT}`;
            ctx.fillStyle = '#fff';
            const height = wrap(ctx, text, 44, y + 58, PW - 96, 54) - y + 28; // measured first, then drawn over
            ctx.beginPath(); ctx.roundRect(20, y, PW - 48, height, 26); ctx.fill();
            ctx.fillStyle = '#17191a'; wrap(ctx, text, 44, y + 58, PW - 96, 54);
            y += height + 18;
        };
        if (state === 'typing') {
            ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(22, 190, 150, 82, 26); ctx.fill();
            ctx.fillStyle = '#8b9a97'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(62 + i * 35, 231, 10, 0, Math.PI * 2); ctx.fill(); }
            return;
        }
        bubble('Have you started the print?');
        if (state === 'one') return;
        bubble('It needs to be ready for tomorrow,');
        if (state === 'two') return;
        bubble("otherwise you're fired!");
    }
    function drawDusk(ctx) {
        const g = ctx.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, '#5b4a86'); g.addColorStop(0.5, '#ee7f5b'); g.addColorStop(1, '#ffd28a');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 400, 256);
        ctx.fillStyle = '#fff0c0'; ctx.beginPath(); ctx.arc(290, 178, 24, 0, Math.PI * 2); ctx.fill();
        const hill = (colour, points) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.moveTo(0, 256); points.forEach(p => ctx.lineTo(...p)); ctx.lineTo(400, 256); ctx.fill(); };
        hill('#a14f63', [[0, 190], [70, 160], [150, 205], [230, 170], [320, 212], [400, 180]]);
        hill('#4a3558', [[0, 226], [50, 226], [50, 196], [84, 196], [84, 222], [130, 222], [130, 176], [142, 166], [154, 176], [154, 224], [220, 224], [220, 204], [262, 204], [262, 228], [330, 228], [330, 190], [364, 190], [364, 226], [400, 226]]);
        ctx.fillStyle = '#ffd98a';
        for (const [x, y] of [[58, 204], [70, 204], [136, 184], [146, 196], [230, 212], [246, 212], [338, 198], [352, 210]]) ctx.fillRect(x, y, 5, 7);
    }
    function drawBoard(ctx) {
        ctx.fillStyle = '#fdfdf9'; ctx.fillRect(0, 0, 400, 256);
        ctx.strokeStyle = '#d8432f'; ctx.fillStyle = '#d8432f'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.font = `700 34px ${FONT}`; ctx.fillText('DEADLINE: TOMORROW', 24, 48);
        ctx.strokeStyle = '#17191a'; ctx.beginPath(); ctx.moveTo(40, 80); ctx.lineTo(40, 225); ctx.lineTo(200, 225); ctx.stroke();
        ctx.strokeStyle = '#0b7a75'; ctx.beginPath(); ctx.moveTo(46, 215); ctx.bezierCurveTo(90, 60, 130, 70, 190, 205); ctx.stroke();
        ctx.strokeStyle = '#e2703a'; ctx.beginPath();
        for (let i = 0; i < 6; i++) { ctx.moveTo(240, 96 + i * 24); ctx.lineTo(370, 96 + i * 24); ctx.lineTo(370, 108 + i * 24); }
        ctx.stroke();
    }
    function drawPanel(ctx) {
        ctx.fillStyle = '#0e2a28'; ctx.fillRect(0, 0, 256, 184);
        ctx.fillStyle = '#ffd21f'; ctx.fillRect(0, 0, 256, 44);
        ctx.fillStyle = '#17191a'; ctx.font = `700 27px ${FONT}`; ctx.textBaseline = 'middle'; ctx.fillText('Manual mode', 14, 23);
        ctx.strokeStyle = '#3dff8b'; ctx.lineWidth = 5; ctx.strokeRect(24, 66, 84, 94);
        ctx.fillStyle = '#bfe9dc'; for (let i = 0; i < 4; i++) ctx.fillRect(130, 70 + i * 24, [100, 74, 90, 50][i], 11);
    }
    function drawSign(ctx) {
        ctx.fillStyle = '#ffd21f'; ctx.fillRect(0, 0, 256, 220);
        ctx.strokeStyle = ctx.fillStyle = '#17191a'; ctx.lineWidth = 12; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(128, 24); ctx.lineTo(228, 196); ctx.lineTo(28, 196); ctx.closePath(); ctx.stroke();
        ctx.beginPath(); ctx.arc(128, 142, 13, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 5; ctx.beginPath();
        for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, r = i % 2 ? 26 : 36; ctx.moveTo(128, 142); ctx.lineTo(128 + Math.cos(a) * r, 142 + Math.sin(a) * r); }
        ctx.lineTo(196, 142); ctx.stroke();
    }

    // ---- The researcher ----
    // Faces +z in his own space, with his right hand at -x. Limbs are placed by their end
    // points: give a hand or foot a position and the elbow or knee follows.
    const DOWN = new Vector3(0, -1, 0);
    const EYE = { x: 0.074, y: 0.036 };
    class Researcher {
        constructor() {
            this.root = new Group();
            this.body = new Group();
            this.head = new Group();
            this.root.add(this.body);
            this.body.add(this.head);

            const chest = new Kit();
            chest.add(new THREE.CylinderGeometry(0.15, 0.2, 0.5, 8), C.coat, [0, 0.27, 0], [0, Math.PI / 8, 0], [1.12, 1, 0.8]);
            chest.add(new THREE.ConeGeometry(0.075, 0.3, 3), C.shirt, [0, 0.4, 0.115], [Math.PI - 0.1, Math.PI, 0], [1, 1, 0.45]);
            // Open white collar
            chest.add(new THREE.ConeGeometry(0.034, 0.12, 3), C.skin, [0, 0.485, 0.118], [Math.PI - 0.15, Math.PI, 0], [1, 1, 0.5]);
            for (const side of [-1, 1]) chest.box('#eeeef8', [0.05, 0.1, 0.016], [side * 0.052, 0.51, 0.104], [-0.35, side * 0.5, side * -0.42]);
            chest.box(C.shade, [0.045, 0.24, 0.016], [-0.07, 0.42, 0.138], [-0.1, 0, 0.3]).box(C.shade, [0.045, 0.24, 0.016], [0.07, 0.42, 0.138], [-0.1, 0, -0.3]);
            for (const y of [0.1, 0.2]) chest.blob(C.metal, 0.012, [0.012, y, 0.158 + (0.2 - y) * 0.09], undefined, 0);
            chest.box(C.shade, [0.085, 0.09, 0.012], [0.105, 0.27, 0.142], [-0.08, 0.35, 0]).box(C.yellow, [0.014, 0.08, 0.014], [0.09, 0.32, 0.152]).box('#0b7a75', [0.014, 0.07, 0.014], [0.115, 0.32, 0.144]);
            chest.tube(C.skinShade, 0.062, 0.068, 0.12, [0, 0.55, 0], undefined, 8);
            this.body.add(chest.mesh());

            const tail = new Kit();
            tail.add(new THREE.CylinderGeometry(0.2, 0.27, 0.46, 9, 1, true, 0.22, Math.PI * 2 - 0.44), C.coat, [0, -0.23, 0], undefined, [1.1, 1, 0.82]);
            this.tail = tail.mesh();
            this.body.add(this.tail);
            this.tail.position.y = 0.05;

            this._buildHead();

            const limb = (colour, r0, r1, length, extra) => {
                const k = new Kit().tube(colour, r0, r1, length, [0, -length / 2, 0], undefined, 7).blob(colour, r1 * 1.02, [0, -length, 0], undefined, 0);
                extra?.(k);
                const m = k.mesh();
                this.root.add(m);
                return m;
            };
            const hand = k => k.tube(C.shade, 0.047, 0.05, 0.05, [0, -0.215, 0], undefined, 7).blob(C.skin, 0.052, [0, -0.275, 0], [1, 1.1, 0.8]).blob(C.skin, 0.022, [0, -0.262, 0.045], undefined, 0);
            this.arms = [-1, 1].map(() => [limb(C.coat, 0.062, 0.052, 0.27), limb(C.coat, 0.052, 0.045, 0.22, hand)]);
            this.legs = [-1, 1].map(() => [limb(C.trousers, 0.088, 0.068, 0.42), limb(C.trousers, 0.068, 0.052, 0.4)]);
            this.laps = [-1, 1].map(() => limb(C.coat, 0.1, 0.092, 0.27)); // coat over the thighs while seated
            this.feet = [-1, 1].map(() => {
                const m = new Kit().box('#3a2a22', [0.1, 0.085, 0.25], [0, -0.015, 0.055]).box(C.shade, [0.105, 0.025, 0.26], [0, -0.062, 0.055]).mesh();
                this.root.add(m);
                return m;
            });
        }

        _buildHead() {
            this.head.position.set(0, 0.75, 0.01);
            const h = new Group(), k = new Kit();
            h.scale.setScalar(0.84);
            this.head.add(h);
            const surface = (colour, triangles) => {
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(2), 3));
                k.add(g, colour);
            };

            // ---- Skull: rings from chin to crown, each [height, half width, reach to the front, reach to the back] ----
            const RINGS = [
                [-0.216, 0.05, 0.13, -0.05], [-0.202, 0.08, 0.147, -0.03], [-0.17, 0.112, 0.152, 0.0], [-0.13, 0.133, 0.149, 0.05],
                [-0.09, 0.144, 0.149, 0.085], [-0.05, 0.149, 0.15, 0.11], [-0.01, 0.153, 0.148, 0.135], [0.036, 0.154, 0.14, 0.155],
                [0.075, 0.151, 0.153, 0.165], [0.12, 0.146, 0.15, 0.168], [0.17, 0.135, 0.137, 0.16], [0.198, 0.122, 0.122, 0.149], [0.225, 0.104, 0.103, 0.133], [0.262, 0.05, 0.05, 0.07]
            ];
            const SIDES = 20;
            const point = ([y, half, front, back], n, grow = 0) => {
                const a = (n / SIDES) * Math.PI * 2, sin = Math.sin(a), cos = Math.cos(a), square = 0.84; // below 1: flatter front and sides
                const x = Math.sign(sin) * Math.abs(sin) ** square * (half + grow);
                const z = Math.sign(cos) * Math.abs(cos) ** square * ((cos > 0 ? front : back) + grow);
                return [x, y, z];
            };
            for (let i = 0; i < RINGS.length - 1; i++) {
                const tris = [];
                for (let n = 0; n < SIDES; n++) {
                    const a = point(RINGS[i], n), b = point(RINGS[i], n + 1), c = point(RINGS[i + 1], n + 1), d = point(RINGS[i + 1], n);
                    tris.push([a, b, c], [a, c, d]);
                }
                surface(i < 3 ? '#e6aa86' : C.skin, tris);
            }
            surface(C.skinShade, Array.from({ length: SIDES }, (_, n) => [[0, -0.212, 0.04], point(RINGS[0], n + 1), point(RINGS[0], n)]));

            // Ears
            for (const s of [-1, 1]) {
                k.add(new THREE.IcosahedronGeometry(1, 1), C.ear, [s * 0.166, -0.004, -0.012], [0, s * -0.35, s * -0.12], [0.014, 0.054, 0.031]);
                k.add(new THREE.IcosahedronGeometry(1, 0), C.skinShade, [s * 0.176, 0.002, -0.006], [0, s * -0.35, s * -0.12], [0.008, 0.03, 0.016]);
            }

            // Nose: straight bridge, broad tip, nostrils
            {
                const top = s => [s * 0.015, 0.04, 0.143], mid = s => [s * 0.019, -0.004, 0.163], tip = s => [s * 0.025, -0.04, 0.186];
                const cheek = s => [s * 0.032, -0.012, 0.146], wing = s => [s * 0.05, -0.052, 0.152], under = s => [s * 0.023, -0.062, 0.177], base = [0, -0.072, 0.148];
                surface(C.skin, [[top(-1), mid(-1), mid(1)], [top(-1), mid(1), top(1)], [mid(-1), tip(-1), tip(1)], [mid(-1), tip(1), mid(1)]]);
                for (const s of [-1, 1]) surface('#e8ab87', [[top(s), cheek(s), mid(s)], [mid(s), cheek(s), wing(s)], [mid(s), wing(s), tip(s)], [tip(s), wing(s), under(s)]]);
                surface('#cf8b69', [[tip(-1), under(-1), under(1)], [tip(-1), under(1), tip(1)], [under(-1), wing(-1), base], [under(1), base, wing(1)], [under(-1), base, under(1)]]);
            }

            // ---- Hair ----
            // A close shell over the back and sides, leaving the face and ears free
            const hairFrom = y => (y > 0.2 ? 0 : y > 0.17 ? 2.6 : y > 0.1 ? 3.5 : y > 0.0 ? 4.5 : 7); // first side of the ring, counted from the front
            for (let i = 4; i < RINGS.length - 1; i++) {
                const low = RINGS[i], high = RINGS[i + 1], tris = [], grow = y => (y > 0.1 ? 0.026 : y > 0 ? 0.02 : 0.014);
                for (let n = 0; n < SIDES; n++) {
                    const fromFront = Math.min(n + 0.5, SIDES - n - 0.5);
                    if (fromFront < hairFrom((low[0] + high[0]) / 2)) continue;
                    const a = point(low, n, grow(low[0])), b = point(low, n + 1, grow(low[0])), c = point(high, n + 1, grow(high[0])), d = point(high, n, grow(high[0]));
                    tris.push([a, b, c], [a, c, d]);
                    // Close the edges, so the hair has thickness
                    for (const [p, q, m, r] of [[n, a, low, low], [n + 1, b, low, low]]) {
                        const top = p === n ? d : c;
                        tris.push([q, top, point(low, p)], [top, point(high, p), point(low, p)]);
                    }
                    tris.push([a, point(low, n), b], [b, point(low, n), point(low, n + 1)]);
                }
                surface(i % 2 ? C.hair : '#3a2b23', tris);
            }
            const crown = RINGS[RINGS.length - 1];
            surface(C.hair, Array.from({ length: SIDES }, (_, n) => [[0, 0.3, -0.01], point(crown, n, 0.026), point(crown, n + 1, 0.026)]));

            // Long locks on top: each follows a curve, is ridged along the middle and tapers to a point
            const centre = new Vector3(0, 0.08, -0.02);
            const lock = (colour, width, thick, ...points) => {
                const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => (CHRISTMAS && y > 0.19 ? [x * 0.86, Math.min(y, 0.3), z * 0.84] : [x, y, z])) // tucked under the hat
                    .map(([x, y, z]) => new Vector3(x * 1.05, y > 0.2 ? 0.2 + (y - 0.2) * 0.9 : y, z))), STEPS = 8, rows = [];
                for (let i = 0; i <= STEPS; i++) {
                    const u = i / STEPS, at = curve.getPoint(u), along = curve.getTangent(u);
                    const out = at.clone().sub(centre).normalize();
                    const across = new Vector3().crossVectors(along, out).normalize();
                    out.crossVectors(across, along).normalize();
                    const size = u < 0.4 ? mix(0.6, 1, u / 0.4) : Math.max(0.03, Math.cos(((u - 0.4) / 0.6) * Math.PI / 2) ** 0.75);
                    const place = (a, o) => at.clone().addScaledVector(across, a * width * size).addScaledVector(out, o * thick * size).toArray();
                    rows.push([place(-1, -0.35), place(-0.35, 0.85), place(0.4, 1), place(1, -0.2), place(0, -1)]);
                }
                const tris = [];
                for (let i = 0; i < STEPS; i++) for (let n = 0; n < 5; n++) {
                    const m = (n + 1) % 5;
                    tris.push([rows[i][n], rows[i + 1][n], rows[i + 1][m]], [rows[i][n], rows[i + 1][m], rows[i][m]]);
                }
                surface(colour, tris);
            };
            // From the parting on his left, up and over to his right
            lock(C.hair, 0.05, 0.03, [0.09, 0.245, -0.11], [-0.01, 0.31, -0.09], [-0.1, 0.27, -0.09], [-0.155, 0.16, -0.11]);
            lock(C.hairMid, 0.05, 0.032, [0.1, 0.255, -0.05], [0.0, 0.33, -0.03], [-0.11, 0.29, -0.03], [-0.172, 0.17, -0.05]);
            lock(C.hair, 0.048, 0.034, [0.105, 0.255, 0.01], [0.01, 0.336, 0.035], [-0.105, 0.3, 0.035], [-0.176, 0.175, 0.01]);
            lock(C.hairLight, 0.04, 0.032, [0.11, 0.25, 0.05], [0.02, 0.33, 0.09], [-0.095, 0.297, 0.09], [-0.172, 0.185, 0.05]);
            lock(C.hairMid, 0.042, 0.032, [0.105, 0.24, 0.085], [0.02, 0.305, 0.135], [-0.085, 0.272, 0.135], [-0.162, 0.165, 0.085]);
            lock(C.hair, 0.036, 0.028, [0.09, 0.222, 0.115], [0.01, 0.265, 0.16], [-0.075, 0.232, 0.158], [-0.142, 0.143, 0.115]);
            lock(C.hairLight, 0.022, 0.02, [0.07, 0.24, 0.135], [0.0, 0.268, 0.178], [-0.065, 0.236, 0.184], [-0.128, 0.142, 0.142]);
            lock(C.hairMid, 0.03, 0.018, [0.05, 0.226, 0.125], [0.0, 0.232, 0.15], [-0.05, 0.204, 0.158], [-0.092, 0.138, 0.148]);
            lock(C.hair, 0.026, 0.016, [0.075, 0.225, 0.11], [0.04, 0.222, 0.138], [0.0, 0.204, 0.15], [-0.045, 0.165, 0.152]);
            // Down the back of the head
            for (const [x, colour] of [[-0.09, C.hairMid], [-0.03, C.hair], [0.035, C.hairMid], [0.095, C.hair]]) {
                lock(colour, 0.045, 0.024, [x * 0.5, 0.3, -0.06], [x * 0.9, 0.27, -0.14], [x * 1.1, 0.15, -0.192], [x, -0.03, -0.17]);
            }
            // From the parting down his left side
            lock(C.hair, 0.045, 0.026, [0.06, 0.27, -0.09], [0.13, 0.245, -0.09], [0.166, 0.16, -0.09], [0.16, 0.05, -0.085]);
            lock(C.hairMid, 0.045, 0.028, [0.06, 0.285, -0.02], [0.135, 0.26, -0.015], [0.172, 0.17, -0.015], [0.163, 0.06, -0.01]);
            lock(C.hair, 0.04, 0.028, [0.06, 0.28, 0.045], [0.13, 0.25, 0.055], [0.165, 0.17, 0.05], [0.156, 0.07, 0.04]);
            lock(C.hairLight, 0.028, 0.024, [0.05, 0.262, 0.1], [0.105, 0.24, 0.112], [0.147, 0.175, 0.095], [0.15, 0.095, 0.07]);
            lock(C.hairMid, 0.026, 0.02, [0.035, 0.232, 0.135], [0.08, 0.222, 0.138], [0.122, 0.182, 0.118], [0.147, 0.11, 0.082]);
            if (CHRISTMAS) this._addSantaHat(k);
            const bust = k.mesh();
            h.add(bust);

            // ---- Moving parts ----
            const part = (colour, geometry, x, y, z, turn = 0) => {
                const m = new Mesh(geometry, new THREE.MeshBasicMaterial({ color: colour }));
                m.position.set(x, y, z);
                m.rotation.y = turn;
                h.add(m);
                return m;
            };
            const both = make => [-1, 1].map(make);
            const slab = (outline, depth, side = 1) => {
                const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x * side, y)));
                return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
            };
            const ball = new THREE.IcosahedronGeometry(1, 2);
            this.eyes = both(s => part('#f6efe9', ball, s * EYE.x, EYE.y, 0.131, s * 0.3));
            this.irises = both(s => part('#4b3020', ball, s * EYE.x - s * 0.002, EYE.y, 0.143, s * 0.2));
            this.glints = both(s => part('#ffffff', ball, s * EYE.x + 0.005, EYE.y + 0.006, 0.149));
            // Upper lids with lashes, from the nose outwards
            this.lids = both(s => part('#5a3a2a', slab([[-0.037, -0.006], [-0.022, 0.0085], [0.004, 0.0125], [0.026, 0.007], [0.04, -0.006], [0.025, 0.002], [0.004, 0.0065], [-0.02, 0.003]], 0.006, s), s * EYE.x, EYE.y, 0.14, s * 0.3));
            this.brows = both(s => part(C.brow, slab([[-0.047, -0.011], [-0.049, 0.006], [-0.015, 0.0125], [0.022, 0.0135], [0.053, -0.001], [0.022, 0.0005], [-0.014, -0.0045]], 0.012, s), s * 0.077, EYE.y, 0.141, s * 0.3));
            this.lips = new Group();
            this.lips.position.set(0, -0.116, 0.146);
            const lip = (colour, outline, z) => {
                const g = slab(outline, 0.01), p = g.attributes.position;
                for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - 1.6 * p.getX(i) ** 2); // follows the curve of the face
                const m = new Mesh(g, new THREE.MeshBasicMaterial({ color: colour }));
                m.position.z = z;
                this.lips.add(m);
            };
            lip('#b5655a', [[-0.064, 0.008], [-0.03, 0.007], [-0.01, 0.0105], [0, 0.008], [0.01, 0.0105], [0.03, 0.007], [0.064, 0.009], [0.035, -0.002], [0, -0.004], [-0.035, -0.002]], 0.001);
            lip('#cf8072', [[-0.05, 0.002], [0, -0.003], [0.05, 0.002], [0.028, -0.0125], [0, -0.0165], [-0.028, -0.0125]], 0.0);
            lip('#7c3b34', [[-0.066, 0.0085], [-0.035, 0.0005], [0, -0.002], [0.035, 0.0005], [0.066, 0.0125], [0.035, -0.0025], [0, -0.005], [-0.035, -0.0025]], 0.0025);
            h.add(this.lips);
            this.mouth = part('#8a332c', ball, 0, -0.118, 0.146);
            this.sweat = part('#9fe3ff', new THREE.ConeGeometry(0.02, 0.06, 5), 0.146, 0.1, 0.09);
        }

        // Rings from the brim to the tip: [x, y, z, radius, tilt]. The end flops over to his left.
        _addSantaHat(k) {
            const RED = ['#d3262b', '#b81d24'], SIDES = 12;
            const rings = [[0, 0.205, -0.012, 0.2, 0], [0, 0.29, -0.02, 0.186, 0], [0.012, 0.37, -0.03, 0.145, -0.15], [0.05, 0.44, -0.035, 0.1, -0.6], [0.115, 0.465, -0.03, 0.07, -1.3], [0.18, 0.43, -0.015, 0.045, -2.1], [0.215, 0.365, 0, 0.02, -2.7]]
                .map(([x, y, z, r, tilt]) => Array.from({ length: SIDES }, (_, n) => {
                    const a = (n / SIDES) * Math.PI * 2, across = Math.cos(a) * r;
                    return [x + across * Math.cos(tilt), y + across * Math.sin(tilt), z + Math.sin(a) * r];
                }));
            for (let i = 0; i < rings.length - 1; i++) {
                const tris = [];
                for (let n = 0; n < SIDES; n++) {
                    const m = (n + 1) % SIDES, [a, b, c, d] = [rings[i][n], rings[i][m], rings[i + 1][m], rings[i + 1][n]];
                    tris.push([a, c, b], [a, d, c]);
                }
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
                k.add(g, RED[i % 2]);
            }
            k.add(new THREE.TorusGeometry(0.192, 0.036, 6, 14), '#f7f4ee', [0, 0.215, -0.012], [Math.PI / 2 - 0.1, 0, 0], [1, 1, 1.15]);
            k.add(new THREE.IcosahedronGeometry(0.05, 1), '#f7f4ee', [0.222, 0.335, 0.004]);
        }

        // Two-bone reach from a to b, bending towards `pole`
        _reach([upper, lower], a, b, l1, l2, pole) {
            const dir = new Vector3().subVectors(b, a);
            const d = Math.min(dir.length(), l1 + l2 - 0.002);
            dir.normalize();
            const cos = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
            const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
            const joint = a.clone().addScaledVector(dir, l1 * cos).addScaledVector(bend, l1 * Math.sqrt(1 - cos * cos));
            const end = a.clone().addScaledVector(dir, d);
            upper.position.copy(a);
            upper.quaternion.setFromUnitVectors(DOWN, joint.clone().sub(a).normalize());
            lower.position.copy(joint);
            lower.quaternion.setFromUnitVectors(DOWN, end.clone().sub(joint).normalize());
            return end;
        }

        // pose: { x, z, yaw, hip, lean, sit, hands: [right, left], feet: [right, left], headYaw, headPitch, headTilt, worry, talk, blink, sweat }
        apply(p) {
            this.root.position.set(p.x, 0, p.z);
            this.root.rotation.y = p.yaw;
            this.body.position.set(p.sway ?? 0, p.hip, 0);
            this.body.rotation.set(p.lean, 0, p.roll ?? 0);
            this.body.updateMatrix();
            this.tail.visible = p.sit < 0.6;
            this.tail.scale.set(1, 1 - p.sit * 0.8, 1);
            [-1, 1].forEach((side, i) => {
                const shoulder = new Vector3(side * 0.185, 0.46, 0).applyMatrix4(this.body.matrix);
                this._reach(this.arms[i], shoulder, p.hands[i], 0.27, 0.275, new Vector3(side * 0.7, -1, -0.5));
                const hip = new Vector3(side * 0.095 + (p.sway ?? 0), p.hip + 0.01, 0);
                const ankle = this._reach(this.legs[i], hip, p.feet[i], 0.42, 0.4, new Vector3(side * 0.08, 0.4, 1));
                this.laps[i].visible = p.sit > 0.4;
                this.laps[i].position.copy(this.legs[i][0].position);
                this.laps[i].quaternion.copy(this.legs[i][0].quaternion);
                this.feet[i].position.copy(ankle);
                this.feet[i].rotation.x = p.toes?.[i] ?? 0;
            });
            this.head.rotation.set(p.headPitch, p.headYaw, p.headTilt ?? 0, 'YXZ');
            const w = p.worry, open = p.blink ? 0.12 : 1, worried = w >= 0.3, talking = p.talk > 0;
            const tall = mix(0.0155, 0.031, w) * open; // half the height of an open eye
            this.eyes.forEach(e => e.scale.set(0.034, tall, 0.014));
            this.irises.forEach(e => e.scale.set(mix(0.0155, 0.0145, w), Math.min(tall * 0.97, mix(0.0155, 0.0145, w)), 0.006));
            this.glints.forEach(e => e.scale.set(0.0042, 0.0042 * open, 0.002));
            this.lids.forEach(l => { l.position.y = EYE.y + tall * 0.55; l.scale.y = mix(0.75, 1.5, w) * open; });
            this.brows.forEach((b, i) => { b.position.y = EYE.y + mix(0.036, 0.062, w); b.rotation.z = (i ? -1 : 1) * mix(0.05, 0.32, w); });
            this.lips.visible = !talking; // one mouth at a time: closed lips, or an open mouth while he talks
            this.lips.scale.set(worried ? 0.72 : 1, worried ? -1 : 1, 1); // turned over, the smile becomes a tense frown
            this.mouth.visible = talking;
            this.mouth.scale.set(mix(0.045, 0.027, w), mix(0.008, 0.022, w) + p.talk * 0.02, 0.012);
            this.sweat.visible = p.sweat > 0;
            this.sweat.position.y = 0.1 - (p.sweat % 1) * 0.14;
        }
    }

    // ---- Stage ----
    class IntroScene {
        // onFrame receives { line, beside, x, y, state } so the page can place the speech bubble
        constructor(canvas, { touch = false, calm = false, onFrame = () => {} } = {}) {
            this.canvas = canvas;
            this.calm = calm; // reduced motion: cuts only, no camera moves
            this.onFrame = onFrame;
            this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
            this.renderer.shadowMap.enabled = true;
            this.renderer.shadowMap.type = THREE.PCFShadowMap;
            this.maxRatio = touch ? 1.75 : 2;
            this.ratio = Math.min(devicePixelRatio || 1, this.maxRatio);
            this.t = 0;
            this.state = 'intro'; // 'intro' | 'menu' | 'launch' | 'off'
            this.launched = 0;
            this.slow = 0;

            const scene = this.scene = new THREE.Scene();
            scene.background = new Color('#123534');
            this.camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
            scene.add(this.sky = new THREE.HemisphereLight('#fff1dd', '#9a948c', 1.9));
            const sun = this.sun = new THREE.DirectionalLight('#ffe9c9', 2.3);
            sun.position.set(-1.5, 7, 6);
            sun.target.position.set(1.5, 0, -0.5);
            sun.castShadow = true;
            sun.shadow.mapSize.setScalar(touch ? 1024 : 2048);
            Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5, near: 1, far: 16 });
            sun.shadow.normalBias = 0.03;
            sun.shadow.bias = -0.0015;
            scene.add(sun, sun.target);
            this.screenLight = new THREE.PointLight('#bfe9ff', 1.2, 3);
            this.screenLight.position.set(SCREEN.x - 0.35, SCREEN.y, 0);
            this.chamberLight = new THREE.PointLight('#fff0b8', 1.6, 2.2);
            scene.add(this.screenLight, this.chamberLight);

            scene.add(buildRoom(), this.leftWall = buildLeftWall());
            this.printer = buildPrinter();
            scene.add(this.printer.group);
            this.chamberLight.position.copy(this.printer.centre).add(new Vector3(0, 0.25, 0.1));

            const put = (mesh, x, y, z, ry = 0) => { mesh.position.set(x, y, z); mesh.rotation.y = ry; scene.add(mesh); return mesh; };
            put(glowing(2, 1.28, picture(400, 256, drawDusk).texture), -1.9, 2.05, -2.38);
            const board = new Kit().box(C.metal, [1.62, 1.02, 0.03]).mesh();
            put(board, 5.95, 1.95, -2.385);
            put(glowing(1.55, 0.95, picture(400, 256, drawBoard).texture, { color: '#dcdcd6' }), 5.95, 1.95, -2.36);
            put(glowing(0.46, 0.33, picture(256, 184, drawPanel).texture), PRINTER.x + 0.78, 1.42, PRINTER.front + 0.065);
            put(glowing(0.24, 0.206, picture(256, 220, drawSign).texture), PRINTER.x + 0.78, 1.84, PRINTER.front + 0.012);
            put(new Mesh(new THREE.BoxGeometry(1.4, 0.03, 0.18), new THREE.MeshBasicMaterial({ color: '#fffbe6' })), -1.4, 2.91, 0);

            // Monitor contents: the slicer, a mouse pointer and the pop-up are separate layers
            this.monitor = put(new Group(), SCREEN.x, SCREEN.y, 0, -Math.PI / 2);
            this.slicer = picture(SW, SH, drawSlicer);
            this.monitor.add(glowing(SCREEN.w, SCREEN.h, this.slicer.texture));
            const clear = { transparent: true, depthWrite: false };
            this.popup = glowing(720 / SW * SCREEN.w, 400 / SH * SCREEN.h, picture(720, 400, drawPopup).texture, clear);
            this.popup.position.z = 0.004;
            this.pointer = glowing(0.036, 0.054, picture(48, 72, ctx => {
                ctx.beginPath(); [[4, 4], [4, 58], [17, 46], [26, 68], [36, 63], [27, 42], [44, 42]].forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p)); ctx.closePath();
                ctx.fillStyle = '#111'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
            }).texture, clear);
            this.pointer.position.z = 0.008;
            this.popup.renderOrder = 1; this.pointer.renderOrder = 2;
            this.monitor.add(this.popup, this.pointer);
            this.progress = -1;

            // Phone, and the chair he leaves behind
            this.phone = new Group();
            this.phone.add(new Kit().box(C.black, [0.125, 0.235, 0.014]).mesh());
            this.phonePicture = picture(PW, PH, drawPhone);
            this.phoneState = 'off';
            const face = glowing(0.113, 0.221, this.phonePicture.texture);
            face.position.z = 0.0085;
            this.phone.add(face);
            // Fingers around its edges, shown while it is held
            this.grip = new Kit().blob(C.skin, 0.02, [-0.068, -0.03, 0.006], [0.8, 1.7, 0.9]).blob(C.skin, 0.014, [0.066, 0.01, 0.002], [1, 0.9, 1], 0).blob(C.skin, 0.014, [0.066, -0.022, 0.002], [1, 0.9, 1], 0).blob(C.skin, 0.014, [0.066, -0.054, 0.002], [1, 0.9, 1], 0).blob(C.skin, 0.05, [-0.01, -0.07, -0.05], [1.1, 1.2, 0.7]).mesh();
            this.phone.add(this.grip);
            scene.add(this.phone);
            this.chair = new Kit()
                .box(C.trousers, [0.46, 0.08, 0.46], [0, 0.46, 0]).box(C.trousers, [0.42, 0.5, 0.07], [0, 0.82, -0.25], [-0.08, 0, 0])
                .box(C.dark, [0.06, 0.3, 0.04], [0, 0.6, -0.26]).tube(C.metal, 0.03, 0.03, 0.32, [0, 0.27, 0]).mesh();
            const legs = new Kit();
            for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; legs.box(C.dark, [0.05, 0.04, 0.27], [Math.sin(a) * 0.14, 0.1, Math.cos(a) * 0.14], [0, a, 0]).blob(C.black, 0.035, [Math.sin(a) * 0.27, 0.04, Math.cos(a) * 0.27], undefined, 0); }
            this.chair.add(legs.mesh());
            this.chair.rotation.y = Math.PI / 2;
            scene.add(this.chair);

            this.man = new Researcher();
            scene.add(this.man.root);
            this.path = new THREE.CatmullRomCurve3([[-2.4, 0], [-2.45, 0.7], [-1.95, 1.4], [-0.6, 1.7], [1.2, 1.4], [2.62, 0.1]].map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
            this.pathLength = this.path.getLength();

            this.resize();
            this._loop = this._loop.bind(this);
        }

        resize() {
            const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
            this.resized = w !== this.width || h !== this.height;
            this.width = w; this.height = h;
            this.renderer.setPixelRatio(this.ratio);
            this.renderer.setSize(w, h, false);
            this.camera.aspect = w / h;
        }

        // ---- What he is doing at time t ----
        _pose(t) {
            const v = (x, y, z) => new Vector3(x, y, z);
            const worry = t < CUE.expired ? 0 : t < CUE.talk2 ? ramp(t, CUE.expired, CUE.expired + 0.3)
                : t < CUE.phone ? 1 : t < CUE.message ? 0.6 : t < CUE.menu ? 1 : 0.8;
            const line = LINES.find(l => l.at === 'head' && t > l.from && t < l.from + Math.min(l.to - l.from, 0.6 + l.text.length * 0.042));
            const p = {
                worry, sweat: t > CUE.talk2 ? Math.max(0.01, (t * 0.6) % 1) : 0, blink: t % 3.1 < 0.12,
                talk: line ? Math.abs(Math.sin(t * 13)) : 0, sit: 1, hip: 0.55, lean: 0.1, roll: 0, sway: 0,
                headYaw: 0, headPitch: 0.05, headTilt: 0, toes: [0, 0]
            };
            if (t < CUE.stand) {
                Object.assign(p, { x: -2.24, z: 0, yaw: Math.PI / 2 });
                p.feet = [v(-0.13, 0.085, 0.36), v(0.13, 0.085, 0.42)];
                const typing = 1 - ramp(t, CUE.talk1 + 0.2, CUE.talk1 + 0.5);
                const tap = (n) => typing * Math.max(0, Math.sin(t * 17 + n * 2.1)) * 0.035;
                const right = v(-0.13, 0.835 + tap(0), 0.47), left = v(0.12, 0.835 + tap(1), 0.47);
                // Talking to himself he turns a little towards us; shocked, he leans back
                const say = between(t, CUE.talk1 + 0.3, CUE.screen);
                p.headYaw = -0.35 * say; p.headTilt = 0.1 * Math.sin(t * 2.2) * say;
                left.lerp(v(0.24, 1.12, 0.36), say * 0.9); // a pleased little gesture
                const shock = t >= CUE.talk2 ? 1 - 0.6 * ramp(t, CUE.talk2 + 1.8, CUE.phone) : 0;
                p.lean -= 0.2 * shock;
                p.headYaw -= 0.45 * between(t, CUE.talk2 + 0.6, CUE.phone, 0.5);
                left.lerp(v(0.25, 1.17, 0.22), shock); right.lerp(v(-0.25, 1.1, 0.26), shock);
                // Phone: look over, reach, bring it up
                const glance = between(t, CUE.phone + 0.2, CUE.message + 0.4, 0.3);
                p.headYaw -= 0.5 * glance; p.headPitch += 0.25 * glance;
                right.lerp(v(-0.36, 0.83, 0.46), ramp(t, CUE.grab - 0.5, CUE.grab));
                const lift = ramp(t, CUE.grab + 0.1, CUE.message);
                right.lerp(v(-0.17, 0.97, 0.36), lift);
                if (lift) { p.headPitch = mix(p.headPitch, 0.28, lift); p.headYaw = mix(p.headYaw, -0.15, lift); }
                const up = between(t, CUE.talk3 + 0.25, CUE.stand + 1, 0.4);
                p.headPitch = mix(p.headPitch, 0, up); p.headYaw = mix(p.headYaw, -0.5, up);
                if (t > CUE.talk3) { left.lerp(v(0.2, 1.33, 0.14), up); p.lean -= 0.1 * up; }
                p.hands = [right, left];
                return p;
            }
            // Get up, hurry over, end up beside the printer
            const up = ramp(t, CUE.stand, CUE.stand + 0.8);
            const k = clamp01((t - CUE.walk) / (CUE.arrive - CUE.walk));
            const eased = k < 0.15 ? k * k / 0.3 : k > 0.85 ? 0.85 - (1 - k) * (1 - k) / 0.3 : k - 0.075;
            const s = clamp01(eased / 0.85), walked = s * this.pathLength;
            const at = this.path.getPointAt(s), tangent = this.path.getTangentAt(s);
            const heading = Math.atan2(tangent.x, tangent.z);
            const turnOut = ramp(t, CUE.walk - 0.3, CUE.walk + 0.4);
            p.x = mix(-2.24, at.x, up); p.z = at.z;
            p.yaw = mix(Math.PI / 2, heading, turnOut);
            const settle = ramp(t, CUE.arrive - 0.1, CUE.arrive + 0.5), idle = ramp(t, CUE.arrive + 0.9, CUE.menu + 0.3);
            p.yaw = mix(p.yaw, 2.1, settle);   // look at the machine...
            p.yaw = mix(p.yaw, 0.55, idle);    // ...then turn to us
            p.sit = 1 - up;
            p.lean = mix(0.1, 0.1, up) + 0.35 * between(t, CUE.stand, CUE.stand + 0.8, 0.4) - 0.07 * settle;
            const stride = 0.58, gait = clamp01(walked / 0.35) * clamp01((this.pathLength - walked) / 0.35);
            const cycle = walked / (2 * stride);
            p.steps = Math.floor(cycle * 2); // how often a foot has come down
            p.hip = mix(0.55, 0.875, up) - gait * (0.035 + 0.02 * Math.cos(cycle * 4 * Math.PI));
            p.feet = [0, 0.5].map((shift, i) => {
                const side = i ? 1 : -1, c = (cycle + shift) % 1;
                const forward = c < 0.5 ? stride * (0.5 - 2 * c) : stride * (-0.5 + 2 * ramp(c, 0.5, 1) / 2);
                const lift = c < 0.5 ? 0 : Math.sin((c - 0.5) * 2 * Math.PI) * 0.13;
                p.toes[i] = gait * (c < 0.5 ? 0 : 0.7 * Math.cos((c - 0.5) * 2 * Math.PI) * (c < 0.75 ? 1 : 0.6));
                return v(side * mix(0.13, 0.095, up), 0.085 + lift * gait, mix(0.38, 0.0, up) + forward * gait);
            });
            const swing = Math.cos(cycle * 2 * Math.PI) * 0.24 * gait;
            const rest = [v(-0.3, 0.87, 0.06 - swing), v(0.3, 0.87, 0.06 + swing)];
            const start = [v(-0.17, 0.97, 0.36), v(0.2, 1.2, 0.2)];
            p.hands = rest.map((r, i) => start[i].lerp(r, up));
            p.headPitch = 0.02; p.headYaw = -0.12 * Math.sin(t * 5) * gait;
            // Waiting at the menu, nervously: hand at his chin, restless, eyes darting between the machine and the player
            if (idle > 0) {
                if (CHRISTMAS && t > CUE.menu && t < CUE.menu + 9) p.talk = Math.abs(Math.sin(t * 13));
                const m = t - CUE.menu, breathe = Math.sin(m * 3);
                p.sway = (0.018 * Math.sin(m * 1.3) + 0.0025 * Math.sin(m * 21)) * idle;
                p.hip -= 0.006 * (1 + breathe) * idle;
                p.hands[0].lerp(v(-0.03 + p.sway, 1.375 + breathe * 0.006, 0.225), idle);
                p.hands[1].lerp(v(-0.06, 1.13 + breathe * 0.004, 0.21), idle);
                const glance = ramp(m % 5, 2.6, 2.85) * (1 - ramp(m % 5, 3.5, 3.75)) + ramp(m % 5, 4.1, 4.3) * (1 - ramp(m % 5, 4.75, 5));
                p.headYaw = mix(p.headYaw, mix(-0.5, 0.85, glance), idle);
                p.headPitch = mix(p.headPitch, mix(0, 0.12, glance), idle);
                p.headTilt = 0.09 * Math.sin(m * 0.9) * idle;
            }
            return p;
        }

        // ---- Where the camera is at time t ----
        // A shot frames a w × h area around `at`, seen from direction `from`, on any screen shape
        _shot(at, from, w, h) {
            const tan = Math.tan((this.camera.fov * Math.PI) / 360);
            const distance = Math.max(h / 2 / tan, w / 2 / (tan * this.camera.aspect));
            return { at, eye: at.clone().addScaledVector(from.normalize(), distance), shift: [0, 0] };
        }
        _view(t) {
            const v = (x, y, z) => new Vector3(x, y, z);
            const move = this.calm ? 0.5 : 1;
            const drift = (a, b) => (this.calm ? 0.5 : clamp01((t - a) / (b - a)));
            const portrait = this.camera.aspect < 1;
            const headAt = v(-2.17, 1.36, 0);
            if (t < CUE.talk1) {
                const k = drift(0, CUE.talk1);
                const x = portrait ? mix(-0.7, -1.45, k) : mix(0.5, -0.95, k);
                return this._shot(v(x, 1.35, -0.4), v(mix(0.28, 0.14, k), 0.24, 1), portrait ? mix(3.6, 2.5, k) : mix(6.8, 4.6, k), mix(4, 3, k));
            }
            if (t < CUE.screen) return this._shot(headAt, v(mix(0.8, 0.95, drift(CUE.talk1, CUE.screen)), 0.12, 1.1), 1.0, 1.15);
            if (t < CUE.talk2) {
                const k = ramp(t, CUE.expired - 0.1, CUE.expired + 0.5) * move, shake = this.calm ? 0 : Math.max(0, 1 - (t - CUE.expired) * 2.5) * (t > CUE.expired);
                return this._shot(v(SCREEN.x, SCREEN.y + Math.sin(t * 70) * 0.006 * shake, Math.sin(t * 57) * 0.008 * shake),
                    v(-1, 0.06, mix(0.22, 0.05, k)), mix(1.06, portrait ? 0.76 : 0.94, k), mix(0.8, 0.62, k));
            }
            if (t < CUE.phone) { const k = drift(CUE.talk2, CUE.phone); return this._shot(headAt, v(1, 0.1, 1.05), mix(0.95, 0.8, k), mix(1.12, 0.98, k)); }
            if (t < CUE.message) return this._shot(v(-1.72, 0.86, 0.36), v(-0.35, 0.95, 1), 0.72, 0.62);
            if (t < CUE.talk3) {
                const normal = v(0, 0, 1).applyQuaternion(this.phone.quaternion), k = drift(CUE.message, CUE.talk3);
                return this._shot(this.phone.position.clone(), normal.add(v(0, 0.02, 0.05)), mix(0.19, 0.165, k), mix(0.3, 0.265, k));
            }
            if (t < CUE.stand) { const k = drift(CUE.talk3, CUE.stand); return this._shot(headAt, v(0.9, 0.02, 1.1), mix(0.98, 0.86, k), mix(1.12, 1.02, k)); }
            // Follow him across the lab, then settle on the printer
            const man = this.man.root.position;
            const follow = this._shot(v(man.x + 0.5, 1.02, man.z * 0.5), v(0.22, 0.16, 1), 2.9, 3.1);
            const menu = this._shot(v(portrait ? 3.55 : 3.75, 1.18, -0.6), v(0.06, 0.13, 1), portrait ? 3.15 : 3.6, portrait ? 2.9 : 2.75);
            menu.shift = portrait ? [0, 0.13] : [-0.17, 0];
            const k = this.calm ? +(t > CUE.arrive - 0.6) : ramp(t, CUE.arrive - 1.4, CUE.menu);
            const view = { at: follow.at.lerp(menu.at, k), eye: follow.eye.lerp(menu.eye, k), shift: menu.shift.map(s => s * k) };
            if (t > CUE.menu && !this.calm) view.eye.x += Math.sin((t - CUE.menu) * 0.25) * 0.12;
            if (this.launched) { // dive through the chamber window onto the powder bed
                const z = this.launched ** 2 * (3 - 2 * this.launched), bed = this.printer.bed;
                view.at.lerp(bed, Math.min(1, z * 1.6));
                view.eye.lerp(v(bed.x, bed.y + 0.58, bed.z + 0.62), z);
                view.shift = view.shift.map(s => s * (1 - z));
            }
            return view;
        }

        // Put everything on stage for time t
        _stage(t) {
            const pose = this._pose(t), man = this.man;
            man.apply(pose);
            this.steps = pose.steps ?? 0;
            const reading = t >= CUE.message && t < CUE.talk3; // the camera sits where his head is
            man.head.visible = !reading;
            // The monitor is seen through his eyes, or from further back on a narrow screen
            man.root.visible = this.chair.visible = this.leftWall.visible = t < CUE.screen || t >= CUE.talk2;
            man.root.updateMatrixWorld(true);

            const out = ramp(t, CUE.stand, CUE.stand + 0.7);
            this.chair.position.set(-2.24 - 0.55 * out, 0, -0.25 * out);
            this.chair.rotation.y = Math.PI / 2 + 0.7 * out;

            // Monitor
            const click = t > CUE.click, expired = t > CUE.expired;
            const progress = click ? Math.round(clamp01((t - CUE.click) / (CUE.expired - CUE.click)) * 6) / 20 : -1;
            if (progress !== this.progress) this.slicer.redraw({ progress: this.progress = progress });
            const toButton = ramp(t, CUE.screen + 0.4, CUE.click - 0.15);
            const b = SLICE_BUTTON, px = mix(430, b.x + b.w * 0.55, toButton), py = mix(250, b.y + b.h * 0.6, toButton) - Math.sin(toButton * Math.PI) * 50;
            this.pointer.position.x = (px / SW - 0.5) * SCREEN.w + 0.016;
            this.pointer.position.y = (0.5 - py / SH) * SCREEN.h - 0.024;
            this.pointer.scale.setScalar(Math.abs(t - CUE.click) < 0.1 ? 0.8 : 1);
            this.popup.visible = expired;
            const pop = clamp01((t - CUE.expired) / 0.28);
            this.popup.scale.setScalar(Math.max(0.01, 1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2));
            const pulse = expired ? 0.65 + 0.35 * Math.sin(t * 7) : 1;
            this.screenLight.color.set(expired ? '#ff3b20' : '#bfe9ff');
            this.screenLight.intensity = (expired ? 2.4 : 1.2) * (this.calm ? 1 : pulse);

            // Phone: on the desk, buzzing, then in his right hand
            const lift = ramp(t, CUE.grab, CUE.message - 0.05), held = t > CUE.grab && t < CUE.stand + 0.3;
            this.phone.visible = t < CUE.stand + 0.3; // goes into his pocket
            this.grip.visible = held;
            const buzz = t > CUE.phone + 0.2 && t < CUE.grab && !this.calm && (t * 2.2) % 1 < 0.65 ? 1 : 0;
            const desk = new Vector3(-1.72 + Math.sin(t * 95) * 0.002 * buzz, DESK.top + 0.012, 0.4), flat = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, -Math.PI / 2 + 0.2 + Math.sin(t * 83) * 0.03 * buzz));
            const hand = man.root.localToWorld(new Vector3(-0.15, 1.12, 0.42));
            const eyes = man.root.localToWorld(new Vector3(-0.02, 1.27, 0.08));
            const facing = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eyes, hand, new Vector3(0, 1, 0)));
            this.phone.position.copy(desk).lerp(hand, lift);
            this.phone.position.y += Math.sin(lift * Math.PI) * 0.05;
            this.phone.quaternion.copy(flat).slerp(facing, lift);
            const state = t < CUE.phone + 0.2 ? 'off' : t < CUE.message + 0.5 ? 'typing' : t < CUE.message + 1.4 ? 'one' : t < CUE.message + 2.4 ? 'two' : 'all';
            if (state !== this.phoneState) this.phonePicture.redraw(this.phoneState = state);

            // Printer: a pilot dot traces the outline until the player starts a layer
            const a = t * 0.9;
            this.printer.aim(Math.sin(a) * 0.8, Math.sin(a * 1.7 + 1) * 0.8, this.launched);
            this.chamberLight.intensity = 1.5 + this.launched * 5;
        }

        render() {
            const t = this.t;
            this._stage(t);
            const view = this._view(t), cam = this.camera;
            cam.position.copy(view.eye);
            cam.lookAt(view.at);
            cam.setViewOffset(this.width, this.height, view.shift[0] * this.width, view.shift[1] * this.height, this.width, this.height);
            cam.updateMatrixWorld();
            this.renderer.render(this.scene, cam);

            const line = this.state === 'intro' ? LINES.find(l => t > l.from && t < l.to)
                : CHRISTMAS && this.state === 'menu' && !this.resized ? { at: 'head', text: GREETING, beside: true } : null; // left out for one frame after a resize, so the page measures it again
            this.resized = false;
            let x = 0, y = 0;
            if (line) {
                const spot = line.at === 'phone' ? this.phone.position.clone().add(new Vector3(0, 0.06, 0))
                    : this.man.head.localToWorld(new Vector3(0, CHRISTMAS ? 0.44 : 0.31, 0));
                if (line.beside) this.man.head.getWorldPosition(spot).add(new Vector3(0.27, 0.08, 0));
                spot.project(cam);
                x = (spot.x * 0.5 + 0.5) * this.width;
                y = (0.5 - spot.y * 0.5) * this.height;
            }
            this.onFrame({ line: line?.text ?? '', beside: !!line?.beside, x, y, state: this.state });
        }

        _loop(now) {
            if (this.state === 'off') return;
            this._request = requestAnimationFrame(this._loop);
            const real = (now - this.last) / 1000;
            this.last = now;
            this.advance(Math.min(0.1, Math.max(0, real)));
            // Too slow for this device: draw fewer pixels
            this.slow = real > 0.024 && real < 0.5 ? this.slow + 1 : Math.max(0, this.slow - 1);
            if (this.slow > 24 && this.ratio > 0.7) {
                this.ratio = Math.max(0.7, this.ratio * 0.8);
                this.slow = 0;
                this.resize();
            }
        }

        advance(dt) {
            const before = this.t, steps = this.steps, playing = this.state === 'intro';
            this.t += dt;
            if (playing) for (const { at, name } of SOUNDS) if (before < at && at <= this.t) lpbfSound.play(name);
            if (this.state === 'intro' && this.t >= CUE.menu) this.state = 'menu';
            if (this.state === 'launch') this.launched = Math.min(1, this.launched + dt / (this.calm ? 0.05 : 1));
            this.render();
            if (playing && this.steps === steps + 1) lpbfSound.play('steps', 0.93 + Math.random() * 0.14);
            if (this.state === 'launch' && this.launched >= 1) {
                this.stop();
                this.onLaunched();
            }
        }

        start() {
            cancelAnimationFrame(this._request);
            this.last = performance.now();
            this._request = requestAnimationFrame(this._loop);
        }
        stop() { this.state = 'off'; cancelAnimationFrame(this._request); }

        play() { this.launched = 0; this.t = 0; this.state = 'intro'; this.start(); }
        showMenu() { lpbfSound.hush(); this.launched = 0; this.t = Math.max(this.t, CUE.menu); this.state = 'menu'; this.start(); }
        next() {
            const beat = BEATS.find(b => b > this.t + 0.05);
            if (this.state === 'intro' && beat) { this.t = beat; lpbfSound.hush(); }
        }
        launch(done) { this.onLaunched = done; this.state = 'launch'; }
    }

    window.IntroScene = IntroScene;
}
