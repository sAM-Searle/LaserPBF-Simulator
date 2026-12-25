/**
 * Shared leaderboard for the LPBF game. Belongs inside a Google Sheet, see README.md.
 *
 * The script keeps one row per player and layer on the tab "Scores". You can sort that tab and
 * delete rows. To keep a username off the leaderboard, type it on the tab "Blocked names".
 * Changes you make in the sheet show up in the game within a minute.
 *
 * With the next line, the script can only open this one spreadsheet:
 * @OnlyCurrentDoc
 */

const COLUMNS = ['Username', 'Score', 'Seconds', 'Layer', 'Shape', 'Date', 'Character', 'Rules', 'Player key'];
const TEXT = '@';
const FORMATS = [TEXT, '0', '0.0', '0', TEXT, TEXT, TEXT, TEXT, TEXT]; // names such as 007 stay as typed

const KEEP_DAYS = 730;             // scores go after two years, as the game tells players
const MAX_ROWS = 20000;
const BOARD_ROWS = 100;            // places the game shows
const NEW_PLAYERS_PER_HOUR = 300;
const SAVES_PER_MINUTE = 30;       // per player
const CACHE_SECONDS = 60;

// ---- Requests from the game ----

function doGet(e) {
    const { rules, layer } = (e && e.parameter) || {};
    if (rules === undefined) {
        scoresTab();
        blockedTab();
        return ContentService.createTextOutput('The leaderboard works. The game needs the web app address that ends in /exec.');
    }
    if (!isRules(rules) || !(layer === 'all' || /^\d{1,3}$/.test(layer))) return reply({ error: 'bad request' });
    return reply(board(rules, layer === 'all' ? null : Number(layer)));
}

function doPost(e) {
    let ask;
    try { ask = JSON.parse(e.postData.contents); } catch (error) { return reply({ error: 'bad request' }); }
    if (!ask || !/^[0-9a-f]{20}$/.test(ask.key)) return reply({ error: 'bad request' });
    const key = fingerprint(ask.key);
    if (tooMany('player:' + key, SAVES_PER_MINUTE, 60)) return reply({ error: 'busy' });
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) return reply({ error: 'busy' });
    try {
        if (ask.do === 'save') return reply(save(ask, key));
        if (ask.do === 'check') return reply({ free: !problem(ask.name, key, readRows()) });
        if (ask.do === 'forget') return reply(forget(key));
        return reply({ error: 'bad request' });
    } finally {
        SpreadsheetApp.flush();
        lock.releaseLock();
    }
}

const reply = body => ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);

// ---- Saving ----

// Saves the scores that beat what is there, and gives all of the player's rows this name and character
function save(ask, key) {
    const { name, avatar, rules, runs } = ask;
    if (!/^[0-8]{7}$/.test(avatar) || !isRules(rules) || !Array.isArray(runs) || runs.length > 500 || !runs.every(isRun)) {
        return { error: 'bad request' };
    }
    const sheet = scoresTab(), rows = readRows();
    const wrong = problem(name, key, rows);
    if (wrong) return { error: wrong };
    const mine = rows.filter(r => r.key === key);
    if (!mine.length && runs.length && (rows.length >= MAX_ROWS || tooMany('new players', NEW_PLAYERS_PER_HOUR, 3600))) return { error: 'full' };

    const today = new Date().toISOString().slice(0, 10), added = [];
    for (const row of mine) {
        if (row.name === name && row.avatar === avatar) continue;
        Object.assign(row, { name, avatar });
        write(sheet, row.line, [row]);
    }
    for (const run of runs) {
        const old = [...mine, ...added].find(r => r.rules === rules && r.layer === run.layer);
        const seconds = Math.round(run.seconds * 10) / 10;
        if (old && (old.overall > run.overall || (old.overall === run.overall && old.seconds <= seconds))) continue;
        const now = { name, avatar, rules, key, layer: run.layer, shape: run.shape, overall: run.overall, seconds, date: today };
        if (!old) added.push(now);
        else {
            Object.assign(old, now);
            if (old.line) write(sheet, old.line, [old]);
        }
    }
    if (added.length) write(sheet, sheet.getLastRow() + 1, added);

    const oldest = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
    removeRows(sheet, rows.filter(r => r.date && r.date < oldest));
    boardsChanged();

    // The player's place on the first layer sent, which is the one they just played
    const { layer } = runs[0] || {};
    const ranked = [...rows, ...added].filter(r => r.rules === rules && r.layer === layer).sort(better);
    return { rank: ranked.findIndex(r => r.key === key) + 1 };
}

