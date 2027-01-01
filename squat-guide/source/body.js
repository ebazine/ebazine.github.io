/* ---------- body ---------- */
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const TH = -72;
const HOT = new T.Color('#ff1f3d'), BLINK = { value: 0 };
function basis(from, to, fwd) { // y axis runs to->from, x axis is the front of the limb
  const y = from.clone().sub(to).normalize(), x = fwd.clone().addScaledVector(y, -fwd.dot(y)).normalize();
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, x.clone().cross(y)));
}
const swing = (a, b) => new T.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
function ik(a, b, l1, l2, pole) {
  const d = b.clone().sub(a), n = clamp(d.length(), Math.abs(l1 - l2) + .01, l1 + l2 - .0012); d.normalize();
  const u = (l1 * l1 - l2 * l2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, l1 * l1 - u * u)), w = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return { mid: a.clone().addScaledVector(d, u).addScaledVector(w, h), end: a.clone().addScaledVector(d, n), front: w };
}
function mix(a, b, t) {
  if (typeof a === 'number') return a + (b - a) * t; if (typeof a === 'string') return a;
  if (Array.isArray(a)) return a.map((v, i) => v + ((b[i] ?? v) - v) * t);
  const o = {}; for (const k in a) o[k] = b[k] === undefined ? a[k] : mix(a[k], b[k], t); return o;
}
function poseAt(ex, t) {
  const f = ex.fr; t = ((t % ex.T) + ex.T) % ex.T; let i = 0; while (i < f.length - 2 && f[i + 1][0] <= t) i++;
  if (ex.spline) { // one flowing movement, no stop at each key pose
    const n = f.length - 1, a = f[i ? i - 1 : n - 1], b = f[i], c = f[i + 1], d = f[i + 2 <= n ? i + 2 : 1], ta = i ? a[0] : a[0] - ex.T, td = i + 2 <= n ? d[0] : d[0] + ex.T, h = c[0] - b[0], u = (t - b[0]) / h, u2 = u * u, u3 = u2 * u;
    const g = (w, x, y, z) => typeof x === 'number' ? (2 * u3 - 3 * u2 + 1) * x + (u3 - 2 * u2 + u) * h * (y - w) / (c[0] - ta) + (3 * u2 - 2 * u3) * y + (u3 - u2) * h * (z - x) / (td - b[0]) : Array.isArray(x) ? x.map((_, k) => g(w[k], x[k], y[k], z[k])) : typeof x === 'string' ? x : Object.fromEntries(Object.keys(x).map(k => [k, g(w[k], x[k], y[k], z[k])]));
    return g(a[1], b[1], c[1], d[1]);
  }
  return mix(f[i][1], f[i + 1][1], ease(clamp((t - f[i][0]) / (f[i + 1][0] - f[i][0]), 0, 1)));
}

let DATA = null;
async function load(base = '') {
  const [buf, tex] = await Promise.all([fetch(base + 'body.bin?v=6').then(r => { if (!r.ok) throw Error('body'); return r.arrayBuffer(); }).then(z => { const u = new Uint8Array(z), r = u[0] === 31 && u[1] === 139 ? gunzipSync(u) : u; return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength); }), new T.TextureLoader().loadAsync(base + 'skin.jpg?v=6')]);
  const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), K = { int16: Int16Array, int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array }, A = {};
  for (const [k, t, o, c] of h.a) A[k] = new K[t](buf.slice(4 + n + o, 4 + n + o + c * K[t].BYTES_PER_ELEMENT));
  tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const ix = Object.fromEntries(h.bones.map((b, i) => [b, i])), rest = h.rest.map(([a, b]) => [V(...a), V(...b)]);
  DATA = { A, h, ix, rest, tex };
}

// small tiling weave / grain textures, drawn once
function canvasTex(w, h, fn, rep, srgb) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; if (rep) t.repeat.set(...rep); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function skinMat(opts, kind) { // adds the working-muscle glow and the cut hems
  const m = new T.MeshPhysicalMaterial(opts), u = m.userData.u = { uHot: { value: HOT }, uPulse: { value: 1 }, uBlink: BLINK };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    const skin = kind === 'skin', vary = 'varying float vHeat;varying float vFld;varying float vAo;varying vec3 vRest;varying vec3 vExt;';
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float heat;attribute float fld;attribute float ao;attribute vec3 ext;uniform float uBlink;' + vary)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat=heat;vFld=fld*.0635;vAo=ao;vRest=position;vExt=ext;' + (skin ? 'transformed+=ext*(uBlink/8000.);' : ''));
    const noise = `float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float ridge(vec3 p){float a=n3(p)*2.-1.;return 1./(1.+9.*a*a);}
vec3 bumpN(vec3 N,vec3 sp,float h,float fd){vec3 sx=dFdx(sp),sy=dFdy(sp);vec2 dh=vec2(dFdx(h),dFdy(h));vec3 r1=cross(sy,N),r2=cross(N,sx);float det=dot(sx,r1)*fd;vec3 g=sign(det)*(dh.x*r1+dh.y*r2);return normalize(abs(det)*N-g);}`;
    const height = kind === 'skin' ? 'float bh=.00022*n3(vRest*420.)+.0006*n3(vRest*60.);'
      : kind === 'shirt' ? 'vec3 q=vRest+.05*vec3(n3(vRest*9.),n3(vRest*9.+7.),n3(vRest*9.+13.));float low=smoothstep(1.30,1.0,vRest.y);float slv=smoothstep(.15,.24,abs(vRest.z));float bh=.0052*pow(ridge(q*vec3(9.,17.,9.)),2.2)*(.25+.9*low+.5*slv)+.0022*ridge(q*vec3(20.,34.,20.)+3.)*(.3+low);'
      : 'vec3 q=vRest+.04*vec3(n3(vRest*11.),n3(vRest*11.+7.),n3(vRest*11.+13.));float bh=.0044*pow(ridge(q*vec3(12.,20.,12.)+5.),2.)+.0016*ridge(q*vec3(30.,44.,30.))+.0016*smoothstep(.9,1.,sin(vRest.z*420.))*smoothstep(.022,.016,abs(vFld-.0))*step(.95,vRest.y);';
    const cut = skin ? 'if(vFld>.034)discard;' : 'if(vFld<-.0015)discard;';
    const hem = skin ? '' : 'float st=smoothstep(.0008,.0,abs(vFld-.0125));float ed=smoothstep(.0035,.0,vFld);' + (kind === 'cloth' ? 'float sd=vExt.x/1000.;float sw=max(fwidth(sd),.0004);float stripe=smoothstep(.0125+sw,.0125-sw,sd);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.82,.85),stripe);' : 'float cb=smoothstep(.0115,.0105,vFld)*smoothstep(1.36,1.39,vRest.y);diffuseColor.rgb*=1.-.10*cb;') + 'diffuseColor.rgb*=1.-.30*st-.28*ed;if(!gl_FrontFacing)diffuseColor.rgb*=.45;diffuseColor.a=clamp(vFld/max(fwidth(vFld),1e-5)+.5,0.,1.);';
    const glow = kind === 'skin' ? ['.95', '.86'] : kind === 'shirt' ? ['.82', '.93'] : ['.92', '.93'];
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHot;uniform float uPulse;' + vary + noise)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + cut)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + hem + `float hh=smoothstep(.06,.9,vHeat)*uPulse;diffuseColor.rgb=mix(diffuseColor.rgb,uHot*${glow[0]},hh*${glow[1]});`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + height + 'normal=bumpN(normal,-vViewPosition,bh,faceDirection);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uHot*hh*.10;')
      .replace('#include <aomap_fragment>', `vec3 aoT=pow(vec3(clamp(vAo*1.04,0.,1.)),vec3(${skin ? '.85,1.1,1.2' : '1.'}));reflectedLight.indirectDiffuse*=aoT;reflectedLight.indirectSpecular*=vAo;reflectedLight.directDiffuse*=mix(vec3(.62),vec3(1.),aoT);reflectedLight.directSpecular*=mix(.4,1.,vAo);`);
  };
  m.customProgramCacheKey = () => kind; return m;
}

