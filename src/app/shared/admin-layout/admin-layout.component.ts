import { Component, HostListener, Input, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ServiceService } from '../../model/service.service';
import { AdminCenterContextService } from '../admin-center-context.service';
import { Subscription } from 'rxjs';

interface LayoutUser {
  id: number;
  username: string;
  role: string;
  centre_scope: string | null;
}

@Component({
  selector: 'app-admin-layout',
  templateUrl: './admin-layout.component.html',
  styleUrls: ['./admin-layout.component.css']
})
export class AdminLayoutComponent implements OnInit, OnDestroy {
  @Input() title = 'BorealForest';
  @Input() subtitle = 'OHB Management System';
  mobileMenuOpen = false;
  sidebarCollapsed = false;
  userMenuOpen = false;
  user: LayoutUser | null = null;
  logoutPending = false;
  logoutError = '';
  sessionChecking = true;
  sessionStatusMessage = '';
  loginOpen = false;
  loginUsername = '';
  loginPassword = '';
  loginPasswordVisible = false;
  loginPending = false;
  loginError = '';
  centreMenuOpen = false;
  tunisiaDateTime = '';
  private clockTimer?: ReturnType<typeof setInterval>;
  private sessionSubscription?: Subscription;
  readonly centreOptions = [
    { label: 'Tous les centres', value: '' },
    { label: 'Tunis', value: 'Tunis' },
    { label: 'Sousse', value: 'Sousse' },
    { label: 'Sfax', value: 'Sfax' }
  ];

  constructor(private service: ServiceService, private centerContext: AdminCenterContextService, private router: Router) {}

  ngOnInit(): void {
    this.sessionSubscription = this.service.authState$.subscribe(user => {
      this.user = user;
      if (user) this.sessionChecking = false;
      if (!user) { this.userMenuOpen = false; this.centreMenuOpen = false; }
      if (user) this.centerContext.acceptSession(user.centre_scope);
      else if (!this.sessionChecking) this.centerContext.clearSession();
    });
    this.service.getApiSession().subscribe({
      next: () => { this.sessionChecking = false; this.sessionStatusMessage = ''; },
      error: (error: any) => {
        this.sessionChecking = false;
        this.user = null;
        this.centerContext.clearSession();
        this.sessionStatusMessage = this.describeHttpError(error);
      }
    });
    this.refreshTunisiaClock();
    this.clockTimer = setInterval(() => this.refreshTunisiaClock(), 60_000);
  }

  ngOnDestroy(): void { this.sessionSubscription?.unsubscribe(); if (this.clockTimer) clearInterval(this.clockTimer); }

  openLogin(): void { this.loginOpen = true; this.loginError = ''; this.loginPasswordVisible = false; }
  closeLogin(): void { if (!this.loginPending) this.loginOpen = false; }

  login(): void {
    if (this.loginPending || !this.loginUsername.trim() || !this.loginPassword) return;
    this.loginPending = true;
    this.loginError = '';
    this.service.loginApi(this.loginUsername.trim(), this.loginPassword).subscribe({
      next: () => {
        this.loginPending = false;
        this.loginOpen = false;
        this.loginPassword = '';
        this.loginUsername = '';
      },
      error: (error: any) => {
        this.loginPending = false;
        this.loginPassword = '';
        this.loginError = error?.status === 401 ? 'Identifiant ou mot de passe incorrect.'
          : error?.status === 403 ? 'AccÃ¨s refusÃ© (HTTP 403). VÃ©rifiez les autorisations et la configuration CORS.'
          : error?.status === 429 ? 'Trop de tentatives. Attendez avant de rÃ©essayer.'
          : error?.status === 0 ? 'API inaccessible depuis le navigateur (rÃ©seau ou CORS). VÃ©rifiez la disponibilitÃ© du service et lâ€™origine autorisÃ©e.'
          : error?.status === 503 ? 'Service dâ€™authentification indisponible. VÃ©rifiez MySQL local.'
          : `Connexion refusÃ©e (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  toggleSidebar(): void {
    if (window.matchMedia('(max-width: 1024px)').matches) this.mobileMenuOpen = !this.mobileMenuOpen;
    else this.sidebarCollapsed = !this.sidebarCollapsed;
  }

  closeMobileMenu(): void { this.mobileMenuOpen = false; }

  onCentreChange(value: string): void {
    // The server scope is authoritative. A user scoped to one centre cannot switch it.
    if (!this.user || this.user.centre_scope) return;
    this.centerContext.setSelectedCentre(value);
    this.centreMenuOpen = false;
  }

  logout(): void {
    if (this.logoutPending) return;
    this.logoutPending = true;
    this.logoutError = '';
    this.service.logoutApi().subscribe({
      next: () => {
        this.logoutPending = false;
        this.userMenuOpen = false;
        void this.router.navigateByUrl('/admin', { replaceUrl: true });
      },
      error: () => {
        this.logoutPending = false;
        this.logoutError = 'La fermeture de session serveur a Ã©chouÃ©. RÃ©essayez.';
      }
    });
  }

  formatDate(): string {
    return this.tunisiaDateTime;
  }

  private refreshTunisiaClock(): void {
    const now = new Date();
    const date = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Africa/Tunis'
    }).format(now);
    const time = new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Tunis'
    }).format(now);
    this.tunisiaDateTime = `${date.charAt(0).toLocaleUpperCase('fr-FR')}${date.slice(1)} \u2022 ${time}`;
  }

  get initials(): string {
    const parts = (this.user?.username || 'BF').trim().split(/[\s._-]+/).filter(Boolean);
    return parts.slice(0, 2).map(part => part[0].toLocaleUpperCase('fr')).join('') || 'BF';
  }

  get selectedCentre(): string { return this.centerContext.selectedCentre; }
  get selectedCentreLabel(): string { return this.centreOptions.find(option => option.value === this.selectedCentre)?.label || 'Tous les centres'; }

  private describeHttpError(error: any): string {
    if (error?.status === 401) return 'Session absente ou expirÃ©e (HTTP 401). Connectez-vous pour consulter les donnÃ©es.';
    if (error?.status === 403) return 'RequÃªte refusÃ©e (HTTP 403). VÃ©rifiez les autorisations et la configuration de lâ€™origine.';
    if (error?.status === 0) return 'API inaccessible depuis le navigateur (rÃ©seau ou CORS). VÃ©rifiez que le service est disponible.';
    if (error?.status) return `VÃ©rification de session Ã©chouÃ©e (HTTP ${error.status}).`;
    return 'Impossible de vÃ©rifier la session auprÃ¨s de lâ€™API locale.';
  }

  @HostListener('document:keydown.escape') closeMenus(): void {
    this.userMenuOpen = false;
    this.centreMenuOpen = false;
    this.mobileMenuOpen = false;
    this.closeLogin();
  }

  @HostListener('document:click', ['$event']) closeCentrePopover(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.centre-picker')) this.centreMenuOpen = false;
  }
}
