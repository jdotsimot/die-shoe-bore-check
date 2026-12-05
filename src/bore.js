// Die shoe bore check engine.
//
// Each shoe's four guide bores are read off the machine in two setups (top
// and bottom), with X0 Y0 at the center of the shoe. The upper shoe goes into
// the die flipped over, so its readings are a mirror image of the lower
// shoe's. This file lines the upper readings up with the lower ones, works out
// which upper bore mates with which lower bore (using the offset bore, so it
// does not matter what order or way round the machinist measured), and
// compares each pair against the true position tolerance.

export const DEFAULT_TOLERANCE = 0.003937; // 0.1 mm

// How the tolerance is applied to a pair of mating bores.
//  diametral: standard GD&T true position, the diameter of the zone the bore
//             center sits in: 2 x the offset between the two bores.
//  radial:    the straight-line offset between the two bore centers.
export const ZONES = ['diametral', 'radial'];
export const DEFAULT_ZONE = 'diametral';

// Bore order the inspection sheet asks for in each setup. FL = front left,
// BL = back left, BR = back right, FR = front right, as the shoe sits on the
// table. Bore N is the same physical bore in all four lists.
export const SETS = ['lowerTop', 'upperTop', 'lowerBottom', 'upperBottom'];
export const SHEET_ORDER = {
    lowerTop: ['FL', 'BL', 'BR', 'FR'],
    upperTop: ['FR', 'BR', 'BL', 'FL'],
    lowerBottom: ['FR', 'BR', 'BL', 'FL'],
    upperBottom: ['FL', 'BL', 'BR', 'FR'],
};
export const CORNER_NAMES = { FL: 'front left', BL: 'back left', BR: 'back right', FR: 'front right' };
export const SETUPS = [
    { id: 'top', name: 'Top setup', lower: 'lowerTop', upper: 'upperTop' },
    { id: 'bottom', name: 'Bottom setup', lower: 'lowerBottom', upper: 'upperBottom' },
];

// The eight ways a shoe can lie on the table relative to another one. Each maps
// an upper reading into the lower shoe's frame. With the sheet followed, the
// upper is flipped left to right (flipX).
export const ORIENTATIONS = [
    { id: 'flipX', text: 'flipped left to right', map: (p) => ({ x: -p.x, y: p.y }) },
    { id: 'same', text: 'the same way round as the lower', map: (p) => ({ x: p.x, y: p.y }) },
    { id: 'flipY', text: 'flipped front to back', map: (p) => ({ x: p.x, y: -p.y }) },
    { id: 'turn180', text: 'turned end for end', map: (p) => ({ x: -p.x, y: -p.y }) },
    { id: 'swap', text: 'turned 90° and flipped', map: (p) => ({ x: p.y, y: p.x }) },
    { id: 'turn90', text: 'turned 90°', map: (p) => ({ x: -p.y, y: p.x }) },
    { id: 'turn270', text: 'turned 90° the other way', map: (p) => ({ x: p.y, y: -p.x }) },
    { id: 'swapNeg', text: 'turned 90° and flipped the other way', map: (p) => ({ x: -p.y, y: -p.x }) },
];
export const SHEET_ORIENTATION = 'flipX';

// A match counts as sure when the next-best way of pairing the bores is off
// by at least this much (and by 3x the best pairing's worst bore).
export const UNIQUE_MIN = 0.02;
// Worse than this after the best fit, the readings do not describe the same
// bore pattern: a typo, a missing minus sign or a different X0 Y0.
export const NO_FIT = 0.05;
// Two bores in one setup closer than this are almost surely a repeated entry.
export const SAME_SPOT = 0.05;

const PERMS = (() => {
    const out = [];
    const walk = (left, acc) => {
        if (!left.length) { out.push(acc); return; }
        left.forEach((v, i) => walk(left.filter((_, j) => j !== i), [...acc, v]));
    };
    walk([0, 1, 2, 3], []);
    return out;
})();
const IDENTITY = '0,1,2,3';

// Reads one typed value. Returns a number, null for a blank box, or NaN when
// the text is not a number. Takes .0012, -.5, +1.25, 1,25 is refused.
export const parseReading = (raw) => {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).trim().replace(/^−/, '-');
    if (s === '') return null;
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    return Number(s);
};

