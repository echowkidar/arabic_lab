// Turns a PDF, Word or text file into page elements. Loaded only when a document is opened.
import type { DocFormat } from './docSync';

export interface RenderedDocument {
  /** Unscaled width of the pages. */
  width: number;
  /** Elements that mark a place in the document, in reading order; the same on every PC. */
  anchors: HTMLElement[];
  pages: HTMLElement[];
  /** Real text whose size and colour can change (a PDF page is a picture). */
  flows: boolean;
  /** Draw sharply at this scale (PDF pages are pictures). */
  setScale: (scale: number) => void;
  dispose: () => void;
}

const PAGE_GAP = 14;

async function renderPdf(data: ArrayBuffer, host: HTMLElement, scroller: HTMLElement, selectable: boolean): Promise<RenderedDocument> {
  // The legacy build also runs on the desktop app's older Chromium.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { default: PdfWorker } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker');
  const port = new PdfWorker();
  const worker = pdfjs.PDFWorker.fromPort({ port });
  const task = pdfjs.getDocument({ data, worker, isEvalSupported: false });
  const stopAll = () => { void task.destroy().catch(() => {}).then(() => port.terminate()); };
  try {
    const pdf = await task.promise;
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
    const sizes = pages.map((p) => p.getViewport({ scale: 1 }));
    const width = Math.max(...sizes.map((s) => s.width));
    let scale = 1;
    const shown = new Map<number, { cancel: () => void }>();
    const boxes = sizes.map((s) => {
      const box = document.createElement('div');
      box.style.cssText = `position:relative;width:${s.width}px;height:${s.height}px;margin:0 auto ${PAGE_GAP}px;background:#fff`;
      host.appendChild(box);
      return box;
    });

    // Invisible letters over the picture, so that words can be selected.
    const addText = (i: number) => {
      const text = document.createElement('div');
      text.className = 'doc-text';
      boxes[i].appendChild(text);
      const layer = new pdfjs.TextLayer({ textContentSource: pages[i].streamTextContent(), container: text, viewport: sizes[i] });
      layer.render().then(() => {
        // While selecting, this covers the gaps: otherwise the selection jumps to the end of the page.
        const end = document.createElement('div');
        end.className = 'doc-text-end';
        text.appendChild(end);
        text.addEventListener('pointerdown', () => {
          end.style.top = '0';
          window.addEventListener('pointerup', () => { end.style.top = ''; }, { once: true });
        });
      }, () => { /* scanned page or closed: no words to select */ });
    };

    const draw = (i: number) => {
      shown.get(i)?.cancel();
      const sharp = Math.min(scale * Math.min(window.devicePixelRatio || 1, 2), 4000 / sizes[i].width);
      const viewport = pages[i].getViewport({ scale: sharp });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
      const job = pages[i].render({ canvasContext: canvas.getContext('2d')!, viewport });
      shown.set(i, job);
      job.promise.then(() => {
        if (shown.get(i) !== job) return;
        boxes[i].querySelector('canvas')?.remove();
        boxes[i].prepend(canvas);
      }, () => { /* cancelled */ });
    };
    // Only pages near the screen are kept as pictures: long files must not fill the memory.
    const watcher = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const i = boxes.indexOf(e.target as HTMLDivElement);
        if (e.isIntersecting) { if (!shown.has(i)) { draw(i); if (selectable) addText(i); } }
        else if (shown.has(i)) { shown.get(i)!.cancel(); shown.delete(i); boxes[i].replaceChildren(); }
      }
    }, { root: scroller, rootMargin: '100% 0px' });
    boxes.forEach((b) => watcher.observe(b));

    let timer: number | undefined;
    return {
      width,
      anchors: boxes, pages: boxes, flows: false,
      setScale: (s) => {
        if (Math.abs(s - scale) < 0.01) return;
        scale = s;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { [...shown.keys()].forEach(draw); }, 200);
      },
      dispose: () => { window.clearTimeout(timer); watcher.disconnect(); shown.forEach((j) => j.cancel()); stopAll(); },
    };
  } catch (e) {
    stopAll();
    throw e;
  }
}

/** docx-preview writes the code of a Word symbol into the page as HTML: let only real codes through. */
function cleanSymbols(node: any): void {
  if (node?.type === 'symbol' && !/^[0-9a-f]{1,6}$/i.test(node.char)) node.char = '20';
  node?.children?.forEach(cleanSymbols);
}

async function renderDocx(data: ArrayBuffer, host: HTMLElement): Promise<RenderedDocument> {
  const { parseAsync, renderDocument: renderWord } = await import('docx-preview');
  const options = {
    inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false,
    renderAltChunks: false, // embedded HTML could run scripts
    useBase64URL: true,
  };
  const word = await parseAsync(data, options);
  // Text can sit in the body, in headers and footers, in notes and in comments.
  word.parts.forEach((p: any) => [p.body, p.rootElement, ...(p.notes || []), ...(p.comments || [])].forEach(cleanSymbols));
  await renderWord(word, host, host, options);
  // A click must not leave the lab app, and a file must not carry script links.
  host.querySelectorAll('a').forEach((a) => a.removeAttribute('href'));
  const pages = [...host.querySelectorAll<HTMLElement>('section')];
  if (pages.length === 0) throw new Error('Empty document');
  pages.forEach((p) => { p.style.marginBottom = `${PAGE_GAP}px`; p.style.background = '#fff'; p.style.color ||= '#000'; });
  const paragraphs = [...host.querySelectorAll<HTMLElement>('section > article p')];
  return {
    width: Math.max(...pages.map((p) => p.offsetWidth)),
    anchors: paragraphs.length ? paragraphs : pages, pages, flows: paragraphs.length > 0,
    setScale: () => {}, dispose: () => {},
  };
}

function renderText(data: ArrayBuffer, host: HTMLElement): RenderedDocument {
  let text = new TextDecoder('utf-8').decode(data);
  if (text.includes('\uFFFD')) text = new TextDecoder('windows-1256').decode(data); // older Arabic / Urdu files
  const page = document.createElement('div');
  page.style.cssText = 'width:794px;min-height:1000px;padding:56px;background:#fff;color:#111;font-size:17px;line-height:1.8;overflow-wrap:anywhere';
  const lines = text.split(/\r?\n/).map((line) => {
    const p = document.createElement('p');
    p.dir = 'auto';
    p.style.whiteSpace = 'pre-wrap';
    p.textContent = line || '\u00A0';
    return p;
  });
  page.append(...lines);
  host.appendChild(page);
  return { width: 794, anchors: lines, pages: [page], flows: true, setScale: () => {}, dispose: () => {} };
}

export async function renderDocument(format: DocFormat, url: string, host: HTMLElement, scroller: HTMLElement, signal: AbortSignal, selectable = false): Promise<RenderedDocument> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.arrayBuffer();
  if (format === 'pdf') return renderPdf(data, host, scroller, selectable);
  if (format === 'docx') return renderDocx(data, host);
  return renderText(data, host);
}
