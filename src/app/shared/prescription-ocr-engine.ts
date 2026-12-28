import { Injectable, InjectionToken, inject } from '@angular/core';
import type { Worker } from 'tesseract.js';

export type OcrRegion = 'page' | 'header' | 'handwriting' | 'stamp' | 'footer';
export interface PrescriptionOcrLine { text: string; confidence: number; region?: OcrRegion; }
export interface PrescriptionOcrRecognition { text: string; confidence: number; lines: PrescriptionOcrLine[]; }

export interface PrescriptionOcrEngine {
  readonly id: string;
  recognize(image: HTMLCanvasElement, onProgress: (progress: number) => void): Promise<PrescriptionOcrRecognition>;
}

interface OcrPass {
  region: OcrRegion;
  mode: '3' | '6' | '11';
  rectangle?: { left: number; top: number; width: number; height: number };
}
interface OcrPassResult { pass: OcrPass; confidence: number; lines: PrescriptionOcrLine[]; text: string; language: 'fra+ara' | 'ara'; }

const OCR_PASSES: OcrPass[] = [
  { region: 'page', mode: '3' },
  { region: 'page', mode: '6' },
  { region: 'page', mode: '11' },
  { region: 'header', mode: '6', rectangle: { left: 0, top: 0, width: 1, height: .34 } },
  { region: 'handwriting', mode: '11', rectangle: { left: 0, top: .18, width: 1, height: .62 } },
  { region: 'handwriting', mode: '6', rectangle: { left: 0, top: .18, width: 1, height: .62 } },
  { region: 'stamp', mode: '11', rectangle: { left: .30, top: .34, width: .70, height: .58 } },
  { region: 'footer', mode: '6', rectangle: { left: 0, top: .70, width: 1, height: .30 } }
];

const MAX_OCR_PIXELS = 7_000_000;
const MAX_OCR_EDGE = 2_900;
const TARGET_OCR_EDGE = 2_500;

function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }

function canvasFrom(source: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('CANVAS_UNAVAILABLE');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Scale the input to a useful reading size while bounding memory on mobile. */
export function prepareOcrCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const width = Math.max(1, source.width);
  const height = Math.max(1, source.height);
  const edge = Math.max(width, height);
  const desired = edge < TARGET_OCR_EDGE ? TARGET_OCR_EDGE / edge : Math.min(1, MAX_OCR_EDGE / edge);
  const pixelBound = Math.sqrt(MAX_OCR_PIXELS / (width * height));
  const scale = Math.max(.25, Math.min(desired, pixelBound));
  return canvasFrom(source, width * scale, height * scale);
}

/** Estimate small page skew from a downsampled ink projection, then deskew only when evidence is clear. */
export function deskewOcrCanvas(source: HTMLCanvasElement): { canvas: HTMLCanvasElement; angle: number } {
  const sampleWidth = Math.min(320, source.width);
  const sampleHeight = Math.max(1, Math.round(source.height * sampleWidth / source.width));
  const sample = canvasFrom(source, sampleWidth, sampleHeight);
  const context = sample.getContext('2d', { willReadFrequently: true });
  if (!context) return { canvas: source, angle: 0 };
  const { data } = context.getImageData(0, 0, sample.width, sample.height);
  const ink: Array<[number, number]> = [];
  for (let y = 2; y < sample.height - 2; y += 1) {
    for (let x = 2; x < sample.width - 2; x += 1) {
      const offset = (y * sample.width + x) * 4;
      const luminance = .2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2];
      if (luminance < 150) ink.push([x, y]);
    }
  }
  if (ink.length < 40) return { canvas: source, angle: 0 };

  const scoreAt = (degrees: number): number => {
    const slope = Math.tan(degrees * Math.PI / 180);
    const projection = new Uint16Array(sample.height + Math.ceil(Math.abs(slope) * sample.width) + 4);
    const offset = Math.ceil(Math.abs(slope) * sample.width / 2) + 2;
    for (const [x, y] of ink) projection[Math.round(y + slope * (x - sample.width / 2)) + offset] += 1;
    let score = 0;
    for (const count of projection) score += count * count;
    return score;
  };

  let best = 0;
  let bestScore = scoreAt(0);
  for (let degrees = -5; degrees <= 5.001; degrees += .5) {
    const score = scoreAt(degrees);
    if (score > bestScore) { best = degrees; bestScore = score; }
  }
  if (Math.abs(best) < .75 || bestScore < scoreAt(0) * 1.025) return { canvas: source, angle: 0 };

  const radians = best * Math.PI / 180;
  const rotated = document.createElement('canvas');
  rotated.width = source.width;
  rotated.height = source.height;
  const output = rotated.getContext('2d');
  if (!output) return { canvas: source, angle: 0 };
  output.fillStyle = '#fff';
  output.fillRect(0, 0, rotated.width, rotated.height);
  output.translate(rotated.width / 2, rotated.height / 2);
  output.rotate(radians);
  output.drawImage(source, -source.width / 2, -source.height / 2);
  return { canvas: rotated, angle: best };
}

