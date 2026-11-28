import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateChild, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { Observable, catchError, map, of } from 'rxjs';
import { ServiceService } from '../model/service.service';

const ADMIN_ROUTE_ROOTS = new Set([
  'admin', 'medecin', 'patient', 'ajoutepatient', 'matriel', 'rendezvous', 'recette',
  'parametre', 'parametres', 'pinterface', 'profil', 'notification', 'depense',
  'marketing', 'rfid', 'packs', 'facture', 'virements', 'medecins-referents', 'rapports', 'cloture-caisse'
]);

/** Keeps only a known internal route in memory while the fixed Admin login is shown. */
@Injectable({ providedIn: 'root' })
export class AdminReturnUrlService {
  private pendingPath: string | null = null;

  remember(url: string): boolean {
    this.pendingPath = this.safePath(url);
    return this.pendingPath !== null;
  }

  consume(): string | null {
    const path = this.pendingPath;
    this.pendingPath = null;
    return path;
  }

  private safePath(url: string): string | null {
    if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')
      || url.includes('\\') || /%(?:2f|5c)/i.test(url)) return null;
    const path = url.split(/[?#]/, 1)[0];
    if (path.length > 300 || path.split('/').some(segment => segment === '.' || segment === '..')) return null;
    const segments = path.slice(1).split('/').filter(Boolean);
    const root = segments[0] || '';
    if (!ADMIN_ROUTE_ROOTS.has(root)) return null;
    // /admin is the login page itself; only keep the dashboard as an Admin destination.
    if (root === 'admin' && segments[1] !== 'dashboard') return null;
    return path;
  }
}

@Injectable({ providedIn: 'root' })
export class AdminSessionGuard implements CanActivateChild {
  constructor(
    private service: ServiceService,
    private router: Router,
    private returnUrl: AdminReturnUrlService
  ) {}

  canActivateChild(_route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean | UrlTree> {
    return this.service.getApiSession().pipe(
      map(response => {
        const user = Number(response?.success) === 1 ? response?.user : null;
        // Keep the existing role-specific sign-in flows usable. PHP remains authoritative
        // for each page/API permission and centre scope.
        if (user && Number(user.id) > 0 && typeof user.role === 'string' && user.role !== '') return true;
        this.returnUrl.remember(state.url);
        return this.router.parseUrl('/admin');
      }),
      catchError(() => {
        this.returnUrl.remember(state.url);
        return of(this.router.parseUrl('/admin'));
      })
    );
  }
}
