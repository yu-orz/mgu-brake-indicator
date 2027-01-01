'use strict';

const { layer, panel, panelRight, hudLayout } = require('./indicator');

// Preserve the lamp position where possible. Keep the wider panel image
// inside the corner, and put the text above the transparent lamp strip.
const layouts = new Map();
function tripLayout(base) {
    if (!layouts.has(base)) {
        const hud = base.target === 'hud';
        const w = hud ? 144 : 96, h = (hud ? 42 : 28) + layer.h;
        let x = Math.max(0, base.x - (w - layer.w) / 2);
        if (base === panel) x = 16;
        if (base === panelRight) x = 1816;
        if (hud && base === hudLayout('hud:800x480')) x = 360; // Stock speed ends at x=352.
        const y = base.target === 'panel' ? 646 : Math.max(0, base.y + layer.h - h);
        layouts.set(base, Object.assign({}, base, { x, y, w, h }));
    }
    return layouts.get(base);
}

// Five rows of bits per glyph. Narrow punctuation leaves room for 999:59.
const glyphs = {
    0: [7,5,5,5,7], 1: [2,6,2,2,7], 2: [7,1,7,4,7], 3: [7,1,7,1,7],
    4: [5,5,7,1,1], 5: [7,4,7,1,7], 6: [7,4,7,5,7], 7: [7,1,2,2,2],
    8: [7,5,7,5,7], 9: [7,5,7,1,7], k: [4,5,6,5,5], m: [0,0,31,21,21],
    h: [4,4,7,5,5], ':': [0,1,0,1,0], '+': [0,2,7,2,0], '-': [0,0,7,0,0], ' ': [0,0,0,0,0]
};
const width = c => c === 'm' ? 5 : c === ':' || c === ' ' ? 1 : 3;

function tripPixels(layout, lines) {
    const scale = layout.target === 'hud' ? 3 : 2;
    const w = layout.w, rgba = Buffer.alloc(w * 14 * scale * 4);
    rgba.fill(Buffer.from([7, 19, 34, 255]));
    lines.forEach((line, index) => {
        const chars = line.split('');
        const length = chars.reduce((n, c) => n + width(c) + 1, -1);
        let x = Math.floor((w - length * scale) / 2);
        const y = (1 + index * 7) * scale;
        for (const c of chars) {
            const size = width(c);
            glyphs[c].forEach((bits, row) => {
                for (let col = 0; col < size; col++) {
                    if (!(bits & (1 << (size - col - 1)))) continue;
                    for (let dy = 0; dy < scale; dy++) {
                        const offset = (y + row * scale + dy) * w + x + col * scale;
                        for (let dx = 0; dx < scale; dx++) {
                            rgba.writeUInt32BE(index ? 0xffcf77ff : 0xf3f8ffff, (offset + dx) * 4);
                        }
                    }
                }
            });
            x += (size + 1) * scale;
        }
    });
    return rgba;
}

module.exports = { tripLayout, tripPixels };