/** Grayscale, adaptive contrast, slight brightness lift and unsharp masking for faint handwriting. */
export function enhanceOcrCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = canvasFrom(source, source.width, source.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('CANVAS_UNAVAILABLE');
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const histogram = new Uint32Array(256);
  const gray = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0, pixel = 0; i < image.data.length; i += 4, pixel += 1) {
    const value = Math.round(.2126 * image.data[i] + .7152 * image.data[i + 1] + .0722 * image.data[i + 2]);
    gray[pixel] = value;
    histogram[value] += 1;
  }
  const percentile = (fraction: number): number => {
    const target = Math.floor(gray.length * fraction);
    let count = 0;
    for (let value = 0; value < histogram.length; value += 1) {
      count += histogram[value];
      if (count >= target) return value;
    }
    return 0;
  };
  const low = percentile(.001);
  const high = percentile(.999);
  const hasUsefulContrast = high - low >= 24;
  const range = hasUsefulContrast ? high - low : 255;
  const leveled = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) {
    const level = hasUsefulContrast ? clamp((gray[i] - low) * 255 / range, 0, 255) : gray[i];
    // A mild gamma lift opens shadowed paper while preserving dark pen strokes.
    leveled[i] = Math.round(255 * Math.pow(level / 255, .94));
  }

  const width = canvas.width;
  const height = canvas.height;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      let value = leveled[index];
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const neighbors = leveled[index - 1] + leveled[index + 1] + leveled[index - width] + leveled[index + width];
        value = clamp(value + .55 * (value - neighbors / 4), 0, 255);
      }
      const offset = index * 4;
      image.data[offset] = image.data[offset + 1] = image.data[offset + 2] = value;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

@Injectable({ providedIn: 'root' })
export class TesseractBrowserOcrEngine implements PrescriptionOcrEngine {
  readonly id = 'tesseract-local-multi-pass';
  private workerPromise: Promise<Worker> | null = null;
  private progressCallback: (progress: number) => void = () => undefined;
  private passStart = 0;
  private passSpan = 0;

