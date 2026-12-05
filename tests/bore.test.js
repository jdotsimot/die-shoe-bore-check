// Run with: node --test tests/
// Every number here is made up. Checks the pairing of upper and lower bores
// however the machinist measured them, and the true position math.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    parseReading, fmtIn, fmtSigned, fmtTol, matchSets, checkPair, compareSetup, inspect,
    findOffsetBore, findRepeats, summaryText, ORIENTATIONS, SHEET_ORDER, DEFAULT_TOLERANCE,
    DEFAULT_ZONE,
} from '../src/bore.js';

// A made-up shoe: bores at the corners of 20 x 12, with the back right bore
// .500 further out in X so the shoes only go together one way. Lower shoe,
// top setup, X0 Y0 at the center, as seen from above.
const CORNER = { FL: { x: -10, y: -6 }, BL: { x: -10, y: 6 }, BR: { x: 10.5, y: 6 }, FR: { x: 10, y: -6 } };

// Where each physical bore (named by its lower-top corner) reads in each set
// when the sheet is followed. Lower bottom and both upper sets are the lower
// top flipped left to right.
const flipX = (p) => ({ x: -p.x, y: p.y });
const LOWER_TOP_CORNERS = SHEET_ORDER.lowerTop; // physical bore i lives here on the lower top
const idealSet = (set) => LOWER_TOP_CORNERS.map((c) => {
    const p = CORNER[c];
    return set === 'lowerTop' || set === 'upperBottom' ? p : flipX(p);
});

const asText = (pts) => pts.map((p) => ({ x: String(p.x), y: String(p.y) }));
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('sheet order puts each physical bore at the corner the sheet names', () => {
    // Bore 1 is front left on the lower top, front right on the lower bottom
    // and upper top, front left on the upper bottom, and so on.
    for (const set of ['lowerTop', 'upperTop', 'lowerBottom', 'upperBottom']) {
        const pts = idealSet(set);
        SHEET_ORDER[set].forEach((corner, i) => {
            const p = pts[i];
            const isLeft = p.x < 0;
            const isFront = p.y < 0;
            assert.equal(corner[1] === 'L', isLeft, `${set} bore ${i + 1} left/right`);
            assert.equal(corner[0] === 'F', isFront, `${set} bore ${i + 1} front/back`);
        });
    }
});

test('reads shop-style numbers and refuses junk', () => {
    assert.equal(parseReading('.0012'), 0.0012);
    assert.equal(parseReading('-.5'), -0.5);
    assert.equal(parseReading('+1.25'), 1.25);
    assert.equal(parseReading(' 10.0012 '), 10.0012);
    assert.equal(parseReading('−10.5'), -10.5);
    assert.equal(parseReading('7'), 7);
    assert.equal(parseReading('7.'), 7);
    assert.equal(parseReading(''), null);
    assert.equal(parseReading('  '), null);
    assert.ok(Number.isNaN(parseReading('abc')));
    assert.ok(Number.isNaN(parseReading('1.2.3')));
    assert.ok(Number.isNaN(parseReading('1,25')));
    assert.ok(Number.isNaN(parseReading('-')));
    assert.ok(Number.isNaN(parseReading('.')));
});

test('formats like the shop writes it', () => {
    assert.equal(fmtIn(0.0012), '.0012');
    assert.equal(fmtIn(-0.0012), '-.0012');
    assert.equal(fmtIn(-0.00001), '.0000');
    assert.equal(fmtIn(10.5), '10.5000');
    assert.equal(fmtSigned(0.0012), '+.0012');
    assert.equal(fmtSigned(-0.0012), '-.0012');
    assert.equal(fmtSigned(0.00001), '.0000');
    assert.equal(fmtTol(0.003937), '.003937');
    assert.equal(fmtTol(0.002), '.002');
});

