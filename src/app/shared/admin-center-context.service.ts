import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type BorealCentre = '' | 'Tunis' | 'Sousse' | 'Sfax';

@Injectable({ providedIn: 'root' })
export class AdminCenterContextService {
  private readonly selectedSubject = new BehaviorSubject<BorealCentre>('');
  readonly selectedCentre$ = this.selectedSubject.asObservable();
  private serverScope: string | null = null;
  private sessionReady = false;

  get selectedCentre(): BorealCentre { return this.selectedSubject.value; }
  get centreScope(): string | null { return this.serverScope; }
  get isSessionReady(): boolean { return this.sessionReady; }

  acceptSession(centreScope: string | null): void {
    this.serverScope = centreScope || null;
    this.sessionReady = true;
    if (this.serverScope) this.selectedSubject.next(this.validCentre(this.serverScope));
    else this.selectedSubject.next('');
  }

  setSelectedCentre(value: string): BorealCentre {
    const candidate = this.validCentre(value);
    if (!this.sessionReady) return this.selectedSubject.value;
    if (this.serverScope && candidate !== this.serverScope) return this.selectedSubject.value;
    if (candidate !== this.selectedSubject.value) this.selectedSubject.next(candidate);
    return candidate;
  }

  clearSession(): void {
    this.serverScope = null;
    this.sessionReady = false;
    this.selectedSubject.next('');
  }

  private validCentre(value: string): BorealCentre {
    return value === 'Tunis' || value === 'Sousse' || value === 'Sfax' ? value : '';
  }
}