function forget(key) {
    removeRows(scoresTab(), readRows().filter(r => r.key === key));
    boardsChanged();
    return { ok: true };
}

// ---- Checks ----
// The game plays in the browser, so a determined cheat can still send a made-up score.
// These checks only stop what no layer can give.

const isRules = rules => typeof rules === 'string' && /^[0-9a-z]{1,8}$/.test(rules);

function isRun(run) {
    return Boolean(run) && Number.isInteger(run.layer) && run.layer >= 0 && run.layer <= 500
        && Number.isInteger(run.overall) && run.overall >= 0 && run.overall <= 100
        && Number.isFinite(run.seconds) && run.seconds >= 1.5 && run.seconds <= 3600
        && typeof run.shape === 'string' && /^[A-Za-z][A-Za-z ]{0,29}$/.test(run.shape);
}

// Why this player can't use a name: 'name', or null when they can
function problem(name, key, rows) {
    if (typeof name !== 'string' || nameProblem(name)) return 'name';
    const same = name.toLowerCase();
    if (blockedNames().includes(same)) return 'name';
    return rows.some(r => r.name.toLowerCase() === same && r.key !== key) ? 'name' : null;
}

// The same rules as in the game's players.js
const NEVER = ['fuck', 'fuk', 'shit', 'cunt', 'bitch', 'nigg', 'fagg', 'whore', 'slut', 'wank', 'penis', 'vagina', 'pussy',
    'dildo', 'porn', 'rapist', 'retard', 'hitler', 'nazi', 'siegheil', 'kanker', 'tyfus', 'neuk', 'hoer', 'klootzak', 'flikker',
    'makak', 'salope', 'putain', 'encule', 'connard', 'fotze', 'arschloch', 'wichser', 'schlampe', 'hurensohn'];
const NEVER_ALONE = ['ass', 'arse', 'cock', 'dick', 'tit', 'tits', 'fag', 'rape', 'sex', 'kut', 'lul', 'pik', 'pute', 'nique',
    'bite', 'kkk', 'coon', 'spic', 'kike', 'cum', 'anus', 'homo', 'mongool'];
const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };

function nameProblem(name) {
    const length = [...name].length;
    if (length < 3 || length > 16 || name !== name.normalize('NFKC').replace(/\s+/g, ' ').trim()) return true;
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]*$/u.test(name)) return true;
    const plain = name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[0134578]/g, d => LOOKALIKES[d]);
    const joined = plain.replace(/[^\p{L}]/gu, ''), single = joined.replace(/(.)\1+/gu, '$1');
    const words = plain.split(/[^\p{L}]+/u);
    return NEVER.some(w => joined.includes(w) || single.includes(w)) || NEVER_ALONE.some(w => words.includes(w) || joined === w);
}

// Counts how often something happens, and says when it is more than `most` times in `seconds`
function tooMany(what, most, seconds) {
    const cache = CacheService.getScriptCache(), id = what + ':' + Math.floor(Date.now() / 1000 / seconds);
    const count = Number(cache.get(id)) + 1;
    cache.put(id, String(count), seconds);
    return count > most;
}

// The sheet holds a fingerprint of each player's secret key, never the key itself
function fingerprint(key) {
    return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key)
        .slice(0, 12).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