  async recognize(image: HTMLCanvasElement, onProgress: (progress: number) => void): Promise<PrescriptionOcrRecognition> {
    this.progressCallback = onProgress;
    onProgress(2);
    const scaled = prepareOcrCanvas(image);
    const deskewed = deskewOcrCanvas(scaled);
    const enhanced = enhanceOcrCanvas(deskewed.canvas);
    onProgress(10);

    const worker = await this.getWorker();
    await worker.setParameters({ user_defined_dpi: '300', preserve_interword_spaces: '1' });
    const passes: OcrPass[] = [
      { region: 'page', mode: '3' },
      { region: 'page', mode: '6' },
      { region: 'page', mode: '11' },
      ...OCR_PASSES.slice(3)
    ];
    const passResults: OcrPassResult[] = [];
    const span = 78 / passes.length;

    for (let index = 0; index < passes.length; index += 1) {
      const pass = passes[index];
      const passImage = index === 0 ? deskewed.canvas : enhanced;
      const rectangle = pass.rectangle ? {
        left: Math.round(pass.rectangle.left * passImage.width),
        top: Math.round(pass.rectangle.top * passImage.height),
        width: Math.max(1, Math.round(pass.rectangle.width * passImage.width)),
        height: Math.max(1, Math.round(pass.rectangle.height * passImage.height))
      } : undefined;
      this.passStart = 10 + index * span;
      this.passSpan = span;
      await worker.setParameters({ tessedit_pageseg_mode: pass.mode as any, user_defined_dpi: '300', preserve_interword_spaces: '1' });
      const result = await worker.recognize(passImage, rectangle ? { rectangle } : {}, { blocks: true });
      const score = Number(result.data.confidence);
      const blocks: any[] = (result.data as any).blocks || [];
      const lines: PrescriptionOcrLine[] = blocks.flatMap(block => (block.paragraphs || []).flatMap((paragraph: any) =>
        (paragraph.lines || []).map((line: any) => {
          const words = (line.words || []).map((word: any) => String(word.text || '').trim()).filter(Boolean);
          return {
          // Tesseract can omit inter-word spaces on Arabic RTL lines; its word
          // boxes preserve the segmentation, so rejoin those tokens explicitly.
          text: (words.length > 1 ? words.join(' ') : String(line.text || '')).trim(),
          confidence: Number.isFinite(Number(line.confidence)) ? Number(line.confidence) : score,
          region: pass.region
        }; })));
      if (!lines.length && String(result.data.text || '').trim()) {
        lines.push(...String(result.data.text).split(/\r?\n/).map((text: string) => ({ text: text.trim(), confidence: score, region: pass.region })).filter(line => line.text));
      }
      passResults.push({ pass, confidence: Number.isFinite(score) ? score : 0, lines, text: String(result.data.text || '').trim(), language: 'fra+ara' });
      onProgress(Math.round(10 + (index + 1) * span));
    }

    // Select a coherent full-page transcript first. Region passes are used to
    // recover corroborated/labelled details without appending every stray
    // glyph that a sparse-text pass can produce on handwriting or stamps.
    const preference = (mode: string): number => mode === '6' ? 2 : mode === '3' ? 1 : 0;
    const combinedFullPages = passResults.filter(item => item.pass.region === 'page');
    combinedFullPages.sort((a, b) => b.confidence - a.confidence || preference(b.pass.mode) - preference(a.pass.mode));
    let arabicResults: OcrPassResult[] = [];
    const combinedText = combinedFullPages[0]?.text || '';
    if (this.isArabicDominant(combinedText) && typeof (worker as any).reinitialize === 'function') {
      let initializedArabic = false;
      try {
        await worker.reinitialize('ara');
        initializedArabic = true;
        const arabicPasses: OcrPass[] = [
          { region: 'page', mode: '6' },
          { region: 'header', mode: '6', rectangle: { left: 0, top: 0, width: 1, height: .34 } },
          { region: 'handwriting', mode: '11', rectangle: { left: 0, top: .18, width: 1, height: .62 } },
          { region: 'stamp', mode: '11', rectangle: { left: .30, top: .34, width: .70, height: .58 } }
        ];
        const arabicSpan = 9 / arabicPasses.length;
        for (let index = 0; index < arabicPasses.length; index += 1) {
          const pass = arabicPasses[index];
          const rectangle = pass.rectangle ? {
            left: Math.round(pass.rectangle.left * enhanced.width), top: Math.round(pass.rectangle.top * enhanced.height),
            width: Math.max(1, Math.round(pass.rectangle.width * enhanced.width)), height: Math.max(1, Math.round(pass.rectangle.height * enhanced.height))
          } : undefined;
          this.passStart = 88 + index * arabicSpan;
          this.passSpan = arabicSpan;
          await worker.setParameters({ tessedit_pageseg_mode: pass.mode as any, user_defined_dpi: '300', preserve_interword_spaces: '1' });
          const result = await worker.recognize(enhanced, rectangle ? { rectangle } : {}, { blocks: true });
          const score = Number(result.data.confidence);
          const blocks: any[] = (result.data as any).blocks || [];
          const lines: PrescriptionOcrLine[] = blocks.flatMap(block => (block.paragraphs || []).flatMap((paragraph: any) =>
            (paragraph.lines || []).map((line: any) => {
              const words = (line.words || []).map((word: any) => String(word.text || '').trim()).filter(Boolean);
              return { text: (words.length > 1 ? words.join(' ') : String(line.text || '')).trim(), confidence: Number(line.confidence) || score, region: pass.region };
            })));
          if (!lines.length && String(result.data.text || '').trim()) {
            lines.push(...String(result.data.text).split(/\r?\n/).map((text: string) => ({ text: text.trim(), confidence: score, region: pass.region })).filter(line => line.text));
          }
          arabicResults.push({ pass, confidence: Number.isFinite(score) ? score : 0, lines, text: String(result.data.text || '').trim(), language: 'ara' });
          onProgress(Math.round(88 + (index + 1) * arabicSpan));
        }
      } catch {
        // Keep the combined French/Arabic transcript if the optional Arabic
        // specialist pass is unavailable on this device.
        arabicResults = [];
      } finally {
        if (initializedArabic) {
          try { await worker.reinitialize('fra+ara'); }
          catch { this.workerPromise = null; }
        }
      }
    }

    const activeResults = arabicResults.length ? arabicResults : passResults;
    const fullPages = activeResults.filter(item => item.pass.region === 'page');
    fullPages.sort((a, b) => b.confidence - a.confidence || preference(b.pass.mode) - preference(a.pass.mode));
    const primary = fullPages[0];
    const selected = new Map<string, PrescriptionOcrLine>();
    for (const line of primary?.lines || []) {
      const key = this.normalizedLine(line.text);
      if (key) selected.set(key, line);
    }

    const regionCandidates = new Map<string, PrescriptionOcrLine[]>();
    for (const passResult of activeResults.filter(item => item.pass.region !== 'page')) {
      for (const line of passResult.lines) {
        const key = this.normalizedLine(line.text);
        if (!key || selected.has(key)) continue;
        const matches = regionCandidates.get(key) || [];
        matches.push(line);
        regionCandidates.set(key, matches);
      }
    }
    for (const [key, candidates] of regionCandidates) {
      const line = [...candidates].sort((a, b) => b.confidence - a.confidence)[0];
      const corroborated = candidates.length > 1;
      const useful = this.isUsefulRegionLine(line.text);
      if (useful && (line.confidence >= 55 || corroborated)) selected.set(key, line);
    }

    const lines = [...selected.values()];
    const primaryText = arabicResults.length
      ? (primary?.lines.map(line => line.text).filter(Boolean).join('\n') || primary?.text || '')
      : (primary?.text || lines.map(line => line.text).join('\n'));
    const text = [primaryText, ...lines
      .filter(line => line.region !== 'page')
      .map(line => line.text)]
      .filter(Boolean)
      .join('\n')
      .split(/\r?\n/)
      .filter((line: string, index: number, all: string[]) => all.findIndex((value: string) => this.normalizedLine(value) === this.normalizedLine(line)) === index)
      .join('\n')
      .trim();
    const confidence = primary
      ? Math.round(primary.confidence)
      : Math.round(lines.reduce((sum, line) => sum + line.confidence, 0) / Math.max(1, lines.length));
    onProgress(100);
    return { text, confidence: clamp(confidence, 0, 100), lines };
  }