test('true position is twice the offset; the old app showed the offset', () => {
    const r = checkPair({ x: 0, y: 0 }, { x: 0.0012, y: -0.0009 }, DEFAULT_TOLERANCE, 'diametral');
    near(r.offset, 0.0015);
    near(r.truePosition, 0.003);
    assert.equal(r.pass, true);
    // .0024 offset: .0048 true position fails the diametral zone, passes radial.
    const d = checkPair({ x: 1, y: 1 }, { x: 1.0024, y: 1 }, DEFAULT_TOLERANCE, 'diametral');
    const rad = checkPair({ x: 1, y: 1 }, { x: 1.0024, y: 1 }, DEFAULT_TOLERANCE, 'radial');
    near(d.truePosition, 0.0048);
    assert.equal(d.pass, false);
    assert.equal(rad.pass, true);
});

test('a bore right on the tolerance passes, a tenth over fails', () => {
    const tol = 0.004;
    assert.equal(checkPair({ x: 0, y: 0 }, { x: 0.002, y: 0 }, tol, 'diametral').pass, true);
    assert.equal(checkPair({ x: 0, y: 0 }, { x: 0.0021, y: 0 }, tol, 'diametral').pass, false);
    assert.equal(checkPair({ x: 0, y: 0 }, { x: 0.004, y: 0 }, tol, 'radial').pass, true);
    assert.equal(checkPair({ x: 0, y: 0 }, { x: 0.0041, y: 0 }, tol, 'radial').pass, false);
});

test('the default is the standard true position against .003937', () => {
    assert.equal(DEFAULT_TOLERANCE, 0.003937);
    assert.equal(DEFAULT_ZONE, 'diametral');
});

test('sheet followed: pairs 1:1 with no warning', () => {
    const lower = idealSet('lowerTop');
    const upper = idealSet('upperTop').map((p, i) => ({ x: p.x + [0.0004, -0.0003, 0.0011, 0][i], y: p.y + [0.0002, 0, -0.0005, 0.0009][i] }));
    const r = compareSetup(asText(lower), asText(upper), DEFAULT_TOLERANCE, 'diametral');
    assert.equal(r.ready, true);
    assert.equal(r.match.asSheet, true);
    assert.equal(r.match.reordered, false);
    assert.equal(r.match.unique, true);
    assert.deepEqual(r.match.perm, [0, 1, 2, 3]);
    assert.equal(r.offsetBore, 2); // back right on the lower top
    // Upper X readings flip sign, so a +X error on the upper reads as -X in the lower's frame.
    near(r.bores[0].dx, -0.0004);
    near(r.bores[0].dy, 0.0002);
    near(r.bores[2].dx, -0.0011);
    assert.equal(r.pass, true);
});

test('upper typed in the wrong order still pairs each bore with its mate', () => {
    const lower = idealSet('lowerTop');
    const err = [{ x: 0.001, y: 0 }, { x: 0, y: 0.002 }, { x: -0.0005, y: 0.0005 }, { x: 0.0001, y: -0.0001 }];
    const upperSheet = idealSet('upperTop').map((p, i) => ({ x: p.x - err[i].x, y: p.y + err[i].y }));
    const shuffle = [2, 0, 3, 1];
    const upper = shuffle.map((k) => upperSheet[k]);
    const r = compareSetup(asText(lower), asText(upper), DEFAULT_TOLERANCE, 'diametral');
    assert.equal(r.match.reordered, true);
    assert.equal(r.match.asSheet, false);
    for (let i = 0; i < 4; i++) {
        assert.equal(shuffle[r.bores[i].upperIndex], i, `lower bore ${i + 1} mate`);
        near(r.bores[i].dx, err[i].x);
        near(r.bores[i].dy, err[i].y);
    }
    assert.equal(r.bores[1].pass, false); // .002 off = .004 true position
});

