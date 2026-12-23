// Saves every finished layer with its laser path, and shows the leaderboard.
// The game only sends 'lpbf:layerscored'; `lpbfLeaderboard.open()` opens the screen from anywhere.
{
    const $ = id => document.getElementById(id);
    const game = window.lpbfGame;
    const SIZE = GameConfig.stage.size;
    const REPLAY_SECONDS = 5; // a saved path is drawn in at most this long
    const VIEW = 460;         // game units shown around the part, so small screens see the path larger
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    const store = new GameRuns.LocalStore(storage, GameRuns.rulesId(GameConfig));

    let player = storage.getItem('lpbf:player');
    if (!GameRuns.isCallSign(player)) setPlayer(GameRuns.callSign());
    function setPlayer(name) {
        player = name;
        try { storage.setItem('lpbf:player', name); } catch { /* full: the name lasts until the page closes */ }
    }

    document.body.insertAdjacentHTML('beforeend', `
        <dialog id="board" aria-labelledby="boardTitle">
            <header><h2 id="boardTitle">Leaderboard</h2><button id="boardClose">Close</button><select id="boardLayer" aria-label="Layer"></select></header>
            <div id="boardMain">
                <p id="boardEmpty" hidden></p>
                <ol id="boardRows"></ol>
                <div id="boardPath" hidden><canvas width="600" height="600" role="img" aria-label="Laser path"></canvas><p></p></div>
            </div>
            <footer>
                <p>You are <b id="boardPlayer"></b>. ${storage.brief
                    ? 'This browser blocks saving, so scores and laser paths are lost when you close the page.'
                    : 'Scores and laser paths are saved in this browser only.'}</p>
                <button id="boardNew">New player</button>
                <button id="boardForget">Delete my scores</button>
            </footer>
        </dialog>`);
    const dialog = $('board'), select = $('boardLayer'), rows = $('boardRows');
    const pathBox = $('boardPath'), pathCanvas = pathBox.querySelector('canvas'), pathNote = pathBox.querySelector('p');

    // ---- Saving ----
    window.addEventListener('lpbf:layerscored', async ({ detail }) => {
        const button = $('boardButton');
        const run = { ...game.recorder.finish(detail, GameConfig), input: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse' };
        try {
            const { rank } = await store.save(run, { name: player });
            button.textContent = `Your best is number ${rank}`;
        } catch {
            button.textContent = 'Score not saved: browser storage is full';
        }
    });

    // ---- Leaderboard ----
    let request = 0; // answers to an older request are dropped
    async function open(layer = null) {
        if (!dialog.open) dialog.showModal();
        const mine = ++request;
        const layers = await store.layers();
        if (mine !== request) return;
        select.replaceChildren(new Option('All layers added up', 'all'),
            ...layers.map(l => new Option(`Layer ${l.layer + 1}: ${l.shape}`, l.layer)));
        select.value = layers.some(l => l.layer === layer) ? layer : 'all';
        await showBoard();
    }

    async function showBoard() {
        const mine = ++request;
        const layer = select.value === 'all' ? null : Number(select.value);
        const board = await store.board(layer);
        if (mine !== request) return;
        $('boardPlayer').textContent = player;
        stopPath();
        pathBox.hidden = layer === null || !board.length;
        $('boardEmpty').hidden = board.length > 0;
        $('boardEmpty').textContent = 'No scores yet. Finish a layer and it appears here.';
        rows.replaceChildren(...board.map((row, i) => {
            const li = document.createElement('li');
            const line = document.createElement(layer === null ? 'div' : 'button');
            line.className = row.player === player ? 'boardRow mine' : 'boardRow';
            const cell = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
            const detail = layer === null ? `${row.layers} ${row.layers === 1 ? 'layer' : 'layers'}` : `${row.seconds.toFixed(1)} s`;
            line.append(cell('span', i + 1), cell('span', row.player), cell('span', detail), cell('b', row.overall));
            if (layer !== null) {
                line.setAttribute('aria-pressed', 'false');
                line.addEventListener('click', () => showPath(row, line));
            }
            li.append(line);
            return li;
        }));
        const first = rows.querySelector('button.mine') ?? rows.querySelector('button');
        first?.scrollIntoView({ block: 'nearest' });
        first?.click();
    }

    // ---- Saved path ----
    let drawing = 0, asked = 0;
    function stopPath() {
        cancelAnimationFrame(drawing);
        asked++;
    }

    async function showPath(row, line) {
        stopPath();
        const mine = asked;
        for (const other of rows.querySelectorAll('[aria-pressed=true]')) other.setAttribute('aria-pressed', 'false');
        line.setAttribute('aria-pressed', 'true');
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
    select.addEventListener('change', showBoard);
    $('boardNew').addEventListener('click', () => {
        setPlayer(GameRuns.callSign());
        showBoard();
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
        await store.forget({ name: player });
        $('boardButton').textContent = 'Leaderboard';
        open(select.value === 'all' ? null : Number(select.value));
    });
    $('boardForget').addEventListener('blur', () => forgetSure(false));

    window.lpbfLeaderboard = { open, store };
}
