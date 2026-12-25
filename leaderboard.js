// Saves every finished layer with its laser path, and shows the leaderboard.
// The game only sends 'lpbf:layerscored'; `lpbfLeaderboard.open()` opens the screen from anywhere.
{
    const $ = id => document.getElementById(id);
    const game = window.lpbfGame;
    const SIZE = GameConfig.stage.size;
    const REPLAY_SECONDS = 5; // a saved path is drawn in at most this long
    const VIEW = 460;         // game units shown around the part, so small screens see the path larger
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const { players } = lpbfProfile; // who is playing, and where runs are kept (profile.js)
    const { store } = players;
    const online = Boolean(store.everyone); // is there a leaderboard that all players share?
    const { avatarSvg, characterSvg, defaultAvatar } = GamePlayers;

    document.body.insertAdjacentHTML('beforeend', `
        <dialog id="board" aria-labelledby="boardTitle">
            <header><h2 id="boardTitle">Leaderboard</h2><button id="boardClose">Close</button>
                <div id="boardPick">${online ? `<div id="boardWho" role="group" aria-label="Whose scores">
                    <button data-who="everyone">Everyone</button><button data-who="device">This device</button></div>` : ''}
                <select id="boardLayer" aria-label="Layer"></select></div></header>
            <div id="boardJoin" hidden><p></p><button></button></div>
            <div id="boardMain">
                <p id="boardEmpty" role="status" hidden></p>
                <div id="boardPlaces">
                    <ol id="podium" aria-hidden="true"></ol>
                    <div id="boardList"><p id="boardCount"></p><ol id="boardRows"></ol></div>
                </div>
                <div id="boardPath" hidden><canvas width="600" height="600" role="img" aria-label="Laser path"></canvas><p></p></div>
            </div>
            <footer>
                <p>You are <b id="boardPlayer"></b><span id="boardRank"></span>. <span id="boardWhere"></span></p>
                <button id="boardProfile">Edit player</button>
                <button id="boardForget">Delete my scores</button>
            </footer>
        </dialog>`);
    const dialog = $('board'), select = $('boardLayer'), rows = $('boardRows'), podium = $('podium'), places = $('boardPlaces');
    const pathBox = $('boardPath'), pathCanvas = pathBox.querySelector('canvas'), pathNote = pathBox.querySelector('p');

    // ---- Saving ----
    let played = 0; // the answer about an earlier layer may come after the next one
    window.addEventListener('lpbf:layerscored', async ({ detail }) => {
        const button = $('boardButton'), mine = ++played;
        const say = text => { if (mine === played) button.textContent = text; };
        button.textContent = 'Leaderboard';
        const run = { ...game.recorder.finish(detail, GameConfig), input: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse' };
        try {
            const { rank, shared } = await store.save(run, players.current);
            say(shared ? `Your best is number ${rank} of all players` : `Your best is number ${rank}${online ? ' on this device' : ''}`);
        } catch {
            say('Score not saved: browser storage is full');
        }
    });

    // ---- Leaderboard ----
    let request = 0; // answers to an older request are dropped
    let who = online ? 'everyone' : 'device';
    const chosen = () => (select.value === 'all' ? null : Number(select.value));

    async function open(layer = null) {
        if (!dialog.open) dialog.showModal();
        const mine = ++request;
        const { name: player } = players.current, everyone = who === 'everyone';
        const status = online ? store.status(player) : null;
        const empty = text => {
            stopPath();
            places.hidden = true;
            $('boardEmpty').hidden = false;
            $('boardEmpty').textContent = text;
            $('boardRank').textContent = '';
        };
        for (const button of dialog.querySelectorAll('[data-who]')) button.setAttribute('aria-pressed', button.dataset.who === who);
        $('boardPlayer').textContent = player;
        $('boardWhere').textContent = lpbfProfile.brief ? 'This browser blocks saving, so scores and laser paths are lost when you close the page.'
            : !online ? 'Scores and laser paths are saved in this browser only.'
            : !everyone ? 'These scores and laser paths are saved in this browser.'
            : status === 'joined' ? 'Your scores are shared.' : 'Your own scores are not shared.';
        $('boardJoin').hidden = !everyone || status === 'joined';
        $('boardJoin').querySelector('p').textContent = status ? 'This username is taken on the shared leaderboard.'
            : 'Your scores are not here yet.';
        $('boardJoin').querySelector('button').textContent = status ? 'Change username' : 'Join';

        let layers, board;
        try {
            const wait = setTimeout(() => { if (mine === request) empty('Loading the leaderboard…'); }, 150);
            try {
                if (everyone) ({ layers, rows: board } = await store.everyone(layer, player));
                else [layers, board] = [await store.layers(), await store.board(layer)];
            } finally {
                clearTimeout(wait);
            }
        } catch {
            if (mine === request) empty('The shared leaderboard can\'t be reached right now. The scores from this browser are under This device.');
            return;
        }
        if (mine !== request) return;
        if (layer !== null && !layers.some(l => l.layer === layer)) return open();
        select.replaceChildren(new Option('All layers', 'all'),
            ...layers.map(l => new Option(`Layer ${l.layer + 1}: ${l.shape}`, l.layer)));
        select.value = layer ?? 'all';
        const isMine = row => row.mine ?? row.player === player;
        const rank = board.findIndex(isMine) + 1;
        $('boardRank').textContent = rank ? `, number ${rank} here` : '';
        stopPath();
        $('boardEmpty').hidden = board.length > 0;
        $('boardEmpty').textContent = 'No scores yet. Finish a layer and it appears here.';
        places.hidden = !board.length;
        places.scrollTop = 0;

        const cell = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
        const drawing = (svg, className) => {
            const box = cell('span', '', className);
            box.innerHTML = svg;
            return box;
        };
        const avatarOf = row => row.avatar ?? defaultAvatar(row.player);

        // The best three stand on a podium as whole characters
        podium.replaceChildren(...board.slice(0, 3).map((row, i) => {
            const li = cell('li', '', `place${i + 1}${isMine(row) ? ' mine' : ''}`);
            li.append(drawing(characterSvg(avatarOf(row), ['cheer', 'wave', 'stand'][i]), 'figure'),
                cell('span', i + 1, 'block'), cell('span', row.player, 'who'), cell('b', row.overall));
            return li;
        }));

        // The list has everyone, the best three too. A row with a path in this browser opens to show it.
        const count = `${board.length} ${board.length === 1 ? 'player' : 'players'}`;
        $('boardCount').textContent = !everyone ? 'Scores in this browser' : board.length >= 100 ? 'The best 100 players' : `${count} on the leaderboard`;
        rows.replaceChildren(...board.map((row, i) => {
            const li = cell('li', '', isMine(row) ? 'mine' : ''), line = cell(row.id ? 'button' : 'div', '', 'boardRow'), who = cell('span', '', 'who');
            const detail = layer === null ? `${row.layers} ${row.layers === 1 ? 'layer' : 'layers'}` : `${row.seconds.toFixed(1)} s`;
            who.append(cell('span', row.player), cell('small', detail));
            if (row.id) {
                who.lastChild.append(', ', cell('u', 'laser path'));
                line.setAttribute('aria-expanded', 'false');
                line.addEventListener('click', () => showPath(row, line));
            }
            line.append(cell('span', i + 1), drawing(avatarSvg(avatarOf(row)), ''), who, cell('b', row.overall));
            li.append(line);
            return li;
        }));
        // Where the list scrolls by itself, start at the player's own place
        const list = $('boardList');
        list.scrollTop = rank > 3 ? rows.children[rank - 1].offsetTop - list.clientHeight / 2 : 0;
    }

    // ---- Saved path ----
    let drawing = 0, asked = 0;
    function stopPath() {
        cancelAnimationFrame(drawing);
        asked++;
    }

    async function showPath(row, line) {
        stopPath();
        const mine = asked, close = line.getAttribute('aria-expanded') === 'true';
        for (const other of rows.querySelectorAll('[aria-expanded=true]')) other.setAttribute('aria-expanded', 'false');
        pathBox.hidden = close;
        if (close) return;
        line.setAttribute('aria-expanded', 'true');
        line.after(pathBox);
        pathNote.textContent = '';
        pathBox.scrollIntoView({ block: 'nearest' });
        const run = await store.path(row.id);
        if (mine !== asked) return;
        const ctx = pathCanvas.getContext('2d');
        const zoom = pathCanvas.width / VIEW, edge = -((SIZE - VIEW) / 2) * zoom;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, pathCanvas.width, pathCanvas.height);
        ctx.setTransform(zoom, 0, 0, zoom, edge, edge);
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.strokeStyle = GameConfig.visual.outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (const contour of GameCore.getLayer(row.layer, SIZE).contours) {
            contour.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.closePath();
        }
        ctx.stroke();
        if (!run) {
            pathNote.textContent = 'This path was removed to make room for newer ones.';
            return;
        }
        const steps = GameRuns.decodePath(run.path);
        while (steps.length && !steps[steps.length - 1]) steps.pop(); // the wait before "Finish layer"
        const seconds = steps.length / GameConfig.sim.stepsPerSecond;
        const speed = Math.max(1, Math.ceil(seconds / REPLAY_SECONDS));
        pathNote.textContent = `${row.player}'s laser path${calm || speed === 1 ? '' : `, ${speed}× speed`}`;
        ctx.strokeStyle = '#fff3c4';
        ctx.lineWidth = 3;
        let done = 0, start = null;
        const draw = now => {
            start ??= now;
            const until = calm ? steps.length : Math.min(steps.length, Math.floor((now - start) / 1000 * speed * GameConfig.sim.stepsPerSecond));
            ctx.beginPath();
            for (; done < until; done++) {
                const path = steps[done];
                if (!path) continue;
                ctx.moveTo(path[0].x, path[0].y);
                for (const p of path) ctx.lineTo(p.x, p.y); // a single point draws a dot
            }
            ctx.stroke();
            if (done < steps.length) drawing = requestAnimationFrame(draw);
        };
        drawing = requestAnimationFrame(draw);
    }

    // ---- Buttons ----
    $('boardButton').addEventListener('click', () => open(game.layerIndex));
    $('boardClose').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { stopPath(); forgetSure(false); });
    select.addEventListener('change', () => open(chosen()));
    $('boardWho')?.addEventListener('click', e => {
        const button = e.target.closest('[data-who]');
        if (!button) return;
        who = button.dataset.who;
        open(chosen());
    });
    $('boardJoin').querySelector('button').addEventListener('click', () => {
        if (store.status(players.current.name)) lpbfProfile.create(() => {});
        else lpbfProfile.join();
    });
    $('boardProfile').addEventListener('click', () => lpbfProfile.open());
    window.addEventListener('lpbf:player', () => {
        $('boardButton').textContent = 'Leaderboard';
        if (dialog.open) open(chosen());
    });

    // Deleting asks for a second press
    let sure = false;
    function forgetSure(value) {
        sure = value;
        $('boardForget').textContent = value ? 'Press again to delete' : 'Delete my scores';
    }
    $('boardForget').addEventListener('click', async () => {
        if (!sure) return forgetSure(true);
        forgetSure(false);
        const button = $('boardForget');
        button.disabled = true;
        button.textContent = 'Deleting…';
        try {
            await store.forget(players.current);
        } catch {
            $('boardWhere').textContent = lpbfProfile.offline;
            return;
        } finally {
            button.disabled = false;
            forgetSure(false);
        }
        $('boardButton').textContent = 'Leaderboard';
        open(chosen());
    });
    $('boardForget').addEventListener('blur', () => forgetSure(false));

    window.lpbfLeaderboard = { open, store };
}
