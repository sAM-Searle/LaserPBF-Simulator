// Sound effects and music, with the sound and music buttons. The files are in sounds/, and
// where they come from is in sounds/CREDITS.md.
//
// Browsers only allow sound after the player's first click, tap or key press, so nothing plays
// before that. The buttons show sound as off until then.
{
    const FILES = {
        laser: { file: 'laser-5', volume: 0.5, loop: 2.4 }, // loop: seconds in one round
        steps: { file: 'steps-2', volume: 0.6 },
        gasp: { file: 'gasp-1', volume: 0.9 },
        siren: { file: 'siren-4', volume: 0.35 },
        phone: { file: 'phone-3', volume: 0.8 }
    };
    const MUSIC = { file: 'music-3', volume: 0.35 };
    const LOOP_START = 0.15; // seconds; skips the silence that MP3 files start with

    const KEY = 'lpbf-sound';
    const on = { sound: true, music: true };
    try { Object.assign(on, JSON.parse(localStorage.getItem(KEY))); } catch { /* both on */ }

    let audio = null, effects = null, tune = null, beam = null;
    const buffers = {};
    const playing = new Set();
    const running = () => audio?.state === 'running';

    // ---- Start, once the browser allows it ----
    function unlock() {
        if (document.hidden) return;
        if (!audio) {
            const Context = window.AudioContext || window.webkitAudioContext;
            if (!Context) return;
            audio = new Context();
            audio.onstatechange = () => { playMusic(); label(); };
            effects = audio.createGain();
            effects.gain.value = on.sound ? 1 : 0;
            effects.connect(audio.destination);
            for (const name in FILES) {
                fetch(`sounds/${FILES[name].file}.mp3`)
                    .then(reply => { if (!reply.ok) throw new Error(reply.status); return reply.arrayBuffer(); })
                    .then(data => new Promise((done, failed) => audio.decodeAudioData(data, done, failed)))
                    .then(buffer => { buffers[name] = buffer; })
                    .catch(error => console.warn(`No ${name} sound.`, error));
            }
        }
        if (!running()) audio.resume();
        playMusic();
    }
    for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) {
        addEventListener(type, () => { if (!running() || (on.music && tune?.paused)) unlock(); }, true);
    }
    document.addEventListener('visibilitychange', () => {
        if (!audio) return;
        if (document.hidden) audio.suspend(); else audio.resume();
        playMusic();
    });

    // ---- Music ----
    function playMusic() {
        if (!running() || !on.music || document.hidden) { tune?.pause(); return; }
        if (!tune) {
            tune = new Audio(`sounds/${MUSIC.file}.mp3`);
            tune.loop = true;
            const level = audio.createGain(); // iPhones ignore the volume of an audio element
            level.gain.value = MUSIC.volume;
            audio.createMediaElementSource(tune).connect(level);
            level.connect(audio.destination);
        }
        if (tune.paused) tune.play().catch(() => { /* tried again at the next tap */ });
    }

    // ---- Effects ----
    function play(name, rate = 1) {
        if (!running() || !on.sound || !buffers[name]) return;
        const source = audio.createBufferSource(), level = audio.createGain();
        source.buffer = buffers[name];
        source.playbackRate.value = rate;
        level.gain.value = FILES[name].volume;
        source.connect(level).connect(effects);
        const one = { source, level };
        playing.add(one);
        source.onended = () => playing.delete(one);
        source.start();
    }

    // Fades out everything but the laser and the music, for when the scene is cut short
    function hush() {
        for (const { source, level } of playing) {
            level.gain.setTargetAtTime(0, audio.currentTime, 0.05);
            source.stop(audio.currentTime + 0.3);
        }
        playing.clear();
    }

    // Called for every frame of the game. heat: melt pool temperature, 1 = overheated
    function laser(firing, heat = 0) {
        if (!running() || !buffers.laser || (!beam && !firing)) return;
        if (!beam) {
            const source = audio.createBufferSource(), level = audio.createGain();
            source.buffer = buffers.laser;
            source.loop = true;
            source.loopStart = LOOP_START;
            source.loopEnd = LOOP_START + FILES.laser.loop;
            level.gain.value = 0;
            source.connect(level).connect(effects);
            source.start();
            beam = { source, level, firing: false };
        }
        if (!firing && !beam.firing) return;
        beam.firing = firing;
        const now = audio.currentTime, gain = beam.level.gain;
        gain.cancelScheduledValues(now);
        gain.setTargetAtTime(firing ? FILES.laser.volume : 0, now, 0.025);
        if (!firing) return;
        gain.setTargetAtTime(0, now + 0.3, 0.05); // goes quiet by itself if the frames stop coming
        beam.source.playbackRate.setTargetAtTime(0.88 + 0.3 * Math.min(1.4, heat), now, 0.08);
    }

    // ---- Buttons ----
    const ICONS = {
        sound: '<path d="M3 9v6h4l5 4V5L7 9z" fill="currentColor"/><path class="when-on" d="M15 9a4 4 0 0 1 0 6M17.500 6a8 8 0 0 1 0 12"/>',
        music: '<path d="M9 18V5l10-2v13" /><circle cx="6.500" cy="18" r="2.800" fill="currentColor"/><circle cx="16.500" cy="16" r="2.800" fill="currentColor"/>'
    };
    const NAMES = { sound: 'Sound', music: 'Music' };
    const buttons = () => Object.keys(NAMES).map(what =>
        `<button class="soundButton" data-sound="${what}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[what]}<path class="when-off" d="M3 3l18 18"/></svg><span>${NAMES[what]}</span></button>`).join('');

    function label() {
        for (const button of document.querySelectorAll('[data-sound]')) {
            const what = button.dataset.sound;
            button.setAttribute('aria-pressed', on[what] && running());
            button.setAttribute('aria-label', NAMES[what]);
            button.title = `${NAMES[what]} ${on[what] && running() ? 'on' : 'off'}`;
        }
    }

    // The first press on a button also lets the browser play sound. By the time of the click
    // that has happened, so remember how the button looked when the press began.
    let lookedOn = null;
    const look = e => {
        const button = e.target.closest?.('[data-sound]');
        if (button) lookedOn = button.getAttribute('aria-pressed') === 'true';
    };
    addEventListener('pointerdown', look, true);
    addEventListener('keydown', look, true);
    addEventListener('click', e => {
        const button = e.target.closest?.('[data-sound]');
        if (!button) return;
        e.stopPropagation(); // in the intro, a click elsewhere goes to the next scene
        const what = button.dataset.sound;
        on[what] = !(lookedOn ?? button.getAttribute('aria-pressed') === 'true');
        lookedOn = null;
        try { localStorage.setItem(KEY, JSON.stringify(on)); } catch { /* not remembered */ }
        unlock();
        effects?.gain.setTargetAtTime(on.sound ? 1 : 0, audio.currentTime, 0.02);
        playMusic();
        label();
    }, true);

    document.getElementById('toMenu').insertAdjacentHTML('beforebegin', buttons());
    label();

    window.lpbfSound = { play, hush, laser, buttons, label };
}
