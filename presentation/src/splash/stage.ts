import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { kaabaShot, type Shot } from './kaaba';
import { madinaShot } from './madina';
import { NOISE, smooth } from './util';

/** Seconds: the Kaaba, a passage through the sky, then Madina. */
export const DURATION = 7.6, CUT = [3.15, 4.15] as const, SECOND = 3.1;

/** Sharp where the camera looks, soft before and behind it, like a real lens. */
class Lens extends Pass {
  private readonly quad: FullScreenQuad;
  private readonly m: THREE.ShaderMaterial;
  constructor(private readonly shot: Shot, height: number) {
    super();
    this.m = new THREE.ShaderMaterial({
      uniforms: { c: { value: null }, d: { value: null }, near: { value: 1 }, far: { value: 1 }, focus: { value: 1 }, range: { value: 1 }, most: { value: 1 }, px: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `varying vec2 v; uniform sampler2D c,d; uniform float near,far,focus,range,most; uniform vec2 px;
        // an endless highlight would turn into a black square in the glow
        vec3 get(vec2 u){ vec3 k=texture2D(c,u).rgb; return any(isnan(k))||any(isinf(k))?vec3(0.):min(k,vec3(14.)); }
        float dist(vec2 u){ float z=texture2D(d,u).x*2.-1.; return 2.*near*far/(far+near-z*(far-near)); }
        float soft(float z){ return clamp((abs(z-focus)-range)/(z>focus?z:focus)*1.6,0.,1.)*most; }
        void main(){ float z=dist(v), r=soft(z); vec3 s=get(v); float w=1.;
          for(int i=1;i<44;i++){ float k=sqrt(float(i)/44.)*most, a=float(i)*2.39996; vec2 u=v+vec2(cos(a),sin(a))*k*px; float zz=dist(u), rr=soft(zz); if(zz>z) rr=min(rr,r*1.2);
            float q=smoothstep(k-1.,k+1.,rr); s+=get(u)*q; w+=q; }
          gl_FragColor=vec4(s/w,1.); }`,
    });
    this.m.uniforms.px.value.set((9 / 16 / 1080) * (1080 / height), 1 / height); this.m.uniforms.most.value = (shot.lens.most * height) / 1080;
    this.quad = new FullScreenQuad(this.m);
  }
  render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const u = this.m.uniforms, { camera, lens } = this.shot;
    u.c.value = read.texture; u.d.value = read.depthTexture; u.near.value = camera.near; u.far.value = camera.far; u.focus.value = lens.focus; u.range.value = lens.range;
    r.setRenderTarget(write); this.quad.render(r);
  }
}

export class Stage {
  private readonly shots: { shot: Shot; composer: EffectComposer }[];
  private readonly out: FullScreenQuad;
  private readonly mat: THREE.ShaderMaterial;
  private readonly renderer: THREE.WebGLRenderer;
  constructor(canvas: HTMLCanvasElement, w: number, h: number) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(1); r.setSize(w, h, false); r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const pipe = (shot: Shot, strength: number, threshold: number) => {
      const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), composer = new EffectComposer(r, target);
      composer.renderToScreen = false; composer.addPass(new RenderPass(shot.scene, shot.camera)); composer.addPass(new Lens(shot, h)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), strength, 0.75, threshold));
      return { shot, composer };
    };
    this.shots = [pipe(kaabaShot(r, w / h), 0.34, 0.95), pipe(madinaShot(r, w / h), 0.3, 1.0)];
    this.mat = new THREE.ShaderMaterial({
      uniforms: { a: { value: null }, b: { value: null }, m: { value: 0 }, t: { value: 0 }, fade: { value: 1 }, ea: { value: 1 }, eb: { value: 1 } },
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `varying vec2 v; uniform sampler2D a,b; uniform float m,t,fade,ea,eb; ${NOISE}
        vec3 aces(vec3 x){ x*=.72; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
        void main(){
          float wipe=smoothstep(0.,1.,clamp(m*1.7-(1.-v.y)*.7+(fbm(vec3(v*3.,t*.4))-.5)*.5*step(.001,m)*step(m,.999),0.,1.));
          vec3 c=vec3(0.); if(m<1.) c+=(1.-wipe)*texture2D(a,v).rgb*ea; if(m>0.) c+=wipe*texture2D(b,v).rgb*eb;
          float edge=wipe*(1.-wipe)*4.; c+=vec3(1.,.66,.28)*edge*m*(1.-m)*4.*.085*(.4+1.2*fbm(vec3(v.x*4.,v.y*7.-t*2.,t)));
          vec2 q=v-.5; c*=1.-dot(q,q)*.75; c*=mix(.62,1.,smoothstep(0.,.30,v.y)); c=aces(c); c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.06);
          c=mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));
          c*=fade; c+=(hash(vec3(gl_FragCoord.xy,floor(t*30.)))-.5)*.012*fade; gl_FragColor=vec4(c,1.); }`,
      depthTest: false, depthWrite: false,
    });
    this.out = new FullScreenQuad(this.mat);
  }
  render(t: number) {
    const u = this.mat.uniforms, m = smooth(CUT[0], CUT[1], t), [a, b] = this.shots;
    if (m < 1) { a.shot.update(t); a.composer.render(1 / 30); u.a.value = a.composer.readBuffer.texture; }
    if (m > 0) { b.shot.update(t - SECOND); b.composer.render(1 / 30); u.b.value = b.composer.readBuffer.texture; }
    u.m.value = m; u.t.value = t; u.fade.value = smooth(-0.15, 0.9, t);
    this.renderer.setRenderTarget(null); this.out.render(this.renderer);
  }
}

export async function openStage(canvas: HTMLCanvasElement, w: number, h: number, font: string): Promise<Stage> {
  const f = new FontFace('AmiriSplash', `url(${font})`, { weight: '700' }); await f.load(); document.fonts.add(f);
  return new Stage(canvas, w, h);
}
