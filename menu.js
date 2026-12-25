// Intro and main menu around the layer game: plays the 3D scene from intro-scene.js, shows the
// menu, Help, Settings and the shape picker, and starts and pauses the game through window.lpbfGame.
{
    const $ = id => document.getElementById(id);
    const game = window.lpbfGame;
    const { visual, scoring, sim } = GameConfig;
    const front = $('front');
    const touch = matchMedia('(pointer: coarse)').matches;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---- Saved choices and progress, kept in this browser ----
    const KEY = 'lpbf-game';
    const saved = { seenIntro: false, alwaysIntro: false, effects: 'full', campaign: 0, best: {}, stars: {} };
    try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY))); } catch { /* start fresh */ }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* not remembered */ } };

    const FULL = { maxSparks: visual.maxSparks, maxGrains: visual.maxGrains };
    function applySettings() {
        const share = { full: 1, few: 0.3, off: 0 }[saved.effects] ?? 1;
        for (const k in FULL) visual[k] = Math.round(FULL[k] * share);
    }
    applySettings();

    // ---- Stars ----
    // One star for each grade above the lowest one in game-config.js. Challenge mode
    // opens once the first few campaign parts all have enough of them.
    const STAR_SCORES = scoring.grades.map(g => g.min).filter(min => min > 0).sort((a, b) => a - b);
    const FULL_STARS = STAR_SCORES.length;
    const shapeOf = layer => layer % GameCore.SHAPES.length;
    const starsFor = score => STAR_SCORES.filter(min => score >= min).length;
    const PARTS_TO_UNLOCK = 3, STARS_TO_UNLOCK = 2;
    const challengeOpen = () => GameCore.SHAPES.slice(0, PARTS_TO_UNLOCK).every((_, i) => (saved.stars[i] ?? 0) >= STARS_TO_UNLOCK);
    const drawStars = n => `<span class="stars" role="img" aria-label="${n} of ${FULL_STARS} stars">${STAR_SCORES.map((_, i) =>
        `<svg viewBox="0 0 24 24" class="${i < n ? 'won' : ''}"><path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7-6-3.4-6 3.4 1.3-6.7-5-4.6 6.8-.8z"/></svg>`).join('')}</span>`;

    // ---- Player ----
    // Progress belongs to a player (profile.js); the other saved choices belong to this device
    lpbfProfile.players.progress = {
        get: () => ({ campaign: saved.campaign, best: saved.best, stars: saved.stars }),
        set({ campaign, best, stars }) {
            Object.assign(saved, { campaign, best, stars });
            save();
        }
    };
    addEventListener('lpbf:player', ({ detail }) => {
        labelModes();
        if (!detail.switched) return;
        closeSheet();
        if (!game.paused) showMenu(); // the layer on the bed was the previous player's
    });

    // ---- Page ----
    front.insertAdjacentHTML('beforeend', `
        <canvas aria-hidden="true"></canvas>
        <div id="bubble" role="status" hidden></div>
        <div id="introBar" hidden><span>${touch ? 'Tap' : 'Click'} for the next scene</span>${lpbfSound.buttons()}<button id="skip">Skip intro</button></div>
        <nav id="menu" aria-label="Main menu" hidden>
            <h2>LPBF Simulator</h2>
            <div id="challengeBox" class="mode">
                <button id="openChallenge" class="mode" aria-describedby="lockNote">Challenge mode<small id="challengeLabel"></small></button>
                <div id="lockNote" role="tooltip"></div>
            </div>
            <button id="openCampaign" class="mode">Campaign<small id="campaignLabel"></small></button>
            <button id="openHelp">Help</button>
            <button id="openSettings">Settings</button>
            <div id="menuSounds">${lpbfSound.buttons()}</div>
        </nav>
        <div id="playerBar" hidden>
            <button id="playerChip"></button>
            <button id="openBoard"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v2h4v3a5 5 0 0 1-4.600 5A5 5 0 0 1 13 15.900V18h4v3H7v-3h4v-2.100A5 5 0 0 1 7.600 13 5 5 0 0 1 3 8V5h4zM5 7v1a3 3 0 0 0 2 2.800V7zm14 0h-2v3.800A3 3 0 0 0 19 8z" fill="currentColor"/></svg>Leaderboard</button>
        </div>
        <section id="sheet" aria-labelledby="sheetTitle" hidden>
            <header><button id="back">Back</button><h2 id="sheetTitle"></h2></header>
            <div id="sheetBody" tabindex="-1"></div>
        </section>`);
    lpbfSound.label();

    let scene = null;
    try {
        scene = new IntroScene(front.querySelector('canvas'), { touch, calm, onFrame: drawFrame });
    } catch (error) {
        console.warn('No 3D here, so the menu has a plain background.', error);
    }
    front.classList.add('ready');
    if (scene) addEventListener('resize', () => scene.resize());

    // ---- Speech bubble and changes of state, called for every frame of the scene ----
    let said = '', bubbleBox = null, stage = '';
    function drawFrame({ line, beside, x, y, state }) {
        if (state !== stage) setStage(state);
        const bubble = $('bubble');
        if (line !== said) {
            said = line;
            bubble.hidden = !line;
            if (!line) return;
            bubble.classList.toggle('beside', beside);
            bubble.innerHTML = '<span></span>';
            bubble.firstChild.textContent = line;
            bubbleBox = { w: bubble.offsetWidth, h: bubble.offsetHeight, below: $('playerBar').getBoundingClientRect().bottom };
        }
        if (!line) return;
        if (beside) { // to the right of him, under the player buttons
            const top = Math.max(bubbleBox.below + 12, y - bubbleBox.h * 0.5);
            bubble.style.transform = `translate(${Math.min(innerWidth - bubbleBox.w - 12, x + 14)}px, ${top}px)`;
            bubble.style.setProperty('--tail', `${Math.max(24, Math.min(bubbleBox.h - 24, y - top))}px`);
            return;
        }
        const left = Math.max(12, Math.min(innerWidth - bubbleBox.w - 12, x - bubbleBox.w * 0.5));
        const top = Math.max(innerHeight * 0.09 + 8, y - bubbleBox.h - 16);
        bubble.style.transform = `translate(${left}px, ${top}px)`;
        bubble.style.setProperty('--tail', `${Math.max(24, Math.min(bubbleBox.w - 24, x - left))}px`);
    }

    function setStage(state) {
        const before = stage;
        stage = state;
        front.classList.toggle('intro', state === 'intro');
        $('introBar').hidden = state !== 'intro';
        $('menu').hidden = $('playerBar').hidden = state !== 'menu';
        if (state !== 'menu') return;
        labelModes();
        if (before === 'intro' && !saved.seenIntro) { saved.seenIntro = true; save(); }
    }

    function labelModes() {
        const { name, avatar, guest } = lpbfProfile.players.current;
        $('playerChip').innerHTML = `${GamePlayers.avatarSvg(avatar)}<span></span>`;
        $('playerChip').lastChild.textContent = guest ? 'Create player' : name;
        $('campaignLabel').textContent = `Layer ${saved.campaign + 1}: ${GameCore.getLayer(saved.campaign, 1).name}`;
        const open = challengeOpen();
        $('openChallenge').setAttribute('aria-disabled', !open);
        $('challengeLabel').textContent = open ? 'Pick a shape, beat your best' : 'Locked';
        $('challengeBox').classList.remove('told');
        $('lockNote').hidden = open;
        $('lockNote').innerHTML = `Get ${STARS_TO_UNLOCK} stars or more on each of the first ${PARTS_TO_UNLOCK} campaign parts to unlock this.
            <ul>${GameCore.SHAPES.slice(0, PARTS_TO_UNLOCK).map((shape, i) => `<li>${shape.name}${drawStars(saved.stars[i] ?? 0)}</li>`).join('')}</ul>`;
    }

    // ---- Moving between intro, menu and game ----
    function showFront() {
        game.paused = true;
        document.documentElement.style.overflow = 'hidden';
        $('stage').inert = $('panel').inert = true;
        front.hidden = false;
        front.offsetWidth; // so the fade starts from transparent
        front.classList.remove('gone');
    }
    function playIntro() {
        closeSheet();
        showFront();
        if (scene) scene.play();
        else setStage('menu');
    }
    function showMenu() {
        showFront();
        setStage('menu');
        scene?.showMenu();
    }

    let mode = 'campaign';
    function play(newMode, layerIndex) {
        if (stage !== 'menu') return;
        mode = newMode;
        closeSheet();
        const begin = () => {
            stage = '';
            game.start(layerIndex);
            game.paused = false;
            $('next').textContent = mode === 'challenge' ? 'Pick a shape' : 'Next layer';
            document.documentElement.style.overflow = '';
            $('stage').inert = $('panel').inert = false;
            front.classList.add('gone');
            setTimeout(() => { if (!game.paused) front.hidden = true; }, 400);
        };
        if (!scene) return begin();
        setStage('launch');
        scene.launch(begin);
    }

    $('grade').insertAdjacentHTML('afterend', '<span id="earned"></span>');
    addEventListener('lpbf:layerscored', ({ detail }) => {
        const shape = shapeOf(detail.layer), stars = starsFor(detail.overall);
        const wasOpen = challengeOpen();
        saved.best[shape] = Math.max(saved.best[shape] ?? 0, detail.overall);
        if (mode === 'campaign') saved.stars[shape] = Math.max(saved.stars[shape] ?? 0, stars);
        save();
        $('earned').innerHTML = drawStars(stars) + (!wasOpen && challengeOpen() ? '<b>Challenge mode unlocked!</b>' : '');
    });
    // Challenge mode has no next layer: the button goes back to the shapes instead
    $('resultButtons').addEventListener('click', e => {
        if (mode !== 'challenge' || e.target !== $('next')) return;
        e.stopPropagation();
        showMenu();
        openChallenge();
    }, true);
    addEventListener('lpbf:layercomplete', e => {
        if (mode !== 'campaign') return;
        saved.campaign = Math.max(saved.campaign, e.detail.layer + 1); // earlier layers can be replayed
        save();
    });

    // ---- Panels ----
    let opener = null;
    function openSheet(title, html) {
        if (stage !== 'menu') return;
        opener ??= document.activeElement;
        $('sheetTitle').textContent = title;
        $('sheetBody').innerHTML = html;
        $('sheetBody').scrollTop = 0;
        $('sheet').hidden = false;
        $('menu').inert = true;
        $('back').focus();
    }
    function closeSheet() {
        if ($('sheet').hidden) return;
        $('sheet').hidden = true;
        $('menu').inert = false;
        opener?.focus();
        opener = null;
    }

    // A grid with every shape. tile(i) says which layer it starts (null = grayed out) and what it says below the name.
    const shapeGrid = (newMode, tile) => `<div id="shapes">${GameCore.SHAPES.map((shape, i) => {
        const { layer, note } = tile(i);
        const path = GameCore.getLayer(i, 600).contours.map(c => `M${c.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L')}Z`).join('');
        return `<button data-mode="${newMode}" ${layer === null ? 'disabled' : `data-layer="${layer}"`}>
            <svg class="shape" viewBox="80 80 440 440" aria-hidden="true"><path d="${path}" fill="currentColor" fill-opacity=".16" fill-rule="evenodd" stroke="currentColor" stroke-width="14" stroke-linejoin="round"/></svg>
            ${shape.name}<small>${note}</small></button>`;
    }).join('')}</div>`;

    function openChallenge() {
        if (!challengeOpen()) { // a tap shows what a mouse shows on hover
            $('challengeBox').classList.toggle('told');
            return;
        }
        if (lpbfProfile.players.current.guest) { // Challenge mode is played under a username
            lpbfProfile.create(openChallenge);
            return;
        }
        openSheet('Challenge mode', `
            <p>Any shape, as often as you like. Your best score for each one is kept.</p>
            ${shapeGrid('challenge', i => ({ layer: i, note: saved.best[i] === undefined ? 'Not tried yet' : `Best ${saved.best[i]}` }))}`);
    }

    function openCampaign() {
        const shapes = GameCore.SHAPES.length, now = saved.campaign;
        openSheet('Campaign', `
            <button class="main" data-mode="campaign" data-layer="${now}">Play layer ${now + 1}: ${GameCore.getLayer(now, 1).name}</button>
            <p>Or go back to a layer for more stars. You get ${STAR_SCORES.map((min, i) => `${i + 1} for a score of ${min}`).join(', ')}. ${STARS_TO_UNLOCK} stars on each of the first ${PARTS_TO_UNLOCK} parts unlock Challenge mode.</p>
            ${shapeGrid('campaign', i => (i <= now
                ? { layer: i + shapes * Math.floor((now - i) / shapes), note: drawStars(saved.stars[i] ?? 0) }
                : { layer: null, note: 'Not reached yet' }))}`);
    }

    const choice = (name, options) => `<span class="choice" role="group">${options.map(([value, label]) =>
        `<button data-set="${name}" data-value="${value}" aria-pressed="${String(saved[name]) === value}">${label}</button>`).join('')}</span>`;
    function openSettings() {
        openSheet('Settings', `
            <div class="setting"><span>Sparks and flying powder<small>Fewer runs smoother on a slow device</small></span>${choice('effects', [['full', 'Full'], ['few', 'Few'], ['off', 'Off']])}</div>
            <div class="setting"><span>Play the intro every time</span>${choice('alwaysIntro', [['true', 'On'], ['false', 'Off']])}</div>
            <div class="setting"><span>Intro</span><button id="replay">Watch again</button></div>
            <div class="setting"><span>Progress<small>Best scores, stars and campaign layer</small></span><button id="reset">Clear progress</button></div>`);
    }

    // Numbers come from game-config.js, so the text stays true when the rules are tuned
    function openHelp() {
        const pct = v => `${Math.round(v * 100)}%`;
        const w = scoring.weights;
        const steer = touch
            ? 'Put a finger on the powder and drag. The laser fires right under your finger.'
            : 'Hold the mouse button down over the powder and drag. The laser fires where you point.';
        const strip = (label, marks) => `<li><svg viewBox="0 0 120 80" aria-hidden="true"><rect width="120" height="80" fill="#7d8385"/>${marks}</svg>${label}</li>`;
        const lines = (ys, width, colour) => ys.map(y => `<path d="M12 ${y}H108" stroke="#2b2d2e" stroke-width="${width + 3}" stroke-linecap="round"/><path d="M12 ${y}H108" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`).join('');
        openSheet('Help', `
            <h3>How to play</h3>
            <p>The slicer license has expired, so nothing tells the laser where to go. You scan every layer by hand.</p>
            <ol style="margin-top:10px">
                <li>${steer}</li>
                <li>Melt all the powder inside the green outline, and as little as possible outside it.</li>
                <li>Once ${pct(scoring.minFillToFinish)} is filled you can press Finish layer. Keep going first if you see gaps.</li>
                <li>You get a score out of 100. Try the layer again, or move on to the next one.</li>
            </ol>
            <p style="margin-top:10px"><b>Campaign</b> takes you through the layers in order and remembers where you were. You can go back to a layer for more stars. <b>Challenge mode</b> lets you pick any shape and beat your best score. It opens once the first ${PARTS_TO_UNLOCK} campaign parts have at least ${STARS_TO_UNLOCK} stars each, and asks you to make a player with a username and avatar.</p>
            <p>Your progress is saved in this browser by itself. To go on on another device, open your player in the menu and take your progress code along.</p>

            <h3>How to score well</h3>
            <ul class="tracks">
                ${strip('Too fast: thin tracks with gaps', lines([16, 40, 64], 7, '#a9aeb0'))}
                ${strip('Just right: tracks overlap', lines([14, 27, 40, 53, 66], 14, '#d5d8d8'))}
                ${strip('Too slow: overheated, with pores', lines([20, 40, 60], 24, '#77767c') + [[30, 22], [52, 36], [78, 24], [92, 44], [40, 58], [68, 60]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="#17191a"/>`).join(''))}
            </ul>
            <ul>
                <li><b>Watch the melt pool gauge.</b> Keep the needle in the yellow zone. A steady pace of about two seconds across the whole bed is right.</li>
                <li><b>Fill with parallel lines.</b> Go back and forth, and let each line overlap the last one by about a third.</li>
                <li><b>Follow the edge just inside the outline.</b> The melted track is wider than the laser spot.</li>
                <li><b>Don't stop with the laser on.</b> Let go, or turn quickly at the end of a line.</li>
                <li><b>Leave no gaps.</b> The clock keeps running after your first touch, but a gap costs more than a few extra seconds.</li>
            </ul>
            <dl>
                <div><dt><i style="background:var(--missed)"></i>Density, ${pct(w.density)}</dt><dd>How much of the shape you melted. With ${pct(scoring.unmeltedForZero)} left as powder this is 0. The other three scores are scaled by it, so a half-empty layer never scores well.</dd></div>
                <div><dt><i style="background:var(--spill)"></i>Edge accuracy, ${pct(w.accuracy)}</dt><dd>Metal melted outside the outline. A thin band along the line itself is free.</dd></div>
                <div><dt><i style="background:var(--overheat)"></i>Heat control, ${pct(w.heat)}</dt><dd>Spots that got too hot, from moving slowly or going over the same place again while it is still hot.</dd></div>
                <div><dt><i style="background:var(--ink)"></i>Build time, ${pct(w.time)}</dt><dd>Full marks if you beat the target for the shape. Bigger shapes get more time. At ${scoring.timeForZero} times the target it is 0.</dd></div>
            </dl>
            <h3>Stars</h3>
            <p>You get ${STAR_SCORES.map((min, i) => `${i + 1} for a score of ${min}`).join(', ')}. Get at least ${STARS_TO_UNLOCK} on each of the first ${PARTS_TO_UNLOCK} campaign parts to unlock Challenge mode.</p>
            <p>After each layer, the Defects map on the powder bed marks where you lost points in the same colours. The other maps show the energy, porosity and melt time. ${scoring.grades.map(g => `${g.min}+ is “${g.label}”`).slice(0, 3).join(', ')}, and anything lower is “${scoring.grades[3].label}”.</p>

            <h3 class="part">Extra info: the physics</h3>
            <p>LPBF stands for laser powder bed fusion. A machine spreads a thin layer of metal powder, a laser melts the cross-section of the part, and the next layer goes on top. The game simulates the heat in one layer at a time.</p>
            <h3>Heat in, heat out</h3>
            <p>The bed is a grid of small cells, each with its own temperature, updated ${sim.stepsPerSecond} times a second. The laser adds heat in a round spot, most of it in the middle. Heat then spreads to neighbouring cells and slowly drains away. A cell that reaches the melting point turns into solid metal for good.</p>
            <h3>Why speed matters</h3>
            <p>Laser power is constant, so your speed decides how much energy each millimetre gets. Engineers call this the line energy: power divided by speed. Go twice as fast and each spot gets half the heat.</p>
            <h3>Balling</h3>
            <p>If the melt pool stays below ${sim.ballingTemp} times the melting point, the pool is too cold, and the first layer warns you with “Balling!”. The track is thin and leaves gaps, and if you go faster still nothing melts. In a real machine, surface tension pulls such a thin, stretched melt pool apart into separate beads.</p>
            <h3>Unsteady keyhole</h3>
            <p>Above ${sim.overheatTemp} times the melting point, the game marks the spot as overheated and draws pores. The first layer warns you with “Unsteady Keyhole!”. After that, watch the gauge. In a real machine the metal starts to boil, and the vapour pushes a deep, narrow hole into the melt pool. When that hole collapses it traps gas, which leaves pores in the part.</p>
            <h3>The growing melt pool</h3>
            <p>When you slow down, the laser spot widens by up to ${pct(sim.poolGrowth)}, so lingering at an edge spills over it. Leftover heat adds up too: on short lines you return before the metal has cooled, so the pool gets hotter and wider. Real machines have the same problem in narrow corners.</p>
            <h3>Sparks and flying powder</h3>
            <p>Sparks are droplets thrown out of the melt pool, and the grey grains are powder dragged along by the gas. Both drift up the screen with the gas flow, as in a real chamber, where argon or nitrogen blows the smoke away from the laser. Here they are only for looks and don't change your score.</p>
            <h3>What is simplified</h3>
            <p>Temperatures are relative to the melting point rather than in degrees, and the sizes and speeds are tuned for fun. The game doesn't simulate the flow of liquid metal, warping, or the layers underneath.</p>

            <h3 class="part">Music and sounds</h3>
            <p>Music: “Surreptitious” by <a href="https://github.com/tannerhelland/free-music">Tanner Helland</a>, with the volume evened out, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. The gasp is from <a href="https://github.com/Leonxlnx/earshot">earshot</a> by Leon Lin (MIT license). The other sounds are in the public domain, by unfa (laser), Kenney (footsteps), imagery2 (siren) and Wyzowl (phone).</p>`);
    }

    // ---- Buttons and keys ----
    $('openChallenge').addEventListener('click', openChallenge);
    $('openCampaign').addEventListener('click', openCampaign);
    $('openHelp').addEventListener('click', openHelp);
    $('openSettings').addEventListener('click', openSettings);
    $('playerChip').addEventListener('click', () => lpbfProfile.open());
    $('openBoard').addEventListener('click', () => lpbfLeaderboard.open());
    $('back').addEventListener('click', closeSheet);
    $('toMenu').addEventListener('click', showMenu);
    $('skip').addEventListener('click', e => { e.stopPropagation(); showMenu(); });
    front.addEventListener('click', e => {
        if (stage === 'intro') scene.next();
        else if (!$('challengeBox').contains(e.target)) $('challengeBox').classList.remove('told');
    });
    $('sheetBody').addEventListener('click', e => {
        const button = e.target.closest('button');
        if (!button) return;
        const { mode: newMode, layer, set, value } = button.dataset;
        if (layer) play(newMode, Number(layer));
        else if (set) {
            saved[set] = value === 'true' ? true : value === 'false' ? false : value;
            for (const other of button.parentElement.children) other.setAttribute('aria-pressed', other === button);
            save();
            applySettings();
        } else if (button.id === 'replay') {
            e.stopPropagation();
            playIntro();
        } else if (button.id === 'reset') {
            if (button.textContent !== 'Tap again to clear') { button.textContent = 'Tap again to clear'; return; }
            saved.best = {};
            saved.stars = {};
            saved.campaign = 0;
            save();
            button.textContent = 'Cleared';
            labelModes();
        }
    });
    addEventListener('keydown', e => {
        if (e.key === 'Escape' && !$('sheet').hidden) closeSheet();
        else if (stage !== 'intro') return;
        else if (e.key === 'Escape') showMenu();
        else if (e.key === 'ArrowRight' || (e.key === ' ' && e.target !== $('skip'))) scene.next();
    });

    if (saved.seenIntro && !saved.alwaysIntro) showMenu();
    else playIntro();
}
