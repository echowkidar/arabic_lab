import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export type Ctx = CanvasRenderingContext2D;
export function canvas(w: number, h: number, draw: (c: Ctx) => void): HTMLCanvasElement {
  const el = document.createElement('canvas'); el.width = w; el.height = h;
  draw(el.getContext('2d')!);
  return el;
}
export function texture(el: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 16; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** Text squeezed or stretched into exactly this width. Drawn by the browser, so Arabic letters join correctly. */
export function fitText(c: Ctx, text: string, cx: number, cy: number, width: number, size: number, maxStretch = 1.5) {
  c.save(); c.direction = 'rtl'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.font = `700 ${size}px AmiriSplash`;
  let w = c.measureText(text).width; const squeeze = width / w / 0.88;
  if (squeeze < 1) { size *= squeeze; w *= squeeze; c.font = `700 ${size}px AmiriSplash`; } // smaller, rather than narrow letters
  const vowels = /[\u064b-\u0652]/.test(text); // their marks stand high above the letters
  c.translate(cx, 0); c.scale(Math.min(maxStretch, width / w), 1);
  c.fillText(text, 0, cy + size * (vowels ? 0.36 : 0.18)); c.restore();
}

const goldMaterial = (roughness = 0.24) => new THREE.MeshStandardMaterial({ color: '#e9b44c', metalness: 1, roughness, envMapIntensity: 1.5 });
export const gold = goldMaterial();

export function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o;
}
export const lathe = (points: [number, number][], segments = 64) =>
  new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(Math.max(x, 0.0001), y)), segments);

/** A crescent that opens upwards, standing on three gold balls: the top of domes and minarets. */
export function finial(size: number): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0.16, 0], [0.1, 0.35], [0.06, 0.7], [0.3, 0.95], [0.34, 1.15], [0.26, 1.35], [0.06, 1.5], [0.05, 1.75], [0.2, 1.92], [0.23, 2.05], [0.17, 2.2], [0.05, 2.32], [0.04, 2.5], [0.11, 2.62], [0.11, 2.74], [0.03, 2.84], [0.03, 3.02]], 24), gold));
  const s = new THREE.Shape();
  const R = 0.62, r = 0.52, d = 0.2, open = 0.5;
  s.absarc(0, 0, R, Math.PI / 2 + open, Math.PI / 2 - open + Math.PI * 2, false);
  const y = (R * R - r * r + d * d) / (2 * d), a = Math.asin(clamp((y - d) / r, -1, 1));
  s.absarc(0, d, r, a, Math.PI - a - Math.PI * 2, true);
  const moon = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 40 }), gold, 0, 3.62, -0.05);
  g.add(moon); g.scale.setScalar(size);
  return g;
}

/** Soft round light, for lamps and dust. */
let glowMap: THREE.CanvasTexture | null = null;
export const glowTexture = () => (glowMap ??= texture(canvas(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.12, 'rgba(255,255,255,.55)'); g.addColorStop(0.4, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
})));
export function glow(color: string, size: number, opacity: number, x: number, y: number, z: number) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.scale.setScalar(size); s.position.set(x, y, z);
  return s;
}

export const NOISE = /* glsl */ `
float hash(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+7.1; a*=.5; } return s; }
`;

/** What shiny gold sees around itself: a dark hall with warm lamps. */
export function environment(renderer: THREE.WebGLRenderer, sky: string, ground: string, lamps: [string, number, number, number, number][]): THREE.Texture {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { a: { value: new THREE.Color(sky) }, b: { value: new THREE.Color(ground) } },
    vertexShader: 'varying vec3 v; void main(){ v=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec3 v; uniform vec3 a,b; void main(){ gl_FragColor=vec4(mix(b,a,smoothstep(-.15,.35,v.y)),1.); }',
  })));
  for (const [color, power, angle, height, width] of lamps) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(Math.cos(angle) * 30, height, Math.sin(angle) * 30); m.lookAt(0, 0, 0); s.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.015).texture; pm.dispose();
  return t;
}

