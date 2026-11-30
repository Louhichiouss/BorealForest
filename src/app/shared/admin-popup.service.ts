import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type AdminPopupKind = 'info' | 'success' | 'error' | 'confirm' | 'prompt';

export interface AdminPopupRequest {
  kind: AdminPopupKind;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  placeholder: string;
  initialValue?: string;
  resolve?: (value: boolean | string | null) => void;
}

@Injectable({ providedIn: 'root' })
export class AdminPopupService {
  private readonly currentSubject = new BehaviorSubject<AdminPopupRequest | null>(null);
  readonly current$ = this.currentSubject.asObservable();
  private readonly queue: AdminPopupRequest[] = [];

  notify(message: string, kind: 'info' | 'success' | 'error' = 'info', title = ''): void {
    this.enqueue({ kind, title: title || this.defaultTitle(kind), message, confirmLabel: 'Compris', cancelLabel: '', placeholder: '' });
  }

  confirm(message: string, title = 'Confirmer cette action', confirmLabel = 'Confirmer', cancelLabel = 'Annuler'): Promise<boolean> {
    return new Promise(resolve => this.enqueue({ kind: 'confirm', title, message, confirmLabel, cancelLabel, placeholder: '', resolve: value => resolve(value === true) }));
  }

  prompt(message: string, initialValue = '', title = 'Motif requis', placeholder = 'Saisir un motif'): Promise<string | null> {
    return new Promise(resolve => this.enqueue({ kind: 'prompt', title, message, confirmLabel: 'Continuer', cancelLabel: 'Annuler', placeholder, initialValue, resolve: value => resolve(typeof value === 'string' ? value : null) }));
  }

  complete(value: boolean | string | null): void {
    const active = this.currentSubject.value;
    if (!active) return;
    active.resolve?.(value);
    this.currentSubject.next(null);
    this.showNext();
  }

  private enqueue(request: AdminPopupRequest): void {
    if (this.currentSubject.value) this.queue.push(request);
    else this.currentSubject.next(request);
  }

  private showNext(): void {
    if (!this.currentSubject.value && this.queue.length) this.currentSubject.next(this.queue.shift() || null);
  }

  private defaultTitle(kind: AdminPopupKind): string {
    if (kind === 'success') return 'Opération réussie';
    if (kind === 'error') return 'Une erreur est survenue';
    return 'Information';
  }
}
