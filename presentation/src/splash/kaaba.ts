import * as THREE from 'three';
import { canvas, clamp, environment, finial, glow, glowTexture, gold, lathe, lerp, mesh, minaret, mirrorFloor, NOISE, rng, smooth, texture, type Ctx } from './util';
import { kiswah } from './kiswah';

// The Kaaba at night. Metres; x and z are the two sides, y is up. Seen from the corner of the Black Stone:
// the wall with the door is on the right (+x), as it is there, and everyone goes round anticlockwise.
const X = 10.4, Z = 11.9, TOP = 13.1, FOOT = 0.55;

export interface Shot {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; update: (t: number) => void;
  /** Sharp from focus-range to focus+range metres; elsewhere blurred up to `most` pixels (of 1080). */
  lens: { focus: number; range: number; most: number };
}

/** One arched bay of the galleries around the square, lit from inside. */
function bay(c: Ctx, w: number, h: number, tiers: number) {
  const stone = c.createLinearGradient(0, 0, 0, h); stone.addColorStop(0, '#4d4942'); stone.addColorStop(1, '#857a69');
  c.fillStyle = stone; c.fillRect(0, 0, w, h);
  const crown = h * 0.1, th = (h - crown) / tiers;
  for (let i = 0; i < tiers; i++) {
    const y = crown + i * th, m = w * 0.13, spring = y + th * 0.46, foot = y + th * 0.985;
    const arch = (d: number) => { c.beginPath(); c.moveTo(m + d, foot); c.lineTo(m + d, spring); c.quadraticCurveTo(m + d, y + th * 0.26 + d, w / 2, y + th * 0.17 + d); c.quadraticCurveTo(w - m - d, y + th * 0.26 + d, w - m - d, spring); c.lineTo(w - m - d, foot); c.closePath(); };
    c.fillStyle = '#b8a88d'; arch(-w * 0.03); c.fill(); c.fillStyle = '#6a5f50'; arch(0); c.fill();
    c.save(); arch(w * 0.03); c.clip();
    const g = c.createLinearGradient(0, y + th * 0.17, 0, foot); g.addColorStop(0, '#5a3a1c'); g.addColorStop(0.35, '#c08a48'); g.addColorStop(0.75, '#8a5a2a'); g.addColorStop(1, '#4a2c14'); c.fillStyle = g; c.fillRect(0, y, w, th);
    // a second row of columns inside, and a hanging lamp
    c.fillStyle = 'rgba(48,28,12,.75)'; for (const k of [0.3, 0.5, 0.7]) c.fillRect(w * k - w * 0.02, spring + th * 0.06, w * 0.04, th);
    c.strokeStyle = 'rgba(48,28,12,.75)'; c.lineWidth = w * 0.035; for (const k of [0.4, 0.6]) { c.beginPath(); c.arc(w * k, spring + th * 0.09, w * 0.1, Math.PI, 0); c.stroke(); }
    const l = c.createRadialGradient(w / 2, spring - th * 0.02, 1, w / 2, spring - th * 0.02, w * 0.34); l.addColorStop(0, '#fffdf2'); l.addColorStop(0.16, '#ffe9b4'); l.addColorStop(0.35, 'rgba(255,205,120,.55)'); l.addColorStop(1, 'rgba(255,190,100,0)'); c.fillStyle = l; c.fillRect(0, y, w, th);
    c.restore();
    c.fillStyle = '#d3c6ae'; c.fillRect(0, y + th * 0.035, w, h * 0.008); c.fillStyle = '#38332c'; c.fillRect(0, y + th * 0.035 + h * 0.008, w, h * 0.01);
    c.fillStyle = '#c4b59b'; c.fillRect(0, spring - h * 0.006, m - w * 0.03, h * 0.012); c.fillRect(w - m + w * 0.03, spring - h * 0.006, m, h * 0.012);
  }
  c.fillStyle = '#10161f'; for (let i = 0; i < 6; i++) c.fillRect((i / 6) * w + w * 0.1, 0, w * 0.07, h * 0.035); // battlements
}

