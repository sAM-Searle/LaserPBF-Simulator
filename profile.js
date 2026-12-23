// The player's own screen: make a username and avatar, switch players, and take progress along.
// menu.js puts #playerChip in the menu and calls `lpbfProfile.create()` before Challenge mode.
{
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
    const players = new Players(storage, new GameRuns.LocalStore(storage, GameRuns.rulesId(GameConfig)));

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
    // `how` is 'edit' for the current player (a guest gets a profile this way) or 'add' for someone new
    function editor(how, done) {
        const now = players.current, isNew = how === 'add' || now.guest;
        let avatar = isNew ? randomAvatar() : now.avatar;
        show(isNew ? 'Create your player' : 'Change your player', `
            <form id="editor" novalidate>
                <div id="editorTop">
                    <div id="editorAvatar"></div>
                    <div>
                        <label for="username">Username</label>
                        <input id="username" maxlength="24" autocomplete="off" autocapitalize="words" spellcheck="false" aria-describedby="usernameNote">
                        <p id="usernameNote">Other players may see this name on the leaderboard, so don't use your real name.</p>
                    </div>
                </div>
                <div id="editorButtons"><button type="button" id="shuffle">Surprise me</button><button class="main">${isNew ? 'Create player' : 'Save'}</button></div>
                ${FEATURES.map((f, i) => `<fieldset data-feature="${i}"><legend>${f.name}</legend>
                    ${(f.colours ?? f.options).map((option, n) => `<button type="button" data-n="${n}" ${f.colours
                        ? `class="swatch" style="--c:${option}" aria-label="${f.name} ${n + 1}"` : `aria-label="${option}" title="${option}"`}></button>`).join('')}</fieldset>`).join('')}
            </form>`);
        const input = $('username'), note = $('usernameNote'), advice = note.textContent;
        input.value = isNew ? '' : now.name;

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
        input.addEventListener('input', () => warn(null));
        $('shuffle').addEventListener('click', () => { avatar = randomAvatar(); draw(); });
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
            try {
                if (how === 'add') players.add(input.value, avatar);
                else await players.edit(input.value, avatar);
            } catch {
                return warn('This could not be saved: the browser storage is full.');
            }
            changed(how === 'add');
            done();
        });
        if (matchMedia('(pointer: fine)').matches) input.focus(); // on a phone the keyboard would cover the avatar
    }

    // ---- Overview ----
    function home(message = '') {
        const now = players.current, { others } = players;
        show('Player', `
            <div id="profileMe"></div>
            <p>${storage.brief ? 'This browser blocks saving, so your progress is lost when you close the page. Take a progress code or save file with you.'
                : 'Your stars, best scores and laser paths are saved in this browser automatically.'}</p>
            <h3>Continue on another device</h3>
            <p>Copy the progress code and load it there. It holds your player, stars and best scores. The save file also has your leaderboard scores and laser paths.</p>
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
            <h3>Players on this device</h3>
            <div id="profileOthers"></div>
            <button id="newPlayer">New player</button>
            <button id="removePlayer" class="quiet">Delete this player</button>`);
        const say = (text, wrong = false) => {
            $('profileNote').textContent = text;
            $('profileNote').classList.toggle('wrong', wrong);
            if (text) $('profileNote').scrollIntoView({ block: 'nearest' });
        };

        const me = $('profileMe');
        me.innerHTML = avatarSvg(now.avatar);
        const edit = element('button', now.guest ? 'Create your player' : 'Change');
        me.append(element('b', now.guest ? 'Guest' : now.name), edit);
        edit.addEventListener('click', () => editor('edit', home));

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

        $('profileOthers').append(...others.map(other => {
            const button = playerButton(other);
            button.addEventListener('click', () => {
                players.use(other.name);
                changed(true);
                home(`Now playing as ${other.name}.`);
            });
            return button;
        }));
        $('newPlayer').addEventListener('click', () => editor('add', home));

        // Deleting asks for a second press
        const remove = $('removePlayer');
        remove.addEventListener('blur', () => { remove.textContent = 'Delete this player'; });
        remove.addEventListener('click', async () => {
            if (remove.textContent !== 'Press again to delete all scores and progress') {
                remove.textContent = 'Press again to delete all scores and progress';
                return;
            }
            await players.remove();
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
        open: () => home(),
        // Make a profile first, then go on. Closing the screen cancels.
        create(then) {
            editor('edit', () => { dialog.close(); then(); });
        }
    };
}
