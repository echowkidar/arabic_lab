// node tools/render.mjs                      -> out/Arabic_Lab_Film.mp4
// node tools/render.mjs stills 10,200,900    -> review frames in .cache/stills
// node tools/render.mjs scenes hook,reveal    -> render just these scenes again (then run without arguments to join)
// NOBUNDLE=1 reuses the last bundle
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition, openBrowser } from '@remotion/renderer';
import { execFileSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const root = path.resolve(import.meta.dirname, '..');
const work = process.env.FILM_TMP || path.join(root, '.cache'); fs.mkdirSync(work, { recursive: true });
const chrome = process.env.CHROME || path.join(process.env.USERPROFILE ?? '', '.cache/hyperframes/chrome/chrome-headless-shell/win64-152.0.7977.30/chrome-headless-shell-win64/chrome-headless-shell.exe');
const browserExecutable = fs.existsSync(chrome) ? chrome : null;
const [mode = 'film', a, b, c] = process.argv.slice(2);
const bdir = path.join(work, 'bundle'); const t0 = Date.now(); const el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
let serveUrl = bdir;
if (!process.env.NOBUNDLE) serveUrl = await bundle({ entryPoint: path.join(root, 'src/index.ts'), outDir: bdir, publicDir: path.join(root, 'public'), symlinkPublicDir: true, webpackOverride: (x) => ({ ...x, cache: { type: 'filesystem', cacheDirectory: path.join(work, 'webpack'), compression: false } }) });
console.log('bundled', el());
const chromiumOptions = { gl: 'angle' };
const browser = await openBrowser('chrome', { browserExecutable, chromiumOptions });
const base = { serveUrl, chromiumOptions, puppeteerInstance: browser, browserExecutable, timeoutInMilliseconds: 240000, logLevel: 'warn', offthreadVideoCacheSizeInBytes: 64e6, mediaCacheSizeInBytes: 64e6 };
const inputProps = { audio: false };
const comp = await selectComposition({ ...base, id: 'Film', inputProps });
if (mode === 'cast') {
  await renderStill({ ...base, composition: await selectComposition({ ...base, id: 'Cast' }), output: path.join(root, 'public/cabins/cast.jpg'), imageFormat: 'jpeg', jpegQuality: 93 });
} else if (mode === 'stills') {
  const dir = path.join(work, 'stills'); fs.mkdirSync(dir, { recursive: true });
  for (const f of a.split(',').map(Number)) { await renderStill({ ...base, composition: comp, inputProps, frame: f, output: path.join(dir, `f${String(f).padStart(5, '0')}.jpg`), imageFormat: 'jpeg', jpegQuality: 86, scale: Number(b || 0.5) }); console.log(f, el()); }
} else {
  // one silent clip per scene (kept in work/parts, so a change re-renders only its own scene), then join + sound
  const TL = JSON.parse(fs.readFileSync(path.join(root, 'src/data/timeline.json'), 'utf8')), dir = path.join(work, 'parts'); fs.mkdirSync(dir, { recursive: true });
  const only = mode === 'scenes' ? a.split(',') : null;
  for (const s of TL.scenes) {
    const out = path.join(dir, s.id + '.mp4'); if (only ? !only.includes(s.id) : fs.existsSync(out)) continue;
    const tmp = path.join(dir, s.id + '.tmp.mp4');
    await renderMedia({ ...base, composition: comp, inputProps, codec: 'h264', crf: 17, x264Preset: 'medium', imageFormat: 'jpeg', jpegQuality: 95, concurrency: Number(process.env.CONC || 2), frameRange: [s.from, s.from + s.dur - 1], muted: true, outputLocation: tmp, pixelFormat: 'yuv420p', colorSpace: 'bt709' });
    fs.renameSync(tmp, out); console.log('scene', s.id, s.dur, el());
  }
  if (mode === 'film') {
    fs.mkdirSync(path.join(root, 'out'), { recursive: true });
    const list = path.join(dir, 'list.txt'); fs.writeFileSync(list, TL.scenes.map((s) => `file '${path.join(dir, s.id + '.mp4').replaceAll('\\', '/')}'`).join('\n'));
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', path.join(root, 'public/audio/mix.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-t', String(TL.frames / TL.fps), '-movflags', '+faststart', path.join(root, 'out/Arabic_Lab_Film.mp4')], { stdio: 'inherit' });
  }
}
await browser.close({ silent: true }); console.log('done', el()); process.exit(0);
