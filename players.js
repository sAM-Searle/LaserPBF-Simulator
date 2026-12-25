// Players: usernames, avatars, and progress that can be saved, switched and carried to another
// device. No page here, so it also runs in Node (see tests/players.test.js).
(function (root) {
    const Runs = typeof require === 'function' ? require('./runs.js') : root.GameRuns;

    // ---- Usernames ----
    // This list stops the obvious cases. The shared leaderboard checks names again with the same
    // rules (google-leaderboard/Code.gs), and its owner can block a name.
    const NEVER = ['fuck', 'fuk', 'shit', 'cunt', 'bitch', 'nigg', 'fagg', 'whore', 'slut', 'wank', 'penis', 'vagina', 'pussy',
        'dildo', 'porn', 'rapist', 'retard', 'hitler', 'nazi', 'siegheil', 'kanker', 'tyfus', 'neuk', 'hoer', 'klootzak', 'flikker',
        'makak', 'salope', 'putain', 'encule', 'connard', 'fotze', 'arschloch', 'wichser', 'schlampe', 'hurensohn'];
    const NEVER_ALONE = ['ass', 'arse', 'cock', 'dick', 'tit', 'tits', 'fag', 'rape', 'sex', 'kut', 'lul', 'pik', 'pute', 'nique',
        'bite', 'kkk', 'coon', 'spic', 'kike', 'cum', 'anus', 'homo', 'mongool'];
    const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };

    const tidyName = text => String(text ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
    const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

    // What is wrong with a username, in words for the player, or null when it is fine
    function nameProblem(text) {
        const name = tidyName(text), length = [...name].length;
        if (length < 3 || length > 16) return 'Use 3 to 16 characters.';
        if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]*$/u.test(name)) return 'Use letters, numbers, spaces, dots and dashes, and start with a letter or number.';
        const plain = name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[0134578]/g, d => LOOKALIKES[d]);
        const joined = plain.replace(/[^\p{L}]/gu, ''), single = joined.replace(/(.)\1+/gu, '$1');
        const words = plain.split(/[^\p{L}]+/u);
        const bad = NEVER.some(w => joined.includes(w) || single.includes(w)) || NEVER_ALONE.some(w => words.includes(w) || joined === w);
        return bad ? 'Please choose another name.' : null;
    }

    // ---- Avatars ----
    // An avatar is one digit per feature, such as '2130410'. The drawing is made from that, so
    // nothing a player sends can end up in the page as markup.
    const SKIN = [['#f6d7c0', '#e3b99c'], ['#edbf9b', '#d39f78'], ['#d59f73', '#b98254'], ['#ae7547', '#8f5b33'], ['#7f5030', '#653d23'], ['#54341f', '#402615']];
    const HAIR = [['#241c18', '#120d0b'], ['#4a2f1f', '#352013'], ['#8a5a32', '#6d4424'], ['#d8a94f', '#b98a35'], ['#b5472a', '#92351d'], ['#a9aeb0', '#878d90'], ['#2f7fd6', '#2263ab'], ['#d84f8f', '#b13a72']];
    const BACK = ['#ffd21f', '#ff8a5c', '#7fd4ff', '#8be0a4', '#c9a7ff', '#cfd6d5'];
    const FEATURES = [
        { name: 'Skin', colours: SKIN.map(c => c[0]) },
        { name: 'Hair', options: ['None', 'Very short', 'Short', 'Swept', 'Curly', 'Bob', 'Long', 'Bun', 'Headscarf'] },
        { name: 'Hair or scarf colour', colours: HAIR.map(c => c[0]) },
        { name: 'Eyewear', options: ['None', 'Round glasses', 'Square glasses', 'Safety goggles'] },
        { name: 'Beard', options: ['None', 'Stubble', 'Moustache', 'Beard'] },
        { name: 'Clothes', options: ['Lab coat', 'Overalls', 'Hoodie', 'T-shirt', 'Jumper'] },
        { name: 'Background', colours: BACK }
    ];
    const choices = f => (f.colours ?? f.options).length;
    const isAvatar = a => typeof a === 'string' && a.length === FEATURES.length && FEATURES.every((f, i) => a[i] >= '0' && a[i] < String(choices(f)));
    const randomAvatar = () => FEATURES.map(f => Math.floor(Math.random() * choices(f))).join('');

    // Players without an avatar of their own always get the same one for the same name
    function defaultAvatar(name) {
        let hash = 7;
        for (const c of name) hash = (hash * 31 + c.codePointAt(0)) % 1000003;
        return FEATURES.map((f, i) => Math.floor(hash / (i * 5 + 3)) % choices(f)).join('');
    }

    const p = (points, fill, extra = '') => `<path d="M${points}Z" fill="${fill}"${extra}/>`;
    const digits = avatar => [...(isAvatar(avatar) ? avatar : defaultAvatar(''))].map(Number);

    // The parts of a head and shoulders on a 100 x 100 field: hair behind, clothes, and the head itself
    function portrait(avatar) {
        const [skin, hair, tint, eyewear, beard, clothes] = digits(avatar);
        const [s, sDark] = SKIN[skin], [h, hDark] = HAIR[tint];
        const dots = (list, r, fill) => list.map(([x, y]) => p(`${x - r} ${y}L${x - r * 0.5} ${y - r}L${x + r * 0.5} ${y - r}L${x + r} ${y}L${x + r * 0.5} ${y + r}L${x - r * 0.5} ${y + r}`, fill)).join('');

        const behind = [,,,,
            dots([[29, 32], [71, 32], [27, 44], [73, 44]], 10, hDark),
            p('24 30L36 12L64 12L76 30L79 62L66 68L34 68L21 62', hDark),
            p('24 30L36 12L64 12L76 30L82 66L80 92L62 88L38 88L20 92L18 66', hDark),
            dots([[50, 9]], 11, hDark),
            p('22 34L34 12L66 12L78 34L80 62L72 84L28 84L20 62', hDark)][hair] ?? '';

        const outfit = [
            p('12 100L18 82L40 72L60 72L82 82L88 100', '#f7f9f9') + p('60 72L82 82L88 100L58 100L50 84', '#d9e0e1') + p('40 72L60 72L50 90', '#2a9d8f') + p('40 72L36 84L50 100L50 90', '#e9eeee') + p('60 72L64 84L50 100L50 90', '#c5cfd0'),
            p('12 100L18 82L40 72L60 72L82 82L88 100', '#3c4a57') + p('30 76L38 73L40 88L60 88L62 73L70 76L70 100L30 100', '#f0801f') + p('60 88L62 73L70 76L70 100L55 100', '#cf6812'),
            p('12 100L18 82L40 70L60 70L82 82L88 100', '#34507f') + p('60 70L82 82L88 100L54 100L50 86', '#273e65') + p('34 74L40 66L60 66L66 74L50 86', '#4a6aa3'),
            p('12 100L18 82L40 72L60 72L82 82L88 100', '#2f9e5b') + p('60 72L82 82L88 100L56 100L50 80', '#247d47'),
            p('12 100L18 82L40 72L60 72L82 82L88 100', '#7b52b9') + p('60 72L82 82L88 100L56 100L50 82', '#613f95') + p('38 72L62 72L60 80L50 83L40 80', '#a583d8')
        ][clothes];

        const face = p('41 56L59 56L60 74L50 82L40 74', sDark)
            + (hair === 8 ? '' : p('30 42L25 44L26 54L32 56', sDark) + p('70 42L75 44L74 54L68 56', sDark))
            + p('30 34L38 22L62 22L70 34L71 50L65 63L56 71L44 71L35 63L29 50', s)
            + p('62 22L70 34L71 50L65 63L56 71L54 60L63 44', sDark, ' opacity=".55"')
            + p('50 46L54 57L47 57', sDark);
        const eyes = [40, 60].map(x => p(`${x - 3} 45L${x} 42L${x + 3} 45L${x} 49`, '#1c1f20')).join('')
            + (hair === 8 ? '' : [40, 60].map(x => p(`${x - 5.5} 38.5L${x + 5.5} 37.5L${x + 5} 40L${x - 5} 41`, hair ? hDark : sDark)).join(''));
        const facial = ['',
            p('31 53L38 57L62 57L69 53L65 63L56 71L44 71L35 63', hDark, ' opacity=".28"'),
            p('41 59L50 57L59 59L61 63L50 61.5L39 63', hDark),
            p('29 48L35 56L42 58L58 58L65 56L71 48L67 66L57 76L43 76L33 66', h) + p('71 48L67 66L57 76L52 76L55 58L65 56', hDark)
        ][beard];
        const mouth = p('43 62.5L57 62.5L54 67L46 67', '#fff') + p('42 61.5L58 61.5L57 63.5L43 63.5', '#7c2d2d');

        const front = ['',
            p('29 40L28 27L38 17L62 17L72 27L71 40L67 32L61 27L39 27L33 32', h),
            p('28 40L26 25L36 12L58 9L72 17L74 28L72 40L67 30L58 26L44 28L34 27L32 33', h) + p('58 9L72 17L74 28L72 40L67 30L58 26', hDark),
            p('28 42L25 26L34 12L52 6L70 11L76 24L72 42L68 31L56 29L42 21L34 28', h) + p('52 6L70 11L76 24L72 42L68 31L56 29L42 21', hDark),
            dots([[32, 24], [42, 15], [54, 13], [66, 18], [71, 28]], 9, h) + dots([[48, 20], [60, 22]], 8, hDark),
            p('28 48L24 30L36 12L64 12L76 30L72 48L69 33L60 24L40 30L32 34', h) + p('64 12L76 30L72 48L69 33L60 24', hDark),
            p('27 52L24 30L36 12L64 12L76 30L73 52L69 34L52 20L34 32', h) + p('64 12L76 30L73 52L69 34L52 20', hDark),
            p('28 40L26 28L38 15L62 15L74 28L72 40L66 28L50 23L34 28', h) + p('62 15L74 28L72 40L66 28L50 23', hDark),
            `<path fill-rule="evenodd" d="M22 36L34 12L66 12L78 36L78 62L64 80L36 80L22 62ZM33 36L39 26L61 26L67 36L68 52L62 66L55 72L45 72L38 66L32 52Z" fill="${h}"/>` + p('66 12L78 36L78 62L64 80L58 71L68 52L67 36L61 26', hDark)
        ][hair];
        const glasses = ['',
            '<g fill="#fff" fill-opacity=".25" stroke="#1c1f20" stroke-width="2.2"><circle cx="40" cy="45.5" r="7.5"/><circle cx="60" cy="45.5" r="7.5"/><path d="M47.500 45H52.500M32.500 44L28 42M67.500 44L72 42"/></g>',
            '<g fill="#fff" fill-opacity=".25" stroke="#1c1f20" stroke-width="2.600"><path d="M31 40H48V51H33ZM52 40H69L67 51H52ZM48 43H52M31 42L28 41M69 42L72 41"/></g>',
            '<path d="M26 40H74V44H26Z" fill="#2b2f31"/><path d="M30 37H70L72 50L56 53L50 48L44 53L28 50Z" fill="#8fe3ff" fill-opacity=".6" stroke="#f0801f" stroke-width="2.500"/>'
        ][eyewear];
        return { behind, outfit, head: face + facial + mouth + eyes + front + glasses };
    }

    function avatarSvg(avatar) {
        const { behind, outfit, head } = portrait(avatar);
        return `<svg viewBox="0 0 100 100" class="avatar" aria-hidden="true"><path d="M0 0H100V100H0Z" fill="${BACK[digits(avatar)[6]]}"/>${behind}${outfit}${head}</svg>`;
    }

    // The same person from head to toe. Poses: 'cheer' (both arms up), 'wave' and 'stand'.
    const POSES = {
        cheer: [[[40, 84], [23, 70], [20, 42]], [[80, 84], [97, 70], [100, 42]]],
        wave: [[[40, 84], [28, 104], [32, 126]], [[80, 84], [98, 74], [103, 46]]],
        stand: [[[40, 84], [23, 103], [39, 121]], [[80, 84], [97, 103], [81, 121]]]
    };
    function characterSvg(avatar, pose = 'stand') {
        const [skin, , , , , clothes] = digits(avatar), [s, sDark] = SKIN[skin];
        const { behind, head } = portrait(avatar);
        const [main, shade, legs, legsDark, sleeve, sleeveDark] = [
            ['#f7f9f9', '#d9e0e1', '#3a4450', '#2b333c', '#f7f9f9', '#d9e0e1'],
            ['#f0801f', '#cf6812', '#f0801f', '#cf6812', '#3c4a57', '#2f3a45'],
            ['#34507f', '#273e65', '#77828c', '#5f6972', '#34507f', '#273e65'],
            ['#2f9e5b', '#247d47', '#3f5f93', '#314b75', '#2f9e5b', '#247d47'],
            ['#7b52b9', '#613f95', '#39424b', '#2a3138', '#7b52b9', '#613f95']
        ][clothes];
        const line = (points, colour, width) => `<path d="M${points.map(q => q.join(' ')).join('L')}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round"/>`;
        const arms = POSES[pose].map(([shoulder, elbow, hand], side) => {
            const shirt = clothes === 3; // short sleeves
            const [x, y] = hand, [cloth, bare] = side ? [sleeveDark, sDark] : [sleeve, s];
            return line([shoulder, elbow, hand], shirt ? bare : cloth, shirt ? 9 : 12)
                + (shirt ? line([shoulder, elbow], cloth, 13) : '')
                + p(`${x - 7} ${y}L${x - 4} ${y - 7}L${x + 4} ${y - 7}L${x + 7} ${y}L${x + 4} ${y + 7}L${x - 4} ${y + 7}`, bare);
        }).join('');
        const lower = p('41 122L60 122L58 196L43 196', legs) + p('60 122L79 122L77 196L62 196', legsDark)
            + p('43 193L58 193L58 204L36 204L37 198', '#23282b') + p('62 193L77 193L83 198L84 204L62 204', '#161a1c');
        const torso = p('40 77L52 73L68 73L80 77L83 90L79 130L41 130L37 90', main) + p('68 73L80 77L83 90L79 130L62 130L60 86', shade);
        const details = [
            p('41 126L79 126L84 160L63 160L60 132L57 160L36 160', main) + p('62 126L79 126L84 160L63 160L60 132', shade)
                + p('52 73L68 73L60 92', '#2a9d8f') + p('52 73L48 82L60 100L60 92', '#e9eeee') + p('68 73L72 82L60 100L60 92', '#c5cfd0') + p('68 98H77V108H68', '#c5cfd0'),
            p('40 77L52 73L68 73L80 77L83 92L37 92', '#3c4a57') + p('68 73L80 77L83 92L62 92L60 82', '#2f3a45') + p('45 75L51 73L53 92L47 92', '#f0801f') + p('69 73L75 75L73 92L67 92', '#cf6812') + p('52 94H68V106H52', '#ffd21f'),
            p('46 77L52 70L68 70L74 77L60 87', '#4a6aa3') + p('48 108L72 108L76 124L44 124', '#273e65'),
            p('52 73L68 73L60 80', s),
            p('50 73L70 73L68 79L60 82L52 79', '#a583d8') + p('41 124L79 124L79 130L41 130', '#a583d8')
        ][clothes];
        const headAt = markup => `<g transform="translate(23 20) scale(.74)">${markup}</g>`;
        return `<svg viewBox="8 10 104 196" class="character" aria-hidden="true">${headAt(behind)}${lower}${torso}${details}${arms}${headAt(head)}</svg>`;
    }

    // ---- Progress ----
    const whole = (n, max) => (Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0);
    const SHAPES = 32, STARS = 3; // most a progress code has room for

    function cleanProgress(p) {
        const list = (from, max) => Object.fromEntries(Object.entries(from ?? {})
            .filter(([i]) => /^\d+$/.test(i) && i < SHAPES).map(([i, n]) => [i, whole(n, max)]));
        return { campaign: whole(p?.campaign, 65535), best: list(p?.best, 100), stars: list(p?.stars, STARS) };
    }

    // Loading a save never loses anything: the better of the two always stays
    function mergeProgress(a, b) {
        const most = (x, y) => Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].map(i => [i, Math.max(x[i] ?? 0, y[i] ?? 0)]));
        a = cleanProgress(a);
        b = cleanProgress(b);
        return { campaign: Math.max(a.campaign, b.campaign), best: most(a.best, b.best), stars: most(a.stars, b.stars) };
    }

    // ---- Progress code ----
    // Version, avatar, campaign layer, best score and stars per shape, username, checksum;
    // version 2 also has the player's key for the shared leaderboard, after the username;
    // written with letters and digits that can't be mistaken for each other.
    const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const checksum = bytes => bytes.reduce((sum, b) => (sum * 31 + b + 1) % 65521, 1);

    function toCode({ name, avatar, progress, key }) {
        const { campaign, best, stars } = cleanProgress(progress);
        const count = Math.max(0, ...[...Object.keys(best), ...Object.keys(stars)].map(i => Number(i) + 1));
        const bytes = [key ? 2 : 1, ...[...avatar].map(Number), campaign >> 8, campaign & 255, count];
        for (let i = 0; i < count; i++) bytes.push(i in best ? best[i] + 1 : 0, stars[i] ?? 0);
        bytes.push(...new TextEncoder().encode(name));
        if (key) bytes.push(...key.match(/../g).map(b => parseInt(b, 16)));
        const sum = checksum(bytes);
        bytes.push(sum >> 8, sum & 255);
        let bits = bytes.map(b => b.toString(2).padStart(8, '0')).join('');
        bits = bits.padEnd(Math.ceil(bits.length / 5) * 5, '0');
        return bits.match(/.{5}/g).map(b => LETTERS[parseInt(b, 2)]).join('').match(/.{1,5}/g).join('-');
    }

    function fromCode(text) {
        const letters = String(text).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
        const bits = [...letters].map(c => LETTERS.indexOf(c).toString(2).padStart(5, '0')).join('');
        const bytes = (bits.match(/[01]{8}/g) ?? []).map(b => parseInt(b, 2));
        const sum = bytes.splice(-2);
        if (/[^0-9A-HJKMNP-TV-Z]/.test(letters) || bytes.length < 12 || checksum(bytes) !== sum[0] * 256 + sum[1] || ![1, 2].includes(bytes[0])) return null;
        const key = bytes[0] === 2 && bytes.splice(-10).map(b => b.toString(16).padStart(2, '0')).join('');
        const count = bytes[10], best = {}, stars = {};
        for (let i = 0; i < count; i++) {
            const [score, won] = bytes.slice(11 + i * 2);
            if (score) best[i] = score - 1;
            if (won) stars[i] = won;
        }
        return {
            avatar: bytes.slice(1, 8).join(''),
            name: new TextDecoder().decode(Uint8Array.from(bytes.slice(11 + count * 2))),
            progress: cleanProgress({ campaign: bytes[8] * 256 + bytes[9], best, stars }),
            ...(key && { key })
        };
    }

    // ---- Players on this device ----
    // The current player's progress lives in the menu, which hands it over through `progress`.
    // Everyone else's waits in 'lpbf:profiles'. A guest is a player who hasn't made a profile yet.
    class Players {
        constructor(storage, store) {
            this.storage = storage;
            this.store = store; // leaderboard runs
            let live = cleanProgress(null);
            this.progress = { get: () => live, set: p => { live = p; } };
            if (!storage.getItem('lpbf:player')) this._become(Runs.callSign());
        }

        _profiles() {
            try { return JSON.parse(this.storage.getItem('lpbf:profiles')) ?? {}; } catch { return {}; }
        }

        _write(profiles) { this.storage.setItem('lpbf:profiles', JSON.stringify(profiles)); }

        _become(name) { this.storage.setItem('lpbf:player', name); }

        get current() {
            const name = this.storage.getItem('lpbf:player'), profile = this._profiles()[name];
            return { name, avatar: profile?.avatar ?? defaultAvatar(name), guest: !profile || Boolean(profile.guest) };
        }

        get others() {
            const { name } = this.current;
            return Object.entries(this._profiles()).filter(([n]) => n !== name).map(([n, p]) => ({ name: n, avatar: p.avatar }));
        }

        find(name) { return Object.keys(this._profiles()).find(n => sameName(n, name)) ?? null; }

        // Put the current player's progress away before someone else takes over
        _stash() {
            const { name, avatar, guest } = this.current, profiles = this._profiles();
            const progress = cleanProgress(this.progress.get());
            if (guest && !progress.campaign && !Object.keys(progress.best).length) delete profiles[name];
            else profiles[name] = { avatar, progress, ...(guest && { guest }) };
            this._write(profiles);
        }

        // Why this name can't be used, or null
        problem(name, keeping = null) {
            const taken = this.find(tidyName(name));
            return nameProblem(name) ?? (taken && taken !== keeping ? 'This name is already used on this device.' : null);
        }

        // A new name and avatar for the current player, who keeps all progress and scores.
        // This is also how a guest gets a profile.
        async edit(name, avatar) {
            name = tidyName(name);
            const before = this.current.name, profiles = this._profiles();
            delete profiles[before];
            profiles[name] = { avatar, progress: cleanProgress(this.progress.get()) };
            this._write(profiles);
            this._become(name);
            await this.store.rename(before, name, avatar);
        }

        // Someone else, starting from nothing
        add(name, avatar) {
            this._stash();
            this._write({ ...this._profiles(), [tidyName(name)]: { avatar, progress: cleanProgress(null) } });
            this.use(tidyName(name), false);
        }

        use(name, stash = true) {
            if (stash) this._stash();
            this._become(name);
            this.progress.set(cleanProgress(this._profiles()[name]?.progress));
        }

        async remove() {
            const { name } = this.current, profiles = this._profiles();
            await this.store.forget({ name });
            delete profiles[name];
            this._write(profiles);
            this._become(Runs.callSign());
            this.progress.set(cleanProgress(null));
        }

        // ---- Taking a player to another device ----
        _save() {
            const { current } = this;
            return { ...current, progress: cleanProgress(this.progress.get()), key: this.store.keyOf(current.name) ?? undefined };
        }

        code() { return toCode(this._save()); }

        async file() {
            const { name, avatar, progress, key } = this._save();
            return JSON.stringify({ kind: 'lpbf-player', v: 1, name, avatar, progress, key, runs: await this.store.runsOf(name) });
        }

        // Load a progress code or the contents of a save file, and play on as that player.
        // Throws an Error with a message for the player.
        async load(text) {
            let data = null;
            if (text.trim().startsWith('{')) {
                try { data = JSON.parse(text); } catch { /* reported below */ }
                if (data?.kind !== 'lpbf-player') throw new Error('This is not a save file from this game.');
            } else {
                data = fromCode(text);
                if (!data) throw new Error('This code is not complete or has a typing mistake.');
            }
            if (nameProblem(data.name) || !isAvatar(data.avatar)) throw new Error('This save has no valid player in it.');
            this._stash();
            const name = this.find(tidyName(data.name)) ?? tidyName(data.name), profiles = this._profiles();
            profiles[name] = { avatar: data.avatar, progress: mergeProgress(profiles[name]?.progress, data.progress) };
            this._write(profiles);
            this.use(name, false);
            for (const run of (Array.isArray(data.runs) ? data.runs : []).filter(Runs.isRun)) {
                await this.store.keep(run, { name, avatar: data.avatar });
            }
            await this.store.rename(name, name, data.avatar);
            if (/^[0-9a-f]{20}$/.test(data.key)) this.store.join?.({ name, avatar: data.avatar }, data.key);
            return name;
        }
    }

    const api = { Players, FEATURES, avatarSvg, characterSvg, isAvatar, randomAvatar, defaultAvatar, nameProblem, tidyName, toCode, fromCode, mergeProgress };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.GamePlayers = api;
})(typeof window !== 'undefined' ? window : globalThis);
