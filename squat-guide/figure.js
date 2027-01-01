/* 3D exercise figure. Needs THREE (UMD). Exposes window.Fig.
   World: figure faces +X, up is +Y, its right side is +Z. Metres.
   A pose is plain numbers, so poses can be blended; legs and arms are solved by two-bone IK. */
(function () {
  const T = THREE, D = Math.PI / 180, V = (x, y, z) => new T.Vector3(x, y, z);
  const THIGH = .43, SHIN = .42, UARM = .29, FARM = .26, HIP = .095, SHO = .18;
  const COL = { skin: '#b9794f', shirt: '#ffffff', shorts: '#2b2540', hair: '#2a1a14', shoe: '#ffffff', sole: '#2b2540', hot: '#f0183c' };
  const C = h => new T.Color(h).convertSRGBToLinear();
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = t => t * t * (3 - 2 * t);

  /* ---------- poses ---------- */
  // p pelvis x,y · lean trunk lean · flex spine rounding · neck · legs: a ankle, k knee pole, f foot angle, y toe-out · arms: h wrist, e elbow pole
  const leg = (a, k, f = 0, y = 0) => ({ a, k, f, y });
  const P = o => Object.assign({ p: [0, .91], lean: 0, flex: 0, neck: 0, nod: 0 }, o);
  const both = (a, k, f, y = 0) => ({ R: leg([a[0], a[1], a[2]], k, f, y), L: leg([a[0], a[1], -a[2]], [k[0], k[1], -k[2]], f, -y) });
  const arms = (h, e) => ({ rh: h, re: e, lh: [h[0], h[1], -h[2]], le: [e[0], e[1], -e[2]] });

  const quad = Object.assign(both([-.6, .06, .095], [1, -.6, 0], 180), arms([.24, .05, .17], [-1, 0, .3]));
  const supine = Object.assign(both([.5, .075, .1], [0, 1, 0], 0), arms([.02, .045, .29], [0, .2, 1]));
  const deep = Object.assign(both([0, .075, .17], [1, .6, .42], 0, 20));
  const sit = Object.assign(both([.07, .075, .11], [1, 1, 0], 0, 5), arms([-.03, .635, .11], [-1, -.3, .5]));
  const hung = arms([.15, .80, .045], [-1, 0, .6]);

  const EX = {
    catcow: { T: 5, cam: [18, 10, 0, .36, 1.35, .95], heat: { back: 1, abs: .5 }, mode: 'floor', fr: [
      [0, P({ p: [-.2, .48], lean: 76, ...quad })],
      [1.25, P({ p: [-.21, .49], lean: 48, flex: 62, neck: 22, ...quad })],
      [1.9, P({ p: [-.21, .49], lean: 48, flex: 62, neck: 22, ...quad })],
      [3.4, P({ p: [-.19, .47], lean: 96, flex: -44, neck: -30, ...quad })],
      [4.0, P({ p: [-.19, .47], lean: 96, flex: -44, neck: -30, ...quad })],
      [5, P({ p: [-.2, .48], lean: 76, ...quad })]] },
    tilts: { T: 5, cam: [14, 9, .05, .26, 1.45, .75], heat: { abs: 1, back: .5 }, fr: [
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
    strap: { T: 6, cam: [15, 9, .1, .42, 1.6, 1.05], heat: { hamR: 1 }, rel: 1, props: ['strap'], mode: 'grip', fr: (() => {
      const L = leg([.84, .075, -.1], [0, 1, 0]), k = [-1, .7, 0];
      const a = { L, R: leg([.60, .70, .095], k), ...arms([.0, .36, .07], [0, -.6, 1]) }, z = { L, R: leg([.24, .905, .095], k), ...arms([-.09, .40, .07], [0, -.6, 1]) };
      return [[0, P({ lean: -90, p: [0, .105], ...a })], [2, P({ lean: -90, p: [0, .105], ...z })], [4.4, P({ lean: -90, p: [0, .105], ...z })], [6, P({ lean: -90, p: [0, .105], ...a })]];
    })() },
    hold: { T: 6, cam: [32, 8, .12, .52, 1.1, 1.25], heat: { addB: 1, calfB: .7, gluteB: .5 }, props: ['post'], mode: 'grip', fr: (() => {
      const a = arms([.55, .74, .05], [-.3, -1, .5]);
      return [[0, P({ p: [-.2, .31], lean: 36, flex: 8, neck: -12, ...deep, ...a })], [2, P({ p: [-.19, .265], lean: 20, flex: 2, neck: -4, ...deep, ...a })], [4, P({ p: [-.19, .265], lean: 20, flex: 2, neck: -4, ...deep, ...a })], [6, P({ p: [-.2, .31], lean: 36, flex: 8, neck: -12, ...deep, ...a })]];
    })() },
    deadbug: { T: 6, cam: [16, 12, -.05, .3, 1.85, .9], heat: { abs: 1 }, rel: 1, fr: (() => {
      const k = [-.4, 1, 0], R = leg([.42, .50, .1], k), L = leg([.42, .50, -.1], k), x = leg([.82, .17, .1], k), y = leg([.82, .17, -.1], k);
      const u = [-.42, .65, .16], v = [-.42, .65, -.16], e = [0, 0, 1], g = [0, 0, -1], b = { lean: -92, flex: 4, p: [0, .105], re: e, le: g };
      const n = P({ ...b, R, L, rh: u, lh: v }), r = P({ ...b, R: x, L, rh: u, lh: [-.94, .22, -.2] }), l = P({ ...b, R, L: y, lh: v, rh: [-.94, .22, .2] });
      return [[0, n], [1.4, r], [1.8, r], [3, n], [4.4, l], [4.8, l], [6, n]];
    })() },
    bridge: { T: 6, cam: [18, 9, .02, .3, 1.6, .85], heat: { hamB: 1, gluteB: .9 }, fr: (() => {
      const k = [0, 1, 0], f = x => x > .5 ? 24 : 14, s = (r, l) => ({ R: leg([r, .085, .1], k, f(r)), L: leg([l, .085, -.1], k, f(l)), ...arms([-.02, .045, .3], [0, .2, 1]) });
      const up = (r, l, y = .36) => P({ p: [-.07, y], lean: -126, flex: 16, neck: 22, ...s(r, l) });
      return [[0, P({ p: [.0, .11], lean: -90, ...s(.36, .36) })], [1.1, up(.36, .36)], [1.9, up(.6, .36, .35)], [2.7, up(.6, .6, .33)], [3.5, up(.36, .6, .35)], [4.3, up(.36, .36)], [4.6, up(.36, .36)], [5.7, P({ p: [.0, .11], lean: -90, ...s(.36, .36) })], [6, P({ p: [.0, .11], lean: -90, ...s(.36, .36) })]];
    })() },
    rdl: { T: 5.5, cam: [20, 5, -.02, .83, 1.2, 1.8], heat: { hamB: 1, gluteB: .8 }, props: ['bell'], mode: 'grip', fr: (() => {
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
    chintuck: { T: 5, cam: [14, 6, -.16, .68, .95, 1.3], heat: { neck: 1 }, props: ['chair'], mode: 'floor', fr: (() => {
      const a = P({ p: [-.37, .535], lean: 1, flex: 7, neck: 30, nod: -36, ...sit }), z = P({ p: [-.37, .535], lean: -1, flex: 1, neck: -14, nod: 16, ...sit });
      return [[0, a], [1.4, z], [3.6, z], [4.7, a], [5, a]];
    })() },
    upperback: { T: 6, cam: [16, 6, -.2, .68, 1.05, 1.35], heat: { up: 1 }, props: ['chair'], mode: 'headhold', fr: (() => {
      const a = P({ p: [-.37, .535], lean: 2, flex: 12, neck: 6, ...sit }), z = P({ p: [-.37, .535], lean: -1, flex: -36, neck: 6, ...sit });
      return [[0, a], [2, z], [3.2, z], [5.2, a], [6, a]];
    })() },
    bridgeflat: { T: 5, cam: [18, 9, -.02, .3, 1.5, .8], heat: { gluteB: 1, hamB: .5 }, fr: (() => {
      const k = [0, 1, 0], s = { R: leg([.36, .075, .1], k), L: leg([.36, .075, -.1], k), ...arms([-.02, .045, .3], [0, .2, 1]) };
      const lo = P({ p: [0, .11], lean: -90, ...s }), up = P({ p: [-.07, .36], lean: -126, flex: 16, neck: 22, ...s });
      return [[0, lo], [1.3, up], [3.2, up], [4.6, lo], [5, lo]];
    })() },
    sideplank: { T: 6, cam: [26, 19, -.02, .26, 1.75, .95], heat: { side: 1 }, rel: 1, flipX: 1, grp: { rz: -17, y: .385 }, fr: (() => {
      // lies along x facing up, then the whole body is rolled onto its side and tipped up on the elbow
      const c = Math.cos(-17 * D), s = Math.sin(-17 * D), loc = (X, Y, Z, o = .385) => { const y = Y - o; return [X * c + y * s, Z, X * s - y * c]; };
      const b = { p: [0, 0], lean: -90, R: leg([.847, 0, .1], [0, 1, 0]), L: leg([.847, 0, -.005], [0, 1, 0]), rh: loc(-.40, .05, .25), re: loc(-.1, -1, -.15, 0), lh: [-.03, .05, -.2], le: [0, .1, -1] };
      return [[0, P({ ...b })], [3, P({ ...b, flex: -2 })], [6, P({ ...b })]];
    })() },
    rdlshort: { T: 5.5, cam: [20, 5, -.02, .83, 1.2, 1.8], heat: { hamB: .8, gluteB: 1 }, props: ['bell'], mode: 'grip', fr: (() => {
      const b = both([0, .075, .11], [1, .2, .1], 0, 6), up = P({ p: [0, .905], ...b, ...hung }), dn = P({ p: [-.19, .873], lean: 45, flex: -2, neck: -10, ...b, ...arms([.12, .645, .045], [-1, 0, .6]) });
      return [[0, up], [3, dn], [3.5, dn], [4.9, up], [5.5, up]];
    })() },
    boxhigh: { T: 6, cam: [30, 6, -.06, .8, 1.25, 1.75], heat: { gluteB: 1, quadB: .8 }, props: ['highbox'], fr: (() => {
      const b = both([0, .075, .215], [1, .2, .6], 0, 26), up = P({ p: [-.01, .895], ...b, ...arms([.16, .62, .2], [-1, 0, .5]) }), dn = P({ p: [-.33, .65], lean: 33, flex: -2, neck: -8, ...b, ...arms([.36, .96, .12], [0, -1, .6]) });
      return [[0, up], [3, dn], [4.2, dn], [5.5, up], [6, up]];
    })() },
    testheel: { T: 6, cam: [30, 7, .08, .5, 1.1, 1.2], heat: { calfB: 1 }, props: ['books'], fr: (() => {
      const b = { ...both([0, .105, .17], [1, .6, .42], -9, 20), ...arms([.47, .80, .12], [0, -1, .6]) }, dn = P({ p: [-.2, .33], lean: 26, flex: 4, neck: -8, ...b }), up = P({ p: [-.02, .92], ...b, ...arms([.5, 1.26, .12], [0, -1, .6]) });
      return [[0, up], [2.5, dn], [4, dn], [5.6, up], [6, up]];
    })() }
  };
  EX.testdoor = { T: 6, cam: EX.hold.cam, heat: { quadB: 1, gluteB: .8 }, props: ['post'], mode: 'grip', fr: EX.hold.fr };

  /* ---------- geometry helpers ---------- */
  const mat = (c, r = .75) => new T.MeshStandardMaterial({ color: C(c), roughness: r });
  const vmat = () => new T.MeshStandardMaterial({ vertexColors: true, roughness: .72 });
  function lathe(pts, len, base, seg = 28) { // pts [t 0 top..1 bottom, radius]
    const g = new T.LatheGeometry(pts.slice().reverse().map(([t, r]) => new T.Vector2(Math.max(r, .0001), -t * len)), seg);
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    const m = new T.Mesh(g, vmat()); m.castShadow = true; m.userData = { base: C(base), len }; return m;
  }
  function smooth(pts, n) { // monotone-ish resample of a radius profile
    const o = [], c = new T.CatmullRomCurve3(pts.map(p => V(p[0], p[1], 0)), false, 'catmullrom', .5);
    for (let i = 0; i <= n; i++) { const q = c.getPoint(i / n); o.push([q.x, q.y]); } return o;
  }
  function paint(m, w) { // w(dirX, dirZ, t) -> 0..1 heat
    const p = m.geometry.attributes.position, c = m.geometry.attributes.color, hot = C(COL.hot), k = new T.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z) || 1;
      k.copy(m.userData.base).lerp(hot, w ? clamp(w(x / r, z / r, -p.getY(i) / m.userData.len), 0, 1) : 0); c.setXYZ(i, k.r, k.g, k.b);
    } c.needsUpdate = true;
  }
  const bump = (t, a, b, s = .12) => ease(clamp((t - a) / s + .5, 0, 1)) * ease(clamp((b - t) / s + .5, 0, 1));
  const face = d => ease(clamp((d - .15) / .6, 0, 1));

  const M4 = new T.Matrix4();
  function bone(m, from, to, fwd) { // y axis runs to->from, x axis is the front of the limb
    const y = from.clone().sub(to).normalize(), x = fwd.clone().addScaledVector(y, -fwd.dot(y)).normalize(), z = x.clone().cross(y);
    M4.makeBasis(x, y, z); m.quaternion.setFromRotationMatrix(M4); m.position.copy(from);
  }
  function ik(a, b, l1, l2, pole) {
    const d = b.clone().sub(a), n = clamp(d.length(), Math.abs(l1 - l2) + .01, l1 + l2 - .0015); d.normalize();
    const q = a.clone().addScaledVector(d, n), u = (l1 * l1 - l2 * l2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, l1 * l1 - u * u));
    const w = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return { mid: a.clone().addScaledVector(d, u).addScaledVector(w, h), end: q, front: w };
  }

  /* ---------- the figure ---------- */
  // torso rings: s along spine from hip centre, half width, half depth, forward offset
  const RING = [[-.115, .05, .05, 0], [-.10, .105, .08, -.004], [-.06, .148, .104, -.012], [-.01, .165, .116, -.014], [.04, .164, .108, -.008], [.09, .152, .096, 0], [.13, .143, .09, .003], [.18, .14, .088, .004], [.24, .147, .094, .006], [.31, .162, .104, .008], [.37, .172, .106, .006], [.42, .170, .094, 0], [.455, .145, .078, -.004], [.485, .098, .064, -.004], [.505, .062, .056, 0], [.54, .052, .053, .004], [.60, .05, .052, .012]];
  const CUT = [.10, .492], N = 30;
  function ringAt(s) {
    let i = 0; while (i < RING.length - 2 && RING[i + 1][0] < s) i++;
    const a = RING[Math.max(0, i - 1)], b = RING[i], c = RING[i + 1], d = RING[Math.min(RING.length - 1, i + 2)], t = clamp((s - b[0]) / (c[0] - b[0]), 0, 1);
    return [1, 2, 3].map(k => { const p = a[k], q = b[k], r = c[k], u = d[k]; return q + .5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - u + t * (3 * (q - r) + u - p))) * (1); });
  }
  const SS = (() => { const o = []; for (let s = -.115; s <= .601; s += .0155) o.push(s); for (const c of CUT) o.push(c - 1e-5, c + 1e-5); return o.sort((a, b) => a - b); })();

  function build() {
    const g = new T.Group(), f = { g };
    // torso
    const geo = new T.BufferGeometry(), cnt = SS.length * N, idx = [];
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(cnt * 3), 3)); geo.setAttribute('color', new T.BufferAttribute(new Float32Array(cnt * 3), 3));
    for (let i = 0; i < SS.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * N + j, b = i * N + (j + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
    geo.setIndex(idx); f.torso = new T.Mesh(geo, vmat()); f.torso.material.side = T.DoubleSide; f.torso.castShadow = true; f.torso.frustumCulled = false; g.add(f.torso);
    f.rings = SS.map(ringAt);
    // head
    const h = f.head = new T.Group(); h.scale.setScalar(1.07); const add = (geom, c, p, s, r) => { const m = new T.Mesh(geom, mat(c, r)); m.position.set(...p); m.scale.set(...s); m.castShadow = true; h.add(m); return m; };
    const sp = new T.SphereGeometry(1, 28, 20);
    add(sp, COL.skin, [.012, .02, 0], [.088, .112, .077]); add(sp, COL.skin, [.034, -.045, 0], [.062, .055, .055]);
    add(new T.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * .56), COL.hair, [-.004, .036, 0], [.098, .108, .086], .95).rotation.z = .42;
    add(sp, COL.skin, [.101, -.004, 0], [.017, .02, .012]);
    for (const z of [1, -1]) { add(sp, COL.skin, [.0, .0, z * .077], [.018, .028, .01]); add(sp, COL.hair, [.088, .02, z * .031], [.008, .009, .009]); }
    g.add(h);
    // limbs
    const thigh = smooth([[-.13, .03], [-.08, .068], [0, .086], [.2, .089], [.45, .079], [.75, .06], [.93, .053], [1.04, .046], [1.1, .02]], 30);
    const shorts = smooth([[-.14, .05], [-.08, .078], [0, .096], [.2, .1], [.42, .096], [.56, .093]], 18).concat([[.56, .08]]);
    const shin = smooth([[-.1, .02], [-.05, .045], [.03, .053], [.2, .059], [.4, .053], [.7, .037], [.92, .033], [1.06, .03], [1.1, .01]], 28);
    const uarm = smooth([[-.16, .015], [-.1, .044], [0, .057], [.3, .053], [.6, .046], [.95, .039], [1.08, .015]], 20), sleeve = smooth([[-.2, .015], [-.12, .052], [0, .067], [.3, .066], [.52, .064]], 14).concat([[.52, .05]]);
    const farm = smooth([[-.1, .014], [0, .039], [.2, .046], [.6, .034], [1, .027], [1.06, .012]], 18);
    f.limb = {};
    for (const k of ['R', 'L']) {
      const o = { thigh: lathe(thigh, THIGH, COL.skin), shorts: lathe(shorts, THIGH, COL.shorts), shin: lathe(shin, SHIN, COL.skin), uarm: lathe(uarm, UARM, COL.skin), sleeve: lathe(sleeve, UARM, COL.shirt), farm: lathe(farm, FARM, COL.skin), foot: shoe(), hand: hand() };
      o.shin.geometry.translate(-.006, 0, 0); o.shorts.material.side = o.sleeve.material.side = T.DoubleSide;
      f.limb[k] = o; Object.values(o).forEach(m => g.add(m));
    }
    return f;
  }
  function loftX(rings, n, c) { // rings [x, halfwidth, ybottom, ytop]
    const p = [], ix = [];
    rings.forEach(([x, w, b, t]) => { for (let j = 0; j < n; j++) { const a = j / n * 2 * Math.PI, q = v => Math.sign(v) * Math.pow(Math.abs(v), .72); p.push(x, (b + t) / 2 + q(Math.sin(a)) * (t - b) / 2, q(Math.cos(a)) * w); } });
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; ix.push(a, b, a + n, b, b + n, a + n); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
    const m = new T.Mesh(g, mat(c)); m.material.side = T.DoubleSide; m.castShadow = true; return m;
  }
  function shoe() {
    const g = new T.Group();
    g.add(loftX([[-.068, .004, -.05, -.03], [-.064, .026, -.066, .005], [-.045, .036, -.07, .03], [-.01, .038, -.07, .038], [.03, .038, -.07, .02], [.08, .043, -.07, -.008], [.13, .046, -.07, -.024], [.165, .04, -.07, -.034], [.186, .024, -.066, -.045], [.192, .004, -.06, -.052]], 20, COL.shoe));
    g.add(loftX([[-.074, .004, -.075, -.058], [-.068, .03, -.076, -.056], [-.02, .041, -.076, -.057], [.06, .044, -.076, -.058], [.13, .05, -.076, -.058], [.172, .043, -.074, -.056], [.194, .024, -.07, -.054], [.2, .004, -.066, -.056]], 20, COL.sole));
    return g;
  }
  function hand() {
    const g = new T.Group(), s = new T.SphereGeometry(1, 16, 12), m = mat(COL.skin), a = (p, k) => { const q = new T.Mesh(s, m); q.position.set(...p); q.scale.set(...k); q.castShadow = true; g.add(q); };
    a([0, -.045, 0], [.019, .05, .036]); g.userData.f = []; a([0, -.095, 0], [.014, .045, .032]); a([.018, -.045, .0], [.014, .032, .013]); return g;
  }

  /* ---------- props ---------- */
  function rbox(w, h, d, c, r = .9) { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat(c, r)); m.castShadow = m.receiveShadow = true; return m; }
  function props() {
    const o = {}, put = (n, ...m) => { const g = new T.Group(); m.forEach(x => g.add(x)); o[n] = g; return g; };
    const at = (m, x, y, z = 0) => (m.position.set(x, y, z), m);
    put('wall', at(rbox(.07, 1.35, .95, '#f7f1ea'), .625, .675), at(rbox(.085, .09, .955, '#e3d6c8'), .625, .045));
    put('post', at(rbox(.11, 1.5, .12, '#f7f1ea'), .64, .75), at(rbox(.16, .035, .17, '#e3d6c8'), .64, .0175));
    const wood = '#d99a5b'; put('box', at(rbox(.40, .42, .5, wood), -.46, .21), at(rbox(.405, .05, .16, '#8a5527'), -.46, .29));
    put('highbox', at(rbox(.40, .535, .6, wood), -.45, .2675), at(rbox(.405, .05, .18, '#8a5527'), -.45, .36));
    const cw = '#e4572e', cl = '#2b2540'; put('chair', at(rbox(.44, .045, .46, cw), -.33, .42), at(rbox(.035, .3, .44, cw), -.555, .71), ...[1, -1].flatMap(s => [at(rbox(.032, .40, .032, cl), -.14, .2, s * .2), at(rbox(.032, .86, .032, cl), -.555, .43, s * .2)]));
    put('books', ...[1, -1].flatMap(s => { const a = at(rbox(.15, .018, .13, '#e4572e'), -.035, .009, s * .155), b = at(rbox(.14, .016, .12, '#2f6fb7'), -.04, .026, s * .155); a.rotation.y = b.rotation.y = -s * .25; return [a, b]; }));
    const iron = mat('#2f2a3d', .45), ring = mat('#f0183c', .6), bell = put('bell');
    const prof = [[0, -.205], [.055, -.205], [.085, -.18], [.1, -.135], [.092, -.085], [.065, -.052], [.03, -.04], [0, -.038]].map(p => new T.Vector2(...p));
    const body = new T.Mesh(new T.LatheGeometry(prof, 28), iron), band = new T.Mesh(new T.TorusGeometry(.0985, .006, 10, 32), ring); band.rotation.x = Math.PI / 2; band.position.y = -.128;
    const path = new T.CatmullRomCurve3([V(0, -.07, .058), V(0, -.03, .07), V(0, .006, .056), V(0, .012, 0), V(0, .006, -.056), V(0, -.03, -.07), V(0, -.07, -.058)]);
    const handle = new T.Mesh(new T.TubeGeometry(path, 30, .0155, 12), iron); [body, handle].forEach(m => m.castShadow = true); bell.add(body, band, handle);
    const s = put('strap'); s.userData.r = [0, 1].map(() => { const m = new T.Mesh(new T.CylinderGeometry(.009, .009, 1, 8), mat('#2f6fb7')); m.castShadow = true; s.add(m); return m; });
    const loop = new T.Mesh(new T.BoxGeometry(.035, .012, .1), mat('#2f6fb7')); s.add(loop); s.userData.loop = loop;
    return o;
  }

  /* ---------- pose blending and solving ---------- */
  function mix(a, b, t) {
    if (typeof a === 'number') return a + (b - a) * t;
    if (Array.isArray(a)) return a.map((v, i) => v + ((b[i] ?? v) - v) * t);
    const o = {}; for (const k in a) o[k] = b[k] === undefined ? a[k] : mix(a[k], b[k], t); return o;
  }
  function poseAt(ex, t) {
    const f = ex.fr; t = ((t % ex.T) + ex.T) % ex.T; let i = 0; while (i < f.length - 2 && f[i + 1][0] <= t) i++;
    return mix(f[i][1], f[i + 1][1], ease(clamp((t - f[i][0]) / (f[i + 1][0] - f[i][0]), 0, 1)));
  }
  function solve(F, PR, ex, po) {
    const a3 = a => V(a[0], a[1], a[2]), G = ex.grp;
    F.g.rotation.order = 'ZYX'; F.g.rotation.set(G ? Math.PI / 2 : 0, 0, G ? G.rz * D : 0); F.g.position.y = G ? G.y : 0;
    // spine curve, 2D
    const step = .005, S0 = -.115, pts = [], up = s => { const l = po.lean + po.flex * ease(clamp((s - .05) / .33, 0, 1)); return l * D; };
    let x = po.p[0], y = po.p[1]; const fwd = [], at = s => pts[clamp(Math.round((s - S0) / step), 0, pts.length - 1)];
    const n0 = Math.round(-S0 / step); for (let i = n0; i > 0; i--) { x -= Math.sin(up(S0 + i * step)) * step; y -= Math.cos(up(S0 + i * step)) * step; }
    for (let s = S0; s <= .62; s += step) { const l = up(s) + (s > .5 ? po.neck * D * (s - .5) / .1 : 0); pts.push([x, y, l]); x += Math.sin(l) * step; y += Math.cos(l) * step; }
    const pos = F.torso.geometry.attributes.position;
    SS.forEach((s, i) => {
      const [w, d, o] = F.rings[i], [cx, cy, l] = at(s), fx = Math.cos(l), fy = -Math.sin(l);
      for (let j = 0; j < N; j++) { const a = j / N * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), q = v => Math.sign(v) * Math.pow(Math.abs(v), .88), r = o + q(ca) * d; pos.setXYZ(i * N + j, cx + fx * r, cy + fy * r, q(sa) * w); }
    });
    pos.needsUpdate = true; const g = F.torso.geometry; g.computeVertexNormals(); const nn = g.attributes.normal;
    for (const c of CUT) { const i = SS.findIndex(s => s > c) - 1; for (let j = 0; j < N; j++) { const a = i * N + j, b = a + N, v = V(nn.getX(a) + nn.getX(b), nn.getY(a) + nn.getY(b), nn.getZ(a) + nn.getZ(b)).normalize(); nn.setXYZ(a, v.x, v.y, v.z); nn.setXYZ(b, v.x, v.y, v.z); } }
    // head
    const nk = at(.585), hl = nk[2] + (po.neck * .25 + (po.nod || 0)) * D; F.head.position.set(nk[0] + Math.sin(hl) * .078 + Math.cos(hl) * .012, nk[1] + Math.cos(hl) * .078 - Math.sin(hl) * .012, 0); F.head.rotation.set(0, 0, -hl);
    // legs
    const hipL = po.lean * D;
    for (const [k, s] of [['R', 1], ['L', -1]]) {
      const o = F.limb[k], q = po[k], h = V(po.p[0], po.p[1], s * HIP), r = ik(h, a3(q.a), THIGH, SHIN, a3(q.k));
      const tf = r.front.clone(); bone(o.thigh, h, r.mid, tf); bone(o.shorts, h, r.mid, tf); bone(o.shin, r.mid, r.end, tf);
      o.foot.position.copy(r.end);
      if (ex.rel) { const yy = r.mid.clone().sub(r.end).normalize(), xx = tf.clone().addScaledVector(yy, -tf.dot(yy)).normalize(); M4.makeBasis(xx, yy, xx.clone().cross(yy)); o.foot.quaternion.setFromRotationMatrix(M4); }
      else { o.foot.rotation.order = 'YZX'; o.foot.rotation.set(0, -q.y * D, q.f * D); }
      o.ankle = r.end;
    }
    // arms
    const sh = at(.425), ch = at(.33), wr = {};
    for (const [k, s] of [['R', 1], ['L', -1]]) {
      const o = F.limb[k], S = V(sh[0], sh[1], s * SHO); let h = a3(po[k === 'R' ? 'rh' : 'lh'] || [0, 0, 0]), e = a3(po[k === 'R' ? 're' : 'le'] || [0, -1, 0]);
      const local = (b, f, u, z) => V(b[0] + Math.cos(b[2]) * f + Math.sin(b[2]) * u, b[1] - Math.sin(b[2]) * f + Math.cos(b[2]) * u, z);
      if (ex.mode === 'hips') { h = local(at(.06), .03, 0, s * .2); e = V(-1, 0, s * .9); }
      if (ex.mode === 'headhold') { h = local(at(.585), -.07, .09, s * .075); e = V(.9, .1, s * .9); }
      if (ex.mode === 'goblet') { h = local(ch, .185, .01, s * .075); e = V(.1, -1, s * .35); }
      const r = ik(S, h, UARM, FARM, e); bone(o.uarm, S, r.mid, r.front); bone(o.sleeve, S, r.mid, r.front); bone(o.farm, r.mid, r.end, r.front);
      o.hand.position.copy(r.end); wr[k] = r.end;
      const dir = ex.mode === 'floor' && r.end.y < .12 ? V(1, -.12, 0) : ex.mode === 'wall' ? V(.12, 1, 0) : ex.mode === 'hips' ? V(.75, -.5, -s * .25) : ex.mode === 'goblet' ? V(.3, .7, -s * .5) : ex.mode === 'headhold' ? V(-.35, .2, -s) : r.end.clone().sub(r.mid);
      const pl = ex.mode === 'floor' ? V(0, 1, 0) : ex.mode === 'wall' ? V(-1, 0, 0) : V(0, 0, -s);
      bone(o.hand, r.end, r.end.clone().add(dir), pl);
    }
    // moving props
    const m = wr.R.clone().add(wr.L).multiplyScalar(.5);
    if (PR.bell.visible) { if (ex.mode === 'goblet') { PR.bell.position.copy(m).add(V(.0, .055, 0)); PR.bell.rotation.set(0, 0, -at(.33)[2] * .5); } else { PR.bell.position.copy(m).add(V(0, -.085, 0)); PR.bell.rotation.set(0, 0, 0); } }
    if (PR.strap.visible) {
      const ft = F.limb.R.foot, c = z => ft.localToWorld(V(.075, -.082, z)); F.g.updateMatrixWorld(true);
      const inv = F.g.matrixWorld.clone().invert();
      [[wr.R, .042], [wr.L, -.042]].forEach(([w, z], i) => { const b = c(z).applyMatrix4(inv), a = w.clone().add(b.clone().sub(w).normalize().multiplyScalar(-.05)), c1 = PR.strap.userData.r[i]; c1.position.copy(a).add(b).multiplyScalar(.5); c1.scale.y = a.distanceTo(b); c1.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); });
      const lp = PR.strap.userData.loop; lp.position.copy(c(0).applyMatrix4(inv)); lp.quaternion.copy(ft.quaternion);
    }
  }
  function heat(F, h) {
    const on = (n, k) => Math.max(h[n + k] || 0, h[n + 'B'] || 0);
    for (const [k, s] of [['R', 1], ['L', -1]]) {
      const o = F.limb[k], q = on('quad', k), m = on('ham', k), a = on('add', k), f = on('hipflex', k), g = on('glute', k), c = on('calf', k);
      const w = (x, z, t) => Math.max(q * face(x) * bump(t, .14, .86), m * face(-x) * bump(t, .1, .9), a * face(-s * z) * bump(t, .02, .78), f * face(x) * bump(t, -.2, .42, .2), g * face(-x) * bump(t, -.3, .12, .16));
      paint(o.thigh, w); paint(o.shorts, w); paint(o.shin, (x, z, t) => c * face(-x) * bump(t, .05, .85, .16)); paint(o.foot.isMesh ? o.foot : o.uarm); paint(o.sleeve); paint(o.farm);
    }
    const c = F.torso.geometry.attributes.color, hot = C(COL.hot), B = [C(COL.shorts), C(COL.shirt), C(COL.skin)], k = new T.Color();
    SS.forEach((s, i) => { for (let j = 0; j < N; j++) {
      const a = j / N * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a), sd = z > 0 ? 'R' : 'L', mid = ease(clamp(Math.abs(z) / .3, 0, 1));
      const w = Math.max((h.abs || 0) * face(x) * bump(s, .07, .31, .07), (h.back || 0) * face(-x) * (Math.abs(z) < .8 ? 1 : 0) * bump(s, .05, .36, .07), on('glute', sd) * face(-x) * mid * bump(s, -.14, .055, .06), on('hipflex', sd) * face(x) * mid * bump(s, -.14, .05, .07),
        (h.up || 0) * face(-x) * bump(s, .24, .45, .08), (h.neck || 0) * bump(s, .49, .7, .04), (h.side || 0) * ease(clamp((z + .1) / .7, 0, 1)) * bump(s, .0, .33, .08));
      k.copy(B[s < CUT[0] ? 0 : s < CUT[1] ? 1 : 2]).lerp(hot, clamp(w, 0, 1)); c.setXYZ(i * N + j, k.r, k.g, k.b);
    } }); c.needsUpdate = true;
  }

  /* ---------- stage ---------- */
  function stage(canvas) {
    const R = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: false }); R.outputEncoding = T.sRGBEncoding; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
    const sc = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, .1, 30), root = new T.Group(); sc.add(root);
    sc.add(new T.HemisphereLight(0xffffff, 0xd8c4b8, .72)); const sun = new T.DirectionalLight(0xfff4e6, .78); sun.position.set(1.2, 3.4, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02;
    Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.9, bottom: -1.3, near: .5, far: 8 }); sc.add(sun); const rim = new T.DirectionalLight(0xffffff, .25); rim.position.set(-2, 1.5, -2); sc.add(rim);
    const matM = mat('#3a7d8c', .95), shp = new T.Shape(), W = 1.02, H = .4, r = .05; shp.moveTo(-W + r, -H); shp.lineTo(W - r, -H); shp.quadraticCurveTo(W, -H, W, -H + r); shp.lineTo(W, H - r); shp.quadraticCurveTo(W, H, W - r, H); shp.lineTo(-W + r, H); shp.quadraticCurveTo(-W, H, -W, H - r); shp.lineTo(-W, -H + r); shp.quadraticCurveTo(-W, -H, -W + r, -H);
    const rug = new T.Mesh(new T.ExtrudeGeometry(shp, { depth: .012, bevelEnabled: false }), matM); rug.rotation.x = -Math.PI / 2; rug.position.y = -.013; rug.receiveShadow = true; root.add(rug);
    const fl = new T.Mesh(new T.PlaneGeometry(12, 12), new T.ShadowMaterial({ opacity: .2 })); fl.rotation.x = -Math.PI / 2; fl.position.y = -.014; fl.receiveShadow = true; sc.add(fl);
    const F = build(), PR = props(); root.add(F.g); Object.values(PR).forEach(p => root.add(p));
    let id = null, spin = 0, cur = null, w = 0, h = 0, flip = false;
    function set(n, mirror) { const ex = EX[n]; if (n !== id) { heat(F, ex.heat); for (const k in PR) PR[k].visible = (ex.props || []).includes(k); rug.scale.y = n === 'adductor' || n === 'ninety' ? 1.9 : 1; } id = n; flip = !!mirror; root.scale.set(mirror && ex.flipX ? -1 : 1, 1, mirror && !ex.flipX ? -1 : 1); }
    function aim(c, asp, k) { // c: azimuth, elevation, centre x, centre y, width, height to fit
      cur = cur && k < 1 ? cur.map((v, i) => v + (c[i] - v) * k) : c.slice(); const [az, el, tx, ty, fw, fh] = cur, t = Math.tan(13 * D), d = Math.max(fh / 2 / t, fw / 2 / (t * asp)) * 1.1 + .35, a = (az + spin) * D, e = el * D;
      cam.aspect = asp; cam.position.set(tx + Math.sin(a) * Math.cos(e) * d, ty + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d); cam.lookAt(tx, ty, 0); cam.updateProjectionMatrix();
    }
    const size = (a, b, dpr) => { R.setPixelRatio(dpr); R.setSize(a, b, false); };
    return {
      set, turn: d => { spin += d; }, reset: () => { spin = 0; }, mat: c => matM.color.copy(C(c)), get spin() { return spin; },
      draw(t, snapCam) { const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2); if (!r.width) return; if (Math.abs(r.width - w) > .5 || Math.abs(r.height - h) > .5) { w = r.width; h = r.height; size(w, h, dpr); } solve(F, PR, EX[id], poseAt(EX[id], t)); aim(EX[id].cam, w / h, snapCam ? 1 : .12); R.render(sc, cam); },
      snap(cv, n, t, matCol) { // still picture of one moment, for lists
        const keep = [id, flip, spin, cur, matM.color.clone()]; set(n, false); if (matCol) matM.color.copy(C(matCol)); spin = 0; cur = null; size(cv.width, cv.height, 1); w = 0; solve(F, PR, EX[n], poseAt(EX[n], t)); aim(EX[n].cam, cv.width / cv.height, 1); R.render(sc, cam);
        const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(canvas, 0, 0, cv.width, cv.height); spin = keep[2]; cur = keep[3]; matM.color.copy(keep[4]); if (keep[0]) set(keep[0], keep[1]);
      }
    };
  }
  window.Fig = { EX, stage };
})();
