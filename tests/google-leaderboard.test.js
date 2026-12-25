// Runs the script for the Google Sheet against a small stand-in for Google's services, together
// with the game's own SharedStore. Run with: node tests/google-leaderboard.test.js
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { SharedStore, encodePath } = require('../runs.js');
const { Players, nameProblem, fromCode } = require('../players.js');

// ---- Google's side ----
function google() {
    const tabs = new Map(), cached = new Map(), state = { clock: Date.now(), locked: false };
    function makeTab() {
        const cells = [];
        let max = 5;
        return {
            cells,
            getLastRow: () => cells.length,
            getMaxRows: () => max,
            setFrozenRows() {},
            insertRowsAfter(at, n) { assert.strictEqual(at, max); max += n; },
            deleteRows(first, n) {
                assert(first > 1 && first + n - 1 <= max && max - n >= 2, 'Google refuses to delete these rows');
                cells.splice(first - 1, n);
                max -= n;
            },
            getRange(row, col, rows, cols) {
                assert(rows > 0 && row + rows - 1 <= max, 'outside the sheet');
                let formats = null;
                const range = {
                    getValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => cells[row - 1 + i]?.[col - 1 + j] ?? '')),
                    setNumberFormats(f) { assert(f.length === rows && f.every(r => r.length === cols)); formats = f; return range; },
                    setFontWeight: () => range,
                    setValues(values) {
                        assert(values.length === rows && values.every(r => r.length === cols));
                        values.forEach((v, i) => {
                            // Like Google: text that looks like a number becomes one, unless the cell is plain text
                            cells[row - 1 + i] = v.map((c, j) => (formats?.[i][j] !== '@' && typeof c === 'string' && c.trim() && !isNaN(c) ? Number(c) : c));
                        });
                        return range;
                    }
                };
                return range;
            }
        };
    }
    const world = {
        Date: class extends Date { constructor(...a) { super(...(a.length ? a : [state.clock])); } static now() { return state.clock; } },
        SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: n => tabs.get(n) ?? null, insertSheet(n) { tabs.set(n, makeTab()); return tabs.get(n); } }) },
        CacheService: { getScriptCache: () => ({
            get: k => { const c = cached.get(k); return c && c.until > state.clock ? c.value : null; },
            put(k, value, seconds) { assert(typeof value === 'string' && value.length < 1e5 && k.length <= 250); cached.set(k, { value, until: state.clock + seconds * 1000 }); }
        }) },
        LockService: { getScriptLock: () => ({ tryLock() { assert(!state.locked); return state.locked = true; }, releaseLock() { state.locked = false; } }) },
        ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
        Utilities: {
            DigestAlgorithm: { SHA_256: 'sha256' }, getUuid: () => crypto.randomUUID(),
            computeDigest: (_, text) => [...crypto.createHash('sha256').update(text).digest()].map(b => (b > 127 ? b - 256 : b))
        }
    };
    vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../google-leaderboard/Code.gs'), 'utf8')}
        ;globalThis.api = { doGet, doPost, nameProblem };`, world);
    const { doGet, doPost } = world.api;
    return {
        state, tabs, nameProblem: world.api.nameProblem,
        get: parameter => doGet({ parameter }).text,
        post: body => JSON.parse(doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text)
    };
}
module.exports = google;
if (require.main !== module) return;

// ---- The game's side ----
let server = google(), offline = false, posts = 0;
globalThis.fetch = async (address, { method = 'GET', body } = {}) => {
    if (offline) throw new TypeError('Failed to fetch');
    if (method === 'POST') { posts++; return { json: async () => server.post(body) }; }
    const text = server.get(Object.fromEntries(new URL(address).searchParams));
    return { json: async () => JSON.parse(text) };
};
function device() {
    const items = new Map();
    const storage = { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: k => items.delete(k) };
    return new Players(storage, new SharedStore(storage, 'r1', 'https://example.org/exec'));
}
let runs = 0;
const run = (layer, overall, seconds = 9) => ({
    v: 1, id: `run${++runs}`, layer, overall, shape: 'Hex nut', seconds, date: '2026-12-25', rules: 'r1', scores: {}, input: 'mouse',
    laser: { power: 0.5, spotRadius: 28, cooling: 0.026 }, path: encodePath([[[10, 10], [20, 30]]])
});
const listed = async (p, layer) => { p.store.kept.clear(); return (await p.store.everyone(layer, p.current.name)).rows.map(r => [r.player, r.overall]); };
const cells = () => server.tabs.get('Scores').cells.slice(1);

(async () => {
    assert(/works/.test(server.get({})));
    for (const name of ['Ana', 'Zoë 99', '李小龙', '007', 'ab', 'sh1t', 'fuuuck', 'big dick', 'N.a.z.i', '<b>x</b>', '=1+1', '_abc', 'Cassandra']) {
        assert.strictEqual(Boolean(server.nameProblem(name)), Boolean(nameProblem(name)), `both sides agree about ${name}`);
    }

    // Nothing is sent before a player joins
    const ana = device();
    await ana.edit('Ana', '0000000');
    await ana.store.save(run(0, 80), ana.current);
    await ana.store.save(run(3, 70), ana.current);
    assert.strictEqual(posts, 0);
    await ana.store.join(ana.current);
    assert.deepStrictEqual(await listed(ana, null), [['Ana', 150]], 'earlier scores come along');
    assert.strictEqual(cells()[0][6], '0000000', 'the character stays text');

    const bo = device();
    await bo.edit('007', '1111111');
    await bo.store.join(bo.current);
    assert.deepStrictEqual(await bo.store.save(run(0, 90), bo.current), { rank: 1, shared: true });
    assert.deepStrictEqual(await ana.store.save(run(0, 60), ana.current), { rank: 2, shared: true }, 'a worse score changes nothing');
    assert.deepStrictEqual(await ana.store.save(run(0, 90, 8), ana.current), { rank: 1, shared: true }, 'equal scores go to the quicker build');
    assert.deepStrictEqual(await listed(bo, 0), [['Ana', 90], ['007', 90]]);
    assert.strictEqual(cells().length, 3, 'one row per player and layer');

    const { rows, layers } = await bo.store.everyone(0, '007');
    assert(rows[1].mine && rows[1].id && !rows[0].mine && !rows[0].id);
    assert.deepStrictEqual(layers.map(l => l.layer), [0, 3]);
    assert(!JSON.stringify(await bo.store.everyone(0, '007')).includes(cells()[0][8]), 'the key stays in the sheet');
    assert(!JSON.stringify(cells()).includes(ana.store.keyOf('Ana')), 'and is only a fingerprint there');

    // Names
    assert.strictEqual(await bo.store.isFree('ANA', '007'), false);
    assert.strictEqual(await ana.store.isFree('Ana', 'Ana'), true);
    const thief = device();
    await thief.edit('ana', '1111111');
    await thief.store.join(thief.current);
    assert.strictEqual(thief.store.status('ana'), 'refused');
    assert.deepStrictEqual(await thief.store.save(run(0, 100), thief.current), { rank: 1, shared: false });
    await thief.edit('Cyd', '1111111');
    await thief.store.queue;
    assert.strictEqual(thief.store.status('Cyd'), 'joined');
    assert.deepStrictEqual((await listed(ana, 0))[0], ['Cyd', 100], 'a new name puts it right');
    await ana.edit('Anna', '2222222');
    await ana.store.queue;
    assert.deepStrictEqual(await listed(ana, null), [['Anna', 160], ['Cyd', 100], ['007', 90]]);
    assert.deepStrictEqual(cells().filter(c => c[0] === 'Anna').map(c => c[6]), ['2222222', '2222222']);

    // No connection
    offline = true;
    assert.deepStrictEqual(await ana.store.save(run(5, 77), ana.current), { rank: 1, shared: false });
    await assert.rejects(ana.store.forget(ana.current));
    assert.strictEqual((await ana.store.board(5)).length, 1, 'nothing is deleted halfway');
    await assert.rejects(listed(ana, 0));
    offline = false;
    await ana.store.catchUp();
    assert.deepStrictEqual(await listed(ana, 5), [['Anna', 77]]);

    // On another device, by code and by file
    const phone = device();
    assert.strictEqual(fromCode(ana.code()).key, ana.store.keyOf('Anna'));
    await phone.load(ana.code());
    await phone.store.queue;
    assert.strictEqual((await phone.store.save(run(5, 88), phone.current)).shared, true);
    assert.deepStrictEqual(await listed(phone, 5), [['Anna', 88]], 'still one player');
    const tablet = device();
    await tablet.load(await phone.file());
    assert.strictEqual(tablet.store.status('Anna'), 'joined');
    assert.strictEqual(fromCode(device().code()).key, undefined);

    // The owner of the sheet deletes a row and blocks a name
    const scores = server.tabs.get('Scores');
    scores.deleteRows(scores.cells.findIndex(c => c[0] === 'Anna' && c[3] === 4) + 1, 1);
    server.tabs.get('Blocked names').cells.push(['cyd ']);
    server.state.clock += 61000;
    assert.deepStrictEqual(await listed(ana, null), [['Anna', 178], ['007', 90]]);
    assert.strictEqual((await thief.store.save(run(1, 50), thief.current)).shared, false);

    // Leaving and deleting
    await ana.store.leave('Anna');
    assert.deepStrictEqual(await listed(bo, null), [['007', 90]]);
    assert((await ana.store.board(0)).length, 'own scores stay in the browser');
    await bo.remove();
    assert.deepStrictEqual(cells().map(c => c[0]), ['Cyd']);

    // Nonsense and floods
    const key = 'a'.repeat(20), good = { do: 'save', key, name: 'Dee', avatar: '1234567'.replace(/[^0-8]/g, 0), rules: 'r1', runs: [{ layer: 0, shape: 'Pin', overall: 50, seconds: 9 }] };
    for (const bad of ['', 'x', '{}', '[]', 'null', { ...good, key: 'k' }, { ...good, name: '=HYPERLINK("x")' }, { ...good, avatar: '<svg>00' }, { ...good, runs: [{ ...good.runs[0], overall: 101 }] },
        { ...good, runs: [{ ...good.runs[0], seconds: 0.1 }] }, { ...good, runs: [{ ...good.runs[0], shape: '=1' }] }, { ...good, runs: null }, { ...good, runs: [null] }, { ...good, rules: '=1' }, { ...good, do: 'x' }]) {
        assert(server.post(bad).error, JSON.stringify(bad));
    }
    assert.strictEqual(server.post(good).rank, 2, 'behind Cyd');
    let busy = 0;
    for (let i = 0; i < 40; i++) busy += server.post(good).error === 'busy';
    assert(busy > 5);

    // A full leaderboard, and scores that are too old
    server = google();
    for (let i = 0; i < 150; i++) assert.strictEqual(server.post({ ...good, key: i.toString(16).padStart(20, '0'), name: `Player ${i}` }).rank, i + 1);
    assert.strictEqual(JSON.parse(server.get({ rules: 'r1', layer: '0' })).rows.length, 100);
    assert(JSON.parse(server.get({ rules: 'r1', layer: 'x' })).error);
    server.state.clock += 731 * 864e5;
    server.post({ ...good, name: 'Late' });
    assert.deepStrictEqual(cells().map(c => c[0]), ['Late'], 'scores go after two years');
    console.log('All shared leaderboard tests passed.');
})().catch(error => { console.error(error); process.exit(1); });
