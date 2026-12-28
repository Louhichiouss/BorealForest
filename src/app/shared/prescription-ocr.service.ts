import { Inject, Injectable } from '@angular/core';
import { PRESCRIPTION_OCR_ENGINE, PrescriptionOcrEngine, PrescriptionOcrLine } from './prescription-ocr-engine';
import { PrescriptionOcrFieldCandidate, resolvePrescriptionOcrFields } from './prescription-ocr-hybrid';

export interface PrescriptionOcrDraft {
  patientFirstName: string;
  patientLastName: string;
  patientPhone: string;
  patientBirthDate: string;
  patientAge: string;
  doctorFirstName: string;
  doctorLastName: string;
  doctorSpecialty: string;
  doctorPhone: string;
  doctorMobile: string;
  doctorFax: string;
  doctorAddress: string;
  doctorEmail: string;
  doctorRegistration: string;
  prescriptionDate: string;
  prescribedSessions: string;
  indication: string;
  rawText: string;
  confidence: number;
  fieldConfidence: Record<string, number>;
}
export type PrescriptionOcrFieldKey = Exclude<keyof PrescriptionOcrDraft, 'rawText' | 'confidence' | 'fieldConfidence'>;

interface ParsedPrescriptionOcr {
  patientFirstName: string; patientLastName: string; patientPhone: string; patientBirthDate: string; patientAge: string;
  doctorFirstName: string; doctorLastName: string; doctorSpecialty: string; doctorPhone: string; doctorMobile: string;
  doctorFax: string; doctorAddress: string; doctorEmail: string; doctorRegistration: string;
  prescriptionDate: string; prescribedSessions: string; indication: string;
}

export interface PrescriptionOcrResult { text: string; confidence: number; fieldConfidence: Record<string, number>; draft: PrescriptionOcrDraft; }

@Injectable({ providedIn: 'root' })
export class PrescriptionOcrService {
  constructor(@Inject(PRESCRIPTION_OCR_ENGINE) private readonly engine: PrescriptionOcrEngine) {}

  resolveEngineCandidates(candidates: PrescriptionOcrFieldCandidate[]) {
    return resolvePrescriptionOcrFields(candidates);
  }

  async recognize(image: HTMLCanvasElement, onProgress: (progress: number) => void): Promise<PrescriptionOcrResult> {
    const result = await this.engine.recognize(image, onProgress);
    const text = result.text;
    const confidence = result.confidence;
    const parsed = this.parseText(text);
    const lines = result.lines;
    const fieldConfidence: Record<string, number> = {};
    Object.entries(parsed).forEach(([key, value]) => {
      if (!value) return;
      const needle = this.normalizeForMatch(value);
      const sourceLine = lines.find((line: PrescriptionOcrLine) => needle && this.normalizeForMatch(line.text).includes(needle));
      if (sourceLine && Number.isFinite(sourceLine.confidence)) fieldConfidence[key] = Math.round(sourceLine.confidence);
    });
    const draft: PrescriptionOcrDraft = {
      patientFirstName: parsed.patientFirstName || '', patientLastName: parsed.patientLastName || '', patientPhone: parsed.patientPhone || '',
      patientBirthDate: parsed.patientBirthDate || '', patientAge: parsed.patientAge || '', doctorFirstName: parsed.doctorFirstName || '',
      doctorLastName: parsed.doctorLastName || '', doctorSpecialty: parsed.doctorSpecialty || '', doctorPhone: parsed.doctorPhone || '',
      doctorMobile: parsed.doctorMobile || '', doctorFax: parsed.doctorFax || '', doctorAddress: parsed.doctorAddress || '',
      doctorEmail: parsed.doctorEmail || '', doctorRegistration: parsed.doctorRegistration || '', prescriptionDate: parsed.prescriptionDate || '',
      prescribedSessions: parsed.prescribedSessions || '', indication: parsed.indication || '', rawText: text, confidence, fieldConfidence
    };
    return { text, confidence, fieldConfidence, draft };
  }

