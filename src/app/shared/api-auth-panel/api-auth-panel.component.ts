import { Component, EventEmitter, OnInit, Output } from '@angular/core';
import { ServiceService } from '../../model/service.service';

export interface BorealApiUser {
  id: number;
  username: string;
  role: string;
  centre_scope: string | null;
}

@Component({
  selector: 'app-api-auth-panel',
  templateUrl: './api-auth-panel.component.html',
  styleUrls: ['./api-auth-panel.component.css']
})
export class ApiAuthPanelComponent implements OnInit {
  @Output() authenticated = new EventEmitter<BorealApiUser>();
  @Output() loggedOut = new EventEmitter<void>();
  username = '';
  password = '';
  busy = true;
  submitting = false;
  user: BorealApiUser | null = null;
  message = '';

  constructor(private service: ServiceService) {}

  ngOnInit(): void {
    this.service.getApiSession().subscribe({
      next: (response: any) => this.acceptUser(response?.user),
      error: (error: any) => {
        this.busy = false;
        this.user = null;
        this.message = error?.status === 0
          ? 'API locale injoignable. Vérifiez le serveur PHP sur le port 8080.'
          : error?.status === 503
          ? 'Service d’authentification indisponible. Vérifiez MySQL local et la configuration PHP.'
          : `Vérification de session refusée (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  login(): void {
    if (!this.username.trim() || !this.password || this.submitting) return;
    this.submitting = true;
    this.message = '';
    this.service.loginApi(this.username.trim(), this.password).subscribe({
      next: (response: any) => {
        this.password = '';
        this.submitting = false;
        this.acceptUser(response?.user);
      },
      error: (error: any) => {
        this.password = '';
        this.submitting = false;
        this.busy = false;
        this.message = error?.status === 401 ? 'Identifiants incorrects.'
          : error?.status === 403 ? 'La session de sécurité a expiré. Rechargez le formulaire puis réessayez.'
          : error?.status === 429 ? 'Trop de tentatives. Attendez avant de réessayer.'
          : error?.status === 0 ? 'API locale injoignable. Vérifiez le serveur PHP sur le port 8080.'
          : error?.status === 503 ? 'Service d’authentification indisponible. Vérifiez MySQL local et la configuration PHP.'
          : `Connexion refusée (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  logout(): void {
    this.service.logoutApi().subscribe({
      next: () => this.finishLogout('Session serveur fermée.'),
      error: () => this.finishLogout('Session locale fermée.')
    });
  }

  private finishLogout(message: string): void {
    this.user = null;
    this.message = message;
    this.loggedOut.emit();
  }

  private acceptUser(user: BorealApiUser | undefined): void {
    this.busy = false;
    if (!user || typeof user.id !== 'number') {
      this.user = null;
      return;
    }
    this.user = user;
    this.authenticated.emit(user);
  }
}