function build() {
  const { A, h, rest, ix, tex } = DATA, g = new T.Group(), f = { g, meshes: [], M: h.bones.map(() => new T.Matrix4()) };
  const bones = h.bones.map(() => { const b = new T.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; }); f.bones = bones;
  const skel = f.skel = new T.Skeleton(bones, bones.map(() => new T.Matrix4()));
  const add = (n, mat) => {
    const q = new T.BufferGeometry(), at = (k, a, s, nrm) => q.setAttribute(k, new T.BufferAttribute(a, s, nrm)), p = Float32Array.from(A[n + '.p'], v => v / 16000);
    at('position', p, 3); at('normal', A[n + '.n'], 3, true); at('uv', A[n + '.uv'], 2, true); at('skinIndex', A[n + '.si'], 4); at('skinWeight', A[n + '.sw'], 4, true); at('fld', A[n + '.f'], 1, true); at('ao', A[n + '.ao'], 1, true); at('ext', A[n + '.x'], 3, false); at('heat', new Uint8Array(p.length / 3), 1, true);
    q.setIndex(new T.BufferAttribute(A[n + '.i'], 1));
    const m = new T.SkinnedMesh(q, mat); m.bindMode = T.DetachedBindMode; m.bind(skel, new T.Matrix4()); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; g.add(m); f.meshes.push(m);
    const dm = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }); dm.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float fld;varying float vFld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFld=fld;'); s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vFld;\nvoid main() {\n' + (n === 'body' ? 'if(vFld*.0635>.034)discard;' : 'if(vFld<0.)discard;')); }; dm.customProgramCacheKey = () => 'd' + (n === 'body'); m.customDepthMaterial = dm;
    return m;
  };
  add('body', skinMat({ map: tex, roughness: .56, specularIntensity: .55, sheen: .25, sheenColor: new T.Color('#c98a66'), sheenRoughness: .5 }, 'skin'));
  add('shorts', skinMat({ color: '#2a2640', roughness: .8, sheen: .6, sheenColor: new T.Color('#6a628f'), sheenRoughness: .6, side: T.DoubleSide, alphaToCoverage: true }, 'cloth'));
  add('shirt', skinMat({ color: '#adb4bc', roughness: .88, sheen: .25, sheenColor: new T.Color('#ffffff'), sheenRoughness: .7, side: T.DoubleSide, alphaToCoverage: true }, 'shirt'));
  // eyes
  const et = canvasTex(128, 64, (c, w, hh) => { c.fillStyle = '#e9e2da'; c.fillRect(0, 0, w, hh); const x = w * .5, y = hh / 2; c.fillStyle = '#2c1a10'; c.beginPath(); c.ellipse(x, y, 11, 11, 0, 0, 7); c.fill(); c.fillStyle = '#4a2c19'; c.beginPath(); c.ellipse(x, y, 8.5, 8.5, 0, 0, 7); c.fill(); c.fillStyle = '#0a0605'; c.beginPath(); c.arc(x, y, 4.6, 0, 7); c.fill(); }, null, true);
  f.eyes = ['R', 'L'].map(s => { const m = new T.Mesh(new T.SphereGeometry(.0142, 24, 16), new T.MeshPhysicalMaterial({ map: et, roughness: .12, clearcoat: 1 })); m.matrixAutoUpdate = false; m.userData.at = V(...h.eye[s][0]); g.add(m); return m; });
  // rest frames
  f.Q = {}; const hd = n => rest[ix[n]][0], tl = n => rest[ix[n]][1]; f.hd = hd;
  f.len = {};
  for (const s of ['R', 'L']) {
    const k = '.' + s, hip = hd('upperleg01' + k), kn = hd('lowerleg01' + k), an = hd('foot' + k), sh = hd('upperarm01' + k), el = hd('lowerarm01' + k), wr = hd('wrist' + k);
    const ep = el.clone().sub(sh.clone().lerp(wr, .5)); ep.x -= .02;
    f.Q['th' + s] = basis(hip, kn, X); f.Q['sn' + s] = basis(kn, an, X); f.Q['ua' + s] = basis(sh, el, ep); f.Q['fa' + s] = basis(el, wr, ep);
    f.len[s] = [THIGH / hip.distanceTo(kn), SHIN / kn.distanceTo(an), UARM / sh.distanceTo(el), FARM / el.distanceTo(wr)];
    const dir = hd('finger3-1' + k).sub ? hd('finger3-1' + k).clone().sub(wr).normalize() : 0, across = hd('finger2-1' + k).clone().sub(hd('finger5-1' + k)); // little finger to index
    const palm = across.clone().cross(dir).multiplyScalar(s === 'R' ? 1 : -1).normalize(); f.Q['palm' + s] = palm; f.Q['dir' + s] = dir;
    f.Q['hd' + s] = basis(wr, wr.clone().add(dir), palm); f.Q['fp' + s] = basis(el, wr, palm);
  }
  f.spine = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'neck02', 'neck03', 'head'];
  return f;
}

