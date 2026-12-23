// Game rules without any drawing: layer shapes, heat simulation and scoring.
// Runs in the browser and in Node (see tests/game-core.test.js).
(function (root) {
    // ---- Layer shapes ----
    // A shape is a list of closed contours; a contour inside another one is a hole.

    function ellipse(rx, ry = rx, n = 72) {
        return Array.from({ length: n }, (_, i) => {
            const a = (i / n) * Math.PI * 2;
            return [Math.cos(a) * rx, Math.sin(a) * ry];
        });
    }

    function regular(n, r, turn = -Math.PI / 2) {
        return Array.from({ length: n }, (_, i) => {
            const a = turn + (i / n) * Math.PI * 2;
            return [Math.cos(a) * r, Math.sin(a) * r];
        });
    }

    function rect(w, h) {
        return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    }

    function capsule(length, radius, n = 24) {
        const half = length / 2 - radius;
        const points = [];
        for (let i = 0; i <= n; i++) {
            const a = -Math.PI / 2 + (i / n) * Math.PI;
            points.push([half + Math.cos(a) * radius, Math.sin(a) * radius]);
        }
        for (let i = 0; i <= n; i++) {
            const a = Math.PI / 2 + (i / n) * Math.PI;
            points.push([-half + Math.cos(a) * radius, Math.sin(a) * radius]);
        }
        return points;
    }

    function star(points, outer, inner) {
        return Array.from({ length: points * 2 }, (_, i) => {
            const a = -Math.PI / 2 + (i / (points * 2)) * Math.PI * 2;
            const r = i % 2 ? inner : outer;
            return [Math.cos(a) * r, Math.sin(a) * r];
        });
    }

    function gear(teeth, outer, inner) {
        const points = [];
        const pitch = (Math.PI * 2) / teeth;
        for (let i = 0; i < teeth; i++) {
            for (const [offset, r] of [[0, inner], [0.22, inner], [0.3, outer], [0.62, outer], [0.7, inner]]) {
                const a = (i + offset) * pitch;
                points.push([Math.cos(a) * r, Math.sin(a) * r]);
            }
        }
        return points;
    }

    const SHAPES = [
        { name: 'Test cube', contours: [rect(220, 220)] },
        { name: 'Pin', contours: [ellipse(120)] },
        { name: 'Tensile bar', contours: [capsule(400, 62)] },
        { name: 'Wedge', contours: [regular(3, 185)] },
        { name: 'Bracket', contours: [[[-150, -160], [-40, -160], [-40, 50], [160, 50], [160, 160], [-150, 160]]] },
        { name: 'Washer', contours: [ellipse(165), ellipse(75)] },
        { name: 'Cross', contours: [[[-50, -170], [50, -170], [50, -50], [170, -50], [170, 50], [50, 50], [50, 170], [-50, 170], [-50, 50], [-170, 50], [-170, -50], [-50, -50]]] },
        { name: 'Hex nut', contours: [regular(6, 180), ellipse(80)] },
        { name: 'Star', contours: [star(5, 205, 105)] },
        { name: 'Gear', contours: [gear(9, 190, 140), ellipse(48)] }
    ];

    // Layers go on for ever: after the last shape they repeat, turned a little further each time.
    function getLayer(index, stageSize) {
        const shape = SHAPES[index % SHAPES.length];
        const turn = Math.floor(index / SHAPES.length) * (Math.PI / 9);
        const cos = Math.cos(turn), sin = Math.sin(turn), c = stageSize / 2;
        return {
            index,
            name: shape.name,
            contours: shape.contours.map(contour =>
                contour.map(([x, y]) => [c + x * cos - y * sin, c + x * sin + y * cos]))
        };
    }

    // The square part of the bed that is shown for a layer: its top left corner, and how far it is
    // zoomed in. A position p on the bed appears at (p - corner) * zoom.
    function layerView(layer, stageSize, { fill, maxZoom }) {
        const points = layer.contours.flat();
        const range = axis => {
            const values = points.map(p => p[axis]);
            return [Math.min(...values), Math.max(...values)];
        };
        const [x0, x1] = range(0), [y0, y1] = range(1);
        const zoom = Math.max(1, Math.min(maxZoom, (stageSize * fill) / Math.max(x1 - x0, y1 - y0)));
        const shown = stageSize / zoom;
        const corner = (a, b) => Math.max(0, Math.min(stageSize - shown, (a + b - shown) / 2));
        return { x: corner(x0, x1), y: corner(y0, y1), zoom };
    }

    // Where the outline crosses the horizontal line at y, left to right.
    // Points between the 1st and 2nd crossing are inside, 2nd to 3rd outside, and so on.
    function crossings(contours, y) {
        const xs = [];
        for (const contour of contours) {
            contour.forEach(([ax, ay], k) => {
                const [bx, by] = contour[(k + 1) % contour.length];
                if ((ay > y) !== (by > y)) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
            });
        }
        return xs.sort((a, b) => a - b);
    }

    function distanceToSegment([ax, ay], [bx, by], x, y) {
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - ax - t * dx, y - ay - t * dy);
    }

    // ---- Laser movement in real time ----
    // Keeps every pointer position with the time it happened, so each simulation step gets
    // exactly the movement of its own 1/60 second, however often the screen is redrawn.
    const HELD_AFTER = 50; // ms without a new position: the pointer was standing still
    const LAST_MOVE = 16;  // ms that the first move after standing still is taken to last

    class LaserPath {
        constructor() { this.strokes = []; }

        clear() { this.strokes = []; }

        press(x, y, time) {
            this.strokes.push({ points: [{ x, y, time }], end: Infinity });
        }

        move(x, y, time) {
            const stroke = this.strokes[this.strokes.length - 1];
            if (!stroke || stroke.end !== Infinity) return;
            const last = stroke.points[stroke.points.length - 1];
            stroke.points.push({ x, y, time: Math.max(time, last.time) });
        }

        release(time) {
            const stroke = this.strokes[this.strokes.length - 1];
            if (stroke && stroke.end === Infinity) stroke.end = Math.max(time, stroke.points[0].time + 1);
        }

        // The points the laser moved through between two times, or null if it was off
        take(from, to) {
            while (this.strokes.length && this.strokes[0].end <= from) this.strokes.shift();
            const stroke = this.strokes[0];
            if (!stroke || stroke.points[0].time >= to) return null;
            const { points } = stroke;
            const start = Math.max(from, points[0].time), end = Math.min(to, stroke.end);
            const path = [positionAt(points, start)];
            for (const p of points) {
                if (p.time > start && p.time < end) path.push(p);
            }
            path.push(positionAt(points, end));
            while (points.length > 1 && points[1].time <= to) points.shift();
            return path;
        }
    }

    function positionAt(points, time) {
        let i = 0;
        while (i + 1 < points.length && points[i + 1].time <= time) i++;
        const a = points[i], b = points[i + 1];
        if (!b || time <= a.time) return { x: a.x, y: a.y };
        const leaves = b.time - a.time > HELD_AFTER ? b.time - LAST_MOVE : a.time;
        const k = Math.max(0, (time - leaves) / (b.time - leaves));
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }

    // ---- One layer being built ----

    // Zones: the edge band is neither required nor penalised
    const EDGE = 0, PART = 1, POWDER = 2;

    class LayerSim {
        constructor(layer, config) {
            this.layer = layer;
            this.config = config;
            const cell = config.sim.cellSize;
            this.size = Math.round(config.stage.size / cell);
            const cells = this.size * this.size;
            this.temp = new Float32Array(cells);
            this.scratch = new Float32Array(cells);
            this.melted = new Uint8Array(cells);     // has ever been molten
            this.overheated = new Uint8Array(cells); // has ever keyholed
            // Only this part of the bed is simulated: everything outside it is exactly 0
            this.warmBox = null;  // { x0, y0, x1, y1 } in cells, inclusive
            this.hotBox = null;   // cells spanned by molten metal right now: { x0, y0, x1, y1 }
            this.swell = 0;       // 0..1, how far the melt pool has grown from dwelling
            this.zone = new Uint8Array(cells);
            this.inside = new Uint8Array(cells);        // 1 within the outline
            // Kept for the maps shown after the layer
            this.energy = new Float32Array(cells);      // laser energy received
            this.peakTemp = new Float32Array(cells);    // hottest it ever got while molten
            this.moltenSteps = new Uint16Array(cells);  // time spent molten
            this.steps = 0;
            this.activeSteps = 0; // steps since the laser first fired: the build time
            this.partCells = 0;
            this.area = 0;        // true shape area in game units squared
            this.counts = { filled: 0, spilled: 0, melted: 0, overheated: 0 };
            this._buildZones();
        }

        _buildZones() {
            const cell = this.config.sim.cellSize;
            const tolerance = this.config.scoring.edgeTolerance;
            const { contours } = this.layer;
            for (let y = 0, i = 0; y < this.size; y++) {
                const xs = crossings(contours, (y + 0.5) * cell);
                for (let x = 0, passed = 0; x < this.size; x++, i++) {
                    while (xs[passed] < (x + 0.5) * cell) passed++;
                    const inside = passed % 2 === 1;
                    if (inside) this.area += cell * cell;
                    this.inside[i] = inside ? 1 : 0;
                    this.zone[i] = inside ? PART : POWDER;
                }
            }
            // Clear a band along every side of the outline
            for (const contour of contours) {
                contour.forEach((a, k) => {
                    const b = contour[(k + 1) % contour.length];
                    const from = (p, q) => Math.floor((Math.min(p, q) - tolerance) / cell);
                    const to = (p, q) => Math.ceil((Math.max(p, q) + tolerance) / cell);
                    for (let y = from(a[1], b[1]); y <= to(a[1], b[1]); y++) {
                        for (let x = from(a[0], b[0]); x <= to(a[0], b[0]); x++) {
                            if (distanceToSegment(a, b, (x + 0.5) * cell, (y + 0.5) * cell) <= tolerance) {
                                this.zone[y * this.size + x] = EDGE;
                            }
                        }
                    }
                });
            }
            for (const z of this.zone) if (z === PART) this.partCells++;
        }

        // Advance one fixed step. `path` is the list of {x, y} points the laser moved through
        // during this step (empty or null = laser off). The same energy goes in whatever the
        // distance, so moving fast spreads it thin and lingering concentrates it.
        step(path, laser) {
            this._updateSwell(path);
            if (path && path.length) {
                this._deposit(path, laser);
                this.activeSteps++;
            } else if (this.activeSteps > 0) {
                this.activeSteps++;
            }
            this._diffuse(1 - laser.cooling);
            this._updateMelt();
            this.steps++;
        }

        _updateSwell(path) {
            const { poolGrowthSpeed, poolGrowthSeconds, stepsPerSecond } = this.config.sim;
            let target = 0;
            if (path && path.length) {
                let distance = 0;
                for (let i = 1; i < path.length; i++) {
                    distance += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
                }
                target = Math.max(0, 1 - (distance * stepsPerSecond) / poolGrowthSpeed);
            }
            this.swell += (target - this.swell) / (poolGrowthSeconds * stepsPerSecond);
        }

        _deposit(path, laser) {
            const cell = this.config.sim.cellSize;
            const samples = [path[0]];
            for (let i = 1; i < path.length; i++) {
                const a = path[i - 1], b = path[i];
                const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / cell);
                for (let k = 1; k <= n; k++) {
                    samples.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
                }
            }
            // The start point was already heated at the end of the previous step
            if (samples.length > 1) samples.shift();

            const energy = laser.power / samples.length;
            const radius = (laser.spotRadius * (1 + this.config.sim.poolGrowth * this.swell)) / cell;
            const reach = Math.ceil(radius);
            const { temp, size, energy: received } = this;
            for (const s of samples) {
                const cx = s.x / cell - 0.5, cy = s.y / cell - 0.5;
                const x0 = Math.max(0, Math.floor(cx) - reach), x1 = Math.min(this.size - 1, Math.ceil(cx) + reach);
                const y0 = Math.max(0, Math.floor(cy) - reach), y1 = Math.min(this.size - 1, Math.ceil(cy) + reach);
                if (x0 > x1 || y0 > y1) continue; // the laser is off the bed
                for (let y = y0; y <= y1; y++) {
                    const dy = (y - cy) * (y - cy);
                    for (let x = x0; x <= x1; x++) {
                        const falloff = 1 - Math.sqrt((x - cx) * (x - cx) + dy) / radius;
                        if (falloff <= 0) continue;
                        temp[y * size + x] += energy * falloff;
                        received[y * size + x] += energy * falloff;
                    }
                }
                const w = this.warmBox;
                this.warmBox = w
                    ? { x0: Math.min(w.x0, x0), y0: Math.min(w.y0, y0), x1: Math.max(w.x1, x1), y1: Math.max(w.y1, y1) }
                    : { x0, y0, x1, y1 };
            }
        }

        _diffuse(keep) {
            if (!this.warmBox) return;
            const n = this.size;
            const { diffusion: k, diffusionPasses } = this.config.sim;
            let { x0, y0, x1, y1 } = this.warmBox;
            for (let pass = 0; pass < diffusionPasses; pass++) {
                const src = this.temp, dst = this.scratch;
                const scale = pass === 0 ? keep : 1;
                // Heat spreads one cell per pass. The outermost ring of cells stays at 0:
                // the chamber around the bed is cold.
                x0 = Math.max(1, x0 - 1); y0 = Math.max(1, y0 - 1);
                x1 = Math.min(n - 2, x1 + 1); y1 = Math.min(n - 2, y1 + 1);
                for (let y = y0; y <= y1; y++) {
                    for (let i = y * n + x0, end = y * n + x1; i <= end; i++) {
                        const t = src[i];
                        dst[i] = (t + k * (src[i - 1] + src[i + 1] + src[i - n] + src[i + n] - 4 * t)) * scale;
                    }
                }
                this.temp = dst;
                this.scratch = src;
            }
            // Leave nothing behind for the next step to read outside the box
            const w = this.warmBox;
            for (let y = Math.min(y0, w.y0); y <= Math.max(y1, w.y1); y++) {
                this.scratch.fill(0, y * n + Math.min(x0, w.x0), y * n + Math.max(x1, w.x1) + 1);
            }
            this.warmBox = { x0, y0, x1, y1 };
        }

        _updateMelt() {
            this.hotBox = null;
            if (!this.warmBox) return;
            const { meltTemp, overheatTemp } = this.config.sim;
            const { temp, melted, overheated, zone, counts, peakTemp, moltenSteps, size: n, warmBox: w } = this;
            const COLD = 0.001;
            let hx0 = n, hy0 = n, hx1 = -1, hy1 = -1; // molten
            let wx0 = n, wy0 = n, wx1 = -1, wy1 = -1; // still warm
            for (let y = w.y0; y <= w.y1; y++) {
                for (let x = w.x0, i = y * n + x; x <= w.x1; x++, i++) {
                    const t = temp[i];
                    if (t < COLD) { temp[i] = 0; continue; }
                    if (x < wx0) wx0 = x;
                    if (x > wx1) wx1 = x;
                    if (y < wy0) wy0 = y;
                    wy1 = y;
                    if (t < meltTemp) continue;
                    if (x < hx0) hx0 = x;
                    if (x > hx1) hx1 = x;
                    if (y < hy0) hy0 = y;
                    hy1 = y;
                    moltenSteps[i]++;
                    if (t > peakTemp[i]) peakTemp[i] = t;
                    if (!melted[i]) {
                        melted[i] = 1;
                        counts.melted++;
                        if (zone[i] === PART) counts.filled++;
                        else if (zone[i] === POWDER) counts.spilled++;
                    }
                    if (t >= overheatTemp && !overheated[i]) {
                        overheated[i] = 1;
                        counts.overheated++;
                    }
                }
            }
            this.warmBox = wx1 < 0 ? null : { x0: wx0, y0: wy0, x1: wx1, y1: wy1 };
            if (hx1 >= 0) this.hotBox = { x0: hx0, y0: hy0, x1: hx1, y1: hy1 };
        }

        // Hottest temperature under the laser spot
        poolTemperature(x, y, laser) {
            const cell = this.config.sim.cellSize;
            const r = Math.ceil(laser.spotRadius / cell);
            const cx = Math.round(x / cell), cy = Math.round(y / cell);
            let max = 0;
            for (let j = Math.max(0, cy - r); j <= Math.min(this.size - 1, cy + r); j++) {
                for (let i = Math.max(0, cx - r); i <= Math.min(this.size - 1, cx + r); i++) {
                    max = Math.max(max, this.temp[j * this.size + i]);
                }
            }
            return max;
        }

        get fill() { return this.counts.filled / this.partCells; }
        get seconds() { return this.activeSteps / this.config.sim.stepsPerSecond; }

        // ---- Local values for the maps, by cell ----

        // Volumetric energy density in J/mm3, scaled so that a well-tuned scan sits mid-range
        energyDensityAt(i) { return this.energy[i] * this.config.maps.energyScale; }

        // Seconds spent molten
        meltTimeAt(i) { return this.moltenSteps[i] / this.config.sim.stepsPerSecond; }

        // Estimated porosity in percent. Too little heat leaves gaps between the powder grains
        // (lack of fusion); too much makes the keyhole collapse and trap gas.
        porosityAt(i) {
            const { ballingTemp, overheatTemp, meltTemp } = this.config.sim;
            const { powder, lackOfFusion, keyhole, solid } = this.config.maps.porosity;
            const t = this.peakTemp[i];
            if (!this.melted[i]) return powder;
            if (t < ballingTemp) return solid + lackOfFusion * ((ballingTemp - t) / (ballingTemp - meltTemp)) ** 2;
            if (t > overheatTemp) return solid + keyhole * Math.min(1, (t / overheatTemp - 1) * 2);
            return solid;
        }

        // Averages over the part
        metrics() {
            const { energyIdeal } = this.config.maps;
            const { ballingTemp, overheatTemp } = this.config.sim;
            let energy = 0, inRange = 0, meltTime = 0, porosity = 0, lackOfFusion = 0, keyhole = 0, n = 0;
            for (let i = 0; i < this.inside.length; i++) {
                if (!this.inside[i]) continue;
                n++;
                const e = this.energyDensityAt(i), p = this.porosityAt(i), t = this.peakTemp[i];
                energy += e;
                if (e >= energyIdeal[0] && e <= energyIdeal[1]) inRange++;
                meltTime += this.meltTimeAt(i);
                porosity += p;
                if (t < ballingTemp) lackOfFusion += p;
                else if (t > overheatTemp) keyhole += p;
            }
            return {
                energyDensity: energy / n,         // J/mm3
                energyInRange: inRange / n,        // share of the part
                meltTime: meltTime / n,            // seconds
                relativeDensity: 100 - porosity / n, // percent, and so are the next two
                lackOfFusion: lackOfFusion / n,
                keyhole: keyhole / n
            };
        }

        score() {
            const cfg = this.config.scoring;
            const clamp01 = v => Math.max(0, Math.min(1, v));
            const cellArea = this.config.sim.cellSize ** 2;
            const measured = {
                unmelted: 1 - this.fill,
                spill: (this.counts.spilled * cellArea) / this.area,
                overheated: this.counts.melted ? this.counts.overheated / this.counts.melted : 0,
                seconds: this.seconds,
                parSeconds: this.area / cfg.parRate
            };
            const density = clamp01(1 - measured.unmelted / cfg.unmeltedForZero);
            const accuracy = clamp01(1 - measured.spill / cfg.spillForZero);
            const heat = clamp01(1 - measured.overheated / cfg.overheatForZero);
            const time = clamp01(1 - (measured.seconds / measured.parSeconds - 1) / (cfg.timeForZero - 1));
            const w = cfg.weights;
            // A half-empty layer is trivially neat, cool and quick, so those only count as far as it is filled
            const total = density * w.density + density * (accuracy * w.accuracy + heat * w.heat + time * w.time);
            const pct = v => Math.round(v * 100);
            const overall = pct(total);
            return {
                layer: this.layer.index,
                shape: this.layer.name,
                overall,
                grade: cfg.grades.find(g => overall >= g.min).label,
                scores: { density: pct(density), accuracy: pct(accuracy), heat: pct(heat), time: pct(time) },
                measured,
                metrics: this.metrics()
            };
        }
    }

    const api = { LayerSim, getLayer, layerView, LaserPath, SHAPES, ZONES: { EDGE, PART, POWDER } };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.GameCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
