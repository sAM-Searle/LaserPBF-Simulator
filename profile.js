// The player's own screen: choose a username and character, which also puts the player on the
// shared leaderboard, and take progress along to another device.
// menu.js puts #playerChip in the menu and calls `lpbfProfile.create()` before Challenge mode.
{
    // ---- Shared leaderboard ----
    // The web app address from google-leaderboard/README.md, ending in /exec. While it is empty,
    // scores stay in each player's own browser.
    const SCORES_URL = 'https://script.google.com/macros/s/AKfycbyKtwaSp8RyvoivZEn7B-UZ54vdrkJ7VguKrcaEn8D0DyEehozvt90bFoCS-49F5LiEtw/exec';
    // Where players can ask about their data: a web page, or 'mailto:' and an address
    const CONTACT = 'https://github.com/sAM-Searle/LaserPBF-Simulator/issues';

    const { Players, FEATURES, avatarSvg, randomAvatar } = GamePlayers;
    const $ = id => document.getElementById(id);

    // Some browsers and embedded pages block storage. The game then remembers until it is closed.
    function openStorage() {
        try {
            localStorage.setItem('lpbf:test', '1');
            localStorage.removeItem('lpbf:test');
            return localStorage;
        } catch {
            const items = new Map();
            return { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: k => items.delete(k), brief: true };
        }
    }
    const storage = openStorage();
    // Pages inside claude.ai can't reach other sites, so there the game keeps to this browser
    const online = Boolean(SCORES_URL) && !window.claude;
    const rules = GameRuns.rulesId(GameConfig);
    const store = online ? new GameRuns.SharedStore(storage, rules, SCORES_URL) : new GameRuns.LocalStore(storage, rules);
    const players = new Players(storage, store);
    if (online) store.catchUp();

    const NOTICE = `
        <details class="notice"><summary>What is stored, and where?</summary>
            <ul>
                <li><b>What:</b> your username, your character, and for each layer your best score with its time and date. A random key marks the scores as yours. Laser paths stay in this browser.</li>
                <li><b>Where:</b> in a Google Sheet of the maker of this game. Everyone who plays can see the leaderboard. Google runs the service, possibly outside the EU, and sees your internet address whenever the game loads or sends scores.</li>
                <li><b>Why:</b> only to show the leaderboard, and only if you agree.</li>
                <li><b>How long:</b> until two years after you set a score, or until you leave. You can leave at any time in the player screen, which removes your rows. Google may keep older versions of the sheet for a while.</li>
                <li><b>Questions:</b> <a href="${CONTACT}" target="_blank" rel="noopener">contact the maker</a>. You can also ask to see, correct or delete your data, or complain to your data protection authority.</li>
            </ul>
        </details>`;

    document.body.insertAdjacentHTML('beforeend', `
        <dialog id="profile" aria-labelledby="profileTitle">
            <header><h2 id="profileTitle"></h2><button id="profileClose">Close</button></header>
            <div id="profileBody"></div>
        </dialog>`);
    const dialog = $('profile'), body = $('profileBody');

    // `switched`: someone else plays now, rather than the same player with a new name or avatar
    const changed = switched => window.dispatchEvent(new CustomEvent('lpbf:player', { detail: { switched } }));
    const element = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
    function playerButton({ name, avatar }) {
        const button = element('button', '', 'playerButton');
        button.innerHTML = avatarSvg(avatar);
        button.append(element('span', name));
        return button;
    }
    function show(title, html) {
        $('profileTitle').textContent = title;
        body.innerHTML = html;
        body.scrollTop = 0;
        if (!dialog.open) dialog.showModal();
    }

    // ---- Username and avatar ----
    // A name to start with, so that one tap is enough
    function suggestion() {
        for (;;) {
            const name = GameRuns.callSign();
            if (!players.problem(name)) return name;
        }
    }

    // For the current player. A guest becomes a player this way, and joins the shared leaderboard.
    function editor(done) {
        const now = players.current, isNew = now.guest, joins = online && isNew;
        let avatar = isNew ? randomAvatar() : now.avatar;
        show(joins ? 'Join the leaderboard' : isNew ? 'Create your player' : 'Edit your player', `
            <form id="editor" novalidate>
                <div id="editorTop">
                    <div id="editorAvatar"></div>
                    <div>
                        <label for="username">Username</label>
                        <input id="username" maxlength="24" autocomplete="off" autocapitalize="words" spellcheck="false" aria-describedby="usernameNote">
                        <p id="usernameNote">${online ? 'Everyone can see this name' : 'Other players may see this name on the leaderboard'}, so don't use your real name.</p>
                    </div>
                </div>
                <div id="editorButtons"><button type="button" id="shuffle">Surprise me</button><button class="main">${joins ? 'Join' : isNew ? 'Create player' : 'Save'}</button></div>
                ${joins ? `<p id="joinNote">When you join, your username, character and best scores are stored online for everyone to see. You have to be 13 or older.</p>${NOTICE}` : ''}
                ${isNew ? '<button type="button" id="haveOne" class="quiet">I already have a player on another device</button>' : ''}
                ${FEATURES.map((f, i) => `<fieldset data-feature="${i}"><legend>${f.name}</legend>
                    ${(f.colours ?? f.options).map((option, n) => `<button type="button" data-n="${n}" ${f.colours
                        ? `class="swatch" style="--c:${option}" aria-label="${f.name} ${n + 1}"` : `aria-label="${option}" title="${option}"`}></button>`).join('')}</fieldset>`).join('')}
            </form>`);
        const input = $('username'), note = $('usernameNote'), advice = note.textContent;
        input.value = isNew ? suggestion() : now.name;

        const having = (feature, n) => avatar.slice(0, feature) + n + avatar.slice(feature + 1);
        function draw() {
            $('editorAvatar').innerHTML = avatarSvg(avatar);
            for (const set of body.querySelectorAll('fieldset')) {
                const feature = Number(set.dataset.feature);
                for (const button of set.querySelectorAll('button')) {
                    button.setAttribute('aria-pressed', avatar[feature] === button.dataset.n);
                    if (FEATURES[feature].options) button.innerHTML = avatarSvg(having(feature, button.dataset.n));
                }
            }
        }
        draw();
        const warn = text => {
            note.textContent = text ?? advice;
            note.classList.toggle('wrong', Boolean(text));
            input.setAttribute('aria-invalid', Boolean(text));
        };
        if (online && !isNew && store.status(now.name) === 'refused') warn('This name is taken on the shared leaderboard.');
        input.addEventListener('input', () => warn(null));
        let typed = !isNew; // a name the player typed stays
        input.addEventListener('input', () => { typed = true; });
        $('shuffle').addEventListener('click', () => {
            avatar = randomAvatar();
            if (!typed) input.value = suggestion();
            draw();
        });
        $('haveOne')?.addEventListener('click', () => {
            home();
            $('loadForm').scrollIntoView();
        });
        $('editor').addEventListener('click', e => {
            const button = e.target.closest('[data-n]');
            if (!button) return;
            avatar = having(Number(button.parentElement.dataset.feature), button.dataset.n);
            draw();
        });
        $('editor').addEventListener('submit', async e => {
            e.preventDefault();
            const problem = players.problem(input.value, isNew ? null : now.name);
            if (problem) {
                warn(problem);
                input.focus();
                return;
            }
            const button = $('editor').querySelector('.main'), label = button.textContent;
            if (joins || (online && store.status(now.name))) {
                button.disabled = true;
                button.textContent = 'Checking the name…';
                const free = await store.isFree(GamePlayers.tidyName(input.value), now.name);
                if (!input.isConnected || !dialog.open) return; // closed in the meantime
                button.disabled = false;
                button.textContent = label;
                if (!free) {
                    warn('This name is taken on the shared leaderboard.');
                    input.focus();
                    return;
                }
            }
            try {
                await players.edit(input.value, avatar);
                if (joins) store.join(players.current);
            } catch {
                return warn('This could not be saved: the browser storage is full.');
            }
            changed(false);
            done();
        });
        if (matchMedia('(pointer: fine)').matches) input.select(); // on a phone the keyboard would cover the avatar
    }

    // ---- Joining and leaving the shared leaderboard ----
    function join() {
        const now = players.current;
        if (now.guest) return editor(() => dialog.close());
        show('Join the shared leaderboard', `
            <div id="profileMe"></div>
            <p>Everyone who plays can then see your username, your character and your best scores, including the ones you already have.</p>
            ${NOTICE}
            <p id="profileNote" role="status"></p>
            <div class="buttons"><button id="joinNow" class="main">I'm 13 or older, join</button></div>`);
        $('profileMe').innerHTML = avatarSvg(now.avatar);
        $('profileMe').append(element('b', now.name));
        $('joinNow').addEventListener('click', async () => {
            $('joinNow').disabled = true;
            $('joinNow').textContent = 'Joining…';
            await store.join(now);
            changed(false);
            if (!dialog.open || !$('joinNow')) return;
            if (store.status(now.name) === 'refused') editor(() => dialog.close());
            else dialog.close();
        });
    }

    // What the player screen says about the shared leaderboard
    function sharing(say) {
        const { name } = players.current, status = store.status(name), box = $('profileShared');
        box.append(element('h3', 'Shared leaderboard'), element('p', {
            joined: 'Everyone who plays can see your username, character and best scores.',
            refused: 'Your scores are not shared, because this username is taken or not allowed there. Change it to continue.'
        }[status] ?? 'Your scores are not on it. Only you see them, in this browser.'));
        const button = element('button', status ? 'Take me off the shared leaderboard' : 'Join the shared leaderboard');
        box.insertAdjacentHTML('beforeend', NOTICE);
        box.append(button);
        button.addEventListener('click', async () => {
            if (!status) return join();
            button.disabled = true;
            button.textContent = 'Removing your scores…';
            try {
                await store.leave(name);
            } catch {
                button.disabled = false;
                button.textContent = 'Take me off the shared leaderboard';
                return say(OFFLINE, true);
            }
            changed(false);
            if (dialog.open) home('Your scores are off the shared leaderboard. You still have them in this browser.');
        });
    }
    const OFFLINE = 'The shared leaderboard could not be reached, so nothing was deleted. Please try again.';

    // ---- Overview ----
    function home(message = '') {
        const now = players.current, { others } = players;
        show('Player', `
            <div id="profileMe"></div>
            <p>${storage.brief ? 'This browser blocks saving, so your progress is lost when you close the page. Take a progress code or save file with you.'
                : 'Your stars, best scores and laser paths are saved in this browser automatically.'}</p>
            <div id="profileShared"></div>
            <h3>Continue on another device</h3>
            <p>Copy the progress code and load it there. It holds your player, stars and best scores. The save file also has your leaderboard scores and laser paths.${online && store.status(now.name) ? ' Keep both to yourself: anyone who has them can play as you.' : ''}</p>
            <textarea id="myCode" readonly rows="3" aria-label="Your progress code"></textarea>
            <div class="buttons"><button id="copyCode">Copy code</button><button id="saveFile">Save file</button></div>
            <h3>Load progress</h3>
            <form id="loadForm" novalidate>
                <label for="loadCode">Progress code</label>
                <textarea id="loadCode" rows="2" autocomplete="off" autocapitalize="characters" spellcheck="false"></textarea>
                <div class="buttons"><button type="button" id="pickFile">Open save file</button><button>Load code</button></div>
                <input type="file" id="filePicker" accept=".json,application/json" hidden>
            </form>
            <p id="profileNote" role="status"></p>
            <div id="profileOthers"></div>
            <button id="removePlayer" class="quiet">Delete this player</button>`);
        const say = (text, wrong = false) => {
            $('profileNote').textContent = text;
            $('profileNote').classList.toggle('wrong', wrong);
            if (text) $('profileNote').scrollIntoView({ block: 'nearest' });
        };

        const me = $('profileMe');
        me.innerHTML = avatarSvg(now.avatar);
        const edit = element('button', now.guest ? 'Choose your player' : 'Edit');
        me.append(element('b', now.guest ? 'Guest' : now.name), edit);
        edit.addEventListener('click', () => editor(home));

        if (online) sharing(say);

        $('myCode').value = players.code();
        $('copyCode').addEventListener('click', async () => {
            $('myCode').select();
            try {
                await navigator.clipboard.writeText($('myCode').value);
                $('copyCode').textContent = 'Copied';
            } catch {
                $('copyCode').textContent = 'Selected, now copy it';
            }
        });
        $('saveFile').addEventListener('click', async () => {
            const saved = await saveFile(`lpbf-${players.current.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.json`, await players.file());
            $('saveFile').textContent = saved ? 'File saved' : 'Not saved, use the code';
        });

        async function load(text) {
            try {
                const name = await players.load(text);
                changed(true);
                home(`Welcome back, ${name}! Your progress is loaded.`);
            } catch (error) {
                say(error.name === 'QuotaExceededError' ? 'This could not be loaded completely: the browser storage is full.' : error.message, true);
            }
        }
        $('loadForm').addEventListener('submit', e => {
            e.preventDefault();
            load($('loadCode').value);
        });
        $('pickFile').addEventListener('click', () => $('filePicker').click());
        $('filePicker').addEventListener('change', async () => {
            const [file] = $('filePicker').files;
            if (file) load(file.size > 2e7 ? '{' : await file.text());
        });

        // One player per device. Only those saved in this browser before, or loaded from a save, show up.
        if (others.length) $('profileOthers').append(element('h3', 'Also saved in this browser'));
        $('profileOthers').append(...others.map(other => {
            const button = playerButton(other);
            button.addEventListener('click', () => {
                players.use(other.name);
                changed(true);
                home(`Now playing as ${other.name}.`);
            });
            return button;
        }));

        // Deleting asks for a second press
        const remove = $('removePlayer');
        remove.addEventListener('blur', () => { remove.textContent = 'Delete this player'; });
        remove.addEventListener('click', async () => {
            if (remove.textContent !== 'Press again to delete all scores and progress') {
                remove.textContent = 'Press again to delete all scores and progress';
                return;
            }
            remove.disabled = true;
            try {
                await players.remove();
            } catch {
                remove.disabled = false;
                remove.textContent = 'Delete this player';
                return say(OFFLINE, true);
            }
            changed(true);
            home('Player deleted.');
        });
        say(message);
    }

    // Inside claude.ai a page can only save files through its host; anywhere else a link does it
    const host = window.claude?.use ? window.claude.use('downloads') : null;
    async function saveFile(filename, data) {
        if (!host) {
            const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
            Object.assign(document.createElement('a'), { href: url, download: filename }).click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            return true;
        }
        try {
            const downloads = await Promise.race([host, new Promise(done => setTimeout(done, 3000))]);
            await downloads.save({ filename, data });
            return true;
        } catch {
            return false;
        }
    }

    $('profileClose').addEventListener('click', () => dialog.close());

    window.lpbfProfile = {
        players,
        brief: Boolean(storage.brief),
        open: () => (players.current.guest ? editor(() => dialog.close()) : home()),
        join,
        offline: OFFLINE,
        // Choose a player first, then go on. Closing the screen cancels.
        create(then) {
            editor(() => { dialog.close(); then(); });
        }
    };
}
