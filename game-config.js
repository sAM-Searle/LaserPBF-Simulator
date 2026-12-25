// Settings for the layer game (index.html). Loaded after config.js, so it can
// reuse BrushConfig and adjust the powder bed for the game's square stage.
const GameConfig = {
    // Stage size in game units (the canvas is scaled to the screen by CSS)
    stage: { size: 600 },

    // Starting laser. The game copies this into lpbfGame.laser, which upgrades can change.
    laser: {
        power: 0.5,         // heat added at the spot centre per simulation step
        spotRadius: 28,     // game units
        cooling: 0.026      // fraction of heat lost per step
    },

    // Heat model. Temperature 1.0 = melting point.
    sim: {
        cellSize: 2,            // game units per simulation cell
        stepsPerSecond: 60,     // fixed, so the game plays the same on 60 Hz and 144 Hz screens
        diffusion: 0.2,         // share of heat exchanged with each neighbour (keep below 0.25)
        diffusionPasses: 2,
        meltTemp: 1.0,
        // The melt pool widens when the laser moves slowly or stands still
        poolGrowth: 0.35,       // extra spot radius after dwelling (0.35 = 35% wider)
        poolGrowthSpeed: 160,   // game units per second; no growth at or above this speed
        poolGrowthSeconds: 0.4, // how quickly the pool swells and shrinks
        ballingTemp: 1.9,       // a melt pool colder than this is moving too fast and balls up
        overheatTemp: 4.4       // above this the melt pool keyholes and leaves pores
    },

    scoring: {
        edgeTolerance: 4,       // game units either side of the outline that are never penalised
        minFillToFinish: 0.6,
        // Each characteristic runs from 100 down to 0 at the value given here
        unmeltedForZero: 0.3,  // unmelted share of the part
        spillForZero: 0.25,     // melted area outside, relative to the part's area
        overheatForZero: 0.35,  // overheated share of the melted area
        parRate: 5000,          // area per second that still earns full marks for time
        timeForZero: 3,         // times par
        weights: { density: 0.4, accuracy: 0.25, heat: 0.2, time: 0.15 },
        grades: [
            { min: 90, label: 'Flight ready' },
            { min: 75, label: 'Good part' },
            { min: 50, label: 'Usable' },
            { min: 0, label: 'Scrap' }
        ]
    },

    // Maps shown after a layer. The game's heat units have no real size, so these scales are
    // chosen to give values like those of a real steel build.
    maps: {
        energyScale: 12,        // J/mm3 per unit of heat
        energyIdeal: [45, 95],  // J/mm3
        porosity: {             // percent
            solid: 0.1,         // well-melted metal
            lackOfFusion: 15,   // metal that only just melted
            keyhole: 12,        // badly overheated metal
            powder: 40          // powder that never melted
        }
    },

    visual: {
        // Each layer is shown zoomed in on its part. Looks only: the heat model and scores don't change.
        view: {
            fill: 0.8,          // share of the bed's width or height that the part takes up
            maxZoom: 1.8        // small parts stop here, so the laser spot doesn't get huge
        },
        outline: '#3dff8b',
        missed: [255, 72, 72],
        spill: [255, 176, 32],
        overheat: [176, 110, 255],
        maxScale: 2,            // most canvas pixels per game unit; screens that show fewer get fewer
        maxTouchScale: 1.5,     // the same for phones and tablets, where 2 costs speed and looks no sharper
        touchTrackScale: 1,     // the tracks alone; painting them is the largest cost on a phone
        // Solidified beads: grey follows how hot each spot was when it last melted
        bead: { grayMin: 14, grayMax: 222, gamma: 0.6, ripple: 4, softEdge: 0.07, poreDensity: 0.004 },
        glowSeconds: 1.1,       // how long the red glow of the solid track lingers as the metal cools (looks only, no effect on score)
        // Gas flow over the bed, up the screen. Sparks and lifted powder are carried by it.
        flow: {
            speed: 210,         // units per second
            sparkDrag: 5,       // how quickly sparks give in to the flow (per second)
            grainDrag: 3,       // the same for lifted powder
            bedDrift: 45,       // upward speed of loose powder beside the melt pool (units/s)
            bedReach: 52        // how far from the laser that powder is stirred
        },
        warningSeconds: 0.5,    // shortest time a warning stays up
        sparksPerSecond: 180,
        grainsPerSecond: 36,
        maxSparks: 110,
        maxGrains: 45,          // powder grains lifted into the air
        // The melt pool erupts while it keyholes. Looks only.
        keyhole: {
            sparks: 4.8,        // times the normal number per second
            grains: 5,
            touchShare: 0.55,   // phones and tablets get this share of the two above, to stay smooth
            room: 3.2,          // times the normal most at once
            speed: 3,           // how much faster everything is thrown out
            fade: 2.1,          // how much sooner it burns out
            spin: 13            // how sharply sparks curl (radians per second, at most)
        },
        recoatSeconds: 0.9
    }
};

if (typeof BrushConfig !== 'undefined') {
    const area = (GameConfig.stage.size * GameConfig.stage.size) / (BrushConfig.canvas.width * BrushConfig.canvas.height);
    BrushConfig.canvas.width = BrushConfig.canvas.height = GameConfig.stage.size;
    BrushConfig.background.bgCircleCount = Math.round(BrushConfig.background.bgCircleCount * area * 1.3);
    BrushConfig.background.topCircleCount = 2500;
    BrushConfig.background.pushRadius = 36; // only powder beside the melt pool is pushed away
    BrushConfig.background.topRegion = { type: 'rect', widthRatio: 1, heightRatio: 1 };
    BrushConfig.visual.squareOverlay.enabled = false; // each layer draws its own outline
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = GameConfig;
}
