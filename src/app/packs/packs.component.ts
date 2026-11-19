import { Component, OnInit } from '@angular/core';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';

@Component({
  selector: 'app-packs',
  templateUrl: './packs.component.html',
  styleUrls: ['./packs.component.css']
})
export class PacksComponent implements OnInit {
  rows: any[] = [];
  filtered: any[] = [];
  search = '';
  centre = '';
  loading = false;
  message = '';

  constructor(private app: AppComponent, private service: ServiceService) {}

  ngOnInit(): void {
    this.app.hideHeaderAndFooter = true;
    this.load();
  }

  load(): void {
    this.loading = true;
    this.service.getPatientPacks().subscribe({
      next: (res: any) => {
        this.rows = Array.isArray(res?.data) ? res.data : [];
        this.applyFilters();
        this.loading = false;
      },
      error: () => {
        this.rows = [];
        this.filtered = [];
        this.message = 'La liste des packs nécessite la configuration locale et la migration OHB validée.';
        this.loading = false;
      }
    });
  }

  applyFilters(): void {
    const query = this.search.trim().toLocaleLowerCase('fr');
    this.filtered = this.rows.filter(row =>
      (!this.centre || row.centre === this.centre) &&
      (!query || `${row.patient_name || ''} ${row.pack_name || ''} ${row.card_uid || ''}`.toLocaleLowerCase('fr').includes(query))
    );
  }

  renew(row: any): void {
    const sessions = Number(prompt('Nombre de séances à ajouter :', '5'));
    if (!Number.isInteger(sessions) || sessions < 1) return;
    const amountInput = prompt('Montant payé (laisser vide si non disponible) :', '');
    const amount = amountInput === null || amountInput.trim() === '' ? 0 : Number(amountInput);
    if (!Number.isFinite(amount) || amount < 0) return;
    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `pack-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.service.renewPatientPack(Number(row.patient_id), sessions, amount, requestId).subscribe({
      next: (res: any) => {
        if (!res?.success) {
          this.message = res?.message || 'Renouvellement impossible.';
          return;
        }
        this.message = 'Pack renouvelé.';
        this.load();
      },
      error: () => this.message = 'Renouvellement indisponible. Vérifiez la configuration locale et le schéma.'
    });
  }
}
