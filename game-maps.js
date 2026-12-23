// The finished layer as maps: faults, energy density, porosity and melt time.
// The values come from LayerSim; this file only draws them.
class LayerMaps {
    constructor(stage, canvas, config, scale) {
        this.stage = stage;
        this.canvas = canvas;
        this.config = config;
        canvas.width = canvas.height = config.stage.size * scale;
        this.ctx = canvas.getContext('2d');
        this.sim = null;
        this.maps = this._defineMaps();
        this.current = this.maps[0]; // stays on the player's last choice from layer to layer
        this._buildControls();
    }

    _defineMaps() {
        const { energyIdeal } = this.config.maps;
        const middle = (energyIdeal[0] + energyIdeal[1]) / 2;
        const one = v => v.toFixed(1);
        return [
            {
                name: 'Defects',
                summary: () => 'Red: unmelted. Orange: outside the part. Purple: overheated.',
                read: (sim, i) => (sim.melted[i]
                    ? !sim.inside[i] ? 'Melted outside' : sim.overheated[i] ? 'Overheated' : 'Good'
                    : sim.inside[i] ? 'Unmelted' : null)
            },
            {
                name: 'Energy',
                // Two hues around a neutral middle: too little and too much
                colours: ['#0d47a1', '#5b9be6', '#d5d6d3', '#ee7d6b', '#a3121a'],
                max: middle * 2,
                value: (sim, i) => sim.energyDensityAt(i),
                ticks: ['0', `Ideal ${energyIdeal[0]} to ${energyIdeal[1]}`, `${middle * 2}+ J/mm³`],
                summary: m => `Average ${Math.round(m.energyDensity)} J/mm³, ${Math.round(m.energyInRange * 100)}% in the ideal range`,
                read: (sim, i) => `${Math.round(sim.energyDensityAt(i))} J/mm³`
            },
            {
                name: 'Porosity',
                colours: ['#f4ebe4', '#e9a27c', '#c4532a', '#5c1606'],
                max: 10,
                value: (sim, i) => sim.porosityAt(i),
                ticks: ['0%', '5%', '10%+'],
                summary: m => `${one(m.relativeDensity)}% dense. Pores: ${one(m.lackOfFusion)}% lack of fusion, ${one(m.keyhole)}% keyhole`,
                read: (sim, i) => `${one(sim.porosityAt(i))}% porous`
            },
            {
                name: 'Melt time',
                colours: ['#e6f3f1', '#7cc4bb', '#2a8a80', '#07403b'],
                max: 2.5,
                value: (sim, i) => sim.meltTimeAt(i),
                ticks: ['0 s', '1.25 s', '2.5 s+'],
                summary: m => `Molten for ${m.meltTime.toFixed(2)} s on average`,
                read: (sim, i) => `${sim.meltTimeAt(i).toFixed(2)} s molten`
            }
        ];
    }

    _buildControls() {
        const make = (tag, id, parent) => {
            const el = document.createElement(tag);
            el.id = id;
            parent.append(el);
            return el;
        };
        this.scaleBox = make('div', 'mapScale', this.stage);
        this.summary = make('p', 'mapSummary', this.scaleBox);
        this.bar = make('div', 'mapBar', this.scaleBox);
        this.ticks = make('div', 'mapTicks', this.scaleBox);
        this.tabs = make('div', 'mapTabs', this.stage);
        this.value = make('div', 'mapValue', this.stage);
        for (const map of this.maps) {
            map.button = document.createElement('button');
            map.button.type = 'button';
            map.button.textContent = map.name;
            map.button.addEventListener('click', () => this._select(map));
            this.tabs.append(map.button);
        }
        // The score panel can make the bed smaller, and so can turning the phone
        new ResizeObserver(() => { if (this.sim) this._fitPart(); }).observe(this.stage);
        const read = e => this._readSpot(e);
        this.stage.addEventListener('pointermove', read);
        this.stage.addEventListener('pointerdown', read);
        this.stage.addEventListener('pointerleave', () => { this.value.hidden = true; });
        this.hide();
    }

