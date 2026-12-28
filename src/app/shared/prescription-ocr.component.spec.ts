import { PrescriptionOcrComponent } from './prescription-ocr.component';
import { PrescriptionOcrDraft, PrescriptionOcrService } from './prescription-ocr.service';
import { TesseractBrowserOcrEngine } from './prescription-ocr-engine';
import { fakeAsync, tick } from '@angular/core/testing';

async function syntheticImageFile(name: string, contentType: string, encodeAs: string): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 12; canvas.height = 8;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable in browser test.');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#111111'; context.fillRect(2, 2, 8, 4);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Image encoding failed.')), encodeAs));
  return new File([await blob.arrayBuffer()], name, { type: contentType });
}

function oneFile(file: File): FileList {
  return { length: 1, item: (index: number) => index === 0 ? file : null } as unknown as FileList;
}

async function syntheticPdf(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1500; canvas.height = 500;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable in browser test.');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#111111'; context.font = '56px Arial'; context.textBaseline = 'top';
  context.fillText('Fictional prescription OCR test', 70, 55);
  context.fillText('Patient name: Alice Fictive', 70, 155);
  const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PDF image encoding failed.')), 'image/jpeg', .94));
  const imageBytes = new Uint8Array(await jpeg.arrayBuffer());
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let length = 0;
  const add = (part: Uint8Array): void => { parts.push(part); length += part.length; };
  const addText = (value: string): void => add(encoder.encode(value));
  addText('%PDF-1.4\n');
  const offsets = [0];
  const contentStream = 'q\n612 0 0 204 0 294 cm\n/Im0 Do\nQ\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n',
    `4 0 obj\n<< /Length ${encoder.encode(contentStream).length} >>\nstream\n${contentStream}endstream\nendobj\n`
  ];
  objects.forEach(object => { offsets.push(length); addText(object); });
  offsets.push(length);
  addText(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageBytes.length} >>\nstream\n`);
  add(imageBytes);
  addText('\nendstream\nendobj\n');
  const xrefOffset = length;
  addText(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  offsets.slice(1).forEach(offset => addText(`${String(offset).padStart(10, '0')} 00000 n \n`));
  addText(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  const pdfBytes = new Uint8Array(length);
  let cursor = 0;
  parts.forEach(part => { pdfBytes.set(part, cursor); cursor += part.length; });
  return new File([pdfBytes], 'fictional-ocr-test.pdf', { type: 'application/pdf' });
}

describe('PrescriptionOcrComponent field review', () => {
  let component: PrescriptionOcrComponent;
  const draft: PrescriptionOcrDraft = {
    patientFirstName: 'Lina', patientLastName: 'Test', patientPhone: '', patientBirthDate: '', patientAge: '',
    doctorFirstName: 'Sami', doctorLastName: 'Médecin', doctorSpecialty: '', doctorPhone: '', doctorMobile: '', doctorFax: '',
    doctorAddress: '', doctorEmail: '', doctorRegistration: '', prescriptionDate: '', prescribedSessions: '', indication: '',
    rawText: 'anonymized OCR test text', confidence: 95, fieldConfidence: { patientFirstName: 91 }
  };

  beforeEach(() => {
    component = new PrescriptionOcrComponent({} as any);
    component.draft = { ...draft };
    component.sourceFile = new File(['anonymized'], 'synthetic.png', { type: 'image/png' });
    component.writableFields = ['patientFirstName', 'patientLastName'];
    component.existingValues = { patientFirstName: 'Lina déjà inscrite', patientLastName: '' };
    component.selectedFields = new Set(['patientLastName']);
  });

  it('shows current and proposed values and only emits the individually selected fields', () => {
    expect(component.currentValue('patientFirstName')).toBe('Lina déjà inscrite');
    expect(component.proposedValue('patientFirstName')).toBe('Lina');
    expect(component.isSelected('patientFirstName')).toBeFalse();
    expect(component.isWritable('doctorFirstName')).toBeFalse();

    let applied: any;
    component.applied.subscribe(value => applied = value);
    component.apply();

    expect(applied.selectedFields).toEqual(['patientLastName']);
    expect(applied.attachSourceDocument).toBeFalse();
    expect(applied.patientId).toBeNull();
  });

  it('allows an existing value to be replaced only after its field is explicitly selected', () => {
    component.toggleField('patientFirstName', true);
    expect(component.isSelected('patientFirstName')).toBeTrue();
    expect(component.currentValue('patientFirstName')).toBe('Lina déjà inscrite');
    expect(component.proposedValue('patientFirstName')).toBe('Lina');
  });

  it('opens in the browser top layer and closes without submitting a parent form', fakeAsync(() => {
    const dialog = { open: false, showModal: jasmine.createSpy('showModal').and.callFake(function(this: any) { this.open = true; }), close: jasmine.createSpy('close').and.callFake(function(this: any) { this.open = false; }) };
    (component as any).dialogRef = { nativeElement: dialog };
    component.open(); tick();
    expect(component.isOpen).toBeTrue();
    expect(dialog.showModal).toHaveBeenCalled();
    component.close();
    expect(dialog.close).toHaveBeenCalled();
    expect(component.isOpen).toBeFalse();
  }));

  it('does not close while the local OCR engine is processing', () => {
    const close = jasmine.createSpy('close');
    (component as any).dialogRef = { nativeElement: { open: true, close } };
    component.busy = true;
    component.close();
    expect(component.isOpen).toBeFalse();
    expect(close).not.toHaveBeenCalled();
  });

  it('previews JPG, JPEG and PNG using file signatures even when the browser MIME is blank or nonstandard', async () => {
    const cases = [
      await syntheticImageFile('fictional.jpg', '', 'image/jpeg'),
      await syntheticImageFile('fictional.jpeg', 'image/jpg', 'image/jpeg'),
      await syntheticImageFile('fictional.png', 'image/png', 'image/png')
    ];
    for (const file of cases) {
      await component.selectFile(oneFile(file));
      expect(component.error).withContext(file.name).toBe('');
      expect(component.sourceFile).toBe(file);
      expect(component.previewUrl.startsWith('blob:')).toBeTrue();
      expect(component.previewCanvas?.width).toBe(12);
      expect(component.previewCanvas?.height).toBe(8);
      await component.rotate();
      expect(component.previewCanvas?.width).toBe(8);
      expect(component.previewCanvas?.height).toBe(12);
      component.cropRect = { x: 0, y: 0, width: .5, height: .5 };
      const cropped = (component as any).imageForOcr() as HTMLCanvasElement;
      expect(cropped.width).toBe(4);
      expect(cropped.height).toBe(6);
    }
  });

  it('loads a local one-page PDF through the lazy PDF.js import and renders a preview canvas', async () => {
    component = new PrescriptionOcrComponent(new PrescriptionOcrService(new TesseractBrowserOcrEngine()));
    await component.selectFile(oneFile(await syntheticPdf()));
    expect(component.error).toBe('');
    expect(component.previewUrl.startsWith('data:image/png;base64,')).toBeTrue();
    expect(component.previewCanvas?.width).toBeGreaterThan(0);
    expect(component.previewCanvas?.height).toBeGreaterThan(0);
    await component.rotate();
    expect(component.previewCanvas?.width).toBeGreaterThan(0);
    component.pdfDocument?.destroy?.();
    const engine = { recognize: jasmine.createSpy('recognize').and.resolveTo({ text: 'fictional prescription', confidence: 90, lines: [] }) };
    component = new PrescriptionOcrComponent(new PrescriptionOcrService(engine as any));
    await component.selectFile(oneFile(await syntheticPdf()));
    await component.rotate();
    await component.analyze();
    expect(component.stage).toBe('review');
    expect(engine.recognize).toHaveBeenCalledWith(jasmine.any(HTMLCanvasElement), jasmine.any(Function));
    expect(component.draft?.rawText).toContain('fictional prescription');
    component.pdfDocument?.destroy?.();
  }, 60000);

  it('imports and analyzes a fictional PNG locally after the preview is ready', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 500;
    const context = canvas.getContext('2d');
    expect(context).not.toBeNull();
    if (!context) return;
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#111111'; context.font = '56px Arial'; context.textBaseline = 'top';
    context.fillText('Fictional prescription OCR test', 70, 55);
    context.fillText('Patient name: Alice Fictive', 70, 155);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Image encoding failed.')), 'image/png'));
    const file = new File([await blob.arrayBuffer()], 'fictional-prescription.png', { type: 'image/png' });
    component = new PrescriptionOcrComponent(new PrescriptionOcrService(new TesseractBrowserOcrEngine()));
    await component.selectFile(oneFile(file));
    expect(component.error).toBe('');
    expect(component.previewCanvas).not.toBeNull();
    await component.analyze();
    expect(component.stage).toBe('review');
    expect(component.draft?.rawText.toLowerCase()).toContain('patient');
    expect(component.progress).toBe(100);
  }, 60000);

  it('reports invalid document bytes with a specific message', async () => {
    const invalid = new File(['not an image or PDF'], 'fake.pdf', { type: 'application/pdf' });
    await component.selectFile(oneFile(invalid));
    expect(component.error).toContain('ne correspond pas');
  });

  it('explains worker, PDF.js import, password and Blob/CSP errors separately', () => {
    const diagnose = (error: unknown, kind: 'pdf' | 'image' | 'document') => (component as any).previewErrorMessage(error, kind) as string;
    expect(diagnose(new Error('PDFJS_WORKER_FAILED: 404'), 'pdf')).toContain('worker PDF.js local');
    expect(diagnose(new Error('PDFJS_IMPORT_FAILED'), 'pdf')).toContain('module PDF.js local');
    expect(diagnose(new Error('PDF_PASSWORD_REQUIRED'), 'pdf')).toContain('protégé par mot de passe');
    expect(diagnose(new DOMException('blocked', 'SecurityError'), 'image')).toContain('URL Blob/CSP');
  });

  it('starts with no fields selected after OCR and offers only compatible empty values as a user action', async () => {
    const engine = { recognize: jasmine.createSpy('recognize').and.resolveTo({ text: draft.rawText, confidence: 95, fieldConfidence: {}, draft: { ...draft } }) };
    component = new PrescriptionOcrComponent(engine as any);
    component.sourceFile = new File(['anonymized'], 'synthetic.png', { type: 'image/png' });
    component.previewCanvas = document.createElement('canvas');
    component.writableFields = ['patientFirstName', 'patientLastName', 'doctorFirstName'];
    component.existingValues = { patientFirstName: 'Nom déjà saisi', patientLastName: '', doctorFirstName: '' };

    await component.analyze();
    expect(component.selectedFields.size).toBe(0);
    component.selectCompatibleFields();
    expect([...component.selectedFields]).toEqual(['patientLastName', 'doctorFirstName']);
    expect(component.currentValue('patientFirstName')).toBe('Nom déjà saisi');
    expect(component.proposedValue('patientFirstName')).toBe('Lina');
  });
});