test('upper measured any way round on the table still pairs correctly', () => {
    const lower = idealSet('lowerTop');
    const err = [{ x: 0.0006, y: -0.0002 }, { x: -0.0003, y: 0.0004 }, { x: 0, y: 0.0012 }, { x: 0.0009, y: 0 }];
    // Upper readings in the lower's frame (sheet followed, then un-flipped).
    const inLowerFrame = lower.map((p, i) => ({ x: p.x + err[i].x, y: p.y + err[i].y }));
    for (const o of ORIENTATIONS) {
        // Find the inverse of o so that o.map(reading) lands in the lower's frame.
        const inv = ORIENTATIONS.find((c) => {
            const q = o.map(c.map({ x: 1, y: 2 }));
            return q.x === 1 && q.y === 2;
        });
        const upper = inLowerFrame.map(inv.map);
        const r = compareSetup(asText(lower), asText(upper), DEFAULT_TOLERANCE, 'diametral');
        assert.equal(r.match.unique, true, o.id);
        assert.equal(r.match.orientation.id, o.id, o.id);
        for (let i = 0; i < 4; i++) {
            near(r.bores[i].dx, err[i].x, 1e-9);
            near(r.bores[i].dy, err[i].y, 1e-9);
        }
        assert.equal(r.match.vsSheet === null, o.id === 'flipX', `vsSheet for ${o.id}`);
    }
});

test('5,000 random shoes, orders and orientations all pair correctly', () => {
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let n = 0; n < 5000; n++) {
        const a = 3 + rnd() * 40;
        const b = 3 + rnd() * 25;
        const off = (0.12 + rnd() * 1.5) * (rnd() < 0.5 ? -1 : 1);
        const which = Math.floor(rnd() * 4);
        const offAxis = rnd() < 0.5 ? 'x' : 'y';
        const base = [{ x: -a, y: -b }, { x: -a, y: b }, { x: a, y: b }, { x: a, y: -b }];
        base[which] = { ...base[which], [offAxis]: base[which][offAxis] + off };
        const noise = () => (rnd() - 0.5) * 0.006;
        const lower = base.map((p) => ({ x: p.x + noise(), y: p.y + noise() }));
        const err = base.map(() => ({ x: noise(), y: noise() }));
        const inLowerFrame = base.map((p, i) => ({ x: p.x + err[i].x, y: p.y + err[i].y }));
        const o = ORIENTATIONS[Math.floor(rnd() * 8)];
        const inv = ORIENTATIONS.find((c) => {
            const q = o.map(c.map({ x: 1, y: 2 }));
            return q.x === 1 && q.y === 2;
        });
        const upperSheet = inLowerFrame.map(inv.map);
        const perm = [0, 1, 2, 3].sort(() => rnd() - 0.5);
        const upper = perm.map((k) => upperSheet[k]);
        const r = compareSetup(asText(lower), asText(upper), DEFAULT_TOLERANCE, 'diametral');
        assert.equal(r.match.unique, true, `case ${n}`);
        for (let i = 0; i < 4; i++) {
            assert.equal(perm[r.bores[i].upperIndex], i, `case ${n} bore ${i}`);
            near(r.bores[i].dx, inLowerFrame[i].x - lower[i].x, 1e-9);
            near(r.bores[i].dy, inLowerFrame[i].y - lower[i].y, 1e-9);
        }
    }
});

test('a pattern with no offset bore pairs in the order typed and says so', () => {
    const sym = [{ x: -10, y: -6 }, { x: -10, y: 6 }, { x: 10, y: 6 }, { x: 10, y: -6 }];
    const upper = sym.map((p) => ({ x: -p.x + 0.0003, y: p.y }));
    const r = compareSetup(asText(sym), asText(upper), DEFAULT_TOLERANCE, 'diametral');
    assert.equal(r.match.unique, false);
    assert.equal(r.match.usedTypedOrder, true);
    assert.deepEqual(r.match.perm, [0, 1, 2, 3]);
    assert.equal(r.offsetBore, -1);
    assert.equal(r.pass, true);
});