    // view is the part of the bed on screen, see layerView in game-core.js
    show(sim, result, view) {
        this.sim = sim;
        this.view = view;
        this.metrics = result.metrics;
        this.stage.classList.add('finished');
        this.scaleBox.hidden = this.tabs.hidden = false;
        this._fitPart();
        this._select(this.current);
    }

    // Shrink the bed just enough that the part fits between the scale and the map buttons
    _fitPart() {
        const height = this.stage.clientHeight;
        // Leave room for the longest summary, so the bed stays put from map to map
        this.bar.hidden = this.ticks.hidden = false;
        this.ticks.textContent = '0';
        const top = Math.max(...this.maps.map(map => {
            this.summary.textContent = map.summary(this.metrics);
            return this.scaleBox.offsetHeight;
        }));
        this._label(this.current);
        const free = height - top - this.tabs.offsetHeight;
        const ys = this.sim.layer.contours.flat().map(p => p[1]);
        const toScreen = (this.view.zoom * height) / this.config.stage.size;
        const partTop = (Math.min(...ys) - this.view.y) * toScreen, partHeight = (Math.max(...ys) - Math.min(...ys)) * toScreen;
        const fit = Math.min(1, (free - 16) / partHeight);
        const middle = fit < 1 ? top + free / 2 - (partTop + partHeight / 2) * fit : null;
        this.stage.style.setProperty('--fit', fit);
        // Where the part already fits it may still need a nudge clear of the bars
        const nudge = Math.max(0, top + 8 - partTop) - Math.max(0, partTop + partHeight + 8 - (top + free));
        this.stage.style.setProperty('--shift', `${middle ?? nudge}px`);
        this.stage.style.setProperty('--side-shift', `${((1 - fit) * this.stage.clientWidth) / 2}px`);
    }

