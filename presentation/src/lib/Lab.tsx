import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { rnd } from './core';

/* The lab: 25 cabins in 5 rows facing the professor's wall (an arch of light). */
export const N = 25;
export const ROW = 2.75, COL = 2.75;
export const cabinPos = (i: number) => new THREE.Vector3(((i % 5) - 2) * COL, 0, Math.floor(i / 5) * ROW);
export const FRONT_Z = -5.2;
const idx = Array.from({ length: N }, (_, i) => i);

export const Cam: React.FC<{ pos: [number, number, number]; look: [number, number, number]; fov?: number; roll?: number }> = ({ pos, look, fov = 38, roll = 0 }) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  camera.fov = fov; camera.near = 0.05; camera.far = 120;
  camera.position.set(...pos); camera.up.set(Math.sin(roll), Math.cos(roll), 0); camera.lookAt(...look);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return null;
};

export const radialTexture = (() => {
  let t: THREE.Texture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!;
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.42)'); g.addColorStop(0.6, 'rgba(255,255,255,.09)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); t = new THREE.CanvasTexture(c); return t;
  };
})();

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3(), COLR = new THREE.Color();

type Xf = (i: number) => { p: [number, number, number]; r?: [number, number, number]; s?: [number, number, number] | number };
const Inst: React.FC<{ count?: number; xf: Xf; geometry: THREE.BufferGeometry; material: THREE.Material; color?: (i: number, c: THREE.Color) => void; order?: number }> =
  ({ count = N, xf, geometry, material, color, order = 0 }) => {
    const ref = useRef<THREE.InstancedMesh>(null);
    useLayoutEffect(() => {
      const m = ref.current!; const e = new THREE.Euler();
      for (let i = 0; i < count; i++) {
        const t = xf(i); e.set(...(t.r ?? [0, 0, 0]));
        const s = t.s ?? 1; typeof s === 'number' ? SC.setScalar(s) : SC.set(...s);
        M.compose(P.set(...t.p), Q.setFromEuler(e), SC); m.setMatrixAt(i, M);
        if (color) { color(i, COLR); m.setColorAt(i, COLR); }
      }
      m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, count]} frustumCulled={false} renderOrder={order} />;
  };

/* ---- monitor screens: one atlas texture, per-cabin brightness and "broadcast" mix ---- */
const screenVS = `attribute vec2 iCell; attribute float iOn; attribute float iCast; varying vec2 vUv; varying vec2 vRaw; varying float vOn; varying float vCast; varying float vD;
void main(){ vRaw=uv; vUv=(uv+iCell)/5.0; vOn=iOn; vCast=iCast; vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.0); vD=-mv.z; gl_Position=projectionMatrix*mv; }`;
const screenFS = `uniform sampler2D atlas; uniform sampler2D castTex; uniform float dim; uniform float fog; varying vec2 vUv; varying vec2 vRaw; varying float vOn; varying float vCast; varying float vD;
void main(){ vec3 a=texture2D(atlas,vUv).rgb; vec3 b=texture2D(castTex,vRaw).rgb; vec3 c=mix(a,b,vCast);
 float lum=dot(c,vec3(.3,.59,.11)); c=mix(c,c*(.55+.45*lum),.25);
 vec3 off=vec3(.012,.022,.019)+.02*smoothstep(1.2,.0,distance(vRaw,vec2(.2,1.)));
 vec3 o=mix(off,c*1.04,clamp(vOn,0.,1.)); o+=max(0.,vOn-1.)*vec3(.35,.9,.65);
 o*=dim*exp(-vD*fog); gl_FragColor=vec4(o,1.0); }`;

export const useScreens = (atlas: THREE.Texture, cast: THREE.Texture) => useMemo(() => {
  const geo = new THREE.PlaneGeometry(1, 0.5625);
  const cell = new Float32Array(N * 2);
  idx.forEach((i) => { cell[i * 2] = i % 5; cell[i * 2 + 1] = 4 - Math.floor(i / 5); });
  geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(cell, 2));
  const on = new THREE.InstancedBufferAttribute(new Float32Array(N), 1), cs = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  geo.setAttribute('iOn', on); geo.setAttribute('iCast', cs);
  const mk = (dim: number) => new THREE.ShaderMaterial({ uniforms: { atlas: { value: atlas }, castTex: { value: cast }, dim: { value: dim }, fog: { value: 0.012 } }, vertexShader: screenVS, fragmentShader: screenFS, side: THREE.DoubleSide });
  return { geo, on, cs, mat: mk(1), refl: mk(0.32) };
}, [atlas, cast]);