  parseText(input: string): ParsedPrescriptionOcr {
    const lines = this.normalizeDigits(input).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const find = (pattern: RegExp): string => {
      for (const line of lines) {
        const match = line.match(pattern);
        if (match?.[1]) return match[1].trim().replace(/[|]+/g, ' ').replace(/\s{2,}/g, ' ').slice(0, 220);
      }
      return '';
    };
    // OCR often emits a period instead of a colon after a field label, e.g.
    // "Nom patient. Lina Test". Accept punctuation variants while still
    // requiring an explicit known label before extracting a value.
    const labeled = (labels: string): RegExp => new RegExp(`^\\s*(?:${labels})\\s*[:：.;；–—-]\\s*(.+)$`, 'i');
    const doctorLine = lines.find(line => /^(?:dr\.?|docteur|الدكتور|د\.?)[\s:]+/i.test(line));
    const doctorName = doctorLine ? doctorLine.replace(/^(?:dr\.?|docteur|الدكتور|د\.?)[\s:]+/i, '').replace(/\s{2,}.*/, '').trim() : '';
    const doctorParts = this.splitName(doctorName);
    const birth = find(labeled('date\\s+de\\s+naissance|naissance|تاريخ\\s+الولادة'));
    const appointmentDate = find(labeled('date\\s+(?:de\\s+)?(?:prescription|ordonnance)|prescrit\\s+le|تاريخ\\s+الوصفة'));
    const firstName = find(labeled('pr[eé]nom\\s+(?:du\\s+)?patient|pr[eé]nom|الاسم\\s+الأول|الاسم\\s+الشخصي'));
    const lastNamePattern = labeled('nom\\s+(?:de\\s+)?famille|nom\\s+(?:du\\s+)?patient|اسم\\s+العائلة|اللقب');
    const lastNameLine = lines.find(line => lastNamePattern.test(line)) || '';
    const lastName = lastNameLine.match(lastNamePattern)?.[1]?.trim() || '';
    const fullPatientName = /^\s*nom\s+(?:du\s+)?patient\b/i.test(lastNameLine) ? this.splitName(lastName) : { first: '', last: '' };
    const arabicFullName = find(labeled('اسم\\s+المريض|الاسم\\s+(?:الكامل|واللقب)|اسم\\s+ولقب'));
    const splitPatientName = this.splitName(arabicFullName);
    const phoneLine = lines.find(line => /(?:t[eé]l[eé]phone|mobile|gsm|t[eé]l\.?|هاتف|جوال)/i.test(line) && /patient/i.test(line));
    const doctorContactLines = lines.filter(line => /(?:t[eé]l[eé]phone|mobile|gsm|fax|portable|t[eé]l\.?|هاتف|جوال|فاكس)/i.test(line) && !/patient/i.test(line));
    const doctorMobileLine = doctorContactLines.find(line => /(?:mobile|gsm|portable|جوال)/i.test(line));
    const doctorFaxLine = doctorContactLines.find(line => /(?:fax|فاكس)/i.test(line));
    const doctorPhoneLine = doctorContactLines.find(line => !/(?:mobile|gsm|portable|fax|جوال|فاكس)/i.test(line)) || doctorContactLines.find(line => !/(?:fax|فاكس)/i.test(line));
    const doctorPhone = doctorPhoneLine ? this.extractPhone(doctorPhoneLine) : '';
    const doctorMobile = doctorMobileLine ? this.extractPhone(doctorMobileLine) : '';
    const doctorFax = doctorFaxLine ? this.extractPhone(doctorFaxLine) : '';
    const date = this.normalizeDate(appointmentDate);
    const birthDate = this.normalizeDate(birth);
    const sessions = find(/(?:nombre\s+de\s+)?(\d{1,3})\s*(?:s[eé]ances?|جلسات)/i);
    return {
      patientFirstName: firstName || splitPatientName.first || fullPatientName.first,
      patientLastName: fullPatientName.last || lastName || splitPatientName.last,
      patientPhone: phoneLine ? this.extractPhone(phoneLine) : '',
      patientBirthDate: birthDate, patientAge: find(labeled('(?:âge|age)\\s*(?:du\\s+patient)?|العمر')),
      doctorFirstName: doctorParts.first, doctorLastName: doctorParts.last,
      doctorSpecialty: find(labeled('sp[eé]cialit[eé]|sp[eé]cialit[eé] m[eé]dicale|اختصاص')),
      doctorPhone: doctorPhoneLine && !/fax|فاكس/i.test(doctorPhoneLine) ? doctorPhone : '',
      doctorMobile,
      doctorFax,
      doctorAddress: find(labeled('adresse\\s+(?:du\\s+)?cabinet|adresse|العنوان')),
      doctorEmail: (input.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i) || [''])[0],
      doctorRegistration: find(labeled('(?:n[o°]|num[eé]ro)\\s*(?:d\\s*\\x27?)?(?:inscription|ordre)(?:\\s+des\\s+m[eé]decins)?|رقم\\s+الترسيم')),
      prescriptionDate: date,
      prescribedSessions: sessions,
      indication: find(labeled('indication|motif\\s+m[eé]dical|cause|التشخيص|سبب')), 
    };
  }

  private splitName(value: string): { first: string; last: string } {
    const clean = value.replace(/^(?:m\.?|mme|madame|monsieur)\s+/i, '').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length < 2) return { first: '', last: '' };
    return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
  }
  private extractPhone(value: string): string {
    const digits = this.normalizeDigits(value).replace(/\D/g, '');
    const countryIndex = digits.indexOf('216');
    if (countryIndex >= 0) { const local = digits.slice(countryIndex + 3, countryIndex + 11); return /^[2-9]\d{7}$/.test(local) ? `216${local}` : ''; }
    const local = digits.match(/[2-9]\d{7}/)?.[0] || '';
    return local;
  }
  private normalizeForMatch(value: string): string { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
  private normalizeDigits(value: string): string { return value.replace(/[٠-٩۰-۹]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit) >= 0 ? '٠١٢٣٤٥٦٧٨٩'.indexOf(digit) : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))); }
  private normalizeDate(value: string): string {
    const match = value.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    if (!match) return '';
    const day = Number(match[1]), month = Number(match[2]), rawYear = Number(match[3]), year = rawYear < 100 ? 2000 + rawYear : rawYear;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
  }
}