    hide() {
        this.sim = null;
        this.stage.classList.remove('finished');
        this.scaleBox.hidden = this.tabs.hidden = this.value.hidden = true;
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    _select(map) {
        if (!this.sim) return;
        this.current = map;
        this.value.hidden = true;
        for (const m of this.maps) m.button.setAttribute('aria-pressed', m === map);
        this._label(map);
        if (map.colours) this._paintValues(map);
        else this._paintDefects();
    }

    _label(map) {
        this.summary.textContent = map.summary(this.metrics);
        this.bar.hidden = this.ticks.hidden = !map.colours;
        if (!map.colours) return;
        this.bar.style.background = `linear-gradient(90deg, ${map.colours.join(', ')})`;
        this.ticks.replaceChildren(...map.ticks.map(text => Object.assign(document.createElement('span'), { textContent: text })));
    }

    // The value under the pointer
    _readSpot(e) {
        if (!this.sim) return;
        const box = this.canvas.getBoundingClientRect();
        const x = e.clientX - box.left, y = e.clientY - box.top;
        const { size } = this.sim, { view } = this, bed = this.config.stage.size;
        const cx = Math.floor((x / box.width / view.zoom + view.x / bed) * size);
        const cy = Math.floor((y / box.height / view.zoom + view.y / bed) * size);
        const i = cy * size + cx;
        const onMap = cx >= 0 && cy >= 0 && cx < size && cy < size
            && (this.sim.inside[i] || this.sim.melted[i]) && !this.tabs.contains(e.target);
        const text = onMap ? this.current.read(this.sim, i) : null;
        this.value.hidden = !text;
        if (!text) return;
        this.value.textContent = text;
        const frame = this.stage.getBoundingClientRect();
        const sx = e.clientX - frame.left - this.stage.clientLeft, sy = e.clientY - frame.top - this.stage.clientTop;
        const left = Math.max(4, Math.min(this.stage.clientWidth - this.value.offsetWidth - 4, sx - this.value.offsetWidth / 2));
        const top = sy > 90 ? sy - (e.pointerType === 'touch' ? 64 : 40) : sy + 24;
        this.value.style.transform = `translate(${left}px, ${top}px)`;
    }

    // Whether each cell belongs to an area, blurred so that its outline comes out smooth
    _softMask(isIn) {
        const { size: n, zone } = this.sim;
        let mask = Float32Array.from(zone, (_, i) => (isIn(i) ? 1 : 0));
        if (!mask.includes(1)) return null;
        for (let pass = 0; pass < 2; pass++) {
            const soft = new Float32Array(mask.length);
            for (let i = n + 1; i < mask.length - n - 1; i++) {
                soft[i] = (mask[i] * 4 + (mask[i - 1] + mask[i + 1] + mask[i - n] + mask[i + n]) * 2
                    + mask[i - n - 1] + mask[i - n + 1] + mask[i + n - 1] + mask[i + n + 1]) / 16;
            }
            mask = soft;
        }
        return mask;
    }

    // Go over the canvas pixels in the masked area. paint(p, blend, alpha) gets the pixel's index
    // in the image and a function that interpolates any array of cells at that pixel.
    _eachPixel(mask, paint) {
        const cells = this.sim.size, size = this.canvas.width, ratio = (size / cells) * this.view.zoom;
        const left = (this.view.x / this.config.stage.size) * cells, top = (this.view.y / this.config.stage.size) * cells;
        let c = 0, fu = 0, fv = 0;
        const blend = a => (a[c] * (1 - fu) + a[c + 1] * fu) * (1 - fv)
            + (a[c + cells] * (1 - fu) + a[c + cells + 1] * fu) * fv;
        for (let y = 0; y < size; y++) {
            const v = Math.max(0, Math.min(cells - 1.001, (y + 0.5) / ratio + top - 0.5));
            const row = Math.floor(v) * cells;
            fv = v % 1;
            for (let x = 0; x < size; x++) {
                const u = Math.max(0, Math.min(cells - 1.001, (x + 0.5) / ratio + left - 0.5));
                c = row + Math.floor(u);
                fu = u % 1;
                const m = blend(mask);
                if (m > 0.4) paint((y * size + x) * 4, blend, Math.min(1, (m - 0.4) / 0.2));
            }
        }
    }

    _paintDefects() {
        const { zone, melted, overheated } = this.sim;
        const { missed, spill, overheat } = this.config.visual;
        const { PART, POWDER } = GameCore.ZONES;
        const image = this.ctx.createImageData(this.canvas.width, this.canvas.height), out = image.data;
        const kinds = [
            [overheat, i => overheated[i] && zone[i] !== POWDER],
            [missed, i => zone[i] === PART && !melted[i]],
            [spill, i => zone[i] === POWDER && melted[i]]
        ];
        for (const [colour, isFault] of kinds) {
            const mask = this._softMask(isFault);
            if (!mask) continue;
            this._eachPixel(mask, (p, blend, alpha) => {
                [out[p], out[p + 1], out[p + 2]] = colour;
                out[p + 3] = 200 * alpha;
            });
        }
        this.ctx.putImageData(image, 0, 0);
    }

    _paintValues(map) {
        const { sim } = this;
        const STEPS = 255;
        // Read the colour scale back from a drawn gradient, so the map and the bar always agree
        const strip = document.createElement('canvas');
        strip.width = STEPS + 1;
        strip.height = 1;
        const sctx = strip.getContext('2d');
        const gradient = sctx.createLinearGradient(0, 0, STEPS + 1, 0);
        map.colours.forEach((c, i) => gradient.addColorStop(i / (map.colours.length - 1), c));
        sctx.fillStyle = gradient;
        sctx.fillRect(0, 0, STEPS + 1, 1);
        const ramp = sctx.getImageData(0, 0, STEPS + 1, 1).data;

        const values = Float32Array.from(sim.zone, (_, i) => Math.min(1, map.value(sim, i) / map.max));
        const image = this.ctx.createImageData(this.canvas.width, this.canvas.height), out = image.data;
        this._eachPixel(this._softMask(i => sim.inside[i] || sim.melted[i]), (p, blend, alpha) => {
            const c = Math.round(blend(values) * STEPS) * 4;
            out[p] = ramp[c]; out[p + 1] = ramp[c + 1]; out[p + 2] = ramp[c + 2];
            out[p + 3] = 255 * alpha;
        });
        this.ctx.putImageData(image, 0, 0);
    }
}
