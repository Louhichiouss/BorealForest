import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface ApiSessionUser {
  id: number;
  username: string;
  role: string;
  centre_scope: string | null;
}

@Injectable({ providedIn: 'root' })
export class AuthSessionStateService {
  private readonly userSubject = new BehaviorSubject<ApiSessionUser | null>(null);
  readonly user$ = this.userSubject.asObservable();

  get currentUser(): ApiSessionUser | null { return this.userSubject.value; }
  setUser(user: ApiSessionUser | null): void { this.userSubject.next(user); }
}
