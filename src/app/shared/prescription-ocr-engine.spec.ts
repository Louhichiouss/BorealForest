import { TesseractBrowserOcrEngine, deskewOcrCanvas, enhanceOcrCanvas, prepareOcrCanvas } from './prescription-ocr-engine';

describe('TesseractBrowserOcrEngine local image preparation', () => {
  it('upscales a small page within a bounded canvas size and keeps blank paper readable', () => {
    const source = document.createElement('canvas');
    source.width = 320; source.height = 200;
    const context = source.getContext('2d');
    expect(context).not.toBeNull();
    context!.fillStyle = '#fff'; context!.fillRect(0, 0, source.width, source.height);
    context!.fillStyle = '#24354b'; context!.font = '18px Arial'; context!.fillText('Fictional prescription', 12, 50);

    const prepared = prepareOcrCanvas(source);
    const deskewed = deskewOcrCanvas(prepared);
    const enhanced = enhanceOcrCanvas(deskewed.canvas);
    expect(prepared.width).toBeGreaterThan(source.width);
    expect(prepared.width * prepared.height).toBeLessThanOrEqual(7_000_000);
    expect(enhanced.width).toBe(prepared.width);
    expect(enhanced.height).toBe(prepared.height);
    const pixel = enhanced.getContext('2d')!.getImageData(enhanced.width - 2, enhanced.height - 2, 1, 1).data;
    expect(pixel[0]).toBeGreaterThan(220);
  });

  it('compares page segmentation modes and separately scans header, handwriting, stamp and footer regions', async () => {
    const source = document.createElement('canvas');
    source.width = 1800; source.height = 1100;
    const context = source.getContext('2d');
    expect(context).not.toBeNull();
    context!.fillStyle = '#fff'; context!.fillRect(0, 0, source.width, source.height);
    context!.fillStyle = '#111'; context!.font = '42px Arial'; context!.fillText('Fictional patient name: Alice Example', 90, 160);

    const worker = {
      setParameters: jasmine.createSpy('setParameters').and.resolveTo({}),
      recognize: jasmine.createSpy('recognize').and.resolveTo({ data: {
        text: 'Patient name: Alice Example', confidence: 63,
        blocks: [{ paragraphs: [{ lines: [{ text: 'Patient name: Alice Example', confidence: 63 }] }] }]
      } })
    };
    const engine = new TesseractBrowserOcrEngine();
    (engine as any).workerPromise = Promise.resolve(worker);
    const progress: number[] = [];
    const result = await engine.recognize(source, value => progress.push(value));

    const modes = worker.setParameters.calls.allArgs().map(([params]) => params.tessedit_pageseg_mode).filter(Boolean);
    expect(modes).toContain('3');
    expect(modes).toContain('6');
    expect(modes).toContain('11');
    const rects = worker.recognize.calls.allArgs().map(([, options]) => options.rectangle).filter(Boolean);
    expect(rects.length).toBe(5);
    expect(result.lines.map(line => line.text)).toEqual(['Patient name: Alice Example']);
    expect(result.confidence).toBe(63);
    expect(progress[progress.length - 1]).toBe(100);
  });
});
