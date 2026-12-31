// The start screen's moving picture (three.js scenes in src/splash, no photographs).
// node tools/render-splash.mjs                  -> client/src/assets/splash/
// node tools/render-splash.mjs stills 1.5,5.2   -> single pictures at these seconds, in .cache/splash
import { bundle } from '@remotion/bundler';
import { openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), work = path.join(root, '.cache/splash'), assets = path.resolve(root, '../client/src/assets/splash');
fs.mkdirSync(work, { recursive: true });
const own = path.join(process.env.USERPROFILE ?? '', '.cache/hyperframes/chrome/chrome-headless-shell/win64-152.0.7977.30/chrome-headless-shell-win64/chrome-headless-shell.exe');
const chrome = process.env.CHROME || own, browserExecutable = fs.existsSync(chrome) ? chrome : null, chromiumOptions = { gl: 'angle' };
const [mode, times = '', scale = '0.6'] = process.argv.slice(2);
const t0 = Date.now(), log = (...x) => console.log(...x, `${((Date.now() - t0) / 1000).toFixed(0)}s`);

const serveUrl = await bundle({ entryPoint: path.join(root, 'src/splash/index.tsx'), outDir: path.join(work, 'bundle'), publicDir: path.join(root, 'public'), symlinkPublicDir: true, webpackOverride: (x) => ({ ...x, cache: { type: 'filesystem', cacheDirectory: path.join(work, 'webpack'), compression: false } }) });
const browser = await openBrowser('chrome', { browserExecutable, chromiumOptions });
const base = { serveUrl, chromiumOptions, puppeteerInstance: browser, browserExecutable, timeoutInMilliseconds: 240000, logLevel: 'warn', onBrowserLog: (l) => { if (l.type === "error" || /THREE|shader/i.test(l.text)) console.log(l.text.slice(0, 900)); } };
const composition = await selectComposition({ ...base, id: 'Splash' });
if (mode === 'stills') {
  for (const s of times.split(',').map(Number)) { await renderStill({ ...base, composition, frame: Math.min(composition.durationInFrames - 1, Math.round(s * composition.fps)), output: path.join(work, `s${s.toFixed(2)}.jpg`), imageFormat: 'jpeg', jpegQuality: 88, scale: Number(scale) }); log('picture', s); }
} else {
  const raw = path.join(work, 'raw.mp4');
  await renderMedia({ ...base, composition, codec: 'h264', crf: 12, imageFormat: 'jpeg', jpegQuality: 98, concurrency: 1, muted: true, outputLocation: raw, pixelFormat: 'yuv420p', colorSpace: 'bt709', onProgress: ({ renderedFrames }) => { if (renderedFrames % 30 === 0) log('frame', renderedFrames); } });
  fs.mkdirSync(assets, { recursive: true });
  // small enough for forty cabins, playable from its first bytes, and within what old video chips can decode
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-an', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '25', '-profile:v', 'high', '-level:v', '4.1', '-refs', '4', '-maxrate', '7M', '-bufsize', '9M', '-pix_fmt', 'yuv420p', '-tune', 'film', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', path.join(assets, 'start.mp4')], { stdio: 'inherit' });
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '6.6', '-i', raw, '-frames:v', '1', '-vf', 'scale=1600:-1', '-quality', '80', path.join(assets, 'start.webp')], { stdio: 'inherit' });
  for (const f of fs.readdirSync(assets)) log(f, `${(fs.statSync(path.join(assets, f)).size / 1024).toFixed(0)} KB`);
}
await browser.close({ silent: true }); log('done'); process.exit(0);
