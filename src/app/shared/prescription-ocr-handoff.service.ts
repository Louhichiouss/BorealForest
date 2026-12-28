import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { PrescriptionOcrDraft, PrescriptionOcrFieldKey } from './prescription-ocr.service';

export interface PrescriptionPatientHandoff { draft: PrescriptionOcrDraft; file: File; selectedFields: PrescriptionOcrFieldKey[]; attachSourceDocument: boolean; }

@Injectable({ providedIn: 'root' })
export class PrescriptionOcrHandoffService {
  private readonly subject = new Subject<PrescriptionPatientHandoff>();
  readonly preparedPatient$ = this.subject.asObservable();
  private pending: PrescriptionPatientHandoff | null = null;
  queue(value: PrescriptionPatientHandoff): void { this.pending = value; this.subject.next(value); }
  takePending(): PrescriptionPatientHandoff | null { const value = this.pending; this.pending = null; return value; }
}
