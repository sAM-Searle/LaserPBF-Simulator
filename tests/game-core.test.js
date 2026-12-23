// Run with: node tests/game-core.test.js
const assert = require('assert');
const GameConfig = require('../game-config.js');
const { LayerSim, getLayer, layerView, LaserPath, SHAPES } = require('../game-core.js');

const size = GameConfig.stage.size;
const laser = GameConfig.laser;

// Scan the first layer (a 220 x 220 square) in back-and-forth lines
function scanSquare({ speed, inset = 13, spacing = 22 }) {
    const sim = new LayerSim(getLayer(0, size), GameConfig);
    const lo = size / 2 - 110 + inset, hi = size / 2 + 110 - inset;
    const rows = Math.ceil((hi - lo) / spacing);
    for (let r = 0; r <= rows; r++) {
        const y = lo + ((hi - lo) * r) / rows;
        const steps = Math.ceil(((hi - lo) / speed) * GameConfig.sim.stepsPerSecond);
        for (let i = 0; i < steps; i++) {
            const at = k => ({ x: r % 2 ? hi - ((hi - lo) * k) / steps : lo + ((hi - lo) * k) / steps, y });
            sim.step([at(i), at(i + 1)], laser);
        }
    }
    return sim.score();
}

const good = scanSquare({ speed: 200 });
assert(good.overall >= 85, `a careful scan scores well, got ${good.overall}`);

const fast = scanSquare({ speed: 700 });
assert(fast.scores.density < 50, 'racing leaves unmelted powder');
assert(fast.overall < good.overall);

const slow = scanSquare({ speed: 80 });
assert(slow.scores.heat < 50, 'crawling overheats the part');
assert(slow.scores.time < good.scores.time, 'crawling costs time');

const wide = scanSquare({ speed: 200, inset: -14 });
assert(wide.scores.accuracy < 60, `scanning past the outline costs accuracy, got ${wide.scores.accuracy}`);

const empty = new LayerSim(getLayer(0, size), GameConfig).score();
assert.strictEqual(empty.overall, 0, 'an untouched layer scores nothing');

// Standing still grows the melt pool, and a fast pass does not
const still = new LayerSim(getLayer(0, size), GameConfig);
const noGrowth = new LayerSim(getLayer(0, size), { ...GameConfig, sim: { ...GameConfig.sim, poolGrowth: 0 } });
for (let i = 0; i < 60; i++) {
    still.step([{ x: 300, y: 300 }], laser);
    noGrowth.step([{ x: 300, y: 300 }], laser);
}
assert(still.counts.melted > noGrowth.counts.melted * 1.2, 'dwelling widens the pool');
const moving = new LayerSim(getLayer(0, size), GameConfig);
for (let i = 0; i < 60; i++) moving.step([{ x: 200 + i * 3, y: 300 }, { x: 203 + i * 3, y: 300 }], laser);
assert.strictEqual(moving.swell, 0, 'the pool keeps its size at normal scan speed');

// Every shape, including the turned repeats, fits on the bed with room to spare
for (let i = 0; i < SHAPES.length * 2; i++) {
    const layer = getLayer(i, size);
    for (const [x, y] of layer.contours.flat()) {
        assert(x > 60 && x < size - 60 && y > 60 && y < size - 60, `${layer.name} (${i}) stays on the bed`);
    }
    // On screen it fills most of the bed, and keeps a margin where spill can be seen
    const view = layerView(layer, size, GameConfig.visual.view);
    const shown = layer.contours.flat().map(([x, y]) => [(x - view.x) * view.zoom / size, (y - view.y) * view.zoom / size]);
    const xs = shown.map(p => p[0]), ys = shown.map(p => p[1]);
    const largest = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    assert(largest > 0.65 && largest < 0.81, `${layer.name} (${i}) fills most of the bed, got ${largest.toFixed(2)}`);
    assert(Math.min(...xs, ...ys) > 0.09 && Math.max(...xs, ...ys) < 0.91, `${layer.name} (${i}) keeps a margin`);
}

// The same hand movement must give the same result at every frame rate
function playAt(fps) {
    const step = 1000 / GameConfig.sim.stepsPerSecond, delay = 24, width = 190, down = 21.5, rows = 10;
    const end = 9000;
    const hand = ms => { // back and forth with a changing speed, including a pause
        const s = (ms < 4000 ? ms : Math.max(4000, ms - 300)) / 1000;
        const d = Math.min(rows * width - 0.01, Math.max(0, 215 * s + 20 * Math.sin(s * 5)));
        const row = Math.floor(d / width), along = d - row * width;
        return [row % 2 ? 395 - along : 205 + along, 203 + (row + along / width) * down];
    };
    const sim = new LayerSim(getLayer(0, size), GameConfig);
    const path = new LaserPath();
    path.press(...hand(0), 0);
    let sent = 0, simTime = -50;
    for (let frame = 1; simTime < end + 500; frame++) {
        const now = (frame * 1000) / fps;
        for (; sent + 8 <= Math.min(now, end); ) { sent += 8; path.move(...hand(sent), sent); }
        if (now >= end) path.release(end);
        for (; simTime + step <= now - delay; simTime += step) sim.step(path.take(simTime, simTime + step), laser);
    }
    // Compare up to the same moment: the build time runs on until the layer is finished
    return { ...sim.counts };
}
const reference = playAt(60);
assert(reference.filled > 0);
for (const fps of [5, 15, 24, 30, 50, 75, 120, 144, 240]) {
    assert.deepStrictEqual(playAt(fps), reference, `${fps} frames per second plays the same as 60`);
}

// Laser on and off
const tap = new LaserPath();
tap.press(10, 10, 100);
tap.release(130);
tap.press(50, 50, 200);
assert.strictEqual(tap.take(0, 90), null, 'off before the press');
assert.strictEqual(tap.take(90, 107).length, 2, 'on from the press');
assert.strictEqual(tap.take(140, 157), null, 'off after the release');
assert.strictEqual(tap.take(190, 207)[0].x, 50, 'a second press is kept separate');

// The figures behind the maps
assert(good.metrics.relativeDensity > 97, `a careful scan is dense, got ${good.metrics.relativeDensity}`);
assert(good.metrics.energyInRange > 0.7, `and mostly in the ideal energy range, got ${good.metrics.energyInRange}`);
assert(fast.metrics.lackOfFusion > good.metrics.lackOfFusion && fast.metrics.keyhole === 0, 'racing causes lack of fusion');
assert(slow.metrics.keyhole > 1 && slow.metrics.energyDensity > 95, 'crawling causes keyhole pores');
assert(slow.metrics.meltTime > good.metrics.meltTime);

console.log('All game core tests passed.', { good: good.overall, fast: fast.overall, slow: slow.overall, wide: wide.overall });
