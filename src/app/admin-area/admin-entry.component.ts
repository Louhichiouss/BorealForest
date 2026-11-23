import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription, finalize } from 'rxjs';
import { ServiceService } from '../model/service.service';
import { AdminReturnUrlService } from './admin-session.guard';

const ADMIN_USERNAME = 'systeme gestion ohb';

@Component({
  selector: 'app-admin-entry',
  templateUrl: './admin-entry.component.html',
  styleUrls: ['./admin-entry.component.css']
})
export class AdminEntryComponent implements OnInit, OnDestroy {
  checkingSession = true;
  submitting = false;
  password = '';
  errorMessage = '';
  private request?: Subscription;

  constructor(
    private service: ServiceService,
    private router: Router,
    private returnUrl: AdminReturnUrlService
  ) {}

  ngOnInit(): void {
    this.request = this.service.getApiSession().pipe(
      finalize(() => { this.checkingSession = false; })
    ).subscribe({
      next: response => {
        const user = Number(response?.success) === 1 ? response?.user : null;
        if (this.isFixedAdmin(user)) {
          this.navigateToRequestedPage();
        }
      },
      error: error => {
        if (error?.status !== 401) {
          this.errorMessage = error?.status === 0
            ? 'Le service de connexion est momentanément injoignable. Réessayez dans quelques instants.'
            : 'La session n’a pas pu être vérifiée. Vous pouvez réessayer la connexion.';
        }
      }
    });
  }

  ngOnDestroy(): void { this.request?.unsubscribe(); }

  submit(): void {
    if (this.checkingSession || this.submitting || !this.password) return;
    this.submitting = true;
    this.errorMessage = '';
    this.service.loginAdminWithPassword(this.password).pipe(
      finalize(() => { this.submitting = false; this.password = ''; })
    ).subscribe({
      next: response => {
        const user = Number(response?.success) === 1 ? response?.user : null;
        if (!this.isFixedAdmin(user)) {
          this.errorMessage = 'Connexion refusée. Le compte administrateur autorisé est indisponible.';
          return;
        }
        this.navigateToRequestedPage();
      },
      error: error => {
        this.errorMessage = error?.status === 200
          ? 'Le serveur a répondu HTTP 200 avec une réponse JSON invalide. Réessayez; si le problème persiste, contactez le support.'
          : error?.message === 'ADMIN_CSRF_UNAVAILABLE'
            ? 'La protection CSRF n’a pas pu être initialisée. Actualisez la page puis réessayez.'
            : error?.message === 'ADMIN_SESSION_NOT_CONFIRMED'
              ? 'Le mot de passe a été accepté, mais la session Admin n’a pas pu être confirmée.'
              : error?.message === 'ADMIN_LOGIN_NOT_CONFIRMED'
                ? 'Le serveur n’a pas confirmé la connexion Admin.'
                : error?.status === 401
                  ? 'Mot de passe incorrect. Vérifiez votre saisie et réessayez.'
                  : error?.status === 403
                    ? 'La vérification de sécurité a échoué. Actualisez la page puis réessayez.'
                    : error?.status === 429
                      ? 'Trop de tentatives. Patientez avant de réessayer.'
                      : error?.status === 503
                        ? 'Le service d’authentification est indisponible. Réessayez plus tard.'
                        : error?.status === 0
                          ? 'Impossible de joindre le service de connexion local.'
                          : `Connexion refusée (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  private isFixedAdmin(user: any): boolean {
    return user?.role === 'admin'
      && String(user?.username || '').trim().toLocaleLowerCase('fr') === ADMIN_USERNAME;
  }

  private navigateToRequestedPage(): void {
    const destination = this.returnUrl.consume() || '/admin/dashboard';
    void this.router.navigateByUrl(destination, { replaceUrl: true });
  }
}
