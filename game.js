// Layer game: input, drawing and the play > score > next layer loop.
// The rules live in game-core.js, the settings in game-config.js.
{
    const $ = id => document.getElementById(id);
    const { LayerSim, getLayer, layerView, LaserPath } = GameCore;
    const SIZE = GameConfig.stage.size;
    const { meltTemp, ballingTemp, overheatTemp, stepsPerSecond } = GameConfig.sim;
    const visual = GameConfig.visual;
    const touch = matchMedia('(pointer: coarse)').matches;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const GAUGE_MAX = overheatTemp * 1.35;

    // Shared with later features. Upgrades change `laser`; money can be paid out on the
    // 'lpbf:layercomplete' window event, whose detail is the accepted layer's score.
    const game = window.lpbfGame = {
        laser: { ...GameConfig.laser },
        layerIndex: 0,
        state: 'playing', // 'playing' | 'result' | 'recoating'
        sim: null,
        recorder: new GameRuns.RunRecorder(), // the laser path of this layer, for saved runs
        paused: false,   // true while the intro or menu (menu.js) covers the game
        start: null,     // start(layerIndex) begins that layer at once, on fresh powder
        lastResult: null
    };

    // ---- Canvases ----
    // Bottom to top: powder bed, tracks, loose powder, heat glow, defects, outline, recoater
    // wipe, overlay. Each is redrawn only when, and where, something on it changes.
    const bgCanvas = $('bgCanvas'), loose = $('loose'), outline = $('outline'), wipe = $('wipe'), overlay = $('overlay');
    for (const canvas of [bgCanvas, loose, wipe]) canvas.width = canvas.height = SIZE;
    // Canvas pixels per game unit, matched to the screen in half steps
    const screenScale = ($('stage').clientWidth * devicePixelRatio) / SIZE;
    const SCALE = Math.max(1, Math.min(touch ? visual.maxTouchScale : visual.maxScale, Math.ceil(screenScale * 2) / 2));
    outline.width = outline.height = overlay.width = overlay.height = SIZE * SCALE;
    const outlineCtx = outline.getContext('2d');
    outlineCtx.scale(SCALE, SCALE);
    const overlayCtx = overlay.getContext('2d');
    overlayCtx.scale(SCALE, SCALE);
    const wipeCtx = wipe.getContext('2d');

    const bed = new CustomBackground({ canvasId: 'bgCanvas' });
    // The packed bed never changes, so it is painted once. Its loose grains go on their own
    // canvas, which lets the tracks sit between the two.
    bed.ctx.putImageData(bed.backgroundImageData, 0, 0);
    bed.ctx = loose.getContext('2d');

    const tracks = new TrackPainter($('tracks'), GameConfig, touch ? Math.min(SCALE, visual.touchTrackScale) : SCALE);
    const cells = Math.round(SIZE / GameConfig.sim.cellSize);
    function cellLayer(canvas) {
        canvas.width = canvas.height = cells;
        const ctx = canvas.getContext('2d');
        return { canvas, ctx, image: ctx.createImageData(cells, cells) };
    }
    const heat = cellLayer($('heat'));
    heat.canvas.style.transformOrigin = '0 0';
    const glow = new Float32Array(cells * cells); // solid-metal glow: rises at once, fades slowly

    const maps = new LayerMaps($('stage'), $('defects'), GameConfig, SCALE); // shown on a finished layer

    // The canvas shows only the part of the bed around the outline. Everything on screen uses
    // screen positions (0 to SIZE across the canvas), the simulation and saved paths use bed positions.
    // The powder is scenery, so it is drawn straight in screen positions and keeps its grain size.
    let view = { x: 0, y: 0, zoom: 1 };
    const toBed = p => ({ x: view.x + p.x / view.zoom, y: view.y + p.y / view.zoom });

    // ---- Laser input ----
    const laser = { pointerId: null, on: false, pos: null, path: new LaserPath() };

    // Measuring the page is slow, so the stage's place on it is remembered until it can change
    let stageBox = null;
    addEventListener('resize', () => { stageBox = null; });
    addEventListener('scroll', () => { stageBox = null; }, { passive: true });

    function toStage(e) {
        const box = stageBox ??= overlay.getBoundingClientRect();
        return {
            x: ((e.clientX - box.left) / box.width) * SIZE,
            y: ((e.clientY - box.top) / box.height) * SIZE
        };
    }

    $('stage').addEventListener('pointerdown', e => {
        if (game.state !== 'playing' || laser.on || e.button !== 0) return;
        e.preventDefault();
        stageBox = null;
        $('stage').setPointerCapture(e.pointerId);
        laser.pointerId = e.pointerId;
        laser.on = true;
        laser.pos = toStage(e);
        const { x, y } = toBed(laser.pos);
        laser.path.press(x, y, e.timeStamp);
    });

    $('stage').addEventListener('pointermove', e => {
        if (laser.on && e.pointerId !== laser.pointerId) return;
        const events = e.getCoalescedEvents?.() ?? [];
        for (const move of events.length ? events : [e]) {
            laser.pos = toStage(move);
            const { x, y } = toBed(laser.pos);
            if (laser.on) laser.path.move(x, y, move.timeStamp);
        }
    });

    function laserOff(e) {
        if (e && e.pointerId !== laser.pointerId) return;
        if (laser.on) laser.path.release(e ? e.timeStamp : performance.now());
        laser.on = false;
        laser.pointerId = null;
    }
    $('stage').addEventListener('pointerup', laserOff);
    $('stage').addEventListener('pointercancel', laserOff);
    $('stage').addEventListener('lostpointercapture', laserOff);
    document.addEventListener('visibilitychange', () => { if (document.hidden) laserOff(); });
    $('stage').addEventListener('pointerleave', () => { if (!laser.on) laser.pos = null; });
    $('stage').addEventListener('contextmenu', e => e.preventDefault());

    // ---- Drawing ----
    // Loose grains only move beside the laser, so only that patch is redrawn while it fires
    const PUSH_RADIUS = bed.pushRadius;
    function drawLoosePowder(x, y) {
        // A whole number, so the patch leaves no seams. 16 covers the largest grain with its shadow.
        const PATCH = Math.ceil(Math.max(visual.flow.bedReach, PUSH_RADIUS) * view.zoom) + 16;
        const ctx = bed.ctx, all = bed.topLayerCircles, margin = PATCH + 16;
        ctx.save();
        ctx.beginPath();
        ctx.rect(Math.round(x - PATCH), Math.round(y - PATCH), PATCH * 2, PATCH * 2);
        ctx.clip();
        ctx.clearRect(x - PATCH - 1, y - PATCH - 1, PATCH * 2 + 2, PATCH * 2 + 2);
        bed.topLayerCircles = all.filter(c => Math.abs(c.x - x) < margin && Math.abs(c.y - y) < margin);
        bed._drawTopLayer();
        bed.topLayerCircles = all;
        ctx.restore();
    }

    function drawAllLoosePowder() {
        bed.ctx.clearRect(0, 0, SIZE, SIZE);
        bed._drawTopLayer();
    }

    // Colour stops: temperature, r, g, b, opacity. Solid metal only glows a see-through red;
    // the jump at the melting point gives the melt pool a clear edge.
    const HEAT_STOPS = [
        [0, 90, 0, 0, 0],
        [0.08, 130, 0, 0, 0.22],
        [0.3, 185, 10, 0, 0.42],
        [meltTemp * 0.9, 215, 32, 0, 0.58],
        [meltTemp, 255, 150, 10, 1],
        [(meltTemp + overheatTemp) / 2, 255, 222, 95, 1],
        [overheatTemp, 255, 250, 215, 1],
        [overheatTemp * 1.4, 235, 240, 255, 1]
    ];
    const HEAT_STEPS = 1024, HEAT_MAX = HEAT_STOPS[HEAT_STOPS.length - 1][0];
    const heatColours = new Uint8ClampedArray((HEAT_STEPS + 1) * 4);
    for (let i = 0; i <= HEAT_STEPS; i++) {
        const t = (i / HEAT_STEPS) * HEAT_MAX;
        const n = Math.max(1, HEAT_STOPS.findIndex(stop => stop[0] >= t));
        const a = HEAT_STOPS[n - 1], b = HEAT_STOPS[n];
        const k = (t - a[0]) / (b[0] - a[0]);
        for (let c = 0; c < 4; c++) heatColours[i * 4 + c] = (a[c + 1] + (b[c + 1] - a[c + 1]) * k) * (c === 3 ? 255 : 1);
    }

    let glowBox = null; // cells that still show some heat
    function drawHeat(dt) {
        const { temp, warmBox: w } = game.sim;
        const g = glowBox;
        if (!w && !g) return;
        const x0 = Math.min(w?.x0 ?? cells, g?.x0 ?? cells), x1 = Math.max(w?.x1 ?? 0, g?.x1 ?? 0);
        const y0 = Math.min(w?.y0 ?? cells, g?.y0 ?? cells), y1 = Math.max(w?.y1 ?? 0, g?.y1 ?? 0);
        const fade = Math.exp(-dt / visual.glowSeconds);
        const solidMax = meltTemp * 0.9, toStep = HEAT_STEPS / HEAT_MAX;
        const out = heat.image.data;
        let bx0 = cells, by0 = cells, bx1 = -1, by1 = -1;
        for (let y = y0; y <= y1; y++) {
            for (let x = x0, i = y * cells + x, p = i * 4; x <= x1; x++, i++, p += 4) {
                // Only the glow of solid metal lingers. Molten colours show where it is molten right now.
                const now = temp[i];
                let lingering = glow[i] * fade;
                if (now > lingering) lingering = now < solidMax ? now : solidMax;
                if (lingering < 0.004) {
                    glow[i] = 0;
                    out[p + 3] = 0;
                    continue;
                }
                glow[i] = lingering;
                if (x < bx0) bx0 = x;
                if (x > bx1) bx1 = x;
                if (y < by0) by0 = y;
                by1 = y;
                const c = Math.min(HEAT_STEPS, Math.round((now > lingering ? now : lingering) * toStep)) * 4;
                out[p] = heatColours[c];
                out[p + 1] = heatColours[c + 1];
                out[p + 2] = heatColours[c + 2];
                out[p + 3] = heatColours[c + 3];
            }
        }
        glowBox = bx1 < 0 ? null : { x0: bx0, y0: by0, x1: bx1, y1: by1 };
        heat.ctx.putImageData(heat.image, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    }

    function clearHeat() {
        glow.fill(0);
        glowBox = null;
        heat.image.data.fill(0);
        heat.ctx.clearRect(0, 0, cells, cells);
    }

    // Loose powder beside the melt pool creeps up the bed with the gas flow
    function driftPowder(dt) {
        const { bedDrift } = visual.flow, bedReach = visual.flow.bedReach * view.zoom;
        for (const c of bed.topLayerCircles) {
            const dx = c.x - laser.pos.x, dy = c.y - laser.pos.y;
            if (dx * dx + dy * dy >= bedReach * bedReach) continue;
            const near = 1 - Math.hypot(dx, dy) / bedReach;
            c.y = Math.max(0, c.y - bedDrift * near * dt);
        }
    }

    // Everything in the air: glowing spatter, and grey powder grains lifted off the bed
    let sparks = [], grains = [], sparksDue = 0, grainsDue = 0;
    let eruption = 0; // 0..1, how hard the melt pool is blowing out metal from a keyhole
    function updateEruption(keyhole, dt) {
        eruption += ((keyhole ? 1 : 0) - eruption) * (1 - Math.exp(-dt / (keyhole ? 0.06 : 0.2)));
        if (eruption < 0.01) eruption = 0;
    }

    function updateSparks(firing, dt) {
        const { keyhole } = visual;
        const share = touch ? keyhole.touchShare : 1;
        const grown = times => 1 + (times - 1) * eruption;
        if (firing && !reducedMotion && laser.pos) {
            // The same number per second at every frame rate
            const maxSparks = visual.maxSparks * grown(keyhole.room), maxGrains = visual.maxGrains * grown(keyhole.room);
            sparksDue = Math.min(maxSparks, sparksDue + visual.sparksPerSecond * grown(keyhole.sparks * share) * dt);
            for (; sparksDue >= 1; sparksDue--) {
                if (sparks.length >= maxSparks) continue;
                const wild = Math.random() < eruption * 0.85;
                const a = Math.random() * Math.PI * 2, v = (120 + Math.random() * 380) * (wild ? keyhole.speed : 1);
                sparks.push({
                    x: laser.pos.x, y: laser.pos.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1,
                    spin: wild ? (Math.random() * 2 - 1) * keyhole.spin : 0, // wild ones curl through the air
                    blob: wild && Math.random() < 0.16                      // and some are big drops of metal
                });
            }
            grainsDue = Math.min(maxGrains, grainsDue + visual.grainsPerSecond * grown(keyhole.grains * share) * dt);
            for (; grainsDue >= 1; grainsDue--) {
                if (grains.length >= maxGrains) continue;
                // Powder is sucked in from the rim of the melt pool, then carried off.
                // A keyhole blasts most of it outwards instead.
                const rim = game.laser.spotRadius * view.zoom * (0.75 + Math.random() * 0.45);
                const blast = Math.random() < eruption * 0.8;
                const a = Math.random() * Math.PI * 2, v = blast ? -(250 + Math.random() * 450) : 60 + Math.random() * 60;
                grains.push({
                    x: laser.pos.x + Math.cos(a) * rim, y: laser.pos.y + Math.sin(a) * rim,
                    vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, life: 1, fade: blast ? keyhole.fade : 1,
                    size: 1.4 + Math.random() * 1.6, colour: `hsl(0 0% ${50 + Math.random() * 43}%)`
                });
            }
        }
        const { speed, sparkDrag, grainDrag } = visual.flow;
        const carry = (p, drag) => {
            const k = 1 - Math.exp(-drag * dt);
            p.vx += (Math.sin(p.y * 0.03) * speed * 0.15 - p.vx) * k; // the flow wavers a little
            p.vy += (-speed - p.vy) * k;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
        };
        for (const s of sparks) {
            if (s.spin) {
                const c = Math.cos(s.spin * dt), n = Math.sin(s.spin * dt);
                [s.vx, s.vy] = [s.vx * c - s.vy * n, s.vx * n + s.vy * c];
            }
            carry(s, s.spin ? sparkDrag * 0.4 : sparkDrag);
            s.life -= dt * 1.1 * (s.spin ? keyhole.fade : 1);
        }
        for (const g of grains) { carry(g, grainDrag); g.life -= dt * 0.9 * g.fade; }
        sparks = sparks.filter(s => s.life > 0);
        grains = grains.filter(g => g.life > 0);
    }

    function drawOutline() {
        const ctx = outlineCtx;
        ctx.clearRect(0, 0, SIZE, SIZE);
        ctx.beginPath();
        for (const contour of game.sim.layer.contours) {
            contour.forEach(([bx, by], i) => {
                const x = (bx - view.x) * view.zoom, y = (by - view.y) * view.zoom;
                if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            });
            ctx.closePath();
        }
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'; ctx.lineWidth = 7; ctx.stroke();
        ctx.strokeStyle = visual.outline; ctx.lineWidth = 3; ctx.stroke();
    }

    // Draw something once at screen resolution, to stamp many times. Size is in game units.
    function sprite(width, height, draw) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(width * SCALE);
        canvas.height = Math.ceil(height * SCALE);
        const ctx = canvas.getContext('2d');
        ctx.scale(SCALE, SCALE);
        draw(ctx);
        return { canvas, width, height };
    }

    const beam = sprite(100, 100, ctx => {
        const g = ctx.createRadialGradient(50, 50, 0, 50, 50, 50);
        g.addColorStop(0, 'rgba(255, 255, 255, 1)');
        g.addColorStop(0.18, 'rgba(255, 250, 215, 0.9)');
        g.addColorStop(1, 'rgba(255, 170, 60, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 100, 100);
    });

    // The overlay remembers which area it drew on, and clears just that the next time
    let inked = null;
    function ink(x, y, r) {
        inked ??= { x0: x, y0: y, x1: x, y1: y };
        inked.x0 = Math.min(inked.x0, x - r); inked.y0 = Math.min(inked.y0, y - r);
        inked.x1 = Math.max(inked.x1, x + r); inked.y1 = Math.max(inked.y1, y + r);
    }

    const SPARK_SHADES = 5; // sparks are drawn in a few groups by age instead of one by one
    function drawOverlay(firing) {
        const ctx = overlayCtx;
        if (inked) ctx.clearRect(inked.x0 - 2, inked.y0 - 2, inked.x1 - inked.x0 + 4, inked.y1 - inked.y0 + 4);
        inked = null;

        if (game.state === 'recoating') return drawRecoater(ctx);

        for (const g of grains) {
            ctx.globalAlpha = Math.min(1, g.life * 1.6);
            ctx.fillStyle = g.colour;
            ctx.beginPath(); ctx.arc(g.x, g.y, g.size, 0, Math.PI * 2); ctx.fill();
            ink(g.x, g.y, g.size);
        }
        ctx.globalAlpha = 1;

        ctx.lineCap = 'round'; ctx.lineWidth = 2 + 1.2 * eruption;
        for (let shade = 0; shade < SPARK_SHADES && sparks.length; shade++) {
            const life = (shade + 1) / SPARK_SHADES;
            ctx.beginPath();
            for (const s of sparks) {
                if (Math.min(SPARK_SHADES - 1, Math.floor(s.life * SPARK_SHADES)) !== shade) continue;
                ctx.moveTo(s.x, s.y);
                const tail = s.spin ? 0.04 : 0.025, tx = s.x - s.vx * tail, ty = s.y - s.vy * tail;
                ctx.lineTo(tx, ty);
                ink(s.x, s.y, 4);
                ink(tx, ty, 4);
            }
            ctx.strokeStyle = `rgba(255, ${150 + 100 * life}, ${90 * life}, ${life})`;
            ctx.stroke();
        }
        for (const s of sparks) {
            if (!s.blob) continue;
            const r = 2 + 3.5 * s.life;
            ctx.fillStyle = `rgba(255, ${130 + 110 * s.life}, ${110 * s.life}, ${Math.min(1, s.life * 1.5)})`;
            ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
            ink(s.x, s.y, r);
        }

        if (!laser.pos || game.state !== 'playing') return;
        const { x, y } = laser.pos;
        if (firing) {
            const r = game.laser.spotRadius * view.zoom * 1.5 * (1 + GameConfig.sim.poolGrowth * game.sim.swell);
            ctx.drawImage(beam.canvas, x - r, y - r, r * 2, r * 2);
            ink(x, y, r);
            if (warning) drawWarning(ctx, x, y);
        } else {
            const r = (game.laser.spotRadius / 2) * view.zoom;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)'; ctx.lineWidth = 5; ctx.stroke();
            ctx.strokeStyle = visual.outline; ctx.lineWidth = 2; ctx.stroke();
            ink(x, y, r + 3);
        }
    }

    // ---- Tutorial: guidance and warnings, on the first layer only ----
    const TUTORIAL_LAYER = 0;
    const GUIDE_SECONDS = 1.5; // each tip stays up at least this long, so it can be read
    let guideShownAt = -Infinity;
    function guideText(firing) {
        const { fill, activeSteps } = game.sim;
        if (activeSteps === 0) {
            return touch ? 'Put your finger in a corner of the green square, then drag.'
                : 'Hold the mouse button in a corner of the green square, then drag.';
        }
        if (fill >= 0.97) return 'All filled! Press Finish layer.';
        if (warning === 'Balling!') return 'Too fast! Slow down a little.';
        if (warning) return 'Too slow! Move faster, or let go for a moment.';
        if (!firing) return fill < GameConfig.scoring.minFillToFinish ? 'Carry on where you stopped. The clock is running!' : 'Fill the last gaps, then press Finish layer.';
        if (fill < 0.2) return 'Go back and forth in straight lines.';
        if (fill < GameConfig.scoring.minFillToFinish) return 'Good! Let each line overlap the last one.';
        return 'Almost there. Fill the gaps and corners.';
    }
    function updateGuide(firing, now) {
        if (game.layerIndex !== TUTORIAL_LAYER || game.state !== 'playing') return;
        const text = guideText(firing);
        if (text === $('hint').textContent || now - guideShownAt < GUIDE_SECONDS * 1000) return;
        $('hint').textContent = text;
        guideShownAt = now;
    }

    let warning = null, warningLeft = 0, firingSeconds = 0;
    function updateWarning(firing, temp, dt) {
        firingSeconds = firing ? firingSeconds + dt : 0;
        const next = !firing || game.layerIndex !== TUTORIAL_LAYER ? null
            : temp >= overheatTemp ? 'Unsteady Keyhole!'
            : temp < ballingTemp && firingSeconds > 0.25 ? 'Balling!' : null; // a fresh spot is always cold
        warningLeft -= dt;
        if (next) {
            warning = next;
            warningLeft = visual.warningSeconds;
        } else if (warningLeft <= 0 || !firing) {
            warning = null;
        }
    }

    const signs = {};
    function makeSign(text) {
        const font = '700 27px Bahnschrift, "DIN Alternate", "Roboto Condensed", "Segoe UI", system-ui, sans-serif';
        overlayCtx.font = font;
        const width = Math.ceil(overlayCtx.measureText(text).width) + 28;
        return sprite(width, 42, ctx => {
            ctx.fillStyle = text === 'Balling!' ? '#7fd4ff' : '#ff5a3c';
            ctx.beginPath(); ctx.roundRect(0, 0, width, 42, 7); ctx.fill();
            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#17191a';
            ctx.fillText(text, width / 2, 22);
        });
    }

    function drawWarning(ctx, x, y) {
        const { canvas, width, height } = signs[warning] ??= makeSign(warning);
        const cx = Math.max(width / 2 + 8, Math.min(SIZE - width / 2 - 8, x));
        const cy = y > 110 ? y - 78 : y + 78; // above the laser, clear of the finger
        ctx.drawImage(canvas, cx - width / 2, cy - height / 2, width, height);
        ink(cx, cy, width / 2);
    }

    // ---- Recoater: a blade sweeps across and leaves the next layer's fresh powder behind it ----
    let recoat = 0; // 0..1
    function startRecoat(layerIndex) {
        wipeCtx.clearRect(0, 0, SIZE, SIZE);
        for (const canvas of [bgCanvas, $('tracks'), loose]) wipeCtx.drawImage(canvas, 0, 0, SIZE, SIZE);
        wipe.hidden = false;
        bed._initTopLayer();
        drawAllLoosePowder();
        startLayer(layerIndex);
        game.state = 'recoating';
        recoat = 0;
    }

    function drawRecoater(ctx) {
        const x = recoat * (SIZE + 40) - 20;
        wipeCtx.clearRect(0, 0, Math.max(0, x), SIZE);
        const blade = ctx.createLinearGradient(x - 14, 0, x + 14, 0);
        blade.addColorStop(0, '#6d7375'); blade.addColorStop(0.45, '#e9eded'); blade.addColorStop(1, '#4a4f51');
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'; ctx.fillRect(x + 14, 0, 14, SIZE);
        ctx.fillStyle = blade; ctx.fillRect(x - 14, 0, 28, SIZE);
        ink(x, SIZE / 2, 30);
        ink(x, 0, 0);
        ink(x, SIZE, 0);
    }

    // ---- Panel ----
    let shownTemp = 0;
    $('gaugeZone').style.left = `${(ballingTemp / GAUGE_MAX) * 100}%`;
    $('gaugeZone').style.width = `${((overheatTemp - ballingTemp) / GAUGE_MAX) * 100}%`;

    // Touch the page only when a value really changed
    const shown = new Map();
    function show(id, property, value) {
        const key = id + property;
        if (shown.get(key) === value) return;
        shown.set(key, value);
        if (property === 'transform') $(id).style.transform = value;
        else $(id)[property] = value;
    }

    function updatePanel(firing, temp) {
        const sim = game.sim;
        shownTemp += (temp - shownTemp) * 0.6;
        const needle = Math.min(1, shownTemp / GAUGE_MAX) * 100;
        show('needle', 'transform', `translateX(${needle < 0.5 ? 0 : needle.toFixed(1)}%)`);
        show('poolLabel', 'textContent', !firing ? 'Laser off' : game.layerIndex !== TUTORIAL_LAYER ? 'Laser on' : warning ?? 'Stable');

        const fill = Math.floor(sim.fill * 100);
        show('fillLabel', 'textContent', `${fill}%`);
        show('fillBar', 'transform', `scaleX(${fill / 100})`);
        show('timeLabel', 'textContent', `${sim.seconds.toFixed(1)} s`);
        const minFill = GameConfig.scoring.minFillToFinish;
        const ready = sim.fill >= minFill;
        show('finish', 'disabled', !ready || game.state !== 'playing');
        show('finish', 'textContent', ready ? 'Finish layer' : `Fill ${Math.round(minFill * 100)}% first`);
        show('restart', 'disabled', game.state !== 'playing' || sim.activeSteps === 0);
    }

    function showResult(result) {
        const m = result.measured;
        const percent = v => `${(v * 100).toFixed(1)}%`;
        const rows = [
            ['Density', 'density', '--missed', `${percent(m.unmelted)} unmelted`],
            ['Edge accuracy', 'accuracy', '--spill', `${percent(m.spill)} outside`],
            ['Heat control', 'heat', '--overheat', `${percent(m.overheated)} overheated`],
            ['Build time', 'time', null, `${m.seconds.toFixed(1)} s, target ${m.parSeconds.toFixed(1)} s`]
        ];
        $('grade').textContent = result.grade;
        $('total').textContent = result.overall;
        $('scores').innerHTML = rows.map(([label, key, colour, detail]) => `
            <li>
                <span>${colour ? `<span class="swatch" style="background:var(${colour})"></span>` : ''}${label}</span>
                <span class="bar"><i style="width:${result.scores[key]}%"></i></span>
                <small>${detail}</small>
                <b>${result.scores[key]}</b>
            </li>`).join('');
    }

    function showView(result) {
        $('pool').hidden = $('live').hidden = $('liveButtons').hidden = result;
        $('result').hidden = $('resultButtons').hidden = !result;
        if (result) $('hint').hidden = true;
        heat.canvas.style.visibility = result ? 'hidden' : 'visible';
        stageBox = null;
    }

    // ---- Game flow ----
    function startLayer(index) {
        game.layerIndex = index;
        game.sim = new LayerSim(getLayer(index, SIZE), GameConfig);
        game.recorder.reset();
        view = layerView(game.sim.layer, SIZE, visual.view);
        bed.pushRadius = PUSH_RADIUS * view.zoom;
        heat.canvas.style.transform = `scale(${view.zoom}) translate(${(-view.x / SIZE) * 100}%, ${(-view.y / SIZE) * 100}%)`;
        tracks.reset(view);
        clearHeat();
        drawOutline();
        game.state = 'playing';
        laserOff();
        laser.path.clear();
        sparks = [];
        grains = [];
        eruption = 0;
        maps.hide();
        $('title').textContent = `Layer ${index + 1}: ${game.sim.layer.name}`;
        $('hint').hidden = index !== TUTORIAL_LAYER;
        $('hint').textContent = guideText(false);
        guideShownAt = -Infinity;
        showView(false);
    }

    $('finish').addEventListener('click', () => {
        if (game.state !== 'playing') return;
        laserOff();
        laser.path.clear();
        game.state = 'result';
        lpbfSound.laser(false);
        game.lastResult = game.sim.score();
        maps.show(game.sim, game.lastResult, view);
        showResult(game.lastResult);
        showView(true);
        window.dispatchEvent(new CustomEvent('lpbf:layerscored', { detail: game.lastResult }));
    });
    $('restart').addEventListener('click', () => startRecoat(game.layerIndex));
    $('retry').addEventListener('click', () => startRecoat(game.layerIndex));
    $('next').addEventListener('click', () => {
        if (game.state !== 'result') return;
        window.dispatchEvent(new CustomEvent('lpbf:layercomplete', { detail: game.lastResult }));
        startRecoat(game.layerIndex + 1);
    });

    game.start = index => {
        wipe.hidden = true;
        bed._initTopLayer();
        drawAllLoosePowder();
        startLayer(index);
    };

    // ---- Main loop ----
    let lastTime = performance.now(), lastPanel = 0, bedDue = 0;
    let simTime = lastTime; // the moment the simulation has reached, on the same clock as pointer events
    const STEP_MS = 1000 / stepsPerSecond;
    const INPUT_DELAY = 24; // ms the simulation trails behind, so each step's pointer positions have arrived
    const LONGEST_FRAME = 1000; // ms; a longer gap means the game was in the background, and is skipped

    function frame(now) {
        const elapsed = Math.max(0, now - lastTime);
        const dt = Math.min(0.1, elapsed / 1000); // for animations only, the simulation keeps its own time
        lastTime = now;
        if (game.paused) {
            simTime = now - INPUT_DELAY;
            requestAnimationFrame(frame);
            return;
        }
        if (game.state !== 'playing' || elapsed > LONGEST_FRAME) simTime = now - INPUT_DELAY;

        if (game.state === 'playing') {
            // Catch up with real time in fixed steps. Every frame rate gets the same steps with the
            // same laser movement; a slow screen just runs more of them per frame.
            for (; simTime + STEP_MS <= now - INPUT_DELAY; simTime += STEP_MS) {
                const path = laser.path.take(simTime, simTime + STEP_MS);
                game.sim.step(game.recorder.step(path, game.laser), game.laser);
            }
        } else if (game.state === 'recoating') {
            recoat += dt / (reducedMotion ? 0.05 : visual.recoatSeconds);
            if (recoat >= 1) {
                game.state = 'playing';
                wipe.hidden = true;
            }
        }

        const firing = game.state === 'playing' && laser.on;
        updateSparks(firing, dt);
        if (firing) {
            bed.onBrushPosition(laser.pos);
            bed.brushPositions.length = 0;
            // The bed moves its grains a fixed distance per update, so update it 60 times a second
            for (bedDue = Math.min(4, bedDue + dt * 60); bedDue >= 1; bedDue--) bed._updateCircles();
            driftPowder(dt);
            drawLoosePowder(laser.pos.x, laser.pos.y);
        }
        if (game.state === 'playing') {
            tracks.paint(game.sim);
            drawHeat(dt);
        }
        if (game.state !== 'result') {
            const at = firing && toBed(laser.pos);
            const temp = firing ? game.sim.poolTemperature(at.x, at.y, game.laser) : 0;
            lpbfSound.laser(firing, temp / overheatTemp);
            updateWarning(firing, temp, dt);
            updateEruption(temp >= overheatTemp, dt);
            // Ten times a second is plenty for numbers, and page updates are costly on phones
            if (now - lastPanel > 100) {
                lastPanel = now;
                updatePanel(firing, temp);
                updateGuide(firing, now);
            }
        }
        drawOverlay(firing);
        requestAnimationFrame(frame);
    }

    drawAllLoosePowder();
    startLayer(0);
    requestAnimationFrame(frame);
}
