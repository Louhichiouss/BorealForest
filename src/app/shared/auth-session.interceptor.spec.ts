import { HttpErrorResponse, HttpHandler, HttpRequest } from '@angular/common/http';
import { AuthSessionStateService } from './auth-session-state.service';
import { AuthSessionInterceptor } from './auth-session.interceptor';
import { AdminReturnUrlService } from '../admin-area/admin-session.guard';
import { Router } from '@angular/router';
import { throwError } from 'rxjs';

describe('AuthSessionInterceptor', () => {
  it('sends an expired protected page to Admin and retains only its internal route', done => {
    const state = jasmine.createSpyObj<AuthSessionStateService>('AuthSessionStateService', ['setUser']);
    const router = { url: '/packs', navigateByUrl: jasmine.createSpy('navigateByUrl') } as unknown as Router;
    const returnUrl = new AdminReturnUrlService();
    const interceptor = new AuthSessionInterceptor(state, router, returnUrl);
    const request = new HttpRequest('GET', 'http://127.0.0.1:8080/borealforest-api/api/patients.php');
    const handler = { handle: () => throwError(() => new HttpErrorResponse({ status: 401 })) } as HttpHandler;

    interceptor.intercept(request, handler).subscribe({
      error: () => {
        expect(state.setUser).toHaveBeenCalledWith(null);
        expect(router.navigateByUrl).toHaveBeenCalledWith('/admin', { replaceUrl: true });
        expect(returnUrl.consume()).toBe('/packs');
        done();
      }
    });
  });

  it('leaves auth session checks to the route guard to avoid redirect loops', done => {
    const state = jasmine.createSpyObj<AuthSessionStateService>('AuthSessionStateService', ['setUser']);
    const router = { url: '/patient', navigateByUrl: jasmine.createSpy('navigateByUrl') } as unknown as Router;
    const returnUrl = new AdminReturnUrlService();
    const interceptor = new AuthSessionInterceptor(state, router, returnUrl);
    const request = new HttpRequest('GET', 'http://127.0.0.1:8080/borealforest-api/api/auth.php?action=me');
    const handler = { handle: () => throwError(() => new HttpErrorResponse({ status: 401 })) } as HttpHandler;

    interceptor.intercept(request, handler).subscribe({
      error: () => {
        expect(state.setUser).toHaveBeenCalledWith(null);
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        done();
      }
    });
  });
});
