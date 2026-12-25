// Run with: node tests/players.test.js
const assert = require('assert');
const { LocalStore, encodePath } = require('../runs.js');
const { Players, FEATURES, avatarSvg, characterSvg, isAvatar, randomAvatar, defaultAvatar, nameProblem, toCode, fromCode, mergeProgress } = require('../players.js');

const device = () => {
    const items = new Map();
    const storage = { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: k => items.delete(k) };
    return new Players(storage, new LocalStore(storage, 'r1'));
};
const run = (id, layer, overall) => ({
    v: 1, id, layer, overall, shape: 'Pin', seconds: 9, date: '2026-12-23', rules: 'r1', scores: {}, input: 'mouse',
    laser: { power: 0.5, spotRadius: 28, cooling: 0.026 }, path: encodePath([[[10, 10], [20, 30]]])
});

(async () => {
    for (const ok of ['Ana', 'Zoë 99', 'José-Luis', 'Łukasz', '李小龙', 'Cassandra', 'Dickens', 'Assen', 'Bas_K']) {
        assert.strictEqual(nameProblem(ok), null, ok);
    }
    for (const bad of ['', 'ab', 'a'.repeat(17), '<b>x</b>', 'sam@home.be', '  ', 'F u c k', 'sh1t', 'fuuuck', 'big dick', 'K4nker', 'N.a.z.i', '_abc', null]) {
        assert(nameProblem(bad), `${bad} is refused`);
    }

    // Avatars
    for (let i = 0; i < 300; i++) assert(isAvatar(randomAvatar()));
    assert(isAvatar(defaultAvatar('Molten Falcon 42')));
    for (const bad of ['', '9999999', '000000', '00000000', '<svg>00', null, 1111111]) assert(!isAvatar(bad), String(bad));
    FEATURES.forEach((f, i) => (f.colours ?? f.options).forEach((_, n) => {
        const svg = avatarSvg('0'.repeat(i) + n + '0'.repeat(6 - i));
        assert(!/undefined|NaN/.test(svg + characterSvg('0'.repeat(i) + n + '0'.repeat(6 - i), 'wave')), `${f.name} ${n}`);
    }));
    assert(!avatarSvg('"><script>').includes('script'));

    // Codes
    const save = { name: 'Zoë 李 99', avatar: '5873345', progress: { campaign: 300, best: { 0: 95, 3: 0, 9: 100 }, stars: { 0: 3, 9: 1 } } };
    const code = toCode(save);
    assert.deepStrictEqual(fromCode(code), save);
    assert.deepStrictEqual(fromCode(` ${code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o')}\n`), save, 'forgiving about case, spaces and O');
    assert.deepStrictEqual(fromCode(toCode({ ...save, progress: null })).progress, { campaign: 0, best: {}, stars: {} });
    let missed = 0;
    for (let i = 0; i < code.length; i++) if (code[i] !== '-' && fromCode(code.slice(0, i) + (code[i] === '7' ? '8' : '7') + code.slice(i + 1))) missed++;
    assert(missed <= 1, 'one wrong character is noticed'); // the last one may only hold padding
    for (const bad of ['', 'hello', code.slice(0, -4), '!!!', '-'.repeat(50)]) assert.strictEqual(fromCode(bad), null);
    assert.deepStrictEqual(mergeProgress({ campaign: 2, best: { 0: 50 }, stars: { 0: 3 } }, { campaign: 1, best: { 0: 70, 1: 5 }, stars: { 0: 2 } }),
        { campaign: 2, best: { 0: 70, 1: 5 }, stars: { 0: 3 } });

    // A guest plays, then makes a profile and keeps everything
    const pc = device();
    assert(pc.current.guest);
    pc.progress.set({ campaign: 4, best: { 0: 91 }, stars: { 0: 3 } });
    await pc.store.save(run('a1', 0, 91), pc.current);
    await pc.edit(' Ana ', '1111111');
    assert.deepStrictEqual(pc.current, { name: 'Ana', avatar: '1111111', guest: false });
    assert.strictEqual(pc.progress.get().campaign, 4);
    assert.deepStrictEqual((await pc.store.board(0)).map(r => [r.player, r.avatar]), [['Ana', '1111111']]);
    assert(pc.problem('ANA') && !pc.problem('ANA', 'Ana') && !pc.problem('Bo B'));

    // Another player's save starts from its own progress, and both find their own progress again
    await pc.load(JSON.stringify({ kind: 'lpbf-player', name: 'Bobby', avatar: '2222222' }));
    assert.strictEqual(pc.progress.get().campaign, 0);
    pc.progress.set({ campaign: 1, best: { 0: 60 }, stars: { 0: 1 } });
    assert.deepStrictEqual(pc.others, [{ name: 'Ana', avatar: '1111111' }]);
    pc.use('Ana');
    assert.strictEqual(pc.progress.get().best[0], 91);
    pc.use('Bobby');
    assert.strictEqual(pc.progress.get().best[0], 60);
    pc.use('Ana');

    // On to a phone, by code and by file
    const phone = device();
    assert.strictEqual(await phone.load(pc.code()), 'Ana');
    assert.deepStrictEqual(phone.progress.get(), { campaign: 4, best: { 0: 91 }, stars: { 0: 3 } });
    assert.strictEqual(phone.others.length, 0, 'an unused guest leaves no trace');
    phone.progress.set({ campaign: 5, best: { 0: 91, 1: 80 }, stars: { 0: 3, 1: 2 } });
    await phone.store.save(run('p1', 1, 80), phone.current);
    assert.strictEqual(await pc.load(await phone.file()), 'Ana');
    assert.strictEqual(pc.progress.get().campaign, 5);
    assert.deepStrictEqual((await pc.store.board(null)).map(r => [r.player, r.overall]), [['Ana', 171]], 'scores from both devices');
    await pc.load(await phone.file());
    assert.strictEqual((await pc.store.runsOf('Ana')).length, 2, 'loading twice adds nothing');
    assert((await pc.store.path('p1')).path);

    // Bad saves change nothing
    for (const bad of ['{}', '{"kind":', 'ABC', JSON.stringify({ kind: 'lpbf-player', name: '<img src=x>', avatar: '1111111' })]) await assert.rejects(pc.load(bad));
    assert.strictEqual(pc.current.name, 'Ana');
    await pc.load(JSON.stringify({ kind: 'lpbf-player', name: 'Eve', avatar: '1111111', runs: [{ ...run('x', 0, 100), overall: '<b>' }, { ...run('y', 0, 100), path: '%%' }, null] }));
    assert.strictEqual((await pc.store.runsOf('Eve')).length, 0, 'broken runs are left out');

    await pc.remove();
    assert(pc.current.guest && !pc.find('Eve') && pc.find('Ana'));
    console.log('All player tests passed.', { code });
})().catch(error => { console.error(error); process.exit(1); });