  private normalizedLine(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  private isUsefulRegionLine(value: string): boolean {
    return /(?:\bdr\.?\b|\bdocteur\b|\bpatient\b|\bnom\b|\bpr[ée]nom\b|\bsp[ée]cialit[ée]\b|\b(?:t[ée]l(?:[ée]phone)?|gsm|mobile|fax)\b|\b(?:date|ordonnance|prescri|naissance|s[ée]ance|[âa]ge)\b|\u0627\u0644\u0627\u0633\u0645|\u0627\u0644\u0645\u0631\u064a\u0636|\u0627\u0644\u0627\u062e\u062a\u0635\u0627\u0635|\u0647\u0627\u062a\u0641)/iu.test(value);
  }

  private isArabicDominant(value: string): boolean {
    const letters = value.match(/\p{L}/gu) || [];
    const arabic = value.match(/\p{Script=Arabic}/gu) || [];
    return arabic.length >= 5 && arabic.length / Math.max(1, letters.length) >= .18;
  }

  private async getWorker(): Promise<Worker> {
    if (!this.workerPromise) {
      this.workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('fra+ara', 1, {
        workerPath: '/assets/ocr/v1/tesseract/worker.min.js',
        langPath: '/assets/ocr/v1/lang',
        corePath: '/assets/ocr/v1/core',
        gzip: true,
        logger: event => this.progressCallback(Math.round(this.passStart + Number(event.progress || 0) * this.passSpan))
      }));
    }
    return this.workerPromise;
  }
}

export const PRESCRIPTION_OCR_ENGINE = new InjectionToken<PrescriptionOcrEngine>('PRESCRIPTION_OCR_ENGINE', {
  providedIn: 'root',
  factory: () => inject(TesseractBrowserOcrEngine)
});