// ---- Leaderboard ----

const better = (a, b) => b.overall - a.overall || a.seconds - b.seconds || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

// The best rows for one layer, or for all layers added up when `layer` is null
function board(rules, layer) {
    const cache = CacheService.getScriptCache();
    const id = ['board', cache.get('version'), rules, layer].join(':'), kept = cache.get(id);
    if (kept) return JSON.parse(kept);

    const blocked = blockedNames();
    const all = readRows().filter(r => r.rules === rules && !blocked.includes(r.name.toLowerCase()));
    const shapes = new Map(all.map(r => [r.layer, r.shape]));
    let rows;
    if (layer === null) {
        const totals = new Map();
        for (const r of all) {
            const t = totals.get(r.key) || { player: r.name, avatar: r.avatar, overall: 0, seconds: 0, layers: 0, date: '' };
            t.overall += r.overall;
            t.seconds += r.seconds;
            t.layers++;
            if (r.date > t.date) t.date = r.date;
            totals.set(r.key, t);
        }
        rows = [...totals.values()].sort(better);
    } else {
        rows = all.filter(r => r.layer === layer).sort(better)
            .map(r => ({ player: r.name, avatar: r.avatar, layer: r.layer, overall: r.overall, seconds: r.seconds }));
    }
    const answer = {
        layers: [...shapes].sort((a, b) => a[0] - b[0]).map(([l, shape]) => ({ layer: l, shape })),
        rows: rows.slice(0, BOARD_ROWS)
    };
    cache.put(id, JSON.stringify(answer), CACHE_SECONDS);
    return answer;
}

const boardsChanged = () => CacheService.getScriptCache().put('version', Utilities.getUuid(), 21600);

// ---- The sheet ----

function tab(name, titles) {
    const file = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = file.getSheetByName(name);
    if (!sheet) {
        sheet = file.insertSheet(name);
        sheet.getRange(1, 1, 1, titles.length).setValues([titles]).setFontWeight('bold');
        sheet.setFrozenRows(1);
    }
    return sheet;
}
const scoresTab = () => tab('Scores', COLUMNS);
const blockedTab = () => tab('Blocked names', ['Usernames that may not be on the leaderboard, one per row']);

function blockedNames() {
    const sheet = blockedTab(), last = sheet.getLastRow();
    if (last < 2) return [];
    return sheet.getRange(2, 1, last - 1, 1).getValues().map(([name]) => String(name).trim().toLowerCase()).filter(Boolean);
}

function readRows() {
    const sheet = scoresTab(), last = sheet.getLastRow();
    if (last < 2) return [];
    return sheet.getRange(2, 1, last - 1, COLUMNS.length).getValues().map((v, i) => ({
        line: i + 2, name: String(v[0]), overall: Number(v[1]), seconds: Number(v[2]), layer: Number(v[3]) - 1, shape: String(v[4]),
        date: v[5] instanceof Date ? v[5].toISOString().slice(0, 10) : String(v[5]), avatar: String(v[6]), rules: String(v[7]), key: String(v[8])
    })).filter(r => r.name && r.key);
}

function write(sheet, line, rows) {
    const missing = line + rows.length - 1 - sheet.getMaxRows();
    if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
    sheet.getRange(line, 1, rows.length, COLUMNS.length)
        .setNumberFormats(rows.map(() => FORMATS))
        .setValues(rows.map(r => [r.name, r.overall, r.seconds, r.layer + 1, r.shape, r.date, r.avatar, r.rules, r.key]));
}

function removeRows(sheet, rows) {
    const lines = rows.map(r => r.line).sort((a, b) => b - a);
    while (lines.length) {
        let first = lines.shift(), count = 1;
        while (lines[0] === first - 1) { first = lines.shift(); count++; }
        // A sheet has to keep at least one row below the titles
        if (sheet.getMaxRows() - count < 2) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
        sheet.deleteRows(first, count);
    }
}
