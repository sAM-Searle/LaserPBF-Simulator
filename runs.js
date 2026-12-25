// Finished layers as saved runs: recording the laser path, replaying it, ranking and storage.
// Runs in the browser and in Node (see tests/runs.test.js).
//
// A run is plain JSON:
//   { v, id, date, player, avatar, input, rules, layer, shape, overall, scores, seconds, laser, path }
// `player` is a username, or a call sign for someone who hasn't chosen one yet.
// `path` holds the laser's position in every simulation step. The game simulates exactly what is
// recorded, so replaying a run rebuilds the whole layer: score, heat, melted area.
(function (root) {
    const FORMAT = 1;
    const GRID = 10;      // recorded positions per game unit
    const THIN = 0.2;     // game units; points this close to a straight line are left out

    // ---- Path text: whole numbers, 7 bits per byte, in base64 ----
    // [steps off, steps on, then for each step on: points * 2 + (1 if it starts somewhere new),
    // the start if new, the points], repeated. Positions are differences from the previous one.

    function toText(numbers) {
        let bytes = '';
        for (let n of numbers) {
            for (; n > 127; n = Math.floor(n / 128)) bytes += String.fromCharCode((n % 128) + 128);
            bytes += String.fromCharCode(n);
        }
        return btoa(bytes);
    }

    function fromText(text) {
        const bytes = atob(text), numbers = [];
        for (let i = 0; i < bytes.length; i++) {
            let n = 0, unit = 1;
            for (; bytes.charCodeAt(i) > 127; i++, unit *= 128) n += (bytes.charCodeAt(i) - 128) * unit;
            numbers.push(n + bytes.charCodeAt(i) * unit);
        }
        return numbers;
    }

    const fold = n => (n < 0 ? -2 * n - 1 : 2 * n); // small negatives stay small numbers
    const unfold = n => (n % 2 ? -(n + 1) / 2 : n / 2);

    // `steps` has one entry per simulation step: a list of [x, y] on the grid, or null for laser off
    function encodePath(steps) {
        const out = [];
        let last = [0, 0], i = 0;
        const write = p => { out.push(fold(p[0] - last[0]), fold(p[1] - last[1])); last = p; };
        while (i < steps.length) {
            const off = i;
            while (i < steps.length && !steps[i]) i++;
            const on = i;
            while (i < steps.length && steps[i]) i++;
            out.push(on - off, i - on);
            for (let s = on; s < i; s++) {
                const [start, ...rest] = steps[s];
                const fresh = s === on || start[0] !== last[0] || start[1] !== last[1];
                out.push(rest.length * 2 + (fresh ? 1 : 0));
                if (fresh) write(start);
                rest.forEach(write);
            }
        }
        return toText(out);
    }

    // The path back as one entry per step: a list of {x, y} in game units, or null for laser off
    // Throws when the path has more steps than `maxSteps`.
    function decodePath(text, maxSteps = Infinity) {
        const numbers = fromText(text), steps = [];
        let i = 0, x = 0, y = 0;
        const read = () => {
            x += unfold(numbers[i++]);
            y += unfold(numbers[i++]);
            return { x: x / GRID, y: y / GRID };
        };
        while (i < numbers.length) {
            if (steps.length + numbers[i] + (numbers[i + 1] ?? 0) > maxSteps) throw new RangeError('path too long');
            for (let off = numbers[i++]; off > 0; off--) steps.push(null);
            for (let on = numbers[i++]; on > 0; on--) {
                const head = numbers[i++];
                const points = [head % 2 ? read() : { x: x / GRID, y: y / GRID }];
                for (let n = Math.floor(head / 2); n > 0; n--) points.push(read());
                steps.push(points);
            }
        }
        return steps;
    }

    function offLine(p, a, b) {
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    }

    // ---- Recording ----
    class RunRecorder {
        constructor() { this.reset(); }

        reset() {
            this.steps = [];
            this.laser = null;
        }

        // Takes the laser's movement in one step and returns what to simulate: the same
        // movement on the recording grid, so the saved path and the played one are identical.
        step(path, laser) {
            if (!path || !path.length) {
                if (this.laser) this.steps.push(null); // nothing happens before the first shot
                return null;
            }
            this.laser ??= { power: laser.power, spotRadius: laser.spotRadius, cooling: laser.cooling };
            const all = path.map(p => [Math.round(p.x * GRID), Math.round(p.y * GRID)]);
            const kept = [all[0]];
            for (let i = 1; i < all.length; i++) {
                const a = kept[kept.length - 1], b = all[i + 1];
                if (b ? offLine(all[i], a, b) > THIN * GRID : all[i][0] !== a[0] || all[i][1] !== a[1]) kept.push(all[i]);
            }
            this.steps.push(kept);
            return kept.map(([x, y]) => ({ x: x / GRID, y: y / GRID }));
        }

        // The finished layer as a run. The player is filled in when it is saved.
        finish(result, config) {
            return {
                v: FORMAT,
                id: Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
                date: new Date().toISOString(),
                rules: rulesId(config),
                layer: result.layer,
                shape: result.shape,
                overall: result.overall,
                scores: { ...result.scores },
                seconds: result.measured.seconds,
                laser: this.laser,
                path: encodePath(this.steps)
            };
        }
    }

    // Scores only compare, and paths only replay, under the same physics and scoring.
    // Any change to those settings gives a new id, and with it a fresh leaderboard.
    function rulesId({ stage, sim, scoring }) {
        const { grades, ...counted } = scoring;
        let hash = 5381;
        for (const c of JSON.stringify([stage, sim, counted])) hash = (hash * 33 + c.charCodeAt(0)) % 4294967296;
        return hash.toString(36);
    }

    // Build the layer again from a saved run. Returns the finished simulation.
    function replay(run, core, config) {
        const sim = new core.LayerSim(core.getLayer(run.layer, config.stage.size), config);
        for (const path of decodePath(run.path)) sim.step(path, run.laser);
        return sim;
    }

    // Is this really a run? For runs that come from a file or another player.
    function isRun(run) {
        const number = (n, max) => typeof n === 'number' && n >= 0 && n <= max;
        if (!run || run.v !== FORMAT || !/^[\w-]{1,40}$/.test(run.id) || !Number.isInteger(run.layer) || typeof run.path !== 'string') return false;
        if (!number(run.layer, 9999) || !number(run.overall, 100) || !number(run.seconds, 3600)) return false;
        if (![run.date, run.rules, run.shape].every(t => typeof t === 'string' && t.length < 60)) return false;
        if (!['power', 'spotRadius', 'cooling'].every(k => number(run.laser?.[k], 1000))) return false;
        try { return decodePath(run.path, 3600 * 60).length > 0; } catch { return false; }
    }

    // ---- Ranking ----
    // Each player counts once, with their best. Equal scores go to the quicker build.
    const better = (a, b) => b.overall - a.overall || a.seconds - b.seconds || (a.date < b.date ? -1 : 1);

    function bestPerPlayer(runs) {
        const best = new Map();
        for (const run of [...runs].sort(better)) if (!best.has(run.player)) best.set(run.player, run);
        return [...best.values()];
    }

    const layerBoard = (runs, layer) => bestPerPlayer(runs.filter(r => r.layer === layer));

    // Everyone's best score on each layer, added up
    function totalBoard(runs) {
        const totals = new Map();
        for (const layer of new Set(runs.map(r => r.layer))) {
            for (const run of layerBoard(runs, layer)) {
                const t = totals.get(run.player) ?? { player: run.player, avatar: run.avatar, overall: 0, seconds: 0, layers: 0, date: '' };
                t.overall += run.overall;
                t.seconds += run.seconds;
                t.layers++;
                if (run.date > t.date) t.date = run.date;
                totals.set(run.player, t);
            }
        }
        return [...totals.values()].sort(better);
    }

    // ---- Players ----
    // Until players choose a username (players.js), they go by a call sign from these lists.
    const FIRST = ['Amber', 'Argon', 'Bold', 'Brisk', 'Bright', 'Calm', 'Chrome', 'Clever', 'Cobalt', 'Copper', 'Cosmic',
        'Dapper', 'Eager', 'Electric', 'Fused', 'Gentle', 'Glowing', 'Golden', 'Hasty', 'Humble', 'Iron', 'Jolly', 'Lucky',
        'Mellow', 'Mighty', 'Molten', 'Nickel', 'Nimble', 'Polished', 'Quiet', 'Rapid', 'Shiny', 'Silver', 'Steady',
        'Sunny', 'Titan', 'Turbo', 'Velvet', 'Vivid', 'Witty'];
    const SECOND = ['Anvil', 'Badger', 'Beacon', 'Beam', 'Comet', 'Condor', 'Dolphin', 'Dynamo', 'Falcon', 'Ferret', 'Forge',
        'Fox', 'Gecko', 'Hammer', 'Heron', 'Ibex', 'Jaguar', 'Kestrel', 'Lantern', 'Lynx', 'Magpie', 'Marmot', 'Meteor',
        'Narwhal', 'Otter', 'Owl', 'Panda', 'Photon', 'Pilot', 'Puffin', 'Quokka', 'Raven', 'Rocket', 'Spark', 'Sparrow',
        'Tiger', 'Turbine', 'Walrus', 'Wizard', 'Yak'];
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const callSign = () => `${pick(FIRST)} ${pick(SECOND)} ${10 + Math.floor(Math.random() * 90)}`;

    function isCallSign(name) {
        const [first, second, number, ...rest] = String(name).split(' ');
        return FIRST.includes(first) && SECOND.includes(second) && /^[1-9]\d$/.test(number) && !rest.length;
    }

    // ---- Storage ----
    // Keeps runs in this browser:
    //   save(run, player)    keep a finished run, path included; returns { rank } on its layer
    //   keep(run, player)    the same, for runs that come from a save file
    //   layers()             [{ layer, shape }] that have runs, in order
    //   board(layer)         ranked rows for one layer, or for all of them when layer is null
    //   path(id)             the full run, or null if its path is no longer kept
    //   forget(player)       delete everything this player saved
    //   rename(from, to, avatar)   give a player's runs a new name and avatar
    //   runsOf(name)         all of a player's runs whose path is still kept
    class LocalStore {
        constructor(storage, rules) {
            this.storage = storage;
            this.rules = rules;
        }

        _all() {
            try { return JSON.parse(this.storage.getItem('lpbf:runs')) ?? []; } catch { return []; }
        }

        _runs() { return this._all().filter(r => r.rules === this.rules); }

        save(run, player) { return this.keep(run, player); }

        keyOf() { return null; } // only players on the shared leaderboard have a key

        async keep(run, player) {
            const { path, ...summary } = { ...run, player: player.name, avatar: player.avatar };
            const write = () => {
                this.storage.setItem(`lpbf:path:${run.id}`, path);
                this.storage.setItem('lpbf:runs', JSON.stringify([...this._all().filter(r => r.id !== run.id), summary]));
            };
            for (;;) {
                try {
                    write();
                    return { rank: layerBoard(this._runs(), run.layer).findIndex(r => r.player === player.name) + 1 };
                } catch (error) {
                    if (!this._dropOldest(run.id)) {
                        this.storage.removeItem(`lpbf:path:${run.id}`);
                        throw error;
                    }
                }
            }
        }

        // The browser is full: give up the oldest path that isn't on a leaderboard
        _dropOldest(except) {
            const runs = this._runs();
            const listed = new Set([...new Set(runs.map(r => r.layer))].flatMap(l => layerBoard(runs, l)).map(r => r.id));
            const old = this._all().find(r => r.id !== except && !listed.has(r.id) && this.storage.getItem(`lpbf:path:${r.id}`));
            if (old) this.storage.removeItem(`lpbf:path:${old.id}`);
            return Boolean(old);
        }

        async layers() {
            const shapes = new Map(this._runs().map(r => [r.layer, r.shape]));
            return [...shapes].sort((a, b) => a[0] - b[0]).map(([layer, shape]) => ({ layer, shape }));
        }

        async board(layer) {
            return layer === null ? totalBoard(this._runs()) : layerBoard(this._runs(), layer);
        }

        async path(id) {
            const run = this._all().find(r => r.id === id), path = this.storage.getItem(`lpbf:path:${id}`);
            return run && path ? { ...run, path } : null;
        }

        async rename(from, to, avatar) {
            this.storage.setItem('lpbf:runs', JSON.stringify(this._all().map(r => (r.player === from ? { ...r, player: to, avatar } : r))));
        }

        async runsOf(name) {
            const runs = await Promise.all(this._all().filter(r => r.player === name).map(r => this.path(r.id)));
            return runs.filter(Boolean);
        }

        async forget(player) {
            const all = this._all();
            for (const r of all) if (r.player === player.name) this.storage.removeItem(`lpbf:path:${r.id}`);
            this.storage.setItem('lpbf:runs', JSON.stringify(all.filter(r => r.player !== player.name)));
        }
    }

    // Also puts scores on the leaderboard that all players share (google-leaderboard/Code.gs).
    // Only for players who joined it, and without laser paths: those stay in this browser.
    // 'lpbf:shared' has, for each of them, the secret key that proves the online scores are
    // theirs, and what still has to be sent because there was no connection.
    class SharedStore extends LocalStore {
        constructor(storage, rules, url) {
            super(storage, rules);
            this.url = url;
            this.kept = new Map(); // recent answers, so that switching back and forth is quick
            this.queue = Promise.resolve();
        }

        _members() {
            try { return JSON.parse(this.storage.getItem('lpbf:shared')) ?? {}; } catch { return {}; }
        }

        _member(name, change) {
            const { [name]: member, ...others } = this._members();
            if (change === undefined) return member;
            if (change && !member && !change.key) return; // renamed or left in the meantime
            this.storage.setItem('lpbf:shared', JSON.stringify(change ? { ...others, [name]: { ...member, ...change } } : others));
        }

        async _fetch(address, options) {
            const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT);
            try {
                const answer = await (await fetch(address, { ...options, signal: stop.signal })).json();
                if (answer.error) throw Object.assign(new Error(answer.error), { refused: answer.error === 'name' });
                return answer;
            } finally {
                clearTimeout(timer);
            }
        }

        // As plain text, because Google's scripts can't answer the check browsers do before sending JSON
        _post(body) { return this._fetch(this.url, { method: 'POST', body: JSON.stringify(body) }); }

        // Null, 'joined', or 'refused' when this name can't be used online
        status(name) {
            const member = this._member(name);
            return member ? (member.refused ? 'refused' : 'joined') : null;
        }

        keyOf(name) { return this._member(name)?.key ?? null; }

        // False only when someone else has the name; without a connection that shows up later
        async isFree(name, player) {
            try {
                return (await this._post({ do: 'check', name, key: this.keyOf(player) ?? newKey() })).free !== false;
            } catch {
                return true;
            }
        }

        // From now on this player's scores are shared, starting with the ones they have
        join({ name, avatar }, key = null) {
            const layers = this._runs().filter(r => r.player === name).map(r => r.layer);
            this._member(name, { key: this.keyOf(name) ?? key ?? newKey(), avatar, unsent: [...new Set(layers)] });
            return this.sync(name);
        }

        // Takes the player off the shared leaderboard. Throws when that can't be done now.
        async leave(name) {
            const key = this.keyOf(name);
            if (!key) return;
            await this.queue; // a score that is on its way would come back otherwise
            await this._post({ do: 'forget', key });
            this.kept.clear();
            this._member(name, null);
        }

        // Send what is waiting for this player. Returns their { rank } on `layer`, or null if it has to wait.
        sync(name, layer = null) {
            const result = this.queue.then(async () => {
                const member = this._member(name);
                if (!member) return null;
                const layers = [...new Set([...(layer === null ? [] : [layer]), ...member.unsent])];
                this._member(name, { unsent: layers, waiting: true });
                const runs = layers.map(l => layerBoard(this._runs(), l).find(r => r.player === name)).filter(Boolean)
                    .map(({ layer: l, shape, overall, seconds }) => ({ layer: l, shape, overall, seconds }));
                try {
                    const { rank } = await this._post({ do: 'save', key: member.key, name, avatar: member.avatar, rules: this.rules, runs });
                    this.kept.clear();
                    this._member(name, { unsent: [], waiting: false, refused: false });
                    return { rank };
                } catch (error) {
                    if (error.refused) this._member(name, { refused: true });
                    return null;
                }
            });
            this.queue = result.catch(() => {});
            return result;
        }

        // After a time without connection
        async catchUp() {
            for (const [name, member] of Object.entries(this._members())) if (member.waiting && !member.refused) await this.sync(name);
        }

        async save(run, player) {
            const { rank } = await this.keep(run, player);
            if (!this.keyOf(player.name)) return { rank };
            const shared = await this.sync(player.name, run.layer);
            return shared ? { rank: shared.rank, shared: true } : { rank, shared: false };
        }

        async rename(from, to, avatar) {
            const member = this._member(from);
            await super.rename(from, to, avatar);
            if (!member) return;
            if (from !== to) this._member(from, null);
            this._member(to, { ...member, avatar, waiting: true, refused: false });
            this.sync(to); // the player doesn't have to wait for this
        }

        async forget(player) {
            await this.leave(player.name);
            await super.forget(player);
        }

        // Everyone's { layers, rows } for one layer or for all of them (null). `mine` marks the
        // player's own row, with the id of its path if that is in this browser. Throws without connection.
        async everyone(layer, player) {
            await this.queue; // a score that is on its way counts too
            const old = this.kept.get(layer);
            if (!old || Date.now() - old.at > FRESH) {
                const asked = this._fetch(`${this.url}?rules=${this.rules}&layer=${layer ?? 'all'}`);
                asked.catch(() => this.kept.delete(layer));
                this.kept.set(layer, { at: Date.now(), asked });
            }
            const answer = await this.kept.get(layer).asked;
            const layers = new Map([...await this.layers(), ...answer.layers].map(l => [l.layer, l.shape]));
            const joined = this.status(player) === 'joined';
            return {
                layers: [...layers].sort((a, b) => a[0] - b[0]).map(([l, shape]) => ({ layer: l, shape })),
                rows: answer.rows.map(row => {
                    const mine = joined && row.player === player;
                    const own = mine && layer !== null && layerBoard(this._runs(), layer).find(r => r.player === player && r.overall === row.overall);
                    return { ...row, mine, ...(own && { id: own.id }) };
                })
            };
        }
    }
    const WAIT = 15000;  // milliseconds; Google's script can need a few seconds to wake up
    const FRESH = 20000;
    const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join('');

    const api = { RunRecorder, encodePath, decodePath, replay, rulesId, layerBoard, totalBoard, LocalStore, SharedStore, callSign, isCallSign, isRun, GRID };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.GameRuns = api;
})(typeof window !== 'undefined' ? window : globalThis);