// Shop style: 4 places, no leading zero (.0012, -.0012, 10.0012).
export const fmtIn = (value, places = 4) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return '';
    let s = n.toFixed(places);
    if (/^-0\.0*$/.test(s)) s = s.slice(1);
    return s.replace(/^(-?)0\./, '$1.');
};
export const fmtSigned = (value, places = 4) => {
    const s = fmtIn(value, places);
    if (s.startsWith('-') || Number(s) === 0) return s;
    return `+${s}`;
};
// Tolerance as typed, without trailing zeros (.003937, .002).
export const fmtTol = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return '';
    return n.toFixed(6).replace(/0+$/, '').replace(/\.$/, '').replace(/^(-?)0\./, '$1.');
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// How the upper was measured compared with the way the sheet asks: the
// orientation that, added to the sheet's left-to-right flip, gives the one found.
export const vsSheet = (found) => {
    const sheet = ORIENTATIONS.find((o) => o.id === SHEET_ORIENTATION);
    const probe = { x: 1, y: 2 };
    const want = sheet.map(found.map(probe));
    const rel = ORIENTATIONS.find((o) => {
        const q = o.map(probe);
        return q.x === want.x && q.y === want.y;
    });
    return rel.id === 'same' ? null : rel;
};

// Finds how the upper readings line up with the lower ones.
// lower, upper: arrays of four {x, y} in the order typed.
// Returns the chosen pairing (perm[i] = index of the upper reading that mates
// with lower bore i), the orientation, and whether the pairing is certain.
export const matchSets = (lower, upper) => {
    const byPerm = new Map();
    for (const o of ORIENTATIONS) {
        const mapped = upper.map(o.map);
        for (const perm of PERMS) {
            let sse = 0;
            let worst = 0;
            for (let i = 0; i < 4; i++) {
                const d = dist(lower[i], mapped[perm[i]]);
                sse += d * d;
                if (d > worst) worst = d;
            }
            const key = perm.join(',');
            const prev = byPerm.get(key);
            if (!prev || sse < prev.sse) byPerm.set(key, { perm, orientation: o, sse, worst });
        }
    }
    const ranked = [...byPerm.values()].sort((a, b) => a.sse - b.sse);
    const best = ranked[0];
    const rival = ranked[1];
    const unique = rival.worst >= Math.max(UNIQUE_MIN, 3 * best.worst);

    let chosen = best;
    let usedTypedOrder = false;
    if (!unique) {
        // Symmetric pattern: no offset bore to go by, so trust the order typed.
        chosen = byPerm.get(IDENTITY);
        usedTypedOrder = true;
    }
    return {
        vsSheet: vsSheet(chosen.orientation),
        perm: chosen.perm,
        orientation: chosen.orientation,
        worstFit: chosen.worst,
        unique,
        usedTypedOrder,
        reordered: chosen.perm.join(',') !== IDENTITY,
        asSheet: chosen.perm.join(',') === IDENTITY && chosen.orientation.id === SHEET_ORIENTATION,
        noFit: chosen.worst > NO_FIT,
    };
};

// Finds the bore that breaks the rectangle (the one that makes the shoes go
// together only one way). Returns its index or -1 when none stands out.
export const findOffsetBore = (pts) => {
    const median = (arr) => {
        const s = [...arr].sort((a, b) => a - b);
        return (s[1] + s[2]) / 2;
    };
    const mx = median(pts.map((p) => Math.abs(p.x)));
    const my = median(pts.map((p) => Math.abs(p.y)));
    const dev = pts.map((p) => Math.hypot(Math.abs(p.x) - mx, Math.abs(p.y) - my));
    const order = dev.map((d, i) => [d, i]).sort((a, b) => b[0] - a[0]);
    if (order[0][0] >= UNIQUE_MIN && order[1][0] < order[0][0] / 3) return order[0][1];
    return -1;
};

// Two readings in one setup that sit on top of each other.
export const findRepeats = (pts) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
            if (dist(pts[i], pts[j]) < SAME_SPOT) out.push([i, j]);
        }
    }
    return out;
};