/** A tall minaret: square foot, eight-sided shaft, round shaft and lantern, with a balcony between the parts. */
export function minaret(h: number, stone: THREE.Material, lamp: THREE.Material, slim = 1): THREE.Group {
  const g = new THREE.Group(), w = h * 0.092 * slim;
  const at = (k: number) => h * k;
  g.add(mesh(new THREE.BoxGeometry(w, at(0.26), w), stone, 0, at(0.13), 0));
  for (const s of [0, 1, 2, 3]) { // slender arched niches on the foot
    const n = new THREE.Group(); n.rotation.y = (s * Math.PI) / 2;
    const niche = new THREE.Shape(); const nw = w * 0.2, nh = at(0.13);
    niche.moveTo(-nw, 0); niche.lineTo(-nw, nh); niche.quadraticCurveTo(-nw, nh + nw * 1.1, 0, nh + nw * 1.9); niche.quadraticCurveTo(nw, nh + nw * 1.1, nw, nh); niche.lineTo(nw, 0);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(niche, 12), lamp); m.position.set(0, at(0.06), w / 2 + 0.03); n.add(m); g.add(n);
  }
  g.add(mesh(new THREE.BoxGeometry(w * 1.12, at(0.012), w * 1.12), stone, 0, at(0.262), 0));
  const eight = (r1: number, r2: number, y1: number, y2: number, seg = 8) => { const m = mesh(new THREE.CylinderGeometry(r2, r1, y2 - y1, seg), stone, 0, (y1 + y2) / 2, 0); m.rotation.y = Math.PI / seg; g.add(m); };
  const balcony = (y: number, r: number, out: number) => {
    const steps: [number, number][] = [];
    for (let i = 0; i <= 5; i++) { const x = r + (out - r) * (i / 5) ** 1.25; steps.push([x, y - at(0.03) * (1 - i / 5)], [x, y - at(0.03) * (1 - (i + 0.55) / 5)]); }
    steps.push([out, y], [out, y + at(0.004)], [out * 0.99, y + at(0.004)], [out * 0.99, y + at(0.019)], [out * 1.03, y + at(0.019)], [out * 1.03, y + at(0.023)], [out * 0.93, y + at(0.023)], [out * 0.93, y + at(0.004)], [r * 0.8, y + at(0.004)]);
    g.add(mesh(lathe(steps, 32), stone));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.02, at(0.022), 32, 1, true), lamp); ring.position.y = y + at(0.016); g.add(ring);
  };
  eight(w * 0.47, w * 0.44, at(0.268), at(0.48)); balcony(at(0.5), w * 0.44, w * 0.68);
  eight(w * 0.34, w * 0.31, at(0.5), at(0.7), 24);
  for (let i = 1; i < 6; i++) g.add(mesh(new THREE.TorusGeometry(w * 0.33, w * 0.018, 6, 32).rotateX(Math.PI / 2), stone, 0, at(0.53 + i * 0.026), 0));
  balcony(at(0.72), w * 0.31, w * 0.52);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.add(mesh(new THREE.CylinderGeometry(w * 0.035, w * 0.035, at(0.1), 8), stone, Math.cos(a) * w * 0.21, at(0.78), Math.sin(a) * w * 0.21)); }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.13, w * 0.13, at(0.1), 16), lamp); core.position.y = at(0.78); g.add(core);
  g.add(mesh(lathe([[0, 0.825], [0.3, 0.825], [0.31, 0.835], [0.25, 0.842], [0.2, 0.845], [0.245, 0.862], [0.235, 0.88], [0.16, 0.9], [0.08, 0.915], [0.03, 0.93]].map(([x, y]) => [x * w, at(y)]), 32), stone));
  const f = finial(h * 0.0145); f.position.y = at(0.926); g.add(f);
  return g;
}

/** Polished stone: mirrors the scene softly. `stone` is GLSL that sets `vec3 col` from the world position `p`. */
export function mirrorFloor(size: number, stone: string, uniforms: Record<string, THREE.IUniform>, blur: number): Reflector {
  const floor = new Reflector(new THREE.PlaneGeometry(size, size), {
    textureWidth: 1920, textureHeight: 1080, clipBias: 0.002, multisample: 4,
    shader: {
      name: 'Marble', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, ...uniforms },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv=textureMatrix*vec4(position,1.); vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vW; ${Object.keys(uniforms).map((k) => `uniform ${typeof uniforms[k].value === 'number' ? 'float' : 'vec3'} ${k};`).join('')}
        ${NOISE}
        void main(){
          vec3 p=vW; vec3 V=normalize(cameraPosition-p); vec3 col; float gloss=1.; { ${stone} }
          vec2 uv=vUv.xy/vUv.w; vec3 r=vec3(0.); float j=hash(vec3(gl_FragCoord.xy,1.))-.5;
          for(int i=0;i<40;i++){ float k=(float(i)+.5+j)/40.-.5; float a=float(i)*2.4+j; r+=min(texture2D(tDiffuse,uv+vec2(cos(a)*.16,k)*${blur.toFixed(4)}).rgb,vec3(1.6)); }
          r/=40.; float f=.05+.55*pow(1.-max(V.y,0.),4.);
          gl_FragColor=vec4(col+r*f*gloss,1.); }`,
    },
  });
  floor.rotation.x = -Math.PI / 2;
  return floor;
}
