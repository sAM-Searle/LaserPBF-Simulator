// Run with: node tests/runs.test.js
const assert = require('assert');
const GameConfig = require('../game-config.js');
const GameCore = require('../game-core.js');
const { RunRecorder, encodePath, decodePath, replay, rulesId, LocalStore, callSign, isCallSign, GRID } = require('../runs.js');

function memoryStorage(limit = Infinity) {
    const items = new Map();
    return {
        getItem: k => items.get(k) ?? null,
        removeItem: k => items.delete(k),
        setItem(k, v) {
            let used = v.length;
            for (const [key, value] of items) if (key !== k) used += value.length;
            if (used > limit) throw new Error('full');
            items.set(k, v);
        }
    };
}

// Play a wobbly hand movement with a 1000 Hz mouse, a pause and a second stroke
function play(layer) {
    const sim = new GameCore.LayerSim(GameCore.getLayer(layer, GameConfig.stage.size), GameConfig);
    const hand = new GameCore.LaserPath(), recorder = new RunRecorder();
    const at = ms => {
        const d = ms * 0.2 + 3 * Math.sin(ms / 90), row = Math.floor(d / 190), along = d - row * 190;
        return [(row % 2 ? 395 - along : 205 + along) + Math.sin(ms / 7), 203 + row * 21.5 + Math.cos(ms / 11)];
    };
    hand.press(...at(100), 100);
    for (let t = 101; t < 5000; t++) hand.move(...at(t), t);
    hand.release(5000);
    hand.press(...at(5400), 5400);
    for (let t = 5401; t < 9800; t++) hand.move(...at(t), t);
    hand.release(9800);
    const step = 1000 / GameConfig.sim.stepsPerSecond;
    for (let t = 0; t < 10300; t += step) sim.step(recorder.step(hand.take(t, t + step), GameConfig.laser), GameConfig.laser);
    return { sim, run: recorder.finish(sim.score(), GameConfig) };
}

(async () => {
    // A saved run rebuilds the very same layer
    const { sim, run } = play(0);
    const again = replay(JSON.parse(JSON.stringify(run)), GameCore, GameConfig);
    assert(sim.counts.filled > 0);
    assert.deepStrictEqual(again.counts, sim.counts, 'melted, spilled and overheated areas match');
    assert.deepStrictEqual(again.melted, sim.melted);
    assert.deepStrictEqual(again.temp, sim.temp, 'even the heat left in the metal matches');
    assert.deepStrictEqual(again.score(), sim.score());
    assert(run.path.length < 12000, `ten seconds of play stays small, got ${run.path.length}`);

    // Path text keeps every point, including jumps, negatives and off-bed positions
    const steps = [null, [[10, 20], [-30, 5000]], [[-30, 5000]], null, null, [[7, 7]], [[900, 3]], null];
    const back = decodePath(encodePath(steps));
    assert.deepStrictEqual(back.map(s => s && s.map(p => [Math.round(p.x * GRID), Math.round(p.y * GRID)])), steps);
    assert.deepStrictEqual(decodePath(encodePath([])), []);

    // Rules
    const id = rulesId(GameConfig);
    assert.strictEqual(rulesId({ ...GameConfig, visual: {} }), id, 'looks do not reset the leaderboard');
    assert.notStrictEqual(rulesId({ ...GameConfig, sim: { ...GameConfig.sim, meltTemp: 1.1 } }), id);

    // Leaderboard
    const make = (player, layer, overall, seconds, extra) => ({ ...run, id: `${player}${layer}${overall}`, player, layer, overall, seconds, ...extra });
    const store = new LocalStore(memoryStorage(), id);
    for (const r of [make('Ana', 0, 80, 12), make('Ana', 0, 91, 14), make('Bo', 0, 91, 11), make('Cy', 0, 99, 9, { rules: 'old' }), make('Ana', 3, 50, 9)]) await store.save(r, { name: r.player });
    assert.deepStrictEqual((await store.board(0)).map(r => [r.player, r.overall]), [['Bo', 91], ['Ana', 91]], 'one row each, ties to the quicker');
    assert.deepStrictEqual((await store.board(null)).map(r => [r.player, r.overall, r.layers]), [['Ana', 141, 2], ['Bo', 91, 1]]);
    assert.deepStrictEqual((await store.layers()).map(l => l.layer), [0, 3]);
    assert.strictEqual((await store.path('Bo091')).path, run.path);

    assert.deepStrictEqual(await store.save(make('Di', 0, 85, 10), { name: 'Di' }), { rank: 3 });
    await store.forget({ name: 'Ana' });
    assert.deepStrictEqual((await store.board(null)).map(r => r.player), ['Bo', 'Di'], 'a player can be forgotten');
    assert.strictEqual(await store.path('Ana091'), null);

    // Call signs
    for (let i = 0; i < 200; i++) assert(isCallSign(callSign()));
    for (const bad of ['', 'Sam', 'Molten Falcon', 'Molten Falcon 421', 'Molten Falcon 42 x', '<b> Falcon 42', null]) assert(!isCallSign(bad));
    assert.throws(() => decodePath(encodePath(Array(500).fill([[1, 1]])), 400), RangeError);

    // A full browser gives up old paths, never the ones on a leaderboard
    const small = new LocalStore(memoryStorage(run.path.length * 3 + 3000), id);
    for (const score of [90, 10, 20, 30, 40]) await small.save(make('Ana', 0, score, 10), { name: 'Ana' });
    assert(await small.path('Ana090'), 'the best path stays');
    assert(await small.path('Ana040'), 'the newest path is kept');
    assert.strictEqual(await small.path('Ana010'), null, 'the oldest other path went');
    assert.strictEqual((await small.board(0))[0].overall, 90);
    await assert.rejects(new LocalStore(memoryStorage(50), id).save(make('Ana', 0, 1, 1), { name: 'Ana' }), 'says so when nothing fits');

    console.log('All run tests passed.', { pathCharacters: run.path.length, seconds: run.seconds });
})().catch(error => { console.error(error); process.exit(1); });