/* ---------- props ---------- */
function props() {
  const o = {}, put = (n, ...m) => { const g = new T.Group(); m.forEach(x => g.add(x)); o[n] = g; return g; }, at = (m, x, y, z = 0) => (m.position.set(x, y, z), m);
  const grain = (base, dark, n = 90) => canvasTex(512, 512, (c, w, h) => { c.fillStyle = base; c.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { const y = rnd() * h, a = 3 + rnd() * 9, p = rnd() * 6; c.strokeStyle = dark; c.globalAlpha = .04 + rnd() * .13; c.lineWidth = .6 + rnd() * 2.2; c.beginPath(); for (let x = 0; x <= w; x += 16) c.lineTo(x, y + Math.sin(x / w * 2 * Math.PI + p) * a * .6); c.stroke(); } }, null, true);
  const birch = new T.MeshStandardMaterial({ map: grain('#dcb583', '#8a5a2c'), roughness: .62 }), oak = new T.MeshStandardMaterial({ map: grain('#b9814e', '#5a3212', 130), roughness: .5 });
  const edge = new T.MeshStandardMaterial({ map: canvasTex(64, 64, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#a87845' : '#e0bd8e'; c.fillRect(0, i * 8, w, 8); } }, [1, 1], true), roughness: .7 });
  const paint = new T.MeshStandardMaterial({ color: '#f3efe9', roughness: .85 }), trim = new T.MeshStandardMaterial({ color: '#ffffff', roughness: .45 }), steel = new T.MeshStandardMaterial({ color: '#2c2b33', roughness: .38, metalness: .85 });
  const box = (w, h, d, m, r = .006) => { const q = new T.Mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m); q.castShadow = q.receiveShadow = true; return q; };
  const cyl = (a, b, r, m, r2 = r) => { const q = new T.Mesh(new T.CylinderGeometry(r2, r, a.distanceTo(b), 20), m); q.position.copy(a).add(b).multiplyScalar(.5); q.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize()); q.castShadow = q.receiveShadow = true; return q; };
  put('wall', at(box(.07, 1.5, 1.05, paint), .655, .75), at(box(.022, .11, 1.05, trim, .004), .611, .055));
  put('post', at(box(.10, 1.62, .09, trim), .66, .81), at(box(.13, 1.62, .03, trim), .66, .81, .055), at(box(.13, 1.62, .03, trim), .66, .81, -.055), at(box(.15, .05, .17, trim), .66, .025));
  const plyo = (h, x) => { const t = .022, w = .42, d = .56, g = []; g.push(at(box(w, t, d, birch), x, h - t / 2)); for (const s of [1, -1]) { g.push(at(box(w, h - t, t, birch), x, (h - t) / 2, s * (d / 2 - t / 2))); g.push(at(box(t, h - t, d - 2 * t, birch), x + s * (w / 2 - t / 2), (h - t) / 2)); } const hole = new T.MeshStandardMaterial({ color: '#4b2f18', roughness: 1 }); for (const s of [1, -1]) { const m = box(.13, .036, .003, hole, .0014); g.push(at(m, x, h * .72, s * d / 2)); } return g; };
  put('box', ...plyo(.42, -.475)); put('bench', ...plyo(.535, .505)); put('highbox', ...plyo(.535, -.475));
  // chair: curved oak seat and back on a steel frame
  const curve = (w, h, t, bend, m) => { const q = new RoundedBoxGeometry(t, h, w, 4, t * .45), a = q.attributes.position; const gg = new T.BoxGeometry(t, h, w, 1, 6, 24), b = gg.attributes.position; for (let i = 0; i < b.count; i++) { const z = b.getZ(i), y = b.getY(i), e = Math.pow(Math.abs(z) / (w / 2), 6) * .03; b.setX(i, b.getX(i) + bend * (z * z) / (w * w / 4)); b.setY(i, y * (1 - e * 2)); } gg.computeVertexNormals(); const r = new T.Mesh(gg, m); r.castShadow = r.receiveShadow = true; return r; };
  const seat = curve(.45, .43, .02, .012, oak); seat.rotation.z = Math.PI / 2; const back = curve(.43, .24, .018, .035, oak); back.rotation.z = .07;
  const legs = []; for (const s of [1, -1]) { legs.push(cyl(V(-.15, .42, s * .18), V(-.115, .004, s * .205), .0125, steel), cyl(V(-.505, .42, s * .18), V(-.575, .004, s * .205), .0125, steel), cyl(V(-.505, .42, s * .18), V(-.535, .84, s * .165), .0125, steel), cyl(V(-.15, .42, s * .18), V(-.505, .42, s * .18), .0115, steel)); } legs.push(cyl(V(-.17, .415, .18), V(-.17, .415, -.18), .0105, steel), cyl(V(-.49, .415, .18), V(-.49, .415, -.18), .0105, steel));
  put('chair', at(seat, -.33, .433), at(back, -.528, .755), ...legs);
  const bk = (w, h, d, c, x, y, z, r) => { const cv = new T.MeshStandardMaterial({ color: c, roughness: .6 }), pg = new T.MeshStandardMaterial({ color: '#f2ead9', roughness: .95 }), g = new T.Group(); g.add(at(box(w, .0025, d, cv, .001), 0, h / 2 - .00125), at(box(w, .0025, d, cv, .001), 0, -h / 2 + .00125), at(box(w * .96, h - .005, d * .96, pg, .001), 0, 0), at(box(.003, h, d, cv, .001), -w / 2, 0)); g.position.set(x, y, z); g.rotation.y = r; return g; };
  put('books', ...[1, -1].flatMap(s => [bk(.17, .017, .13, '#c8402a', -.035, .0085, s * .165, -s * .22), bk(.155, .014, .12, '#265f9e', -.04, .024, s * .165, -s * .3)]));
  const iron = new T.MeshPhysicalMaterial({ color: '#26252c', roughness: .5, metalness: .55, clearcoat: .25, clearcoatRoughness: .5 }), bell = put('bell');
  const prof = smoothProfile([[0, -.212], [.05, -.212], [.066, -.206], [.092, -.172], [.1005, -.132], [.094, -.092], [.072, -.060], [.046, -.044], [0, -.038]], 40);
  const body = new T.Mesh(new T.LatheGeometry(prof, 48), iron), band = new T.Mesh(new T.TorusGeometry(.0995, .0045, 12, 56), new T.MeshStandardMaterial({ color: '#e23b4e', roughness: .5 })); band.rotation.x = Math.PI / 2; band.position.y = -.128;
  const path = new T.CatmullRomCurve3([V(0, -.078, .050), V(0, -.045, .068), V(0, -.012, .064), V(0, .008, .040), V(0, .012, 0), V(0, .008, -.040), V(0, -.012, -.064), V(0, -.045, -.068), V(0, -.078, -.050)]);
  const handle = new T.Mesh(new T.TubeGeometry(path, 60, .0158, 18), iron); [body, handle].forEach(m => { m.castShadow = true; m.receiveShadow = true; }); bell.add(body, band, handle);
  const webb = new T.MeshStandardMaterial({ color: '#2d6fb3', roughness: .8 }), s = put('strap'); s.userData.r = [0, 1].map(() => { const m = new T.Mesh(new T.BoxGeometry(.004, 1, .026), webb); m.castShadow = true; s.add(m); return m; }); const loop = new T.Mesh(new T.BoxGeometry(.03, .005, .1), webb); s.add(loop); s.userData.loop = loop;
  // foam roller, loop band and long band
  const foam = new T.MeshStandardMaterial({ color: '#3b4a63', roughness: .9, bumpMap: canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#444'; c.fillRect(0, 0, w, h); c.fillStyle = '#ccc'; for (let i = 0; i < 4; i++) { c.fillRect(i * 32 + 4, 0, 22, 52); c.fillRect(i * 32 + 4, 64, 22, 52); } }, [5, 5]), bumpScale: 2.2 }), core = new T.MeshStandardMaterial({ color: '#e98a3a', roughness: .6 });
  const ro = new T.Group(), rc = new T.Mesh(new T.CylinderGeometry(.07, .07, .46, 56, 1, true), foam), ends = [1, -1].map(s => { const e = new T.Mesh(new T.RingGeometry(.044, .07, 48), foam), i = new T.Mesh(new T.CylinderGeometry(.046, .046, .01, 40), core); e.position.y = s * .23; e.rotation.x = -s * Math.PI / 2; i.position.y = s * .224; return [e, i]; }).flat();
  rc.castShadow = rc.receiveShadow = true; ro.add(rc, ...ends); ro.rotation.x = Math.PI / 2; const rg = put('roller', ro); rg.userData.roll = ro; rg.position.y = .07;
  const rub = new T.MeshPhysicalMaterial({ color: '#0fa08f', roughness: .55, sheen: .4, side: T.DoubleSide }), N2 = 64, lg = new T.BufferGeometry(), li = []; lg.setAttribute('position', new T.BufferAttribute(new Float32Array((N2 + 1) * 6), 3)); for (let i = 0; i < N2; i++) li.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); lg.setIndex(li);
  const lm = new T.Mesh(lg, rub); lm.frustumCulled = false; lm.castShadow = true; put('loop', lm).userData.m = lm;
  const lb = put('long'); lb.userData.r = [0, 1].map(() => { const m = new T.Mesh(new T.BoxGeometry(.03, 1, .004), rub); m.castShadow = true; lb.add(m); return m; }); const under = new T.Mesh(new T.BoxGeometry(.03, .004, .36), rub); lb.add(under); lb.userData.u = under;
  const c2 = put('chair2', ...o.chair.children.map(m => m.clone())); c2.rotation.y = Math.PI; c2.position.x = .075;
  return o;
}
function smoothProfile(p, n) { const c = new T.CatmullRomCurve3(p.map(q => V(q[0], q[1], 0)), false, 'centripetal'), o = []; for (let i = 0; i <= n; i++) { const q = c.getPoint(i / n); o.push(new T.Vector2(Math.max(0, q.x), q.y)); } o[0].x = o[n].x = 0; return o; }

/* ---------- solving a pose ---------- */
const one = V(1, 1, 1), M1 = new T.Matrix4(), M2 = new T.Matrix4();
function place(F, name, pos, q, q0, r0, k = 1) { // posed frame times inverse rest frame, stretched k along the bone
  const m = F.M[DATA.ix[name]]; m.compose(pos, q, V(1, k, 1)); M1.compose(r0, q0, one).invert(); m.multiply(M1);
}
function rigid(F, name, q, r0, pos) { place(F, name, pos, q, IDQ, r0); }
const IDQ = new T.Quaternion();
function solve(F, PR, ex, po, t) {
  const a3 = a => V(a[0], a[1], a[2] || 0), G = ex.grp, hd = F.hd, N = {};
  F.g.rotation.order = 'ZYX'; F.g.rotation.set(G ? (G.rx || 1) * Math.PI / 2 : 0, 0, G ? G.rz * D : 0); F.g.position.y = G ? G.y : 0;
  const Rz = a => new T.Quaternion().setFromAxisAngle(Z, a), Rx = a => new T.Quaternion().setFromAxisAngle(X, a);
  const rot = (l, b) => Rz(-l * D).multiply(Rx(b * D)), P0 = a3(po.p), hipH = hd('pelvis').clone();
  const Rp = rot(po.lean, po.roll); rigid(F, 'pelvis', Rp, hipH, P0);
  const fk = (q, p, r, c) => c.clone().sub(r).applyQuaternion(q).add(p);
  // spine: every vertebra group turns a little more than the one below it
  let pq = Rp, pp = P0, pr = hipH; const br = .4 * Math.sin((t || 0) * 1.35);
  F.spine.forEach((n, i) => {
    const r = hd(n), s = r.y - hipH.y, e = ease(clamp((s + .02) / .36, 0, 1)), nk = i < 5 ? 0 : i === 8 ? 1 : (i - 4) / 4;
    const q = rot(po.lean + po.flex * e + po.neck * nk + (i === 8 ? po.neck * .25 + po.nod : 0) - (i === 4 ? br : 0), po.roll + po.side * e + po.tip * nk), p = fk(pq, pp, pr, r);
    rigid(F, n, q, r, p); N[n] = { q, p, r }; pq = q; pp = p; pr = r;
  });
  const hM = F.M[DATA.ix.head]; F.eyes.forEach(m => { m.matrix.copy(hM).multiply(M2.makeTranslation(m.userData.at.x - .0005, m.userData.at.y, m.userData.at.z)); });
  F.ank = {};
  for (const [k, s] of [['R', 1], ['L', -1]]) {
    const K = '.' + k, q = po[k], h0 = hd('upperleg01' + K), kn0 = hd('lowerleg01' + K), an0 = hd('foot' + K), h = fk(Rp, P0, hipH, h0);
    const A = a3(q.a), r = ik(h, A, THIGH, SHIN, a3(q.k)), L = F.len[k];
    const qt = basis(h, r.mid, r.front), qs = basis(r.mid, r.end, r.front), Qt = F.Q['th' + k], Qs = F.Q['sn' + k];
    const d0 = kn0.clone().sub(h0).applyQuaternion(Rp), sw = swing(d0, r.mid.clone().sub(h)).multiply(Rp).multiply(Qt), q1 = sw.slerp(qt, .55);
    place(F, 'upperleg01' + K, h, q1, Qt, h0, L[0]);
    const u2 = hd('upperleg02' + K), f2 = u2.distanceTo(h0) / kn0.distanceTo(h0); place(F, 'upperleg02' + K, h, qt, Qt, h0, L[0]);
    place(F, 'lowerleg01' + K, r.mid, qs, Qs, kn0, L[1]); place(F, 'lowerleg02' + K, r.mid, qs, Qs, kn0, L[1]);
    let qf, f = q.f; if (f > 260) f -= 360; else if (f >= 179) f = Math.max(f, 204);
    if (ex.rel === 1 || ex.rel === k) qf = qs.clone().multiply(Qs.clone().invert()).multiply(Rz(-(ex.point || 0) * D)); else qf = new T.Quaternion().setFromAxisAngle(Y, -q.y * D).multiply(Rz(f * D));
    rigid(F, 'foot' + K, qf, an0, r.end); const t0 = hd('toes' + K), tp = fk(qf, r.end, an0, t0);
    const bend = ex.rel !== 1 && ex.rel !== k && f < -.5 && f > -75; rigid(F, 'toes' + K, bend ? new T.Quaternion().setFromAxisAngle(Y, -q.y * D) : qf, t0, tp); F.ank[k] = { p: r.end, q: qf, r: an0, h, kn: r.mid };
  }
  // arms: the collarbone follows the arm a little, then the arm is solved
  const wr = {}, S1 = N.spine01, hdN = N.head, md = ex.mode;
  for (const [k, s] of [['R', 1], ['L', -1]]) {
    const K = '.' + k, c0 = hd('clavicle' + K), s0 = hd('upperarm01' + K), e0 = hd('lowerarm01' + K), w0 = hd('wrist' + K), cp = fk(S1.q, S1.p, S1.r, c0);
    const loc = (n, f, u, z) => V(f, u, z).applyQuaternion(N[n].q).add(N[n].p);
    let h = a3(po[k === 'R' ? 'rh' : 'lh'] || [0, 0, 0]), e = a3(po[k === 'R' ? 're' : 'le'] || [0, -1, 0]);
    const own = (k === 'R' ? po.rm : po.lm) || md;
    if (own === 'hips') { h = V(.045, .075, s * .178).applyQuaternion(Rp).add(P0); e = V(-1, .1, s * 1.1); }
    if (own === 'goblet') { h = loc('spine02', .262, .135, s * .066); e = V(.1, -1, s * .35); }
    if (own === 'headhold') { h = loc('head', -.095, .045, s * .088); e = V(.75, .25, s * 1); }
    const sp0 = fk(S1.q, S1.p, S1.r, s0); if (ex.lock && k === 'R') h = sp0.clone().add(V(0, .6, 0)); const want = h.clone().sub(sp0), inv = S1.q.clone().invert(), lw = want.clone().applyQuaternion(inv).normalize();
    const up = clamp((lw.y + .35) / 1.35, 0, 1), fw = clamp(lw.x, -.4, 1) * clamp(want.length() / .5, .3, 1), cq = S1.q.clone().multiply(new T.Quaternion().setFromAxisAngle(X, -s * (up * 34 - 9) * D)).multiply(new T.Quaternion().setFromAxisAngle(Y, s * fw * 15 * D));
    rigid(F, 'clavicle' + K, cq, c0, cp); const S = fk(cq, cp, c0, s0), r = ik(S, h, UARM, FARM, e), L = F.len[k]; wr[k] = r.end;
    const qu = basis(S, r.mid, r.front), qf = basis(r.mid, r.end, r.front), Qu = F.Q['ua' + k], Qf = F.Q['fa' + k];
    const d0 = e0.clone().sub(s0).applyQuaternion(cq), sw = swing(d0, r.mid.clone().sub(S)).multiply(cq).multiply(Qu).slerp(qu, .5), sh1 = cq.clone().multiply(Qu).slerp(sw, .78);
    place(F, 'upperarm01' + K, S, sh1, Qu, s0, L[2]); place(F, 'upperarm02' + K, S, sw.clone().slerp(qu, .7), Qu, s0, L[2]);
    // hand direction and palm
    const fd = r.end.clone().sub(r.mid).normalize(); let dir = fd.clone(), pn = V(0, 0, -s), curl = 14, th = 0;
    if (own === 'floor') { const u = ease(clamp((r.end.y - .08) / .16, 0, 1)); dir = V(1, -.02, s * .06).lerp(fd, u); pn = V(0, -1, 0).lerp(V(0, -.15, -s), u); curl = -3 + 8 * u; }
    else if (own === 'prop') { dir = V(1, -.04, 0); pn = V(0, -1, 0); curl = 2; }
    else if (own === 'row' || own === 'suit') { dir = fd.clone().lerp(V(0, -1, 0), .55).normalize(); pn = V(0, 0, -s); curl = 64; th = 1; }
    else if (own === 'press') { const u = ease(clamp((r.end.y - S.y + .06) / .4, 0, 1)); dir = fd.clone().lerp(V(0, 1, 0), .35).normalize(); pn = V(.15 + .85 * u, 0, -s * (1 - u * .8)).normalize(); curl = 64; th = 1; }
    else if (own === 'pillow') { dir = fd; pn = V(0, 0, 1); curl = 8; }
    else if (own === 'front') { dir = V(.6, .6, -.2); pn = V(0, .1, -1); curl = 4; }
    else if (own === 'back') { dir = V(fd.x, -.03, fd.z); pn = V(0, -1, 0); curl = 0; }
    else if (own === 'lap') { dir = V(1, -.1, 0); pn = V(0, -1, 0); curl = 10; }
    else if (own === 'wall') { dir = V(.05, 1, s * .05); pn = V(1, 0, 0); curl = -3; }
    else if (own === 'hips') { dir = V(.72, -.62, -s * .12).applyQuaternion(Rp); pn = V(-.1, -.1, -s).applyQuaternion(Rp); curl = 10; }
    else if (own === 'goblet') { dir = V(.35, .72, -s * .25).applyQuaternion(S1.q); pn = V(0, 0, -s); curl = 34; }
    else if (own === 'headhold') { dir = V(-.25, .42, -s).applyQuaternion(hdN.q); pn = V(1, 0, -s * .15).applyQuaternion(hdN.q); curl = 14; }
    else if (own === 'bell') { dir = fd.clone().lerp(V(0, -1, 0), .6).normalize(); pn = V(-1, 0, 0); curl = 62; th = 1; }
    else if (own === 'swing') { dir = fd.clone(); pn = V(fd.y, -fd.x, 0); curl = 62; th = 1; }
    else if (own === 'clean') { const u = ease(clamp((r.end.y - S.y + .06) / .4, 0, 1)); dir = fd.clone(); pn = V(.15 + .85 * u, 0, -s * (1 - u * .8)).normalize(); curl = 64; th = 1; }
    else if (own === 'curl') { dir = fd.clone(); pn = V(-fd.y, fd.x, -s * .1); curl = 64; th = 1; }
    else if (own === 'strap') { pn = V(0, -s * .2, -s); curl = 66; th = 1; }
    else if (own === 'post') { dir = fd.clone().lerp(V(1, .35, 0), .7).normalize(); pn = V(0, 0, -s); curl = 22; }
    else if (own === 'reach') { pn = V(0, -1, -s * .4); curl = 5; }
    else if (own === 'over') { pn = V(0, -.6, -s); curl = 6; }
    else if (own === 'ceil') { pn = V(-.2, 0, -s); curl = 8; }
    else if (own === 'sidefloor') { pn = V(0, 0, 1); dir = fd; curl = 2; }
    else if (own === 'sidehip') { dir = V(.85, .42, .1); pn = V(0, -.35, 1); curl = 12; }
    const qh = basis(r.end, r.end.clone().add(dir), pn), Qh = F.Q['hd' + k], pf = basis(r.mid, r.end, pn), Qp = F.Q['fp' + k];
    const turned = pf.clone().multiply(Qp.clone().invert()), plain = qf.clone().multiply(Qf.clone().invert()), IQ = Qf; // both as rest->posed rotations
    const mk = a => plain.clone().slerp(turned, a).multiply(IQ);
    place(F, 'lowerarm01' + K, r.mid, mk(.3), Qf, e0, L[3]); place(F, 'lowerarm02' + K, r.mid, mk(.8), Qf, e0, L[3]);
    const hq = qh.clone().multiply(Qh.clone().invert()); rigid(F, 'wrist' + K, hq, w0, r.end);
    const ax = F.Q['dir' + k].clone().cross(F.Q['palm' + k]).normalize(); // curls fingers towards the palm
    for (let i = 1; i < 6; i++) { let q0 = hq, p0 = r.end, r0 = w0; for (let j = 1; j < 4; j++) {
      const n = `finger${i}-${j}${K}`, rj = hd(n), p = fk(q0, p0, r0, rj), a = i === 1 ? (th ? [18, 34, 42][j - 1] : curl * .15) : curl * [1, 1.15, .7][j - 1] * (1 + (i - 3) * .06), axis = i === 1 ? ax.clone().lerp(F.Q['dir' + k], th ? -.3 : 0).normalize() : ax;
      const q = q0.clone(); if (i === 1 && j === 1 && th) q.multiply(new T.Quaternion().setFromAxisAngle(F.Q['dir' + k], TH * s * D)); q.multiply(new T.Quaternion().setFromAxisAngle(axis, a * D)); rigid(F, n, q, rj, p); q0 = q; p0 = p; r0 = rj; } }
    N['palm' + k] = { dir: dir.normalize(), pn };
  }
  DATA.h.bones.forEach((_, i) => F.bones[i].matrixWorld.copy(F.M[i]));
  F.skel.update();
  const m = wr.R.clone().add(wr.L).multiplyScalar(.5);
  if (PR.bell.visible) { const pr = N.palmR; if (md === 'row' || md === 'suit') { PR.bell.position.copy(wr.R).addScaledVector(pr.dir, .086); PR.bell.rotation.set(0, Math.PI / 2, 0); } else if (md === 'swing') { const dv = pr.dir.clone().add(N.palmL.dir).normalize(); PR.bell.position.copy(m).addScaledVector(dv, .086); PR.bell.quaternion.setFromUnitVectors(V(0, -1, 0), dv); } else if (md === 'press' || md === 'clean') { const v = md === 'clean' ? ease(clamp((wr.R.y - N.spine01.p.y + .30) / .34, 0, 1)) : 1, dn = pr.dir.clone().lerp(pr.pn.clone().multiplyScalar(-.82).addScaledVector(pr.dir, -.57), v).addScaledVector(pr.pn, -.35 * Math.sin(v * Math.PI)).normalize(), zz = pr.dir.clone().cross(pr.pn).normalize(), yy = dn.multiplyScalar(-1); yy.addScaledVector(zz, -yy.dot(zz)).normalize(); PR.bell.quaternion.setFromRotationMatrix(M2.makeBasis(yy.clone().cross(zz), yy, zz)); PR.bell.position.copy(wr.R).addScaledVector(pr.dir, .078).addScaledVector(pr.pn, .012); } else if (md === 'goblet') { PR.bell.position.copy(m).add(V(.045, .085, 0)); PR.bell.rotation.set(0, Math.PI, 0); PR.bell.rotation.z = -.1; } else { PR.bell.position.copy(m).addScaledVector(N.palmR.dir, .088).add(V(-.012, 0, 0)); PR.bell.rotation.set(0, 0, 0); } }
  if (PR.roller.visible) { PR.roller.position.set(po.rx || 0, .07, po.rz || 0); PR.roller.userData.roll.rotation.set(Math.PI / 2, (po.rx || 0) / .07, 0); }
  if (PR.loop.visible) { // elastic loop just above the knees, drawn round both thighs
    const A = F.ank.R, B = F.ank.L, c1 = A.h.clone().lerp(A.kn, .80), c2 = B.h.clone().lerp(B.kn, .80), u = A.kn.clone().sub(A.h).add(B.kn.clone().sub(B.h)).normalize(), v = c1.clone().sub(c2), w = (v.addScaledVector(u, -v.dot(u))).clone().normalize(), f = u.clone().cross(w), g = PR.loop.userData.m.geometry, q = g.attributes.position, n = q.count / 2 - 1, r1 = .074;
    for (let i = 0; i <= n; i++) { const t = i / n * 2 * Math.PI - Math.PI / 2, ce = i <= n / 2 ? c1 : c2, p = ce.clone().addScaledVector(w, Math.cos(t) * r1).addScaledVector(f, Math.sin(t) * r1); for (const s of [0, 1]) { const z = p.clone().addScaledVector(u, (s - .5) * .055); q.setXYZ(i * 2 + s, z.x, z.y, z.z); } }
    const e0 = V(q.getX(0), q.getY(0), q.getZ(0)), e1 = V(q.getX(1), q.getY(1), q.getZ(1)); q.setXYZ(n * 2, e0.x, e0.y, e0.z); q.setXYZ(n * 2 + 1, e1.x, e1.y, e1.z); q.needsUpdate = true; g.computeVertexNormals();
  }
  if (PR.long.visible) { const x0 = .07; [[wr.R, .17, 'R'], [wr.L, -.17, 'L']].forEach(([w, z, k], i) => { const a = w.clone().addScaledVector(N['palm' + k].dir, .075), b = V(x0, .004, z), c = PR.long.userData.r[i]; c.position.copy(a).add(b).multiplyScalar(.5); c.scale.y = a.distanceTo(b); c.quaternion.setFromUnitVectors(Y, a.clone().sub(b).normalize()); }); PR.long.userData.u.position.set(x0, .003, 0); }
  if (PR.strap.visible) {
    const A = F.ank.R, c = z => V(.115, -.055, z).applyQuaternion(A.q).add(A.p);
    [[wr.R, .03], [wr.L, -.03]].forEach(([w, z], i) => { const b = c(z), a = w.clone().addScaledVector(N['palm' + (i ? 'L' : 'R')].dir, .07), q = PR.strap.userData.r[i]; a.add(a.clone().sub(b).normalize().multiplyScalar(.1)); q.position.copy(a).add(b).multiplyScalar(.5); q.scale.y = a.distanceTo(b); q.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize()); });
    const lp = PR.strap.userData.loop; lp.position.copy(c(0)); lp.quaternion.copy(A.q);
  }
}
function heat(F, h) {
  F.hc = F.hc || new Map(); const c = F.hc.get(h); if (c) { F.meshes.forEach((m, k) => { const a = m.geometry.attributes.heat; a.array.set(c[k]); a.needsUpdate = true; }); return; }
  const nm = DATA.h.muscles, w = nm.map(n => { const b = n.slice(0, -1); return Math.max(h[n] || 0, /[RL]$/.test(n) ? h[b + 'B'] || 0 : 0); });
  F.meshes.forEach((m, k) => { const src = DATA.A[['body', 'shorts', 'shirt'][k] + '.h'], a = m.geometry.attributes.heat, n = a.count; a.array.fill(0); w.forEach((v, j) => { if (v) for (let i = 0; i < n; i++) a.array[i] = Math.max(a.array[i], src[j * n + i] * v); }); a.needsUpdate = true; });
  F.hc.set(h, F.meshes.map(m => m.geometry.attributes.heat.array.slice()));
}

/* ---------- stage ---------- */
function stage(canvas) {
  const R = new T.WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: 'high-performance' }); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.toneMapping = T.NeutralToneMapping; R.toneMappingExposure = 1.02;
  const sc = new T.Scene(), cam = new T.PerspectiveCamera(24, 1, .1, 30), root = new T.Group(); sc.add(root);
  const pm = new T.PMREMGenerator(R); sc.environment = pm.fromScene(new RoomEnvironment(), .05).texture; sc.environmentIntensity = .7;
  const sun = new T.DirectionalLight(0xfff1e0, 2.35); sun.position.set(1.7, 3.5, 2.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 7; sun.shadow.bias = -.0005; sun.shadow.normalBias = .012; Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.9, bottom: -1.3, near: .5, far: 8 }); sc.add(sun);
  const top = new T.DirectionalLight(0xffffff, .55); top.position.set(-.4, 4, -.3); top.castShadow = true; top.shadow.mapSize.set(1024, 1024); top.shadow.radius = 14; top.shadow.normalBias = .02; Object.assign(top.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: .5, far: 6 }); sc.add(top);
  const rim = new T.DirectionalLight(0xdfeaff, 1.5); rim.position.set(-2.4, 1.9, -2.2); sc.add(rim);
  const matM = new T.MeshStandardMaterial({ color: '#3a7d8c', roughness: .93, bumpMap: canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#808080'; c.fillRect(0, 0, w, h); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { c.fillStyle = (x + y) % 2 ? '#9c9c9c' : '#626262'; c.beginPath(); c.arc(x * 8 + 4, y * 8 + 4, 2.7, 0, 7); c.fill(); } }, [12, 12]), bumpScale: .5 });
  const matG = (W, H, r = .035) => { const shp = new T.Shape(); shp.absarc(W - r, H - r, r, 0, Math.PI / 2); shp.absarc(-W + r, H - r, r, Math.PI / 2, Math.PI); shp.absarc(-W + r, -H + r, r, Math.PI, 1.5 * Math.PI); shp.absarc(W - r, -H + r, r, 1.5 * Math.PI, 2 * Math.PI); return new T.ExtrudeGeometry(shp, { depth: .006, bevelEnabled: true, bevelSize: .003, bevelThickness: .003, bevelSegments: 3, curveSegments: 10 }); }, matS = matG(.96, .36), matL = matG(1.06, .86), matB = matG(1.04, .58);
  const rug = new T.Mesh(matS, matM); rug.rotation.x = -Math.PI / 2; rug.position.y = -.0092; rug.receiveShadow = true; root.add(rug);
  const fl = new T.Mesh(new T.PlaneGeometry(14, 14), new T.ShadowMaterial({ opacity: .26, color: '#1b1030' })); fl.rotation.x = -Math.PI / 2; fl.position.y = -.0095; fl.receiveShadow = true; sc.add(fl);
  const gl = canvasTex(256, 256, c => { const g = c.createRadialGradient(128, 128, 0, 128, 128, 128); for (let i = 0; i <= 10; i++) { const u = i / 10; g.addColorStop(u, `rgba(255,255,255,${(Math.pow(Math.cos(u * Math.PI / 2), 2) * .5).toFixed(3)})`); } c.fillStyle = g; c.fillRect(0, 0, 256, 256); });
  const glow = o => new T.MeshBasicMaterial({ map: gl, transparent: true, opacity: o, depthWrite: false, toneMapped: false }), pool = new T.Mesh(new T.PlaneGeometry(1, 1), glow(.55)), halo = new T.Mesh(new T.PlaneGeometry(1, 1), glow(.62)); pool.rotation.x = -Math.PI / 2; pool.position.y = -.0099; pool.renderOrder = -2; halo.renderOrder = -3; sc.add(pool, halo);
  const F = build(), PR = props(); root.add(F.g); Object.values(PR).forEach(p => root.add(p));
  let id = null, spin = 0, cur = null, w = 0, h = 0, flip = false, sway = 0, sw = 0, shh = 0, res = 1, slow = 16, cnt = 0, last = 0;
  function set(n, mirror) { const ex = EX[n]; if (n !== id) { heat(F, ex.heat); for (const k in PR) PR[k].visible = (ex.props || []).includes(k); rug.geometry = n === 'banana' ? matB : n === 'adductor' || n === 'ninety' || n === 'getup' || n === 'kneeroll' || n === 'rollquad' ? matL : matS; } id = n; flip = !!mirror; root.scale.set(mirror && ex.flipX ? -1 : 1, 1, mirror && !ex.flipX ? -1 : 1); }
  function aim(c, asp, k) { // c: azimuth, elevation, centre x, centre y, width, height to fit
    cur = cur && k < 1 ? cur.map((v, i) => v + (c[i] - v) * k) : c.slice(); const [az, el, tx, ty, fw, fh] = cur, tn = Math.tan(12 * D), d = Math.max(fh / 2 / tn, fw / 2 / (tn * asp)) * 1.02 + .25, a = (az + spin + sway) * D, e = el * D;
    cam.aspect = asp; cam.position.set(tx + Math.sin(a) * Math.cos(e) * d, ty + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d); cam.lookAt(tx, ty, 0); cam.updateProjectionMatrix();
    const sz = 2 * tn * d; halo.quaternion.copy(cam.quaternion); halo.position.set(tx, ty, 0).addScaledVector(V(0, 0, -1).applyQuaternion(cam.quaternion), 2.2); const hs = sz * (d + 2.2) / d * Math.min(1, asp); halo.scale.set(hs * Math.max(1, Math.min(asp, 1.5)), hs, 1); pool.position.x = tx; pool.scale.set(sz * Math.min(1, asp) * 1.0, sz * Math.min(1, asp) * .8, 1);
  }
  const camOf = () => { const c = EX[id].cam; return flip && EX[id].back ? [180 - c[0], ...c.slice(1)] : c; }; // back views stay on the working side when mirrored
  const size = (a, b, dpr) => { R.setPixelRatio(dpr); R.setSize(a, b, false); };
  return {
    set, turn: d => { spin += d; }, reset: () => { spin = 0; }, mat: (c, bg) => { matM.color.set(c); if (bg) R.setClearColor(bg, 1); }, get spin() { return spin; },
    draw(t, snapCam) { const q = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2) * res; if (!q.width) return; const tn = performance.now(); if (last && tn - last < 400) { slow = slow * .95 + (tn - last) * .05; if (++cnt > 50) { cnt = 0; if (slow > 30 && res > .5) { res *= .8; w = 0; } } } last = tn; /* slower phones get a smaller picture, not a slower one */ if (Math.abs(q.width - w) > .5 || Math.abs(q.height - h) > .5) { w = q.width; h = q.height; size(w, h, dpr); sw = 0; } const now = performance.now() / 1000; sway = snapCam ? 0 : 4 * Math.sin(now * .32); const bt = now % 4.3; BLINK.value = bt < .18 ? Math.sin(bt / .18 * Math.PI) : 0; const p = .9 + .1 * Math.sin(performance.now() / 420); F.meshes.forEach(m => m.material.userData.u.uPulse.value = p); solve(F, PR, EX[id], poseAt(EX[id], t), t); aim(camOf(), w / h, snapCam ? 1 : .12); R.render(sc, cam); },
    snap(cv, n, t, matCol, mir, cm, bg) { // still picture of one moment, for lists
      const keep = [id, flip, spin, cur, matM.color.clone(), R.getClearColor(new T.Color())]; if (bg) R.setClearColor(bg, 1); set(n, mir); if (matCol) matM.color.set(matCol); spin = 0; cur = null; if (sw !== cv.width || shh !== cv.height) { sw = cv.width; shh = cv.height; size(sw, shh, 1); } w = 0; sway = 0; BLINK.value = 0; F.meshes.forEach(m => m.material.userData.u.uPulse.value = 1); solve(F, PR, EX[n], poseAt(EX[n], t), 0); aim(cm || camOf(), cv.width / cv.height, 1); R.render(sc, cam);
      const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(canvas, 0, 0, cv.width, cv.height); spin = keep[2]; cur = keep[3]; matM.color.copy(keep[4]); R.setClearColor(keep[5], 1); if (keep[0]) set(keep[0], keep[1]);
    }
  };
}
window.Fig = { EX, stage, load };
