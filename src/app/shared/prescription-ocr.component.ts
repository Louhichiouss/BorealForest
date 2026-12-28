import { Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { PrescriptionOcrDraft, PrescriptionOcrFieldKey, PrescriptionOcrService } from './prescription-ocr.service';

export interface OcrPatientCandidate { P_id: number; P_nom: string; P_prenom: string; P_tel?: string | number; P_region?: string; }
export interface OcrDoctorCandidate { id: number; first_name: string; last_name: string; specialty?: string; phone?: string; centre?: string; }
export interface PrescriptionOcrField { key: PrescriptionOcrFieldKey; label: string; kind?: 'date' | 'textarea' | 'number' | 'email' | 'tel'; }
export interface PrescriptionOcrApplied { draft: PrescriptionOcrDraft; file: File; selectedFields: PrescriptionOcrFieldKey[]; attachSourceDocument: boolean; patientId: number | null; doctorId: number | null; }

const OCR_FIELDS: PrescriptionOcrField[] = [
  { key: 'patientFirstName', label: 'Prénom du patient' }, { key: 'patientLastName', label: 'Nom du patient' },
  { key: 'patientPhone', label: 'Téléphone du patient', kind: 'tel' }, { key: 'patientBirthDate', label: 'Date de naissance', kind: 'date' },
  { key: 'patientAge', label: 'Âge détecté', kind: 'number' }, { key: 'doctorFirstName', label: 'Prénom du médecin' },
  { key: 'doctorLastName', label: 'Nom du médecin' }, { key: 'doctorSpecialty', label: 'Spécialité' },
  { key: 'doctorPhone', label: 'Téléphone fixe', kind: 'tel' }, { key: 'doctorMobile', label: 'Mobile / WhatsApp', kind: 'tel' },
  { key: 'doctorFax', label: 'Fax', kind: 'tel' }, { key: 'doctorEmail', label: 'E-mail', kind: 'email' },
  { key: 'doctorAddress', label: 'Adresse du cabinet' }, { key: 'doctorRegistration', label: 'N° d’inscription' },
  { key: 'prescriptionDate', label: 'Date de prescription', kind: 'date' },
  { key: 'prescribedSessions', label: 'Séances prescrites · suggestion', kind: 'number' },
  { key: 'indication', label: 'Indication transcrite · à vérifier', kind: 'textarea' }
];

@Component({ selector: 'app-prescription-ocr', templateUrl: './prescription-ocr.component.html', styleUrls: ['./prescription-ocr.component.scss'] })
export class PrescriptionOcrComponent {
  @ViewChild('ocrDialog') private dialogRef?: ElementRef<HTMLDialogElement>;
  @Input() patientCandidates: OcrPatientCandidate[] = [];
  @Input() doctorCandidates: OcrDoctorCandidate[] = [];
  @Input() allowPreparePatient = false;
  @Input() allowAttachDocument = false;
  @Input() patientCandidateSearchComplete = false;
  @Input() writableFields: PrescriptionOcrFieldKey[] = [];
  @Input() existingValues: Partial<Record<PrescriptionOcrFieldKey, string>> = {};
  @Output() applied = new EventEmitter<PrescriptionOcrApplied>();
  @Output() preparedPatient = new EventEmitter<{ draft: PrescriptionOcrDraft; file: File; selectedFields: PrescriptionOcrFieldKey[]; attachSourceDocument: boolean }>();
  @Output() recognized = new EventEmitter<PrescriptionOcrDraft>();
  selectedPatientId: number | null = null;
  selectedDoctorId: number | null = null;
  doctorAssociationConfirmed = false;
  isOpen = false;
  busy = false;
  progress = 0;
  error = '';
  stage: 'choose' | 'review' = 'choose';
  draft: PrescriptionOcrDraft | null = null;
  sourceFile: File | null = null;
  previewUrl = '';
  previewCanvas: HTMLCanvasElement | null = null;
  rotateDegrees = 0;
  attachSourceDocument = false;
  selectedFields = new Set<PrescriptionOcrFieldKey>();
  readonly fields = OCR_FIELDS;
  cropStart: { x: number; y: number } | null = null;
  cropRect: { x: number; y: number; width: number; height: number } | null = null;
  pdfDocument: any = null;
  pdfPageIndex = 1;
  zoom = 1;
  dragActive = false;
  cropMode = false;

  constructor(private readonly ocr: PrescriptionOcrService) {}

  open(): void { this.reset(); this.isOpen = true; setTimeout(() => { const dialog = this.dialogRef?.nativeElement; if (dialog && !dialog.open) dialog.showModal(); }, 0); }
  close(): void { if (this.busy) return; this.isOpen = false; const dialog = this.dialogRef?.nativeElement; if (dialog?.open) dialog.close(); this.clearPreview(); }
  onNativeClose(): void { if (this.isOpen) { this.isOpen = false; this.clearPreview(); } }
  onBackdrop(event: MouseEvent): void { if (event.target === this.dialogRef?.nativeElement) this.close(); }
  onDrop(event: DragEvent): void { event.preventDefault(); this.dragActive = false; const files = event.dataTransfer?.files; if (files?.length) void this.selectFile(files); }
  onDragOver(event: DragEvent): void { event.preventDefault(); this.dragActive = true; }
  onDragLeave(): void { this.dragActive = false; }
  adjustZoom(delta: number): void { this.zoom = Math.min(1.8, Math.max(.6, Math.round((this.zoom + delta) * 10) / 10)); }
  toggleCropMode(): void { this.cropMode = !this.cropMode; if (!this.cropMode) this.cropStart = null; }
  async selectFile(files: FileList | null): Promise<void> {
    const file = files?.item(0) || null;
    if (!file) return;
    this.error = '';
    this.clearPreview();
    this.sourceFile = null;
    if (file.size === 0) { this.error = 'Le fichier est vide.'; return; }
    if (file.size > 10 * 1024 * 1024) { this.error = 'Le document dépasse la limite de 10 Mo.'; return; }
    let kind: 'pdf' | 'image';
    try { kind = await this.detectDocumentKind(file); }
    catch (error) { this.error = this.previewErrorMessage(error, 'document'); return; }
    this.sourceFile = file;
    try {
      if (kind === 'pdf') await this.loadPdf(file); else await this.loadImage(file);
    } catch (error) { this.error = this.previewErrorMessage(error, kind); this.clearPreview(); }
  }

  private async detectDocumentKind(file: File): Promise<'pdf' | 'image'> {
    let signature: Uint8Array;
    try { signature = new Uint8Array(await file.slice(0, 8).arrayBuffer()); }
    catch { throw new Error('FILE_READ_FAILED'); }
    const startsWith = (bytes: number[]): boolean => bytes.every((value, index) => signature[index] === value);
    if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
    if (startsWith([0xff, 0xd8, 0xff]) || startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image';
    const mime = file.type.toLowerCase();
    if (['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(mime)) throw new Error('INVALID_FILE_SIGNATURE');
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (['pdf', 'jpg', 'jpeg', 'png'].includes(extension || '')) throw new Error('INVALID_FILE_SIGNATURE');
    throw new Error('UNSUPPORTED_FILE_TYPE');
  }

  private previewErrorMessage(error: unknown, kind: 'pdf' | 'image' | 'document'): string {
    const cause = error as { name?: string; message?: string };
    const name = String(cause?.name || '');
    const message = String(cause?.message || error || '');
    if (/FILE_READ_FAILED/.test(message)) return 'Le navigateur ne peut pas lire ce fichier local. Fermez-le dans une autre application puis réessayez.';
    if (/UNSUPPORTED_FILE_TYPE/.test(message)) return 'Format non pris en charge. Choisissez un fichier JPG, JPEG, PNG ou PDF.';
    if (/INVALID_FILE_SIGNATURE/.test(message)) return 'Le type déclaré du fichier ne correspond pas à son contenu. Réexportez-le en JPG, JPEG, PNG ou PDF.';
    if (name === 'SecurityError' || /createObjectURL|blob.*blocked|content security policy/i.test(message)) return 'Le navigateur a bloqué l’aperçu local (URL Blob/CSP). Rechargez localhost:4202 et réessayez.';
    if (/PDFJS_IMPORT_FAILED/.test(message)) return 'Le module PDF.js local n’a pas pu être chargé. Rechargez localhost:4202 pour mettre à jour le serveur de développement.';
    if (/PasswordException|password/i.test(name + ' ' + message)) return 'Ce PDF est protégé par mot de passe. Importez une copie déverrouillée.';
    if (/InvalidPDFException|MissingPDFException|FormatError|INVALID_PDF/i.test(name + ' ' + message)) return 'Ce PDF est incomplet ou invalide. Réexportez l’ordonnance au format PDF.';
    if (/PDF_PAGE_LIMIT_EXCEEDED/.test(message)) return 'Le PDF dépasse la limite de 10 pages. Séparez le document puis réessayez.';
    if (/worker|fetch|dynamically imported module|404/i.test(message)) return 'Le worker PDF.js local est introuvable ou bloqué. Vérifiez /assets/ocr/v1/pdfjs/pdf.worker.min.js puis rechargez localhost:4202.';
    if (kind === 'image' && (/IMAGE_DECODE_FAILED/.test(message) || name === 'EncodingError')) return 'Le fichier a une extension image, mais son contenu JPEG/PNG ne peut pas être décodé.';
    if (kind === 'image' && /CANVAS_UNAVAILABLE/.test(message)) return 'Le navigateur ne peut pas créer l’aperçu image (canvas indisponible).';
    if (kind === 'pdf') return `PDF non prévisualisable (${name || 'erreur de lecture'}). Réexportez le document puis réessayez.`;
    return `Aperçu impossible (${name || 'erreur de lecture'}). Vérifiez le fichier et réessayez.`;
  }

  private async loadImage(file: File): Promise<void> {
    try {
      this.previewUrl = URL.createObjectURL(file);
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
        try { element.src = this.previewUrl; } catch (error) { reject(error); }
      });
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('IMAGE_DECODE_FAILED');
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 2800 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('CANVAS_UNAVAILABLE');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      this.previewCanvas = canvas;
    } catch (error) {
      this.clearPreview();
      throw error;
    }
  }

  private async loadPdf(file: File): Promise<void> {
    let pdfjs: any;
    try { pdfjs = await import('pdfjs-dist/legacy/build/pdf'); }
    catch (error) { throw new Error(`PDFJS_IMPORT_FAILED: ${String((error as Error)?.message || error)}`); }
    pdfjs.GlobalWorkerOptions.workerSrc = '/assets/ocr/v1/pdfjs/pdf.worker.min.js';
    try {
      this.pdfDocument = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    } catch (error) {
      const reason = error as { name?: string; message?: string };
      if (reason?.name === 'PasswordException') throw new Error('PDF_PASSWORD_REQUIRED');
      if (reason?.name === 'InvalidPDFException' || reason?.name === 'MissingPDFException') throw new Error('INVALID_PDF');
      throw error;
    }
    if (this.pdfDocument.numPages > 10) { this.pdfDocument.destroy?.(); this.pdfDocument = null; throw new Error('PDF_PAGE_LIMIT_EXCEEDED'); }
    this.pdfPageIndex = 1;
    await this.renderPdfPage();
  }

  private async renderPdfPage(): Promise<void> {
    try {
      const page = await this.pdfDocument.getPage(this.pdfPageIndex);
      const initialViewport = page.getViewport({ scale: 1 });
      // Render medical handwriting at a higher resolution while bounding a
      // typical A4 page to roughly 6 MP for safe mobile memory use.
      const scale = Math.min(3.5, 2800 / Math.max(initialViewport.width, initialViewport.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('CANVAS_UNAVAILABLE');
      await page.render({ canvasContext: context, viewport }).promise;
      this.previewCanvas = canvas;
      this.previewUrl = canvas.toDataURL('image/png');
      this.cropRect = null;
    } catch (error) {
      if (/CANVAS_UNAVAILABLE/.test(String((error as Error)?.message || error))) throw error;
      const reason = error as { name?: string; message?: string };
      if (/worker|fetch|dynamically imported module|404/i.test(String(reason?.message || ''))) throw new Error(`PDFJS_WORKER_FAILED: ${String(reason?.message || '')}`);
      throw error;
    }
  }

  async changePdfPage(delta: number): Promise<void> { if (!this.pdfDocument || this.busy) return; const next = this.pdfPageIndex + delta; if (next < 1 || next > this.pdfDocument.numPages) return; this.pdfPageIndex = next; await this.renderPdfPage(); }


  async rotate(): Promise<void> {
    if (!this.previewCanvas || this.busy) return;
    const old = this.previewCanvas; const canvas = document.createElement('canvas'); canvas.width = old.height; canvas.height = old.width;
    const ctx = canvas.getContext('2d'); if (!ctx) return; ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(Math.PI / 2); ctx.drawImage(old, -old.width / 2, -old.height / 2);
    this.previewCanvas = canvas; this.rotateDegrees = (this.rotateDegrees + 90) % 360; this.previewUrl = canvas.toDataURL('image/png'); this.cropRect = null;
  }
  beginCrop(event: PointerEvent): void { if (!this.cropMode) return; const point = this.canvasPoint(event); this.cropStart = point; this.cropRect = { ...point, width: 0, height: 0 }; }
  moveCrop(event: PointerEvent): void { if (!this.cropStart) return; const point = this.canvasPoint(event); this.cropRect = { x: Math.min(this.cropStart.x, point.x), y: Math.min(this.cropStart.y, point.y), width: Math.abs(point.x - this.cropStart.x), height: Math.abs(point.y - this.cropStart.y) }; }
  endCrop(): void { this.cropStart = null; if (this.cropRect && (this.cropRect.width < 8 || this.cropRect.height < 8)) this.cropRect = null; if (this.cropRect) this.cropMode = false; }
  private canvasPoint(event: PointerEvent): { x: number; y: number } {
    const img = event.currentTarget as HTMLImageElement; const box = img.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)); const y = Math.max(0, Math.min(1, (event.clientY - box.top) / box.height));
    return { x, y };
  }
  private imageForOcr(): HTMLCanvasElement {
    if (!this.previewCanvas) throw new Error('Aucun document image.');
    if (!this.cropRect) return this.previewCanvas;
    const rect = this.cropRect; const x = Math.round(rect.x * this.previewCanvas.width); const y = Math.round(rect.y * this.previewCanvas.height);
    const width = Math.round(rect.width * this.previewCanvas.width); const height = Math.round(rect.height * this.previewCanvas.height);
    const crop = document.createElement('canvas'); crop.width = width; crop.height = height; crop.getContext('2d')?.drawImage(this.previewCanvas, x, y, width, height, 0, 0, width, height); return crop;
  }
  async analyze(): Promise<void> {
    if (!this.sourceFile || !this.previewCanvas || this.busy) return;
    this.busy = true; this.progress = 0; this.error = '';
    try {
      const result = await this.ocr.recognize(this.imageForOcr(), value => this.progress = value);
      this.draft = result.draft;
      this.selectedPatientId = null; this.selectedDoctorId = null;
      this.selectedFields.clear();
      this.stage = 'review'; this.recognized.emit(this.draft);
    }
    catch (error: any) { this.error = error?.message?.includes('fetch') ? 'Chargement du moteur OCR local impossible. Vérifiez la connexion au site puis réessayez.' : 'L’analyse OCR a échoué. Vous pouvez continuer en saisissant les informations manuellement.'; }
    finally { this.busy = false; }
  }
  candidatesForPatient(): OcrPatientCandidate[] {
    if (!this.draft) return [];
    const query = this.normalName(`${this.draft.patientFirstName} ${this.draft.patientLastName}`);
    if (!query) return [];
    return this.patientCandidates.filter(row => this.normalName(`${row.P_prenom} ${row.P_nom}`) === query || this.normalName(`${row.P_nom} ${row.P_prenom}`) === query).slice(0, 5);
  }
  candidatesForDoctor(): OcrDoctorCandidate[] {
    if (!this.draft) return [];
    const query = this.normalName(`${this.draft.doctorFirstName} ${this.draft.doctorLastName}`);
    if (!query) return [];
    return this.doctorCandidates.filter(row => this.normalName(`${row.first_name} ${row.last_name}`) === query || this.normalName(`${row.last_name} ${row.first_name}`) === query).slice(0, 5);
  }
  selectPatient(candidate: OcrPatientCandidate): void { if (!this.draft) return; this.selectedPatientId = candidate.P_id; this.draft.patientFirstName = candidate.P_prenom; this.draft.patientLastName = candidate.P_nom; this.draft.patientPhone = String(candidate.P_tel || ''); }
  selectDoctor(candidate: OcrDoctorCandidate): void { if (!this.draft) return; this.selectedDoctorId = candidate.id; this.doctorAssociationConfirmed = false; this.draft.doctorFirstName = candidate.first_name; this.draft.doctorLastName = candidate.last_name; this.draft.doctorSpecialty = candidate.specialty || ''; this.draft.doctorPhone = candidate.phone || ''; }
  fieldConfidenceLabel(field: string): string { const value = this.draft?.fieldConfidence[field]; return typeof value === 'number' && Number.isFinite(value) ? `Confiance de la ligne OCR : ${Math.round(value)} %` : ''; }
  isWritable(key: PrescriptionOcrFieldKey): boolean { return this.writableFields.includes(key); }
  isSelected(key: PrescriptionOcrFieldKey): boolean { return this.selectedFields.has(key); }
  selectCompatibleFields(): void { this.fields.filter(field => this.isWritable(field.key) && this.proposedValue(field.key) && !this.currentValue(field.key)).forEach(field => this.selectedFields.add(field.key)); }
  toggleField(key: PrescriptionOcrFieldKey, selected: boolean): void { if (selected) this.selectedFields.add(key); else this.selectedFields.delete(key); }
  currentValue(key: PrescriptionOcrFieldKey): string { return String(this.existingValues[key] || '').trim(); }
  proposedValue(key: PrescriptionOcrFieldKey): string { return String(this.draft?.[key] || '').trim(); }
  apply(): void { if (!this.draft || !this.sourceFile) return; this.applied.emit({ draft: this.draft, file: this.sourceFile, selectedFields: [...this.selectedFields], attachSourceDocument: this.allowAttachDocument && this.attachSourceDocument, patientId: this.selectedPatientId, doctorId: this.doctorAssociationConfirmed ? this.selectedDoctorId : null }); this.close(); }
  preparePatient(): void { if (!this.draft || !this.sourceFile || !this.selectedFields.size) return; this.preparedPatient.emit({ draft: this.draft, file: this.sourceFile, selectedFields: [...this.selectedFields], attachSourceDocument: this.allowAttachDocument && this.attachSourceDocument }); this.close(); }
  private normalName(value: string): string { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').replace(/^(?:dr\.?\s*)+/i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' '); }
  private clearPreview(): void { if (this.previewUrl.startsWith('blob:')) URL.revokeObjectURL(this.previewUrl); this.previewUrl = ''; this.previewCanvas = null; this.pdfDocument?.destroy?.(); this.pdfDocument = null; }
  private reset(): void { this.clearPreview(); this.busy = false; this.progress = 0; this.error = ''; this.stage = 'choose'; this.draft = null; this.sourceFile = null; this.rotateDegrees = 0; this.cropRect = null; this.cropMode = false; this.attachSourceDocument = false; this.selectedFields.clear(); this.zoom = 1; this.selectedPatientId = null; this.selectedDoctorId = null; this.doctorAssociationConfirmed = false; }
}
