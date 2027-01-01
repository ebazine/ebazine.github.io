  // p pelvis x,y · lean trunk lean · flex spine rounding · neck · legs: a ankle, k knee pole, f foot angle, y toe-out · arms: h wrist, e elbow pole
  const leg = (a, k, f = 0, y = 0) => ({ a, k, f, y });
  const P = o => Object.assign({ p: [0, .91], lean: 0, flex: 0, neck: 0, nod: 0, roll: 0, side: 0, tip: 0 }, o);
  const both = (a, k, f, y = 0) => ({ R: leg([a[0], a[1], a[2]], k, f, y), L: leg([a[0], a[1], -a[2]], [k[0], k[1], -k[2]], f, -y) });
  const arms = (h, e) => ({ rh: h, re: e, lh: [h[0], h[1], -h[2]], le: [e[0], e[1], -e[2]] });

  const quad = Object.assign(both([-.6, .06, .095], [1, -.6, 0], 180), arms([.24, .05, .17], [-1, 0, .3]));
  const supine = Object.assign(both([.5, .075, .1], [0, 1, 0], 0), arms([.03, .062, .225], [0, .3, 1]));
  const deep = Object.assign(both([0, .075, .17], [1, .6, .42], 0, 20));
  const sit = Object.assign(both([.07, .075, .11], [1, 1, 0], 0, 5), arms([-.03, .635, .11], [-1, -.3, .5]));
  const hung = arms([.15, .80, .045], [-1, 0, .6]);

  const EX = {
    catcow: { T: 5, cam: [22, 24, 0, .36, 1.35, .95], heat: { back: 1, abs: .5 }, mode: 'floor', fr: [
      [0, P({ p: [-.2, .48], lean: 76, ...quad })],
      [1.25, P({ p: [-.21, .49], lean: 48, flex: 62, neck: 22, ...quad })],
      [1.9, P({ p: [-.21, .49], lean: 48, flex: 62, neck: 22, ...quad })],
      [3.4, P({ p: [-.19, .47], lean: 96, flex: -44, neck: -30, ...quad })],
      [4.0, P({ p: [-.19, .47], lean: 96, flex: -44, neck: -30, ...quad })],
      [5, P({ p: [-.2, .48], lean: 76, ...quad })]] },
    tilts: { T: 5, cam: [14, 9, .05, .26, 1.45, .75], heat: { abs: 1, back: .5 }, mode: 'back', fr: [
      [0, P({ p: [.06, .105], lean: -76, flex: -15, ...supine })],
      [1.4, P({ p: [.05, .125], lean: -110, flex: 20, ...supine })],
      [2.8, P({ p: [.05, .125], lean: -110, flex: 20, ...supine })],
      [4.2, P({ p: [.06, .105], lean: -76, flex: -15, ...supine })],
      [5, P({ p: [.06, .105], lean: -76, flex: -15, ...supine })]] },
    ankle: { T: 4, cam: [20, 8, .02, .62, 1.25, 1.35], heat: { calfR: 1 }, props: ['wall'], mode: 'wall', fr: (() => {
      const b = { R: leg([.30, .075, .10], [1, 1, 0]), L: leg([-.57, .06, -.1], [1, -1, 0], 180), ...arms([.545, .98, .14], [-.3, -1, .5]) };
      return [[0, P({ p: [-.1, .5], lean: 4, ...b })], [1.6, P({ p: [.1, .458], lean: 5, ...b })], [2.4, P({ p: [.1, .458], lean: 5, ...b })], [4, P({ p: [-.1, .5], lean: 4, ...b })]];
    })() },
    hipflexor: { T: 8, cam: [16, 7, -.03, .62, 1.2, 1.35], heat: { hipflexR: 1, gluteR: .55 }, mode: 'hips', fr: (() => {
      const b = { R: leg([-.5, .06, .095], [.7, -1, 0], 180), L: leg([.43, .075, -.11], [1, 1, 0]) };
      return [[0, P({ p: [-.01, .475], lean: 13, flex: -18, ...b })], [1.6, P({ p: [-.01, .478], lean: -6, flex: 6, ...b })], [3.4, P({ p: [.12, .455], lean: -7, flex: 7, ...b })], [6.4, P({ p: [.12, .455], lean: -7, flex: 7, ...b })], [8, P({ p: [-.01, .475], lean: 13, flex: -18, ...b })]];
    })() },
    ninety: { T: 7, cam: [44, 20, .06, .36, 1.3, 1.06], heat: { gluteR: 1 }, rel: 1, mode: 'floor', fr: (() => {
      const b = { R: leg([.36, .06, -.17], [.4, -.1, 1]), L: leg([-.4, .06, -.5], [1, 0, -1]) };
      return [[0, P({ p: [0, .115], lean: -2, flex: 3, ...b, ...arms([.36, .13, .13], [-.4, 0, 1]) })], [2.4, P({ p: [0, .118], lean: 34, flex: 6, neck: -10, ...b, ...arms([.56, .05, .2], [-.4, .2, 1]) })], [5, P({ p: [0, .118], lean: 36, flex: 6, neck: -10, ...b, ...arms([.56, .05, .2], [-.4, .2, 1]) })], [7, P({ p: [0, .115], lean: -2, flex: 3, ...b, ...arms([.36, .13, .13], [-.4, 0, 1]) })]];
    })() },
    adductor: { T: 4.5, cam: [48, 17, -.06, .32, 1.3, .95], heat: { addR: 1 }, mode: 'floor', fr: (() => {
      const b = { R: leg([-.12, .075, .8], [.5, 1, 0]), L: leg([-.55, .06, -.095], [1, -.6, 0], 180), ...arms([.3, .05, .17], [-1, 0, .3]) };
      return [[0, P({ p: [-.12, .48], lean: 77, ...b })], [1.8, P({ p: [-.34, .42], lean: 79, neck: -8, ...b })], [2.7, P({ p: [-.34, .42], lean: 79, neck: -8, ...b })], [4.5, P({ p: [-.12, .48], lean: 77, ...b })]];
    })() },
    strap: { T: 6, cam: [15, 9, .1, .42, 1.6, 1.05], heat: { hamR: 1 }, rel: 1, props: ['strap'], mode: 'strap', fr: (() => {
      const L = leg([.84, .075, -.1], [0, 1, 0]), k = [-1, .7, 0];
      const a = { L, R: leg([.60, .70, .095], k), ...arms([.0, .36, .07], [0, -.6, 1]) }, z = { L, R: leg([.24, .905, .095], k), ...arms([-.09, .40, .07], [0, -.6, 1]) };
      return [[0, P({ lean: -90, p: [0, .105], ...a })], [2, P({ lean: -90, p: [0, .105], ...z })], [4.4, P({ lean: -90, p: [0, .105], ...z })], [6, P({ lean: -90, p: [0, .105], ...a })]];
    })() },
    hold: { T: 6, cam: [32, 8, .12, .52, 1.1, 1.25], heat: { addB: 1, calfB: .7, gluteB: .5 }, props: ['post'], mode: 'post', fr: (() => {
      const a = arms([.55, .74, .05], [-.3, -1, .5]);
      return [[0, P({ p: [-.2, .31], lean: 36, flex: 8, neck: -12, ...deep, ...a })], [2, P({ p: [-.19, .265], lean: 20, flex: 2, neck: -4, ...deep, ...a })], [4, P({ p: [-.19, .265], lean: 20, flex: 2, neck: -4, ...deep, ...a })], [6, P({ p: [-.2, .31], lean: 36, flex: 8, neck: -12, ...deep, ...a })]];
    })() },
    deadbug: { T: 6, cam: [16, 12, -.05, .3, 1.85, .9], heat: { abs: 1 }, rel: 1, mode: 'ceil', fr: (() => {
      const k = [-.4, 1, 0], R = leg([.42, .50, .1], k), L = leg([.42, .50, -.1], k), x = leg([.82, .17, .1], k), y = leg([.82, .17, -.1], k);
      const u = [-.42, .65, .16], v = [-.42, .65, -.16], e = [0, 0, 1], g = [0, 0, -1], b = { lean: -92, flex: 4, p: [0, .105], re: e, le: g };
      const n = P({ ...b, R, L, rh: u, lh: v }), r = P({ ...b, R: x, L, rh: u, lh: [-.94, .22, -.2] }), l = P({ ...b, R, L: y, lh: v, rh: [-.94, .22, .2] });
      return [[0, n], [1.4, r], [1.8, r], [3, n], [4.4, l], [4.8, l], [6, n]];
    })() },
    bridge: { T: 6, cam: [18, 9, .02, .3, 1.6, .85], heat: { hamB: 1, gluteB: .9 }, mode: 'back', fr: (() => {
      const k = [0, 1, 0], f = x => x > .5 ? 24 : 14, s = (r, l) => ({ R: leg([r, .085, .1], k, f(r)), L: leg([l, .085, -.1], k, f(l)), ...arms([.0, .062, .225], [0, .3, 1]) });
      const up = (r, l, y = .36) => P({ p: [-.07, y], lean: -126, flex: 16, neck: 22, ...s(r, l) });
      return [[0, P({ p: [.0, .11], lean: -90, ...s(.36, .36) })], [1.1, up(.36, .36)], [1.9, up(.6, .36, .35)], [2.7, up(.6, .6, .33)], [3.5, up(.36, .6, .35)], [4.3, up(.36, .36)], [4.6, up(.36, .36)], [5.7, P({ p: [.0, .11], lean: -90, ...s(.36, .36) })], [6, P({ p: [.0, .11], lean: -90, ...s(.36, .36) })]];
    })() },
    rdl: { T: 5.5, cam: [20, 5, -.02, .83, 1.2, 1.8], heat: { hamB: 1, gluteB: .8 }, props: ['bell'], mode: 'bell', fr: (() => {
      const b = both([0, .075, .11], [1, .2, .1], 0, 6), up = P({ p: [0, .905], ...b, ...hung }), dn = P({ p: [-.25, .80], lean: 64, flex: -4, neck: -16, ...b, ...arms([.13, .47, .045], [-1, 0, .6]) });
      return [[0, up], [3, dn], [3.6, dn], [5, up], [5.5, up]];
    })() },
    goblet: { T: 6, cam: [28, 6, -.1, .8, 1.25, 1.75], heat: { quadB: 1, gluteB: .8 }, props: ['bell', 'box', 'books'], mode: 'goblet', fr: (() => {
      const b = both([0, .105, .15], [1, .2, .35], -9, 16), up = P({ p: [-.01, .93], ...b }), dn = P({ p: [-.3, .54], lean: 30, flex: -2, neck: -10, ...b });
      return [[0, up], [3, dn], [5, dn], [5.8, up], [6, up]];
    })() },
    split: { T: 4, cam: [20, 5, -.05, .8, 1.25, 1.75], heat: { quadR: 1, gluteR: .8, hipflexL: .5 }, mode: 'hips', fr: (() => {
      const b = { R: leg([.3, .075, .1], [1, .4, .1]), L: leg([-.46, .175, -.1], [1, -.5, 0], -52) };
      const up = P({ p: [-.06, .83], lean: 4, ...b }), dn = P({ p: [-.02, .5], lean: 9, ...b });
      return [[0, up], [2, dn], [2.4, dn], [3.8, up], [4, up]];
    })() },
    chintuck: { T: 5, cam: [14, 6, -.16, .68, .95, 1.3], heat: { neck: 1 }, props: ['chair'], mode: 'lap', fr: (() => {
      const a = P({ p: [-.37, .535], lean: 1, flex: 7, neck: 30, nod: -36, ...sit }), z = P({ p: [-.37, .535], lean: -1, flex: 1, neck: -14, nod: 16, ...sit });
      return [[0, a], [1.4, z], [3.6, z], [4.7, a], [5, a]];
    })() },
    upperback: { T: 6, cam: [-34, 9, -.2, .68, 1.05, 1.35], back: 1, heat: { up: 1 }, props: ['chair'], mode: 'headhold', fr: (() => {
      const a = P({ p: [-.37, .535], lean: 2, flex: 12, neck: 6, ...sit }), z = P({ p: [-.37, .535], lean: -1, flex: -36, neck: 6, ...sit });
      return [[0, a], [2, z], [3.2, z], [5.2, a], [6, a]];
    })() },
    bridgeflat: { T: 5, cam: [18, 9, -.02, .3, 1.5, .8], heat: { gluteB: 1, hamB: .5 }, mode: 'back', fr: (() => {
      const k = [0, 1, 0], s = { R: leg([.36, .075, .1], k), L: leg([.36, .075, -.1], k), ...arms([.0, .062, .225], [0, .3, 1]) };
      const lo = P({ p: [0, .11], lean: -90, ...s }), up = P({ p: [-.07, .36], lean: -126, flex: 16, neck: 22, ...s });
      return [[0, lo], [1.3, up], [3.2, up], [4.6, lo], [5, lo]];
    })() },
    sideplank: { T: 6, cam: [20, 7, -.02, .3, 1.75, .95], heat: { oblR: 1, gluteR: .6 }, rel: 1, flipX: 1, grp: { rz: -17, y: .385 }, fr: (() => {
      // lies along x facing up, then the whole body is rolled onto its side and tipped up on the elbow
      const c = Math.cos(-17 * D), s = Math.sin(-17 * D), loc = (X, Y, Z, o = .385) => { const y = Y - o; return [X * c + y * s, Z, X * s - y * c]; };
      const b = { rm: 'sidefloor', lm: 'sidehip', p: [0, 0], lean: -90, R: leg([.847, 0, .1], [0, 1, 0]), L: leg([.847, 0, -.005], [0, 1, 0]), rh: loc(-.40, .05, .25), re: loc(-.1, -1, -.15, 0), lh: [-.03, .05, -.2], le: [0, .1, -1] };
      return [[0, P({ ...b })], [3, P({ ...b, flex: -2 })], [6, P({ ...b })]];
    })() },
    rdlshort: { T: 5.5, cam: [20, 5, -.02, .83, 1.2, 1.8], heat: { hamB: .8, gluteB: 1 }, props: ['bell'], mode: 'bell', fr: (() => {
      const b = both([0, .075, .11], [1, .2, .1], 0, 6), up = P({ p: [0, .905], ...b, ...hung }), dn = P({ p: [-.19, .873], lean: 45, flex: -2, neck: -10, ...b, ...arms([.12, .645, .045], [-1, 0, .6]) });
      return [[0, up], [3, dn], [3.5, dn], [4.9, up], [5.5, up]];
    })() },
    boxhigh: { T: 6, cam: [30, 6, -.06, .8, 1.25, 1.75], heat: { gluteB: 1, quadB: .8 }, props: ['highbox'], mode: 'reach', fr: (() => {
      const b = both([0, .075, .215], [1, .2, .6], 0, 26), up = P({ p: [-.01, .895], ...b, ...arms([.16, .62, .2], [-1, 0, .5]) }), dn = P({ p: [-.33, .65], lean: 33, flex: -2, neck: -8, ...b, ...arms([.36, .96, .12], [0, -1, .6]) });
      return [[0, up], [3, dn], [4.2, dn], [5.5, up], [6, up]];
    })() },
    sidebend: { T: 8, cam: [-42, 7, -.02, .88, 1.25, 1.95], back: 1, heat: { sideR: 1, back: .25 }, fr: (() => {
      const f = { R: leg([-.17, .075, -.19], [1, .2, .1], 0, 4), L: leg([.03, .075, -.02], [1, .2, -.1], 0, 2), lm: 'hips', rm: 'over' };
      const a = P({ p: [-.03, .905, .0], ...f, rh: [.02, 1.86, .17], re: [-.2, .2, 1] }), z = P({ p: [-.03, .897, .075], roll: -7, side: -30, tip: -8, ...f, rh: [.04, 1.72, -.42], re: [-.25, .8, .6] });
      return [[0, a], [2.4, z], [6, z], [8, a]];
    })() },
    banana: { T: 8, cam: [8, 52, -.04, .1, 2.0, 1.15], heat: { sideR: 1, hipflexR: .0 }, rel: 1, point: 25, flipX: 1, fr: (() => {
      const k = [0, 1, 0], b = { lean: -90, rm: 'over', lm: 'over' };
      const a = P({ ...b, p: [0, .105, 0], R: leg([.846, .08, .07], k), L: leg([.846, .08, -.07], k), rh: [-.90, .10, .16], re: [0, .3, 1], lh: [-.90, .10, -.16], le: [0, .3, -1] });
      const z = P({ ...b, p: [0, .105, .09], roll: -9, side: -27, tip: -5, R: leg([.80, .08, -.14], k), L: leg([.77, .08, -.27], k), rh: [-.86, .10, -.25], re: [-.3, .3, 1], lh: [-.72, .10, -.50], le: [0, .3, -1] });
      return [[0, a], [2.4, z], [6, z], [8, a]];
    })() },
    birddog: { T: 6, cam: [24, 14, -.06, .42, 1.95, 1.1], heat: { back: 1, gluteB: .9, abs: .5 }, mode: 'floor', fr: (() => {
      const k = [1, -.6, 0], kn = z => leg([-.6, .06, z], k, -156), up = z => leg([-1.02, .50, z], [.6, -1, 0], -92), h = z => [.24, .05, z], u = z => [.74, .63, z], e = [-1, 0, .3], g = [-1, 0, -.3], b = { p: [-.2, .48], lean: 77, flex: -2, neck: -8, re: e, le: g };
      const n = P({ ...b, R: kn(.095), L: kn(-.095), rh: h(.17), lh: h(-.17) }), r = P({ ...b, R: kn(.095), L: up(-.1), rh: u(.17), lh: h(-.17) }), l = P({ ...b, R: up(.1), L: kn(-.095), rh: h(.17), lh: u(-.17) });
      return [[0, n], [1.2, r], [2.1, r], [3, n], [4.2, l], [5.1, l], [6, n]];
    })() },
    sideleg: { T: 3.5, cam: [14, 10, -.02, .3, 1.85, .95], heat: { gmedR: 1, gluteR: .55 }, rel: 1, flipX: 1, grp: { rx: -1, rz: 0, y: .205 }, fr: (() => {
      const b = { p: [0, 0], lean: -90, tip: -16, L: leg([.60, .26, -.09], [.3, 1, 0]), lm: 'pillow', rm: 'front', lh: [-.90, .04, -.165], le: [0, -1, .2], rh: [-.28, .30, -.13], re: [.2, .5, 1] };
      const a = P({ ...b, R: leg([.845, -.02, .09], [0, 1, 0]) }), z = P({ ...b, R: leg([.76, -.05, .40], [0, 1, 0]) });
      return [[0, a], [1.1, z], [1.8, z], [3.3, a], [3.5, a]];
    })() },
    row: { T: 4, cam: [14, 8, .06, .7, 1.45, 1.5], heat: { latR: 1, up: .8, deltR: .35 }, props: ['bell', 'bench'], mode: 'row', fr: (() => {
      const b = { p: [-.22, .815], lean: 63, flex: 2, neck: -14, R: leg([-.44, .075, .13], [1, .2, .1], 0, 8), L: leg([-.02, .075, -.12], [1, .2, -.1], 0, 2), lm: 'prop', lh: [.36, .58, -.17], le: [-.5, 0, -1] };
      const a = P({ ...b, rh: [.20, .50, .2], re: [-1, .2, .3] }), z = P({ ...b, rh: [-.04, .80, .215], re: [-1, .9, .25] });
      return [[0, a], [1.1, z], [1.8, z], [3.6, a], [4, a]];
    })() },
    pushup: { T: 4, cam: [20, 8, -.12, .34, 1.95, .95], heat: { chest: 1, triB: .9, deltB: .7, abs: .45 }, mode: 'floor', fr: (() => {
      const f = -66, L0 = both([-.93, .168, .085], [.4, -1, 0], f), h = arms([.30, .05, .255], [-1, .25, .75]);
      const at = (d, hy) => { const r = d * D; return P({ p: [-.93 + .846 * Math.cos(r), .168 + .846 * Math.sin(r)], lean: 90 - d, neck: -8, ...L0, ...h }); };
      const a = at(18), z = at(4.5); return [[0, a], [2, z], [2.4, z], [3.6, a], [4, a]];
    })() },
    press: { T: 4, cam: [34, 6, .0, .82, 1.2, 1.75], heat: { deltR: 1, triR: .8, abs: .4, gluteR: .5 }, props: ['bell'], mode: 'press', fr: (() => {
      const b = { p: [-.01, .476], lean: -1, flex: 1, R: leg([-.5, .06, .1], [.7, -1, 0], 180), L: leg([.43, .075, -.12], [1, 1, 0]), lm: 'hips' };
      const a = P({ ...b, rh: [.15, .93, .17], re: [.35, -1, .45] }), z = P({ ...b, rh: [.03, 1.43, .215], re: [.5, -.3, 1] });
      return [[0, a], [1.3, z], [1.9, z], [3.6, a], [4, a]];
    })() },
    suitcase: { T: 3, cam: [132, 7, .0, .86, 1.15, 1.85], back: 1, heat: { oblL: 1, sideL: .9, gmedL: .7 }, props: ['bell'], mode: 'suit', fr: (() => {
      const b = { rh: [.03, .80, .285], re: [-1, 0, .4], lh: [.05, .82, -.30], le: [-1, 0, -.4], lm: 'relax' };
      const st = z => leg([0, .075, z], [1, .2, 0]), up = z => leg([-.02, .24, z], [1, .2, 0], -14);
      const n = P({ p: [0, .912], ...b, R: st(.1), L: st(-.1) }), r = P({ p: [0, .912, -.012], ...b, R: up(.1), L: st(-.1) }), l = P({ p: [0, .912, .012], ...b, R: st(.1), L: up(-.1) });
      return [[0, n], [.6, r], [.9, r], [1.5, n], [2.1, l], [2.4, l], [3, n]];
    })() },
    deadlift: { T: 4.5, cam: [30, 7, -.02, .78, 1.2, 1.75], heat: { gluteB: 1, hamB: .8, quadB: .45, back: .5 }, props: ['bell'], mode: 'bell', fr: (() => {
      const b = both([0, .075, .19], [1, .2, .5], 0, 18), h = y => arms([.09, y, .045], [-1, 0, .6]), dn = P({ p: [-.28, .605], lean: 60, flex: -3, neck: -20, ...b, ...h(.30) }), up = P({ p: [0, .895], lean: 0, ...b, ...arms([.14, .80, .045], [-1, 0, .6]) });
      return [[0, dn], [1.4, up], [2, up], [4, dn], [4.5, dn]];
    })() },
    gobhigh: { T: 6, cam: [30, 6, -.06, .8, 1.25, 1.75], heat: { quadB: 1, gluteB: .9, abs: .3 }, props: ['bell', 'highbox'], mode: 'goblet', fr: (() => {
      const b = both([0, .075, .2], [1, .2, .55], 0, 24), up = P({ p: [-.01, .895], ...b }), dn = P({ p: [-.33, .65], lean: 31, flex: -2, neck: -10, ...b });
      return [[0, up], [3, dn], [4.2, dn], [5.5, up], [6, up]];
    })() },
    curl: { T: 4, cam: [34, 6, .04, .88, 1.1, 1.8], heat: { bicB: 1 }, props: ['bell'], mode: 'curl', fr: (() => {
      const b = both([0, .075, .11], [1, .2, .1], 0, 6), e = [-1, -.35, .35], a = P({ p: [0, .908], ...b, ...arms([.17, .845, .05], e) }), z = P({ p: [0, .908], ...b, ...arms([.27, 1.235, .05], e) });
      return [[0, a], [1.3, z], [1.8, z], [3.7, a], [4, a]];
    })() },
    plank: { T: 6, cam: [20, 9, -.1, .28, 1.95, .85], heat: { abs: 1, oblB: .8, gluteB: .55 }, mode: 'floor', fr: (() => {
      const r = 6.6 * D, b = { p: [-.93 + .846 * Math.cos(r), .168 + .846 * Math.sin(r)], lean: 83.4, neck: -4, ...both([-.93, .168, .085], [.4, -1, 0], -66), ...arms([.60, .05, .17], [-.6, -1, .15]) };
      return [[0, P({ ...b })], [3, P({ ...b, neck: -6 })], [6, P({ ...b })]];
    })() },
    calfraise: { T: 3, cam: [-34, 7, .02, .8, 1.15, 1.8], back: 1, heat: { calfB: 1 }, props: ['bell'], mode: 'bell', fr: (() => {
      const a = P({ p: [0, .91], ...both([0, .075, .1], [1, .2, .1], 0, 4), ...arms([.15, .81, .045], [-1, 0, .6]) }), z = P({ p: [.045, .972], ...both([.04, .135, .1], [1, .2, .1], -31, 4), ...arms([.195, .872, .045], [-1, 0, .6]) });
      return [[0, a], [.9, z], [1.5, z], [2.8, a], [3, a]];
    })() },
    swing: { T: 1.8, spline: 1, cam: [22, 7, .06, .82, 1.5, 1.85], heat: { gluteB: 1, hamB: .9, abs: .5, back: .45 }, props: ['bell'], mode: 'swing', fr: (() => {
      const b = both([0, .075, .17], [1, .2, .4], 0, 14), h = (x, y) => arms([x, y, .045], [-1, 0, .6]);
      const bk = P({ p: [-.24, .815], lean: 62, flex: -3, neck: -18, ...b, ...h(-.13, .645) }), mu = P({ p: [-.07, .885], lean: 22, neck: -8, ...b, ...h(.17, .80) }), tp = P({ p: [.02, .905], lean: -3, ...b, ...h(.53, 1.24) }), md = P({ p: [-.05, .89], lean: 16, neck: -6, ...b, ...h(.20, .82) });
      return [[0, bk], [.42, mu], [.86, tp], [1.36, md], [1.8, bk]];
    })() },
    gobdeep: { T: 5, cam: [34, 7, .0, .74, 1.15, 1.75], heat: { quadB: 1, gluteB: .9, addB: .6, abs: .3 }, props: ['bell'], mode: 'goblet', fr: (() => {
      const b = both([0, .075, .17], [1, .6, .42], 0, 20), up = P({ p: [-.01, .895], ...both([0, .075, .17], [1, .6, .42], 0, 20) }), dn = P({ p: [-.20, .29], lean: 25, flex: 3, neck: -8, ...b });
      return [[0, up], [2.3, dn], [2.9, dn], [4.5, up], [5, up]];
    })() },
    cleanpress: { T: 6, cam: [28, 6, .03, 1.02, 1.3, 2.2], heat: { deltR: 1, gluteB: .9, hamB: .5, triR: .7, abs: .5 }, props: ['bell'], mode: 'clean', fr: (() => {
      const b = both([0, .075, .15], [1, .2, .35], 0, 12), L = { lh: [.06, .80, -.34], le: [-1, 0, -.4], lm: 'relax' }, g = { p: [0, .902], ...b, ...L };
      const lo = P({ p: [-.25, .79], lean: 58, flex: -3, neck: -18, ...b, rh: [.10, .50, .10], re: [-1, 0, .5], lh: [-.02, .62, -.36], le: [-1, 0, -.4], lm: 'relax' }), mid = P({ ...g, p: [-.03, .895], lean: 7, rh: [.17, .96, .17], re: [-1, .3, .8] }), rk = P({ ...g, rh: [.15, 1.345, .165], re: [.35, -1, .45] }), up = P({ ...g, rh: [.03, 1.86, .215], re: [.5, -.3, 1] });
      return [[0, lo], [.55, mid], [1.05, rk], [1.5, rk], [2.6, up], [3.1, up], [4.1, rk], [4.5, rk], [5.1, mid], [5.8, lo], [6, lo]];
    })() },
    lunge: { T: 4.4, cam: [26, 6, -.28, .8, 1.4, 1.8], heat: { quadR: 1, gluteR: 1, hipflexL: .4, addR: .4 }, props: ['bell'], mode: 'goblet', fr: (() => {
      const R = leg([0, .075, .1], [1, .3, .1], 0, 3), up = P({ p: [0, .908], R, L: leg([0, .075, -.1], [1, .2, -.1], 0) }), m = P({ p: [-.13, .80], lean: 5, R, L: leg([-.42, .24, -.1], [1, -.1, -.05], -38) }), dn = P({ p: [-.33, .495], lean: 9, neck: -4, R, L: leg([-.77, .175, -.1], [1, -.5, 0], -52) });
      return [[0, up], [.8, m], [1.9, dn], [2.3, dn], [3.3, m], [4.1, up], [4.4, up]];
    })() },
    getup: { T: 31, lock: 1, cam: [30, 10, .02, .98, 1.7, 2.3], heat: { deltR: 1, abs: 1, oblL: .7, gluteR: .8, quadR: .7 }, props: ['bell'], mode: 'press', fr: (() => {
      const U = [0, 1, 0], RF = (k = [.6, 1, 0]) => leg([.42, .075, .15], k, 0, 4), kn = [.7, -1, 0], e = [.3, .3, 1], g = o => P({ re: e, lm: 'floor', ...o });
      const s0 = g({ p: [0, .108], lean: -90, R: RF(), L: leg([.846, .08, -.17], U, 88), rh: [-.43, .655, .2], lh: [-.27, .05, -.63], le: [-.3, .5, -1] });
      const s1 = g({ p: [0, .112], lean: -50, flex: 10, roll: -14, neck: 12, R: RF(), L: leg([.845, .08, -.17], U, 88), rh: [-.28, .99, .12], lh: [-.11, .05, -.45], le: [-1, -1.2, -.3] });
      const s2 = g({ p: [0, .115], lean: -28, flex: 6, roll: -15, neck: 6, R: RF(), L: leg([.845, .08, -.17], U, 88), rh: [-.16, 1.08, .10], lh: [-.33, .05, -.52], le: [-1, .2, -.4] });
      const s3 = g({ p: [.05, .33], lean: -40, roll: -20, R: RF(), L: leg([.86, .08, -.17], U, 78), rh: [-.20, 1.20, .07], lh: [-.33, .05, -.52], le: [-1, .2, -.4] });
      const s3b = g({ p: [.02, .42], lean: -16, roll: -34, side: -8, R: RF([1, 1, 0]), L: leg([.22, .15, -.16], [.6, .4, -.5], 150), rh: [-.09, 1.34, -.06], lh: [-.25, .05, -.58], le: [-1, .2, -.4] });
      const s4 = g({ p: [-.03, .455], lean: 6, roll: -40, side: -12, neck: -4, R: RF([1, 1, 0]), L: leg([-.48, .06, -.12], kn, 204), rh: [.02, 1.40, -.14], lh: [-.14, .05, -.66], le: [-1, .2, -.4] });
      const s5 = g({ p: [-.02, .476], R: RF([1, 1, 0]), L: leg([-.5, .06, -.11], kn, 204), rh: [.03, 1.44, .215], lh: [.06, .50, -.40], le: [-1, 0, -.5] });
      const s6 = g({ p: [.13, .62], lean: 12, neck: -6, R: RF([1, .5, 0]), L: leg([-.30, .18, -.11], [1, -.5, 0], 302), rh: [.25, 1.565, .215], lh: [.24, .62, -.40], le: [-1, 0, -.5] });
      const s7 = g({ p: [.41, .908], R: RF([1, .2, .1]), L: leg([.42, .075, -.11], [1, .2, -.1], 360), rh: [.44, 1.87, .215], lh: [.46, .82, -.34], le: [-1, 0, -.5] });
      const up = [[0, s0], [1, s0], [3.2, s1], [3.9, s1], [5.3, s2], [5.9, s2], [7.3, s3], [8.6, s3b], [10.1, s4], [10.7, s4], [12.2, s5], [12.8, s5], [13.9, s6], [15, s7]];
      return [...up, ...up.slice().reverse().map(([t, p]) => [31 - t, p])];
    })() },
    rollquad: { T: 5, cam: [24, 12, -.08, .26, 2.0, .9], heat: { quadR: 1, hipflexR: .7 }, props: ['roller'], mode: 'floor', fr: (() => {
      const k = d => P({ p: [d, .238], lean: 79, neck: -10, R: leg([-.845 + d, .17, .1], [.3, -1, 0], -100), L: leg([-.33 + d * .4, .08, -.44], [.5, -.35, -1], -95), ...arms([.68, .05, .17], [-.6, -1, .15]), rx: -.2 + d / 2 });
      return [[0, k(-.07)], [2.4, k(.07)], [5, k(-.07)]];
    })() },
    rollside: { T: 5, cam: [16, 9, -.04, .3, 1.75, .95], heat: { sideR: 1, gmedR: 1, oblR: .6 }, props: ['roller'], flipX: 1, grp: { rz: -25, y: .315 }, fr: (() => {
      const c = Math.cos(-25 * D), s = Math.sin(-25 * D), loc = (X, Y, Z, o = .315) => { const y = Y - o; return [X * c + y * s, Z, X * s - y * c]; };
      const k = d => P({ p: [0, d], lean: -90, neck: 4, tip: -6, R: leg(loc(.52, .07, -.14), loc(.3, -.15, 1, 0), 90), L: leg(loc(.50, .09, .40), loc(0, 1, .25, 0), 30), rh: loc(-.45, .05, .25), re: loc(-.1, -1, -.15, 0), rm: 'sidefloor', lm: 'sidehip', lh: [-.03, .05 + d, -.2], le: [0, .1, -1], rx: 0, rz: d / 2 });
      return [[0, k(-.03)], [2.4, k(.035)], [5, k(-.03)]];
    })() },
    rollback: { T: 6, cam: [18, 9, -.06, .28, 1.65, .85], heat: { up: 1, back: .3 }, props: ['roller'], mode: 'headhold', fr: (() => {
      const b = { ...both([.42, .075, .12], [0, 1, .05], 0), rx: -.315 };
      const a = P({ p: [0, .11], lean: -62, flex: 12, neck: 10, ...b }), z = P({ p: [0, .11], lean: -65, flex: -36, neck: -2, ...b });
      return [[0, a], [2.2, z], [3.6, z], [5.4, a], [6, a]];
    })() },
    kneeroll: { T: 6, cam: [30, 30, .0, .2, 1.75, 1.05], heat: { sideB: .9, back: .4, gmedB: .8 }, mode: 'back', fr: (() => {
      const b = { p: [0, .105], lean: -90, rh: [-.42, .06, .70], re: [0, .3, .2], lh: [-.42, .06, -.70], le: [0, .3, -.2] }, k = (r, l) => P({ ...b, R: leg([.40, .075, .20], [0, ...r], 0, 6), L: leg([.40, .075, -.20], [0, ...l], 0, -6) });
      const c = k([1, .05], [1, -.05]), l = k([.72, -.8], [.5, -1]), r = k([.5, 1], [.72, .8]);
      return [[0, c], [1.3, l], [1.8, l], [3, c], [4.3, r], [4.8, r], [6, c]];
    })() },
    figure4: { T: 8, cam: [66, 24, .0, .28, 1.35, 1.0], heat: { gluteR: 1, gmedR: .6 }, rel: 'R', mode: 'back', fr: (() => {
      const b = { p: [0, .105], lean: -90, ...arms([.03, .062, .26], [0, .3, 1]) }, k = (x, y, px, py) => P({ ...b, L: leg([x, .075, -.1], [0, 1, -.05], 0), R: leg([x - .26, y - .01, -.03], [px, py, 1]) });
      const a = k(.46, .47, .1, .55), z = k(.38, .505, .25, .05);
      return [[0, a], [2, z], [6, z], [8, a]];
    })() },
    bandbridge: { T: 5, cam: [30, 12, -.02, .3, 1.5, .85], heat: { gluteB: 1, gmedB: 1 }, props: ['loop'], mode: 'back', fr: (() => {
      const k = [0, 1, .16], s = { R: leg([.36, .075, .15], k), L: leg([.36, .075, -.15], [0, 1, -.16]), ...arms([.0, .062, .28], [0, .3, 1]) };
      const lo = P({ p: [0, .11], lean: -90, ...s }), up = P({ p: [-.07, .36], lean: -126, flex: 16, neck: 22, ...s });
      return [[0, lo], [1.3, up], [3.2, up], [4.6, lo], [5, lo]];
    })() },
    sidestep: { T: 4.4, cam: [-58, 8, 0, .8, 1.5, 1.75], back: 1, heat: { gmedB: 1, gluteB: .6 }, props: ['loop'], mode: 'hips', fr: (() => {
      const k = (z, r, l, rl = 0, ll = 0) => P({ p: [-.13, .80, z], lean: 20, neck: -8, R: leg([0, .075 + rl, r], [1, .2, .22], 0, 4), L: leg([0, .075 + ll, l], [1, .2, -.22], 0, -4) });
      return [[0, k(-.17, 0, -.34)], [.4, k(-.12, .12, -.34, .06)], [.8, k(-.02, .22, -.34)], [1.2, k(.09, .22, -.20, 0, .06)], [1.6, k(.12, .28, -.06)], [2.2, k(.17, .34, 0)], [2.6, k(.12, .34, -.12, 0, .06)], [3, k(.02, .34, -.22)], [3.4, k(-.09, .20, -.22, .06)], [3.8, k(-.12, .06, -.28)], [4.4, k(-.17, 0, -.34)]];
    })() },
    bandhinge: { T: 5.5, cam: [24, 6, -.04, .8, 1.25, 1.75], heat: { hamB: 1, gluteB: .9 }, props: ['long'], mode: 'bell', fr: (() => {
      const b = both([0, .075, .12], [1, .2, .1], 0, 6), h = (x, y) => arms([x, y, .17], [-1, 0, .6]), up = P({ p: [0, .905], ...b, ...h(.12, .82) }), dn = P({ p: [-.21, .865], lean: 50, flex: -2, neck: -12, ...b, ...h(.14, .60) });
      return [[0, up], [3, dn], [3.5, dn], [4.9, up], [5.5, up]];
    })() },
    chairsquat: { T: 6, cam: [32, 7, -.1, .78, 1.25, 1.75], heat: { gluteB: 1, quadB: .8, gmedB: .8 }, props: ['chair', 'loop'], mode: 'reach', fr: (() => {
      const b = both([.07, .075, .175], [1, .2, .5], 0, 18), up = P({ p: [.05, .895], ...b, ...arms([.20, .62, .2], [-1, 0, .5]) }), dn = P({ p: [-.28, .565], lean: 34, flex: -2, neck: -8, ...b, ...arms([.46, .90, .12], [0, -1, .6]) });
      return [[0, up], [3, dn], [3.9, dn], [5.4, up], [6, up]];
    })() },
    chairbreath: { T: 8, cam: [18, 10, .02, .38, 1.5, 1.1], heat: { abs: 1, oblB: .6 }, rel: 1, props: ['chair2'], mode: 'back', fr: (() => {
      const b = { ...both([.43, .503, .1], [-.2, 1, .04], 0), ...arms([.03, .062, .26], [0, .3, 1]) }, a = P({ p: [.03, .108], lean: -82, flex: -8, ...b }), z = P({ p: [.02, .128], lean: -106, flex: 17, ...b });
      return [[0, a], [3, z], [5, z], [7.4, a], [8, a]];
    })() },
    testheel: { T: 6, cam: [30, 7, .08, .5, 1.1, 1.2], heat: { calfB: 1 }, props: ['books'], mode: 'reach', fr: (() => {
      const b = { ...both([0, .105, .17], [1, .6, .42], -9, 20), ...arms([.47, .80, .12], [0, -1, .6]) }, dn = P({ p: [-.2, .33], lean: 26, flex: 4, neck: -8, ...b }), up = P({ p: [-.02, .92], ...b, ...arms([.5, 1.26, .12], [0, -1, .6]) });
      return [[0, up], [2.5, dn], [4, dn], [5.6, up], [6, up]];
    })() }
  };
  EX.testdoor = { T: 6, cam: EX.hold.cam, heat: { quadB: 1, gluteB: .8 }, props: ['post'], mode: 'post', fr: EX.hold.fr };

