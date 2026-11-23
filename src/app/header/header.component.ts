import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ServiceService } from '../model/service.service';
import { environment } from '../../environments/environment';
import { isLocalAdminOrigin } from '../local-admin-origin';

@Component({
  selector: 'app-header',
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.css']
})
export class HeaderComponent implements OnInit {
  adminAccessOpen = false;
  adminPassword = '';
  adminPasswordVisible = false;
  adminAccessPending = false;
  adminAccessError = '';
  adminSessionChecking = false;
  lastScrollTop=0 ;
  navbar = document.getElementById("navbar")
  // scroll =  window.pageYOffset || document.documentElement.scroll
  estVisible: boolean = true;
  constructor(private service: ServiceService, private router: Router) { }

  openAdminAccess(): void {
    this.adminAccessError = '';
    this.adminPasswordVisible = false;

    // Local development reuses the existing PHP session. This never creates an
    // authenticated session or grants permissions in Angular; PHP remains the
    // authority for the user, role, centre scope and every protected request.
    if (this.isOfficialLocalDevelopmentOrigin()) {
      if (this.adminSessionChecking) return;
      this.adminSessionChecking = true;
      this.service.getApiSession().subscribe({
        next: (response: any) => {
          this.adminSessionChecking = false;
          if (response?.user?.role === 'admin') {
            void this.router.navigateByUrl('/admin');
            return;
          }
          this.openAdminLogin('La session active n’a pas le rôle administrateur.');
        },
        error: (error: any) => {
          this.adminSessionChecking = false;
          // With no valid server session, retain the existing secured login.
          this.openAdminLogin(error?.status === 401 ? '' : 'Vérification de session impossible. Connectez-vous avec le compte administrateur.');
        }
      });
      return;
    }

    // Keep the established production and non-local authentication flow intact.
    this.openAdminLogin();
  }

  private openAdminLogin(message = ''): void {
    this.adminAccessOpen = true;
    this.adminAccessError = message;
  }

  private isOfficialLocalDevelopmentOrigin(): boolean {
    return !environment.production && isLocalAdminOrigin();
  }
  closeAdminAccess(): void { if (!this.adminAccessPending) { this.adminAccessOpen = false; this.adminPassword = ''; } }
  submitAdminAccess(): void {
    if (this.adminAccessPending || !this.adminPassword) return;
    this.adminAccessPending = true;
    this.adminAccessError = '';
    this.service.loginAdminWithPassword(this.adminPassword).subscribe({
      next: () => { this.adminAccessPending = false; this.adminPassword = ''; this.adminAccessOpen = false; void this.router.navigateByUrl('/admin'); },
      error: (error: any) => {
        this.adminAccessPending = false;
        this.adminPassword = '';
        this.adminAccessError = error?.status === 401 ? 'Mot de passe administrateur incorrect.'
          : error?.status === 429 ? 'Trop de tentatives. Réessayez plus tard.'
          : error?.status === 503 ? error?.error?.message || 'Accès simplifié non configuré ou service indisponible.'
          : error?.status === 0 ? 'API locale injoignable. Vérifiez le serveur PHP local.'
          : `Connexion refusée (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  ngOnInit(): void {
    
   

    
    if (document.body.scrollTop> 0 ){
      this.estVisible=true
    }
    else {
      this.estVisible=false
      }

    
   }
  

}