/* ---- floor: dark gloss + rings of sound ---- */
const floorVS = `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const floorFS = `varying vec3 vP; uniform vec4 src[26]; uniform vec3 col[26]; uniform float gridA; uniform vec3 cam;
void main(){ vec3 c=vec3(0.);
 for(int k=0;k<26;k++){ if(src[k].w<=0.001) continue; float d=distance(vP.xz,src[k].xy); float r=src[k].z;
   float w=.05+r*.018; float b=exp(-pow((d-r)/w,2.)); b+=.55*exp(-pow((d-r*.78)/w,2.)); b+=.3*exp(-pow((d-r*.56)/w,2.)); b+=.16*smoothstep(r,0.,d); c+=col[k]*b*src[k].w; }
 vec2 g=abs(fract(vP.xz/1.375+.5)-.5); float l=smoothstep(.012,.0,min(g.x,g.y)); float far=exp(-distance(vP,cam)*.09);
 c+=vec3(.05,.25,.18)*l*gridA*far; gl_FragColor=vec4(c,1.); }`;

export type Ring = { x: number; z: number; r: number; a: number; c: string };

export type LabProps = {
  atlas: THREE.Texture; cast: THREE.Texture; wallTex: THREE.Texture;
  on: (i: number) => number;            // monitor brightness (1 = normal, >1 = flash)
  castMix?: (i: number) => number;      // 0 own lesson, 1 professor's broadcast
  tint?: (i: number) => string;         // colour of the light a cabin gives off
  rings?: Ring[];
  wall?: number;                        // arch + big screen brightness
  wallImage?: number;                   // picture on the professor's wall
  people?: number;                      // 0 hides the students
  desks?: number;                       // 0..1 visibility of furniture
  beam?: (i: number) => number;         // vertical voice beam height
  fly?: (i: number) => { k: number; m: THREE.Matrix4 } | null; // monitor leaves its desk
  grid?: number;
};

const booth = (() => {
  let g: Record<string, THREE.BufferGeometry> | null = null;
  return () => g ??= {
    desk: new THREE.BoxGeometry(1.75, 0.06, 0.95), leg: new THREE.BoxGeometry(0.06, 0.74, 0.85),
    side: new THREE.BoxGeometry(0.035, 0.72, 1.05), edge: new THREE.BoxGeometry(0.04, 0.018, 1.06),
    bezel: new THREE.BoxGeometry(1.2, 0.7, 0.045), stand: new THREE.BoxGeometry(0.09, 0.26, 0.06), base: new THREE.CylinderGeometry(0.2, 0.22, 0.02, 24),
    body: new THREE.CapsuleGeometry(0.235, 0.42, 6, 18), head: new THREE.SphereGeometry(0.165, 22, 16),
    band: new THREE.TorusGeometry(0.185, 0.02, 8, 26, Math.PI), cup: new THREE.CylinderGeometry(0.075, 0.075, 0.06, 18),
    chair: new THREE.BoxGeometry(0.62, 0.62, 0.05), glow: new THREE.PlaneGeometry(1, 1),
  };
})();

const archShape = (w: number, h: number) => {
  // pointed Mughal-style arch
  const p = new THREE.CurvePath<THREE.Vector3>(); const v = (x: number, y: number) => new THREE.Vector3(x, y, 0);
  const s = h * 0.52;
  p.add(new THREE.LineCurve3(v(-w / 2, 0), v(-w / 2, s)));
  p.add(new THREE.CubicBezierCurve3(v(-w / 2, s), v(-w / 2, h * 0.8), v(-w * 0.2, h * 0.88), v(0, h)));
  p.add(new THREE.CubicBezierCurve3(v(0, h), v(w * 0.2, h * 0.88), v(w / 2, h * 0.8), v(w / 2, s)));
  p.add(new THREE.LineCurve3(v(w / 2, s), v(w / 2, 0)));
  return p;
};

const Furniture: React.FC<LabProps & { mirror?: boolean; screens: ReturnType<typeof useScreens> }> = ({ on, tint = () => '#7fe8c4', people = 1, desks = 1, beam, fly, mirror, screens, wall = 1, wallImage = 0, wallTex }) => {
  const g = booth();
  const mats = useMemo(() => {
    const k = mirror ? 0.35 : 1;
    const std = (color: string, r: number, m = 0.1) => { const x = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(k), roughness: r, metalness: m, side: mirror ? THREE.DoubleSide : THREE.FrontSide, transparent: true }); return x; };
    const add = (o: number) => new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: o * k, side: THREE.DoubleSide });
    return {
      desk: std('#1b2a25', 0.45), dark: std('#0c1512', 0.6), glass: std('#12241d', 0.25), bezel: std('#070b0a', 0.35, 0.4), person: std('#22332d', 0.78), cap: std('#dfe9e4', 0.4),
      edge: new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide }), glow: add(1), beam: add(1),
      big: new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.DoubleSide, toneMapped: false }), arch: new THREE.MeshBasicMaterial({ color: '#10b981', toneMapped: false }),
      arch2: new THREE.MeshBasicMaterial({ color: '#f2b33d', toneMapped: false }),
    };
  }, [mirror, wallTex]);
  Object.entries(mats).forEach(([k, m]) => { if (['desk', 'dark', 'glass', 'bezel', 'cap'].includes(k)) { m.opacity = desks; m.visible = desks > 0.01; } });
  mats.person.opacity = people * desks; mats.person.visible = people * desks > 0.01;
  mats.cap.visible = mats.person.visible; mats.cap.opacity = people * desks;
  mats.arch.color.set('#10b981').multiplyScalar((mirror ? 0.35 : 1.25) * wall); mats.arch2.color.set('#f2b33d').multiplyScalar((mirror ? 0.3 : 0.9) * wall);
  mats.big.color.setScalar((mirror ? 0.3 : 1) * wallImage);
  const arch = useMemo(() => [new THREE.TubeGeometry(archShape(9.6, 6.6) as any, 160, 0.035, 8), new THREE.TubeGeometry(archShape(10.5, 7.25) as any, 160, 0.014, 6)], []);
  const base = (i: number) => cabinPos(i);
  const lean = (i: number) => (rnd(i + 3) - 0.5) * 0.16;
  const off = (dx: number, y: number, dz: number, r?: [number, number, number]): Xf => (i) => { const b = base(i); return { p: [b.x + dx, y, b.z + dz], r }; };
  const person = (dx: number, y: number, dz: number, r?: [number, number, number]): Xf => (i) => { const b = base(i); return { p: [b.x + dx + lean(i) * (y > 1.2 ? 1 : 0.4), y + rnd(i) * 0.05, b.z + dz], r }; };
  const lit = (i: number, c: THREE.Color, k: number) => c.set(tint(i)).multiplyScalar(k * Math.min(1.8, on(i)));

  const scr = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = scr.current!, a = new THREE.Vector3(), b = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), sa = new THREE.Vector3(), sb = new THREE.Vector3();
    idx.forEach((i) => {
      const c = base(i); M.compose(P.set(c.x, 1.27, c.z - 0.115), Q.identity(), SC.set(1.12, 1.12, 1));
      const fl = fly?.(i);
      if (fl && fl.k > 0) {
        M.decompose(a, qa, sa); fl.m.decompose(b, qb, sb);
        const k = fl.k; a.lerp(b, k); a.y += Math.sin(k * Math.PI) * 0.9; qa.slerp(qb, k); sa.lerp(sb, k); M.compose(a, qa, sa);
      }
      m.setMatrixAt(i, M); screens.on.setX(i, on(i));
    });
    m.instanceMatrix.needsUpdate = true; screens.on.needsUpdate = true;
  });

  return (
    <group>
      <Inst xf={off(0, 0.75, 0.1)} geometry={g.desk} material={mats.desk} />
      <Inst xf={off(-0.82, 0.37, 0.1)} geometry={g.leg} material={mats.dark} />
      <Inst xf={off(0.82, 0.37, 0.1)} geometry={g.leg} material={mats.dark} />
      <Inst xf={off(-0.89, 1.1, 0.05)} geometry={g.side} material={mats.glass} />
      <Inst xf={off(0.89, 1.1, 0.05)} geometry={g.side} material={mats.glass} />
      <Inst xf={off(-0.89, 1.468, 0.05)} geometry={g.edge} material={mats.edge} color={(i, c) => lit(i, c, 0.75 * desks * (mirror ? 0.4 : 1))} />
      <Inst xf={off(0.89, 1.468, 0.05)} geometry={g.edge} material={mats.edge} color={(i, c) => lit(i, c, 0.75 * desks * (mirror ? 0.4 : 1))} />
      <Inst xf={off(0, 0.9, -0.17)} geometry={g.stand} material={mats.dark} />
      <Inst xf={off(0, 1.27, -0.145)} geometry={g.bezel} material={mats.bezel} />
      <Inst xf={person(0, 0.86, 0.98)} geometry={g.body} material={mats.person} />
      <Inst xf={person(0, 1.4, 0.94)} geometry={g.head} material={mats.person} />
      <Inst xf={person(0, 1.42, 0.94)} geometry={g.band} material={mats.cap} />
      <Inst xf={person(-0.18, 1.4, 0.94, [0, 0, Math.PI / 2])} geometry={g.cup} material={mats.cap} />
      <Inst xf={person(0.18, 1.4, 0.94, [0, 0, Math.PI / 2])} geometry={g.cup} material={mats.cap} />
      <Inst xf={off(0, 0.72, 1.26)} geometry={g.chair} material={mats.dark} />
      {/* light spilled by each monitor: halo behind it, pool on the desk, rim on the student */}
      <Inst xf={(i) => { const b = base(i); return { p: [b.x, 1.27, b.z - 0.2], s: [2.9, 2.1, 1] }; }} geometry={g.glow} material={mats.glow} color={(i, c) => lit(i, c, 0.46 * desks)} order={4} />
      <Inst xf={(i) => { const b = base(i); return { p: [b.x, 0.79, b.z + 0.18], r: [-Math.PI / 2, 0, 0], s: [1.9, 1.1, 1] }; }} geometry={g.glow} material={mats.glow} color={(i, c) => lit(i, c, 0.62 * desks)} order={4} />
      {beam && <Inst xf={(i) => { const b = base(i), h = Math.max(0.001, beam(i)); return { p: [b.x, 1.7 + h / 2, b.z + 0.6], s: [0.34, h * 1.25, 1] }; }} geometry={g.glow} material={mats.beam} color={(i, c) => c.set(tint(i)).multiplyScalar(beam(i) > 0.01 ? 1.1 : 0)} order={6} />}
      <instancedMesh ref={scr} args={[screens.geo, mirror ? screens.refl : screens.mat, N]} frustumCulled={false} renderOrder={5} />
      {people > 0.01 && <group position={[-3.95, 0, FRONT_Z + 1.1]}>
        <mesh material={mats.person} position={[0, 0.98, 0]}><capsuleGeometry args={[0.27, 1.0, 6, 20]} /></mesh>
        <mesh material={mats.person} position={[0, 1.9, 0]} geometry={g.head} />
      </group>}
      <group position={[0, 0, FRONT_Z]}>
        <mesh geometry={arch[0]} material={mats.arch} /><mesh geometry={arch[1]} material={mats.arch2} position={[0, 0, -0.25]} />
        {wallImage > 0.01 && <mesh position={[0, 2.75, 0.02]} material={mats.big}><planeGeometry args={[6.4, 3.6]} /></mesh>}
        <mesh position={[0, 2.8, -0.4]} scale={[17, 12, 1]} geometry={g.glow}><meshBasicMaterial map={radialTexture()} color="#10b981" transparent opacity={Math.min(0.75, (mirror ? 0.12 : 0.4) * wall)} blending={THREE.AdditiveBlending} depthWrite={false} /></mesh>
      </group>
    </group>
  );
};

export const Lab: React.FC<LabProps> = (p) => {
  const screens = useScreens(p.atlas, p.cast);
  const cam = useThree((s) => s.camera);
  const floor = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { src: { value: Array.from({ length: 26 }, () => new THREE.Vector4()) }, col: { value: Array.from({ length: 26 }, () => new THREE.Color()) }, gridA: { value: 0 }, cam: { value: new THREE.Vector3() } },
    vertexShader: floorVS, fragmentShader: floorFS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }), []);
  const rings = p.rings ?? [];
  for (let k = 0; k < 26; k++) { const r = rings[k]; r ? floor.uniforms.src.value[k].set(r.x, r.z, r.r, r.a) : floor.uniforms.src.value[k].set(0, 0, 0, 0); if (r) floor.uniforms.col.value[k].set(r.c); }
  floor.uniforms.gridA.value = p.grid ?? 1; floor.uniforms.cam.value.copy(cam.position);
  if (p.castMix) idx.forEach((i) => screens.cs.setX(i, p.castMix!(i))); else idx.forEach((i) => screens.cs.setX(i, 0));
  screens.cs.needsUpdate = true;
  const w = p.wall ?? 1;
  return (
    <>
      <fog attach="fog" args={['#07130f', 12, 42]} />
      <ambientLight intensity={0.5} color="#9fd8c4" />
      <directionalLight position={[0, 7, FRONT_Z - 2]} intensity={0.5 + 1.7 * w} color="#5df0bd" />
      <directionalLight position={[-6, 9, 9]} intensity={0.35} color="#ffd79a" />
      <group scale={[1, -1, 1]}><Furniture {...p} screens={screens} mirror beam={undefined} /></group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 3]} renderOrder={1}><planeGeometry args={[90, 90]} /><meshBasicMaterial color="#050b09" transparent opacity={0.74} depthWrite={false} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 3]} material={floor} renderOrder={2}><planeGeometry args={[60, 60]} /></mesh>
      <Furniture {...p} screens={screens} />
    </>
  );
};

/* ---------- particles that travel between shapes ---------- */
const dustVS = `attribute vec3 b; attribute float r; uniform float mixv; uniform float t; uniform float size; uniform float jig; uniform float stag; varying float vR; varying float vK; varying float vD;
void main(){ float k=clamp((mixv*(1.+stag)-r*stag),0.,1.); k=k*k*(3.-2.*k); vec3 p=mix(position,b,k); float a=sin(k*3.14159);
 p+=a*vec3(sin(r*40.+t),cos(r*63.+t*1.1),sin(r*91.))*1.1; p+=jig*vec3(sin(t*1.3+r*50.),cos(t*1.1+r*80.),sin(t*.9+r*30.))*.03;
 vec4 mv=modelViewMatrix*vec4(p,1.); vD=-mv.z; vR=r; vK=k; gl_PointSize=size*(.55+r*.9)/vD; gl_Position=projectionMatrix*mv; }`;
const dustFS = `uniform vec3 c1; uniform vec3 c2; uniform float alpha; varying float vR; varying float vK; varying float vD;
void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.0,d); a*=a; vec3 c=mix(c1,c2,smoothstep(.35,.75,fract(vR*7.13))); gl_FragColor=vec4(c,a*alpha*(.35+.65*fract(vR*13.7))); }`;
export const Dust: React.FC<{ from: Float32Array; to: Float32Array; mix: number; t: number; size?: number; c1?: string; c2?: string; alpha?: number; jig?: number; stagger?: number }> =
  ({ from, to, mix, t, size = 60, c1 = '#6ee7b7', c2 = '#ffe08a', alpha = 1, jig = 1, stagger = 0.6 }) => {
    const { geo, mat } = useMemo(() => {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(from, 3)); geo.setAttribute('b', new THREE.BufferAttribute(to, 3));
      const r = new Float32Array(from.length / 3); for (let i = 0; i < r.length; i++) r[i] = rnd(i * 1.37 + 0.5); geo.setAttribute('r', new THREE.BufferAttribute(r, 1));
      const mat = new THREE.ShaderMaterial({ vertexShader: dustVS, fragmentShader: dustFS, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        uniforms: { mixv: { value: 0 }, t: { value: 0 }, size: { value: 1 }, jig: { value: 1 }, stag: { value: 0.6 }, c1: { value: new THREE.Color() }, c2: { value: new THREE.Color() }, alpha: { value: 1 } } });
      return { geo, mat };
    }, [from, to]);
    const u = mat.uniforms; u.mixv.value = mix; u.t.value = t; u.size.value = size; u.jig.value = jig; u.stag.value = stagger; u.c1.value.set(c1); u.c2.value.set(c2); u.alpha.value = alpha;
    return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={10} />;
  };

/** Samples points inside whatever `draw` paints on a w*h canvas. */
export const samplePoints = (n: number, w: number, h: number, worldH: number, draw: (x: CanvasRenderingContext2D) => void, depth = 0.25, seed = 1) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true })!; draw(x);
  const d = x.getImageData(0, 0, w, h).data; const hit: number[] = [];
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 120) hit.push(i);
  const out = new Float32Array(n * 3), s = worldH / h;
  for (let k = 0; k < n; k++) { const j = hit[Math.floor(rnd(k * 3.1 + seed) * hit.length)] ?? 0; out[k * 3] = ((j % w) + rnd(k + seed) - w / 2) * s; out[k * 3 + 1] = (h / 2 - Math.floor(j / w) - rnd(k * 1.7 + seed)) * s; out[k * 3 + 2] = (rnd(k * 2.3 + seed) - 0.5) * depth; }
  return out;
};
