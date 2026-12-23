// Paints the solidified tracks at a higher resolution than the heat simulation.
// The temperature is smooth, so interpolating it between simulation cells gives the exact
// edge of the melt pool, and the tracks come out with clean curves.
const REHEAT = 0.01; // rise in temperature that counts as the laser coming back
const MERGE = 1.2;   // how strongly still-molten metal softens the seam

class TrackPainter {
    constructor(canvas, config, scale) {
        this.config = config;
        this.scale = scale; // track pixels per game unit
        this.size = config.stage.size * scale;
        canvas.width = canvas.height = this.size;
        this.ctx = canvas.getContext('2d');
        this.image = this.ctx.createImageData(this.size, this.size);
        const pixels = this.size * this.size;
        this.peak = new Float32Array(pixels);      // hottest value of the laser's latest pass
        this.low = new Float32Array(pixels);       // coolest value since that peak
        this.base = new Float32Array(pixels);      // temperature from which the latest pass heated it
        this.lastMolten = new Uint32Array(pixels); // frame in which it was last molten
        this.under = new Uint8Array(pixels);       // shade and opacity of the metal being remelted
        this.underAlpha = new Uint8Array(pixels);
        const { grayMin, grayMax, gamma } = config.visual.bead;
        this.shades = Float32Array.from({ length: 257 }, (_, i) => grayMin + (grayMax - grayMin) * Math.pow(i / 256, gamma));
        this.pores = this._makePores();
        this.reset({ x: 0, y: 0, zoom: 1 });
    }

    // view is the part of the bed that the canvas shows, see layerView in game-core.js
    reset(view) {
        this.view = view;
        this.frame = 1;
        this.lastMolten.fill(0);
        this.image.data.fill(0);
        this.ctx.clearRect(0, 0, this.size, this.size);
    }

    // Soft round pits that only show where the metal overheats
    _makePores() {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = this.size;
        const ctx = canvas.getContext('2d');
        const { scale } = this;
        const count = this.config.stage.size ** 2 * this.config.visual.bead.poreDensity;
        for (let i = 0; i < count; i++) {
            ctx.fillStyle = `rgba(0, 0, 0, ${0.4 + Math.random() * 0.5})`;
            ctx.beginPath();
            ctx.arc(Math.random() * this.size, Math.random() * this.size, (0.8 + Math.random() * 1.2) * scale, 0, Math.PI * 2);
            ctx.fill();
        }
        const rgba = ctx.getImageData(0, 0, this.size, this.size).data;
        return Uint8Array.from({ length: this.size * this.size }, (_, i) => rgba[i * 4 + 3]);
    }

    // Call once per drawn frame, after the simulation has advanced
    paint(sim) {
        this.frame++;
        const hot = sim.hotBox;
        if (!hot) return;
        const { meltTemp, overheatTemp } = this.config.sim;
        const { ripple, softEdge } = this.config.visual.bead;
        const { temp, size: cells } = sim;
        const { size, peak, lastMolten, low, base, under, underAlpha, pores, shades, frame } = this;
        const out = this.image.data;
        const ratio = (size / cells) * this.view.zoom; // pixels per simulation cell
        // Where the first pixel's edge lies, counted in cells from the middle of cell 0
        const cellSize = this.config.stage.size / cells;
        const left0 = this.view.x / cellSize - 0.5, top0 = this.view.y / cellSize - 0.5;
        const firstPixel = (cell, start) => Math.max(0, Math.min(size, Math.ceil((cell - start) * ratio - 0.5)));
        const wave = ripple * Math.sin(frame * 0.7);
        let dx0 = size, dy0 = size, dx1 = -1, dy1 = -1; // pixels that changed

        // Work through squares with a simulation cell at each corner, skipping the solid ones
        for (let cy = Math.max(0, hot.y0 - 1); cy <= Math.min(cells - 2, hot.y1); cy++) {
            const yStart = firstPixel(cy, top0), yEnd = firstPixel(cy + 1, top0);
            for (let cx = Math.max(0, hot.x0 - 1); cx <= Math.min(cells - 2, hot.x1); cx++) {
                const c = cy * cells + cx;
                const a = temp[c], b = temp[c + 1], d = temp[c + cells], e = temp[c + cells + 1];
                if (a < meltTemp && b < meltTemp && d < meltTemp && e < meltTemp) continue;
                const xStart = firstPixel(cx, left0), xEnd = firstPixel(cx + 1, left0);
                for (let y = yStart; y < yEnd; y++) {
                    const fv = (y + 0.5) / ratio + top0 - cy;
                    const left = a + (d - a) * fv, right = b + (e - b) * fv;
                    for (let x = xStart; x < xEnd; x++) {
                        const t = left + (right - left) * ((x + 0.5) / ratio + left0 - cx);
                        if (t < meltTemp) continue;

                        const i = y * size + x, p = i * 4;
                        const stillMolten = lastMolten[i] === frame - 1;
                        lastMolten[i] = frame;
                        if (stillMolten && t <= peak[i]) {
                            if (t < low[i]) low[i] = t;
                            if (t < low[i] + REHEAT) continue; // cooling down: its shade is already set
                        }
                        // A new bead starts on top of whatever was here when solid metal melts
                        // again, or when the laser comes back before the metal has frozen
                        if (!stillMolten || t <= peak[i]) {
                            base[i] = stillMolten ? low[i] : meltTemp;
                            under[i] = out[p];
                            underAlpha[i] = out[p + 3];
                        }
                        peak[i] = low[i] = t;

                        // The rim blends into the bead underneath. On frozen metal that is a crisp
                        // seam; the hotter the metal still was, the more the two flow together.
                        const cover = Math.min(1, (t - base[i]) / (softEdge + (base[i] - meltTemp) * MERGE));

                        // Bright along the middle of a bead, darker at its edges, with faint ripples
                        const k = Math.min(1, (t - meltTemp - (base[i] - meltTemp) * (1 - cover)) / (overheatTemp - meltTemp));
                        let shade = shades[Math.round(k * 256)] + wave;
                        // Overheated metal scorches gradually and shows its pores
                        if (t > overheatTemp) {
                            const burnt = Math.min(1, (t / overheatTemp - 1) * 2.5);
                            shade *= (1 - 0.45 * burnt) * (1 - (pores[i] / 255) * Math.min(1, burnt * 3));
                        }
                        if (underAlpha[i]) shade = under[i] + (shade - under[i]) * cover;

                        out[p] = shade;
                        out[p + 1] = shade * 0.99;
                        out[p + 2] = shade * 0.96;
                        out[p + 3] = Math.max(underAlpha[i], Math.min(1, cover * 3) * 255);
                        if (x < dx0) dx0 = x;
                        if (x > dx1) dx1 = x;
                        if (y < dy0) dy0 = y;
                        if (y > dy1) dy1 = y;
                    }
                }
            }
        }
        if (dx1 >= 0) this.ctx.putImageData(this.image, 0, 0, dx0, dy0, dx1 - dx0 + 1, dy1 - dy0 + 1);
    }
}