test('a missing minus sign shows up as readings that do not line up', () => {
    const lower = idealSet('lowerTop');
    const upper = idealSet('upperTop');
    upper[3] = { x: Math.abs(upper[3].x), y: upper[3].y }; // dropped a minus
    const r = compareSetup(asText(lower), asText(upper), DEFAULT_TOLERANCE, 'diametral');
    assert.equal(r.match.noFit, true);
    assert.equal(r.pass, false);
});

test('a reading typed twice is caught', () => {
    const lower = idealSet('lowerTop');
    lower[3] = { ...lower[2] };
    assert.deepEqual(findRepeats(lower), [[2, 3]]);
});

test('finds the offset bore', () => {
    assert.equal(findOffsetBore(idealSet('lowerTop')), 2);
    assert.equal(findOffsetBore(idealSet('upperTop')), 2);
    assert.equal(findOffsetBore([{ x: -5, y: -4 }, { x: -5, y: 4 }, { x: 5, y: 4 }, { x: 5, y: -4.3 }]), 3);
});

test('half-filled setups wait, bad text is flagged', () => {
    const lower = asText(idealSet('lowerTop'));
    const upper = asText(idealSet('upperTop'));
    upper[2].y = '';
    let r = compareSetup(lower, upper, DEFAULT_TOLERANCE, 'diametral');
    assert.equal(r.ready, false);
    assert.equal(r.upper.blanks, 1);
    upper[2].y = '6..0';
    r = compareSetup(lower, upper, DEFAULT_TOLERANCE, 'diametral');
    assert.equal(r.ready, false);
    assert.deepEqual(r.upper.bad, [{ bore: 2, axis: 'y' }]);
});

test('whole job: counts bores, refuses a bad tolerance, writes a summary', () => {
    const readings = {
        lowerTop: asText(idealSet('lowerTop')),
        upperTop: asText(idealSet('upperTop').map((p, i) => (i === 0 ? { x: p.x, y: p.y + 0.003 } : p))),
        lowerBottom: asText(idealSet('lowerBottom')),
        upperBottom: asText(idealSet('upperBottom')),
    };
    const rep = inspect(readings, DEFAULT_TOLERANCE, 'diametral');
    assert.equal(rep.checked, 8);
    assert.equal(rep.failed, 1);
    assert.equal(rep.pass, false);
    const txt = summaryText(rep);
    assert.match(txt, /TOP SETUP: FAIL \(1 of 4 out\)/);
    assert.match(txt, /BOTTOM SETUP: PASS/);
    assert.match(txt, /Bore 1 \(front left on lower\): dX \.0000 dY \+\.0030 offset \.0030 TP \.0060 FAIL/);
    // Same bore against the radial reading of the tolerance: .0030 offset passes.
    assert.equal(inspect(readings, DEFAULT_TOLERANCE, 'radial').pass, true);
    assert.equal(inspect(readings, 'x', 'diametral').tolOk, false);
    assert.equal(inspect(readings, 0, 'diametral').checked, 0);
});

test('bottom setup pairs the same physical bores as the top', () => {
    // Bore 3 (back right on the lower top) carries a .0015 Y error on the upper in both setups.
    const upTop = idealSet('upperTop').map((p, i) => (i === 2 ? { x: p.x, y: p.y + 0.0015 } : p));
    const upBot = idealSet('upperBottom').map((p, i) => (i === 2 ? { x: p.x, y: p.y + 0.0015 } : p));
    const top = compareSetup(asText(idealSet('lowerTop')), asText(upTop), DEFAULT_TOLERANCE, 'diametral');
    const bot = compareSetup(asText(idealSet('lowerBottom')), asText(upBot), DEFAULT_TOLERANCE, 'diametral');
    near(top.bores[2].dy, 0.0015);
    near(bot.bores[2].dy, 0.0015);
    assert.equal(top.match.asSheet, true);
    assert.equal(bot.match.asSheet, true);
});