function gallery(R: number, height: number, bays: number, tiers: number, power: number) {
  const t = texture(canvas(256, Math.round((256 * height * bays) / (2 * Math.PI * R)), (c) => bay(c, 256, c.canvas.height, tiers)));
  t.repeat.set(bays, 1);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(R, R, height, 180, 1, true), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, color: new THREE.Color(power, power, power) }));
  m.position.y = height / 2; return m;
}

const TAWAF = 8; // layers of light above the marble: a long exposure of everyone walking round

export function kaabaShot(renderer: THREE.WebGLRenderer, aspect: number): Shot {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(31, aspect, 0.5, 900);
  scene.fog = new THREE.FogExp2('#1b2430', 0.0036);
  scene.environment = environment(renderer, '#0c1a2e', '#3a2c1c', [['#ffd9a0', 9, 0.2, 9, 14], ['#fff0d8', 14, 0.95, 16, 9], ['#ffc27a', 8, 1.7, 8, 16], ['#ffe2b0', 5, 3.2, 7, 26], ['#bfd6ff', 5, -0.9, 20, 14], ['#ffd9a0', 6, 4.6, 7, 26]]);
  scene.environmentIntensity = 0.75;

  // ---- sky ----
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 v; void main(){ v=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 v; uniform float t; ${NOISE} void main(){ float h=v.y; vec3 c=mix(vec3(.022,.045,.078),vec3(.004,.010,.026),smoothstep(.03,.5,h));
      c+=vec3(.34,.19,.075)*exp(-max(h,0.)*11.)*.62; float cl=fbm(vec3(v.xz/(h+.22)*1.4+t*.01,2.)); c+=vec3(.045,.050,.062)*smoothstep(.48,.85,cl)*smoothstep(.04,.3,h); gl_FragColor=vec4(c,1.); }`,
  }));
  scene.add(sky);
  const r = rng(11), n = 1500, pos = new Float32Array(n * 3), size = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = r() * 6.283, y = 0.1 + r() * 0.9, q = Math.sqrt(1 - y * y); pos.set([Math.cos(a) * q * 560, y * 560, Math.sin(a) * q * 560], i * 3); size[i] = 1 + r() ** 6 * 5; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('s', new THREE.BufferAttribute(size, 1));
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
    vertexShader: 'attribute float s; varying float b; uniform float t; void main(){ b=(.35+.65*fract(s*91.7))*(.75+.25*sin(t*3.+s*400.)); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_PointSize=1.6+s; }',
    fragmentShader: 'varying float b; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vec3(.85,.92,1.)*b*smoothstep(.5,.05,d)*1.3,1.); }',
  }));
  scene.add(stars);

  // ---- the galleries and minarets around ----
  scene.add(gallery(112, 23, 132, 2, 0.95), gallery(84, 8.6, 128, 1, 1.25));
  const lead = new THREE.MeshStandardMaterial({ color: '#6f6a62', roughness: 0.65 }), domes = new THREE.InstancedMesh(new THREE.SphereGeometry(1.75, 24, 12, 0, 6.3, 0, 1.57), lead, 116), M = new THREE.Matrix4();
  for (let i = 0; i < 116; i++) { const a = ((i + 0.5) / 116) * Math.PI * 2; domes.setMatrixAt(i, M.makeTranslation(Math.cos(a) * 84.5, 8.6, Math.sin(a) * 84.5)); }
  scene.add(domes);
  const white = new THREE.MeshStandardMaterial({ color: '#d8d2c6', roughness: 0.7, emissive: '#8d7a5c', emissiveIntensity: 0.32 }), lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color('#bfe6b8').multiplyScalar(1.7) });
  for (const [x, z, h] of [[-78, -142, 47], [-46, -156, 47], [-152, -58, 47], [-160, -26, 47], [-126, -104, 40], [6, -164, 45], [-158, 30, 45]]) {
    const m = minaret(h, white, lamp, 0.86); m.position.set(x, 0, z); m.rotation.y = Math.atan2(x, z); scene.add(m, glow('#cdeccd', 15, 0.3, x, h * 0.51, z), glow('#ffe7b8', 11, 0.3, x, h * 0.73, z));
  }

  // ---- marble ----
  const floor = mirrorFloor(320, /* glsl */ `
    vec2 q=abs(p.xz)-vec2(${(X / 2 + 0.5).toFixed(2)},${(Z / 2 + 0.5).toFixed(2)}); float d=length(max(q,0.))+min(max(q.x,q.y),0.); float R=length(p.xz), a=atan(p.z,p.x);
    float ringW=1.25, ri=floor(R/ringW), cells=floor(6.2832*(ri+.5)*ringW/1.6);
    vec2 g=vec2(fract(R/ringW), fract(a/6.2832*cells+ri*.5)); float w=fwidth(R/ringW)*1.2; float wa=1.2*fwidth(a)*cells/6.2832;
    float line=max(1.-smoothstep(.012,.012+w,min(g.x,1.-g.x)),(1.-smoothstep(.012,.012+min(wa,.5),min(g.y,1.-g.y)))*step(wa,.4))*smoothstep(60.,18.,R);
    float vein=fbm(vec3(p.xz*.35,ri)); float tone=.93+.10*hash(vec3(ri,floor(a/6.2832*cells+ri*.5),3.));
    float light=mix(.045,.36,exp(-R*R/760.))*(.55+.45*smoothstep(0.,6.,d));
    col=mix(vec3(1.,.945,.87),vec3(.90,.88,.90),smoothstep(10.,50.,R))*tone*(.82+.30*vein)*light*(1.-.15*line); gloss=1.-.3*line;`, {}, 0.055);
  scene.add(floor);

  // ---- the Kaaba ----
  const wall = (w: number, door: boolean, angle: number, x: number, z: number, maps: ReturnType<typeof kiswah>) => {
    const h = TOP - FOOT, g = new THREE.PlaneGeometry(w, h, 150, 60), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { // the cloth hangs in soft folds, more at the bottom
      const u = p.getX(i) / w + 0.5, v = p.getY(i) / h + 0.5, edge = Math.min(1, Math.min(u, 1 - u) * 14), low = Math.max(0, 1 - v) ** 1.6;
      const f = Math.sin(u * 47 + Math.sin(u * 13) * 1.7) * 0.5 + Math.sin(u * 88 + v * 2.2) * 0.3 + Math.sin(u * 21 - v * 1.5) * 0.35;
      p.setZ(i, edge * ((0.008 + 0.052 * low) * f + 0.03 * Math.sin(v * Math.PI)));
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ ...maps, metalness: 1, roughness: 1, bumpScale: 2.4, envMapIntensity: 1.25 }));
    m.position.set(x, FOOT + h / 2, z); m.rotation.y = angle; scene.add(m); return m;
  };
  const doorSide = kiswah(Z, TOP - FOOT, true), stoneSide = kiswah(X, TOP - FOOT, false);
  wall(Z, true, Math.PI / 2, X / 2, 0, doorSide); wall(X, false, 0, 0, Z / 2, stoneSide);
  wall(Z, false, -Math.PI / 2, -X / 2, 0, stoneSide); wall(X, false, Math.PI, 0, -Z / 2, stoneSide);
  const black = new THREE.MeshStandardMaterial({ color: '#0a0a0c', roughness: 0.8 }), marble = new THREE.MeshStandardMaterial({ color: '#e9e2d6', roughness: 0.35 }), silver = new THREE.MeshStandardMaterial({ color: '#dfe3e8', metalness: 1, roughness: 0.3 });
  scene.add(mesh(new THREE.BoxGeometry(X - 0.12, 0.3, Z - 0.12), black, 0, TOP - 0.1, 0));
  // sloping marble foot with the rings that hold the cloth
  const slab = new THREE.Shape(); for (const [i, [sx, sz]] of [[-1, -1], [1, -1], [1, 1], [-1, 1]].entries()) { const x = sx * (X / 2 + 0.12), z = sz * (Z / 2 + 0.12); if (i) slab.lineTo(x, z); else slab.moveTo(x, z); }
  const base = mesh(new THREE.ExtrudeGeometry(slab, { depth: 0.12, bevelEnabled: true, bevelThickness: FOOT - 0.13, bevelSize: 0.42, bevelOffset: 0, bevelSegments: 1 }).rotateX(Math.PI / 2), marble, 0, 0.14, 0);
  scene.add(base);
  const ring = new THREE.TorusGeometry(0.09, 0.02, 8, 20);
  for (let i = 0; i < 10; i++) { const k = (i + 0.5) / 10 - 0.5; const a = mesh(ring, gold, X / 2 + 0.22, FOOT - 0.03, k * Z); a.rotation.y = Math.PI / 2; scene.add(a, mesh(ring, gold, k * X, FOOT - 0.03, Z / 2 + 0.22)); }
  // the Black Stone in its silver frame, on the corner nearest to us
  const stone = new THREE.Group(); stone.position.set(X / 2 + 0.02, 1.55, Z / 2 + 0.02); stone.rotation.y = Math.PI / 4;
  const frame = mesh(new THREE.TorusGeometry(0.3, 0.13, 20, 48), silver); frame.scale.set(0.86, 1.12, 0.9); stone.add(frame, mesh(new THREE.SphereGeometry(0.24, 24, 16), new THREE.MeshStandardMaterial({ color: '#0c0908', roughness: 0.75, envMapIntensity: 0.3 }), 0, 0, -0.1)); scene.add(stone);
  // water spout on the roof, above the low curved wall of the Hijr
  scene.add(mesh(new THREE.BoxGeometry(0.34, 0.28, 2.1), gold, 0, TOP - 0.15, -Z / 2 - 0.85));
  const hijr = new THREE.Shape(); hijr.absarc(0, 0, 6.6, 0, Math.PI, false); hijr.absarc(0, 0, 5.2, Math.PI, 0, true);
  const curve = mesh(new THREE.ExtrudeGeometry(hijr, { depth: 1.3, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, curveSegments: 60 }).rotateX(-Math.PI / 2), marble, 0, 0, -Z / 2 - 2.6); scene.add(curve);
  for (const a of [0.12, 0.5, 0.88]) { const x = Math.cos(a * Math.PI) * 5.9, z = -Z / 2 - 2.6 - Math.sin(a * Math.PI) * 5.9; scene.add(mesh(lathe([[0.16, 0], [0.12, 0.3], [0.3, 0.45], [0.34, 0.95], [0.2, 1.15], [0.03, 1.5]], 8), gold, x, 1.36, z), glow('#ffd890', 2.2, 0.55, x, 2.1, z)); }
  // the station of Abraham: a small golden shrine in front of the door
  const maqam = new THREE.Group(); maqam.position.set(X / 2 + 11.4, 0, 0.2);
  maqam.add(mesh(lathe([[0, 0], [1.05, 0], [1.05, 0.3], [0.85, 0.45], [0.85, 0.75], [0, 0.75]], 48), marble));
  const cage = new THREE.MeshStandardMaterial({ color: '#ffe0a0', metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.32, emissive: '#ffb95a', emissiveIntensity: 0.5 }); maqam.add(new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 1.6, 8), cage)); maqam.children[1].position.y = 1.55;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; maqam.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), gold, Math.cos(a) * 0.68, 1.55, Math.sin(a) * 0.68)); }
  for (const y of [0.78, 1.55, 2.33]) maqam.add(mesh(new THREE.TorusGeometry(0.69, 0.055, 8, 40).rotateX(Math.PI / 2), gold, 0, y, 0));
  maqam.add(mesh(lathe([[0.74, 2.33], [0.76, 2.45], [0.66, 2.55], [0.64, 2.8], [0.5, 3.12], [0.25, 3.36], [0.05, 3.5]], 40), gold)); const fin = finial(0.17); fin.position.y = 3.45; maqam.add(fin); scene.add(maqam);

  // ---- everyone walking round, as light ----
  const walkers: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < TAWAF; i++) {
    const k = i / (TAWAF - 1), m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, k: { value: k } },
      vertexShader: 'varying vec3 vW; void main(){ vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `varying vec3 vW; uniform float t,k; ${NOISE}
        void main(){ vec2 p=vW.xz; float R=length(p); vec2 q=abs(p)/vec2(${(X / 2 + 0.55).toFixed(2)},${(Z / 2 + 0.55).toFixed(2)});
          float e=mix(9.,2.,smoothstep(6.,20.,R)); float rho=pow(pow(q.x,e)+pow(q.y,e),1./e); if(rho<1.) discard;
          float a=atan(-p.y,p.x)-t*.62/(.45+rho); vec2 c=vec2(cos(a),sin(a));
          float s=.42*noise(vec3(rho*7.,c*3.5))+.34*noise(vec3(rho*21.+4.,c*8.))+.24*noise(vec3(rho*58.+9.,c*17.));
          float near=smoothstep(1.,1.1,rho), far=1.-smoothstep(2.1,4.6,rho); s=smoothstep(.62-.24*far,.83-.13*far,s);
          vec2 hj=p-vec2(0.,${(-Z / 2 - 2.6).toFixed(2)}); float inHijr=step(hj.y,0.)*(1.-smoothstep(6.6,6.9,length(hj)))+step(abs(p.x),5.)*step(p.y,${(-Z / 2).toFixed(2)})*step(${(-Z / 2 - 2.6).toFixed(2)},p.y);
          float d=s*near*(.18+.82*far)*(1.-.75*k)*(1.-clamp(inHijr,0.,1.))*smoothstep(46.,30.,R);
          float dark=smoothstep(.62,.72,noise(vec3(rho*13.+20.,c*6.))); float warm=noise(vec3(rho*30.+50.,c*5.)); vec3 w=mix(mix(vec3(1.,.90,.76),vec3(1.,.97,.93),warm),vec3(.16,.13,.12),dark*.55);
          w*=mix(.10,.95,exp(-R*R/430.))*(.5+.75*k)*(.7+.6*s); gl_FragColor=vec4(w,d*.6); }`,
    });
    const layer = new THREE.Mesh(new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2), m); layer.position.y = 0.12 + k * 1.55; layer.renderOrder = 2 + i; scene.add(layer); walkers.push(m);
  }

  // ---- light in the air ----
  const dn = 420, dp = new Float32Array(dn * 3), dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: glowTexture(), color: new THREE.Color('#ffcf80').multiplyScalar(1.5), size: 0.26, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  const seeds = Array.from({ length: dn }, () => ({ a: r() * 6.283, d: 7.5 + r() ** 1.5 * 20, y: r(), v: 0.5 + r(), s: r() * 6.28 }));
  dust.geometry.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dust.frustumCulled = false; dust.renderOrder = 20; scene.add(dust);

  scene.add(new THREE.HemisphereLight('#8fb0e0', '#e0b98a', 0.55));
  const key = new THREE.DirectionalLight('#ffe9cc', 2.5); key.position.set(48, 34, 16); scene.add(key);
  const side = new THREE.DirectionalLight('#bcd2ff', 1.35); side.position.set(-6, 26, 46); scene.add(side);
  const back = new THREE.DirectionalLight('#ffdcae', 0.8); back.position.set(-40, 20, -40); scene.add(back);
  const glint = new THREE.PointLight('#fff0cf', 90, 40, 1.6); scene.add(glint);

  const lens = { focus: 40, range: 13, most: 7 };
  return {
    scene, camera, lens,
    update(t) {
      (sky.material as THREE.ShaderMaterial).uniforms.t.value = (stars.material as THREE.ShaderMaterial).uniforms.t.value = t;
      walkers.forEach((m) => { m.uniforms.t.value = t + 1.2; });
      seeds.forEach((s, i) => { const y = (s.y + t * 0.05 * s.v) % 1, a = s.a + (t * 2.2) / s.d; dp.set([Math.cos(a) * s.d + Math.sin(s.s + t) * 0.3, 0.4 + y * 17, -Math.sin(a) * s.d], i * 3); });
      dust.geometry.attributes.position.needsUpdate = true;
      const g = smooth(0.4, 3.4, t); glint.position.set(lerp(-6, 15, g), lerp(8.5, 10.5, g), lerp(16, -5, g)); scene.environmentRotation.y = t * 0.16;
      // slowly round with the others, a little closer, then up into the sky
      const k = clamp(t / 4.2), up = smooth(2.75, 4.1, t), a = lerp(0.93, 0.66, k), d = lerp(49, 41, smooth(-0.8, 4.2, t));
      camera.position.set(Math.cos(a) * d, lerp(4.4, 8.2, k) + up * 7, Math.sin(a) * d);
      camera.lookAt(0, lerp(4.9, 4.6, k) + up * 27, 0);
      lens.focus = d - 1;
    },
  };
}
