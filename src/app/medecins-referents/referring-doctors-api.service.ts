import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, switchMap } from 'rxjs';
import { environment } from '../../environments/environment';
import { DoctorDraft, DoctorReferral, DoctorStats, ReferringDoctor, ReferralDraft } from './referring-doctors.models';

@Injectable({ providedIn: 'root' })
export class ReferringDoctorsApiService {
  private readonly api = `${environment.apiBaseUrl}api/`;
  private csrfToken = '';

  constructor(private readonly http: HttpClient) {}

  private session<T>(request: () => Observable<T>): Observable<T> {
    return this.http.get<any>(`${this.api}auth.php?action=me`, { withCredentials: true }).pipe(switchMap(session => {
      if (Number(session?.success) !== 1 || !session?.user) throw new Error('AUTHENTICATION_REQUIRED');
      this.csrfToken = typeof session.csrf_token === 'string' ? session.csrf_token : '';
      return request();
    }));
  }

  private get<T>(file: string, params: Record<string, string> = {}): Observable<T> {
    return this.session(() => {
      let query = new HttpParams();
      Object.entries(params).forEach(([key, value]) => { if (value !== '') query = query.set(key, value); });
      return this.http.get<T>(`${this.api}${file}`, { params: query, withCredentials: true });
    });
  }

  private post<T>(file: string, body: Record<string, unknown>): Observable<T> {
    return this.session(() => this.http.post<T>(`${this.api}${file}`, body, {
      withCredentials: true, headers: { 'X-CSRF-Token': this.csrfToken }
    }));
  }

  listDoctors(filters: Record<string, string>): Observable<any> { return this.get('referring_doctors.php', { action: 'list', ...filters }); }
  getDoctor(id: number): Observable<any> { return this.get('referring_doctors.php', { action: 'detail', id: String(id) }); }
  createDoctor(draft: DoctorDraft): Observable<any> { return this.post('referring_doctors.php', { action: 'create', ...draft }); }
  updateDoctor(id: number, draft: DoctorDraft): Observable<any> { return this.post('referring_doctors.php', { action: 'update', id, ...draft }); }
  archiveDoctor(id: number): Observable<any> { return this.post('referring_doctors.php', { action: 'archive', id }); }
  listReferrals(filters: Record<string, string>): Observable<any> { return this.get('doctor_referrals.php', { action: 'list', ...filters }); }
  createReferral(draft: ReferralDraft): Observable<any> { return this.post('doctor_referrals.php', { action: 'create', ...draft }); }
  updateReferral(id: number, draft: ReferralDraft): Observable<any> { return this.post('doctor_referrals.php', { action: 'update', id, ...draft }); }
  deleteReferral(id: number): Observable<any> { return this.post('doctor_referrals.php', { action: 'delete', id }); }
  stats(centre = ''): Observable<any> { return this.get('doctor_referral_stats.php', { centre }); }
}
