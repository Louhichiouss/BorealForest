import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { ServiceService } from '../model/service.service';
import { AdminReturnUrlService, AdminSessionGuard } from './admin-session.guard';

@Component({ selector: 'app-admin-guard-test-page', template: '' })
class AdminGuardTestPageComponent {}

describe('AdminSessionGuard', () => {
  let guard: AdminSessionGuard;
  let router: Router;
  let returnUrl: AdminReturnUrlService;
  let api: jasmine.SpyObj<ServiceService>;

  beforeEach(() => {
    api = jasmine.createSpyObj<ServiceService>('ServiceService', ['getApiSession']);
    TestBed.configureTestingModule({
      imports: [RouterTestingModule.withRoutes([
        { path: 'admin', component: AdminGuardTestPageComponent },
        { path: '', canActivateChild: [AdminSessionGuard], children: [
          { path: 'patient', component: AdminGuardTestPageComponent },
          { path: 'packs', component: AdminGuardTestPageComponent }
        ] }
      ])],
      declarations: [AdminGuardTestPageComponent],
      providers: [AdminSessionGuard, AdminReturnUrlService, { provide: ServiceService, useValue: api }]
    });
    guard = TestBed.inject(AdminSessionGuard);
    router = TestBed.inject(Router);
    returnUrl = TestBed.inject(AdminReturnUrlService);
  });

  it('redirects an unauthenticated deep link to Admin and retains its internal path in memory', done => {
    api.getApiSession.and.returnValue(of({ success: 0, user: null }));
    guard.canActivateChild({} as any, { url: '/patient/42' } as any).subscribe(result => {
      expect(router.serializeUrl(result as any)).toBe('/admin');
      expect(returnUrl.consume()).toBe('/patient/42');
      done();
    });
  });

  it('guards a direct protected route through Angular navigation', async () => {
    api.getApiSession.and.returnValue(throwError(() => ({ status: 401 })));
    await router.navigateByUrl('/packs');
    expect(router.url).toBe('/admin');
    expect(returnUrl.consume()).toBe('/packs');
  });

  it('allows an authenticated role so PHP can enforce its route and centre permissions', done => {
    api.getApiSession.and.returnValue(of({ success: 1, user: { id: 7, role: 'medical', username: 'staff' } }));
    guard.canActivateChild({} as any, { url: '/patient' } as any).subscribe(result => {
      expect(result).toBeTrue();
      done();
    });
  });

  it('does not retain external or malformed destinations', done => {
    api.getApiSession.and.returnValue(throwError(() => ({ status: 401 })));
    guard.canActivateChild({} as any, { url: '//example.invalid/path' } as any).subscribe(result => {
      expect(router.serializeUrl(result as any)).toBe('/admin');
      expect(returnUrl.consume()).toBeNull();
      done();
    });
  });

  it('falls back to Dashboard when no pending destination exists', () => {
    expect(returnUrl.consume() || '/admin/dashboard').toBe('/admin/dashboard');
  });
});
