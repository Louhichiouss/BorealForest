import { Injectable } from '@angular/core';
import { HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, throwError } from 'rxjs';
import { AuthSessionStateService } from './auth-session-state.service';
import { Router } from '@angular/router';
import { AdminReturnUrlService } from '../admin-area/admin-session.guard';

@Injectable()
export class AuthSessionInterceptor implements HttpInterceptor {
  constructor(
    private authState: AuthSessionStateService,
    private router: Router,
    private returnUrl: AdminReturnUrlService
  ) {}

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return next.handle(request).pipe(catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && request.url.includes('/borealforest-api/')) {
        this.authState.setUser(null);
        const currentUrl = this.router.url;
        if (!request.url.includes('api/auth.php?action=me') && this.returnUrl.remember(currentUrl)) {
          void this.router.navigateByUrl('/admin', { replaceUrl: true });
        }
      }
      return throwError(() => error);
    }));
  }
}