// One bore pair checked against the tolerance.
export const checkPair = (lowerPt, upperMapped, tolerance, zone) => {
    const dx = upperMapped.x - lowerPt.x;
    const dy = upperMapped.y - lowerPt.y;
    const offset = Math.hypot(dx, dy);
    const truePosition = 2 * offset;
    const measured = zone === 'radial' ? offset : truePosition;
    return { dx, dy, offset, truePosition, measured, pass: measured <= tolerance + 1e-9 };
};

// Reads the typed boxes for one set: values is an array of 4 {x, y} strings.
export const readSet = (values) => {
    const pts = [];
    const bad = [];
    let blanks = 0;
    values.forEach((v, i) => {
        const x = parseReading(v.x);
        const y = parseReading(v.y);
        if (Number.isNaN(x)) bad.push({ bore: i, axis: 'x' });
        if (Number.isNaN(y)) bad.push({ bore: i, axis: 'y' });
        if (x === null) blanks++;
        if (y === null) blanks++;
        pts.push({ x, y });
    });
    const complete = blanks === 0 && bad.length === 0;
    return { pts, bad, blanks, complete };
};

// Compares one setup (top or bottom). lowerVals / upperVals: 4 {x, y} strings.
export const compareSetup = (lowerVals, upperVals, tolerance, zone) => {
    const lower = readSet(lowerVals);
    const upper = readSet(upperVals);
    if (!lower.complete || !upper.complete) {
        const empty = lower.blanks === 8 && upper.blanks === 8;
        return { ready: false, empty, lower, upper };
    }
    const match = matchSets(lower.pts, upper.pts);
    const mapped = upper.pts.map(match.orientation.map);
    const bores = lower.pts.map((p, i) => {
        const u = match.perm[i];
        return { index: i, upperIndex: u, lower: p, upper: upper.pts[u], upperMapped: mapped[u],
            ...checkPair(p, mapped[u], tolerance, zone) };
    });
    const offsetBore = findOffsetBore(lower.pts);
    return {
        ready: true,
        match,
        bores,
        offsetBore,
        repeatsLower: findRepeats(lower.pts),
        repeatsUpper: findRepeats(upper.pts),
        pass: bores.every((b) => b.pass),
        failed: bores.filter((b) => !b.pass).length,
        worst: bores.reduce((w, b) => (b.measured > w.measured ? b : w), bores[0]),
    };
};

// Checks the whole job. readings: { lowerTop: [4 x {x, y}], ... }.
export const inspect = (readings, tolerance = DEFAULT_TOLERANCE, zone = DEFAULT_ZONE) => {
    const tol = Number(tolerance);
    const tolOk = Number.isFinite(tol) && tol > 0 && tol < 1;
    const setups = SETUPS.map((s) => ({
        ...s,
        result: tolOk
            ? compareSetup(readings[s.lower], readings[s.upper], tol, zone)
            : { ready: false, empty: true },
    }));
    const done = setups.filter((s) => s.result.ready);
    const checked = done.length * 4;
    const failed = done.reduce((n, s) => n + s.result.failed, 0);
    return { tolerance: tol, tolOk, zone, setups, checked, failed, pass: checked > 0 && failed === 0 };
};

// Plain-text summary for the inspection sheet or a message.
export const summaryText = (report, when = '') => {
    const zoneText = report.zone === 'radial' ? 'offset between shoes' : 'true position (diameter)';
    const lines = [`Die shoe bore check${when ? ` ${when}` : ''}`, `Tolerance ${fmtTol(report.tolerance)} ${zoneText}`];
    for (const s of report.setups) {
        if (!s.result.ready) continue;
        const r = s.result;
        lines.push('', `${s.name.toUpperCase()}: ${r.pass ? 'PASS' : `FAIL (${r.failed} of 4 out)`}`);
        for (const b of r.bores) {
            const corner = CORNER_NAMES[SHEET_ORDER[s.lower][b.index]];
            lines.push(`Bore ${b.index + 1} (${corner} on lower): dX ${fmtSigned(b.dx)} dY ${fmtSigned(b.dy)}`
                + ` offset ${fmtIn(b.offset)} TP ${fmtIn(b.truePosition)} ${b.pass ? 'PASS' : 'FAIL'}`);
        }
    }
    return lines.join('\n');
};
