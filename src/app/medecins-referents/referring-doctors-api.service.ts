import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map, switchMap } from 'rxjs';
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
      const normalized = { ...params };
      normalized['from'] = normalized['from'] || normalized['date_from'] || '';
      normalized['to'] = normalized['to'] || normalized['date_to'] || '';
      delete normalized['date_from'];
      delete normalized['date_to'];
      Object.entries(normalized).forEach(([key, value]) => { if (value !== '') query = query.set(key, value); });
      return this.http.get<T>(`${this.api}${file}`, { params: query, withCredentials: true }).pipe(map(response => this.assertSuccess(response)));
    });
  }

  private post<T>(file: string, body: Record<string, unknown>): Observable<T> {
    return this.session(() => this.http.post<T>(`${this.api}${file}`, body, {
      withCredentials: true, headers: { 'X-CSRF-Token': this.csrfToken }
    }).pipe(map(response => this.assertSuccess(response))));
  }

  private assertSuccess<T>(response: T): T {
    const payload: any = response;
    if (payload && typeof payload === 'object' && payload.success !== undefined && Number(payload.success) !== 1) {
      throw new Error(typeof payload.message === 'string' && payload.message ? payload.message : 'Le backend a refusé la requête.');
    }
    return response;
  }

  listDoctors(filters: Record<string, string>): Observable<any> { return this.get('referring_doctors.php', filters); }
  getDoctor(id: number): Observable<any> { return this.get('referring_doctors.php', { id: String(id) }); }
  createDoctor(draft: DoctorDraft): Observable<any> { return this.post('referring_doctors.php', { action: 'create', ...draft }); }
  updateDoctor(id: number, draft: DoctorDraft): Observable<any> { return this.post('referring_doctors.php', { action: 'update', id, ...draft }); }
  archiveDoctor(id: number): Observable<any> { return this.post('referring_doctors.php', { action: 'archive', id }); }
  listReferrals(filters: Record<string, string>): Observable<any> { return this.get('doctor_referrals.php', filters); }
  createReferral(draft: ReferralDraft): Observable<any> { return this.post('doctor_referrals.php', { action: 'create', ...draft }); }
  updateReferral(id: number, draft: ReferralDraft): Observable<any> { return this.post('doctor_referrals.php', { action: 'update', id, ...draft }); }
  deleteReferral(id: number): Observable<any> { return this.post('doctor_referrals.php', { action: 'delete', id }); }
  stats(centre = ''): Observable<any> { return this.get('doctor_referral_stats.php', { centre }); }
}
