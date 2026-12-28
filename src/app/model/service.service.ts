import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import {DayPilot} from "@daypilot/daypilot-lite-angular";
import {Observable, Subject, catchError, map, switchMap, tap, throwError} from 'rxjs';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { environment } from '../../environments/environment';

import { Med, Patient, User, admin, matriel, register } from './user';
import EventData = DayPilot.EventData;
import EventId = DayPilot.EventId;
@Injectable({
  providedIn: 'root'
})
export class ServiceService {
  get authState$() { return this.authState.user$; }
  readonly baseUrl = environment.apiBaseUrl;
  get url(): string { return this.baseUrl; }
  private csrfToken = '';
  private readonly financeRefreshSubject = new Subject<void>();
  readonly financeRefresh$ = this.financeRefreshSubject.asObservable();
  private readonly patientDataRefreshSubject = new Subject<void>();
  readonly patientDataRefresh$ = this.patientDataRefreshSubject.asObservable();
  apiUser: any = null;
 user:User []=[]
 med:Med []=[]
 patient:Patient []=[]
 Matriels:matriel[]=[]



  constructor(private http: HttpClient, private router: Router, private centerContext: AdminCenterContextService, private authState: AuthSessionStateService) {
    this.authState.user$.subscribe(user => {
      this.apiUser = user;
      if (!user) this.csrfToken = '';
    });
    if (typeof BroadcastChannel !== 'undefined') {
      const financeChannel = new BroadcastChannel('borealforest-finance-refresh');
      financeChannel.onmessage = () => this.financeRefreshSubject.next();
      this.financeChannel = financeChannel;
      const patientChannel = new BroadcastChannel('borealforest-patient-refresh');
      patientChannel.onmessage = () => this.patientDataRefreshSubject.next();
      this.patientChannel = patientChannel;
    }
  }

  private financeChannel?: BroadcastChannel;
  private patientChannel?: BroadcastChannel;
  notifyPatientDataChanged(): void {
    this.patientDataRefreshSubject.next();
    this.patientChannel?.postMessage({ changedAt: Date.now() });
  }
  notifyFinanceChanged(): void {
    this.financeRefreshSubject.next();
    this.financeChannel?.postMessage({ changedAt: Date.now() });
  }

  getApiSession(): Observable<any> {
    return this.http.get<any>(this.baseUrl + 'api/auth.php?action=me', { withCredentials: true }).pipe(
      tap((response: any) => { this.acceptApiSession(response); })
    );
  }

  getMutationCapabilities(): Observable<any> {
    return this.http.get<any>(this.baseUrl + 'api/mutation_capabilities.php', { withCredentials: true });
  }

  loginApi(username: string, password: string): Observable<any> {
    return this.http.get<any>(this.baseUrl + 'api/auth.php?action=csrf', { withCredentials: true }).pipe(
      switchMap((csrf: any) => this.http.post<any>(this.baseUrl + 'api/auth.php?action=login',
        { username, password },
        { withCredentials: true, headers: new HttpHeaders({ 'X-CSRF-Token': csrf?.csrf_token || '' }) })),
      tap((response: any) => { this.csrfToken = response?.csrf_token || ''; this.apiUser = response?.user || null; this.authState.setUser(this.apiUser); this.centerContext.acceptSession(response?.user?.centre_scope || null); })
    );
  }

  loginAdminWithPassword(password: string): Observable<any> {
    return this.http.get<any>(this.baseUrl + 'api/auth.php?action=csrf', { withCredentials: true }).pipe(
      switchMap((csrf: any) => {
        if (Number(csrf?.success) !== 1 || typeof csrf?.csrf_token !== 'string' || !/^[a-f0-9]{64}$/i.test(csrf.csrf_token)) {
          return throwError(() => new Error('ADMIN_CSRF_UNAVAILABLE'));
        }
        return this.http.post<any>(this.baseUrl + 'api/auth.php?action=admin_login',
          { password },
          { withCredentials: true, headers: new HttpHeaders({ 'X-CSRF-Token': csrf.csrf_token }) });
      }),
      switchMap((login: any) => {
        if (Number(login?.success) !== 1 || !this.isFixedAdmin(login?.user)) {
          return throwError(() => new Error('ADMIN_LOGIN_NOT_CONFIRMED'));
        }
        // Do not trust the login response alone. Confirm the regenerated PHP
        // session through the server's `me` action before publishing auth state.
        return this.http.get<any>(this.baseUrl + 'api/auth.php?action=me', { withCredentials: true }).pipe(
          map((session: any) => {
            if (Number(session?.success) !== 1 || !this.isFixedAdmin(session?.user)
              || Number(session.user.id) !== Number(login.user.id)) {
              this.clearApiSession();
              throw new Error('ADMIN_SESSION_NOT_CONFIRMED');
            }
            this.acceptApiSession(session);
            return session;
          }),
          catchError(error => {
            this.clearApiSession();
            return throwError(() => error);
          })
        );
      })
    );
  }

  private isFixedAdmin(user: any): boolean {
    return user?.role === 'admin'
      && String(user?.username || '').trim().toLocaleLowerCase('fr') === 'systeme gestion ohb';
  }

  private acceptApiSession(response: any): void {
    this.csrfToken = typeof response?.csrf_token === 'string' ? response.csrf_token : '';
    this.apiUser = response?.user || null;
    this.authState.setUser(this.apiUser);
    this.centerContext.acceptSession(response?.user?.centre_scope || null);
  }

  private clearApiSession(): void {
    this.csrfToken = '';
    this.apiUser = null;
    this.authState.setUser(null);
    this.centerContext.clearSession();
  }

  logoutApi(): Observable<any> {
    return this.securePost<any>('api/auth.php?action=logout', {}).pipe(
      tap(() => { this.csrfToken = ''; this.apiUser = null; this.authState.setUser(null); this.centerContext.clearSession(); })
    );
  }

  private securePost<T>(path: string, body: unknown): Observable<T> {
    const headers: Record<string, string> = { 'X-CSRF-Token': this.csrfToken };
    const requestId = body && typeof body === 'object' && 'request_id' in body
      ? (body as { request_id?: unknown }).request_id
      : null;
    if (typeof requestId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(requestId)) {
      headers['X-Request-ID'] = requestId;
    }
    return this.http.post<T>(this.baseUrl + path, body, {
      withCredentials: true,
      headers: new HttpHeaders(headers)
    });
  }

  private secureFormPost<T>(path: string, form: FormData): Observable<T> {
    return this.http.post<T>(this.baseUrl + path, form, {
      withCredentials: true,
      headers: new HttpHeaders({ 'X-CSRF-Token': this.csrfToken })
    });
  }

  private newRequestId(): string {
    return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 18)}`;
  }

  getTransfers(filters: Record<string, string> = {}): Observable<any> {
    let params = new HttpParams();
    Object.keys(filters).forEach(key => { if (filters[key] !== '') params = params.set(key, filters[key]); });
    return this.http.get<any>(this.baseUrl + 'api/transfers.php?action=list', { params, withCredentials: true });
  }

  getTransferAccounts(centre = ''): Observable<any> {
    const params = centre ? new HttpParams().set('centre', centre) : new HttpParams();
    return this.http.get<any>(this.baseUrl + 'api/transfers.php?action=accounts', { params, withCredentials: true });
  }

  getTransferDetails(id: number): Observable<any> {
    return this.http.get<any>(this.baseUrl + 'api/transfers.php?action=detail&id=' + encodeURIComponent(id), { withCredentials: true });
  }

  getCashClosures(filters: Record<string, string> = {}): Observable<any> {
    let params = new HttpParams();
    Object.keys(filters).forEach(key => { if (filters[key] !== '') params = params.set(key, filters[key]); });
    return this.http.get<any>(this.baseUrl + 'api/cash_closures.php', { params, withCredentials: true });
  }

  getCashClosureSummary(filters: Record<string, string>): Observable<any> {
    let params = new HttpParams();
    Object.keys(filters).forEach(key => { if (filters[key] !== '') params = params.set(key, filters[key]); });
    return this.http.get<any>(this.baseUrl + 'api/cash_closure_summary.php', { params, withCredentials: true });
  }

  getCashClosureStats(filters: Record<string, string> = {}): Observable<any> {
    let params = new HttpParams();
    Object.keys(filters).forEach(key => { if (filters[key] !== '') params = params.set(key, filters[key]); });
    return this.http.get<any>(this.baseUrl + 'api/cash_closure_stats.php', { params, withCredentials: true });
  }

  mutateCashClosure(data: Record<string, unknown>): Observable<any> {
    return this.securePost<any>('api/cash_closures.php', data);
  }


  updateBankAccount(data: any): Observable<any> {
    return this.securePost<any>(
      'api/transfers.php?action=account_update',
      data
    );
  }
  createBankAccount(data: any): Observable<any> {
    return this.securePost<any>(
      'api/transfers.php?action=account_create', data
    );
  }

  createTransfer(data: any): Observable<any> { return this.securePost<any>('api/transfers.php?action=create', data); }
  updateTransfer(data: any): Observable<any> { return this.securePost<any>('api/transfers.php?action=update', data); }
  correctTransfer(data: any): Observable<any> { return this.securePost<any>('api/transfers.php?action=correct', data); }
  confirmTransfer(id: number): Observable<any> { return this.securePost<any>('api/transfers.php?action=confirm', { id }); }
  cancelTransfer(id: number): Observable<any> { return this.securePost<any>('api/transfers.php?action=cancel', { id }); }
  deleteTransferDraft(id: number): Observable<any> { return this.securePost<any>('api/transfers.php?action=delete', { id }); }
  recordPackPayment(data: Record<string, unknown>): Observable<any> { return this.securePost<any>('api/pack_payments.php', data); }
  getInvoicePayments(invoiceId: number): Observable<any> {
    const params = new HttpParams().set('invoice_id', String(invoiceId));
    return this.http.get<any>(this.baseUrl + 'api/invoice_payments.php', { params, withCredentials: true });
  }
  recordInvoicePayment(data: Record<string, unknown>): Observable<any> { return this.securePost<any>('api/invoice_payments.php', data); }
  reverseInvoicePayment(paymentId: number, requestId: string): Observable<any> {
    return this.securePost<any>('api/invoice_payments.php', { action: 'reverse', payment_id: paymentId, request_id: requestId });
  }

  getFinanceLedger(entryType: 'receipt' | 'expense', filters: Record<string, string> = {}): Observable<any> {
    let params = new HttpParams().set('entry_type', entryType);
    Object.keys(filters).forEach(key => { if (filters[key] !== '') params = params.set(key, filters[key]); });
    return this.http.get<any>(this.baseUrl + 'api/finance_ledger.php', { params, withCredentials: true });
  }

  createFinanceLedgerEntry(data: Record<string, unknown>): Observable<any> {
    return this.securePost<any>('api/finance_ledger.php', {
      ...data,
      action: 'create',
      request_id: data['request_id'] || this.newRequestId()
    });
  }

  updateFinanceLedgerEntry(id: number, data: Record<string, unknown>, requestId: string): Observable<any> {
    return this.securePost<any>('api/finance_ledger.php', { ...data, id, request_id: requestId, action: 'update' });
  }

  confirmFinanceLedgerEntry(id: number, requestId: string): Observable<any> {
    return this.securePost<any>('api/finance_ledger.php', { id, request_id: requestId, action: 'confirm' });
  }

  reverseFinanceLedgerEntry(id: number, requestId: string): Observable<any> {
    return this.securePost<any>('api/finance_ledger.php', { id, request_id: requestId, action: 'reverse' });
  }

  updateFinanceLegacyEntry(kind: 'receipt' | 'expense', id: number, values: Record<string, unknown>, requestId: string): Observable<any> {
    return this.securePost<any>('api/finance_legacy_mutations.php', { kind, id, values, request_id: requestId, action: 'update' });
  }

  correctPackPaymentMethod(data: Record<string, unknown>): Observable<any> {
    return this.securePost<any>('api/patient_pack_payment_method_correction.php', data);
  }

  reverseFinanceLegacyEntry(kind: 'receipt' | 'expense', id: number, requestId: string): Observable<any> {
    return this.securePost<any>('api/finance_legacy_mutations.php', { kind, id, request_id: requestId, action: 'reverse' });
  }

  uploadTransferAttachment(transferId: number, file: File): Observable<any> {
    const form = new FormData();
    form.append('transfer_id', String(transferId));
    form.append('file', file);
    return this.http.post<any>(this.baseUrl + 'api/transfer_attachment.php', form, {
      withCredentials: true,
      headers: new HttpHeaders({ 'X-CSRF-Token': this.csrfToken })
    });
  }

  downloadTransferAttachment(id: number): Observable<Blob> {
    return this.http.get(this.baseUrl + 'api/transfer_attachment.php?id=' + encodeURIComponent(id), {
      withCredentials: true,
      responseType: 'blob'
    });
  }
// <<<<<<< HEAD
//   baseUrl: string="http://boreal.houssem.tn/api/"
// =======
//   baseUrl: string="https://boreal.hossem.tn/api/"
// >>>>>>> a43bb19f5d252d97f5ad8bf5bc734389dda62211
   ajouterUser(user:User){
      // this.user.push(user)
      // console.log(this.user)
      return this.http.post(this.baseUrl+'insert.php',user)
    }
    ajouterMed(med:Med){
   
      return this.http.post(this.baseUrl+'insert2.php',med)
    }
    ajouterpatient(patient:Patient){
      return this.createPatient(patient as unknown as Record<string, unknown>);
    }
    editPatient(patient:Patient){
      return this.updatePatient(patient as unknown as Record<string, unknown>);
    }
    getUsers(){
      // console.log(this.user)
      return this.http.get<{ success: number; data: User[] }>(this.baseUrl+'api/contacts.php', { withCredentials: true });
      
    }
    getMed(){
      // console.log(this.user)
      return this.http.get<Med[]>(this.baseUrl+'view2.php');
      
    }
    getpatient(centre?: string, page = 1, perPage = 20, search = '', pathology = ''){
      // console.log(this.user)
      let params = new HttpParams();
      const selectedCentre = centre ?? this.centerContext.selectedCentre;
      if (selectedCentre) params = params.set('centre', selectedCentre);
      params = params.set('page', String(page)).set('limit', String(perPage));
      if (search.trim()) params = params.set('q', search.trim());
      if (pathology.trim()) params = params.set('pathology', pathology.trim());
      return this.http.get<any>(this.baseUrl+'api/patients.php', { params, withCredentials: true });
      
    }

    createPatient(patient: Record<string, unknown>) {
      return this.securePost<any>('api/patients.php', {...patient, treatment_contract: 1});
    }

    updatePatient(patient: Record<string, unknown>) {
      return this.securePost<any>('api/patients.php', {...patient, treatment_contract: 1});
    }
    getPatientPathologySummary(centre = '') {
      let params = new HttpParams().set('pathology_summary', '1');
      const selectedCentre = centre || this.centerContext.selectedCentre;
      if (selectedCentre) params = params.set('centre', selectedCentre);
      return this.http.get<any>(this.baseUrl + 'api/patients.php', { params, withCredentials: true });
    }
    archivePatient(patientId: number, reason: string, requestId: string) {
      return this.securePost<any>('api/patient_archive.php', { patient_id: patientId, action: 'archive', reason, request_id: requestId });
    }
    getSignlePatient(id:any){
      // console.log(this.user)
      return this.http.get<Patient[]>(this.baseUrl+'api/patients.php?P_id='+encodeURIComponent(id), { withCredentials: true });
      
    }
  
    ajoutermatriel(Matriels:matriel){
      // this.user.push(user)
      // console.log(this.user)
      return this.http.post(this.baseUrl+'insert4.php',Matriels)
    }
    getmatriel(){
      // console.log(this.user)
      return this.http.get<matriel[]>(this.baseUrl+'view4.php');
      
    }
    Deletematriel(id:any){
      console.log(id)
      return this.http.delete(this.baseUrl+'delete2.php?id='+id)
                        }

     editmatriel(Matriels:matriel){
                          // this.user.push(user)
                          // console.log(this.user)
      return this.http.put(this.baseUrl+'update1.php',Matriels)
       }
       getSignlematriel(id:any){
        // console.log(this.user)
        return this.http.get<matriel[]>(this.baseUrl+'view4.php?id='+id);
        
      }
      getSignlerecette(id:any){
        // console.log(this.user)
        let params = new HttpParams().set('kind', 'recette').set('id', String(id));
        if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
        return this.http.get<any>(this.baseUrl + 'api/finance_legacy_read.php', { params, withCredentials: true });
        
      }
      getrecette(centre = '', from = '', to = ''){
        // Fetch all centres so the three centre KPI cards remain correct;
        // the server still enforces any centre-scoped user's own access.
        let params = new HttpParams().set('kind', 'recette');
        if (centre) params = params.set('centre', centre);
        if (from) params = params.set('from', from);
        if (to) params = params.set('to', to);
        return this.http.get<any>(this.baseUrl+'api/finance_legacy_read.php', { params, withCredentials: true });
        
      }
         ajouterpinterface(patient:Med ){
          // this.user.push(user)
          // console.log(this.user)
          return this.http.put(this.baseUrl+'update4.php',patient)
        }
 getpinterface() {
  return this.http.get<any>(this.baseUrl + 'api/pinterface_requests.php', { withCredentials: true });
}
        getSignlpinterface(id:any){
          // console.log(this.user)
          return this.http.get<Med[]>(this.baseUrl+'view8.php?id='+id);
        }
          
        getdate(){
          let params = new HttpParams();
          if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
          return this.http.get<CreateEventParams[]>(this.baseUrl+'api/backend_events.php', { params, withCredentials: true });
          
        }

        getSignladmin(id:any){
          return this.http.get<any>(this.baseUrl+'api/profile.php', { withCredentials: true }).pipe(
            map((response: any) => {
              const data = response?.data || {};
              return { ...response, data: { ...data,
                img: data.photo_available === true ? `${this.baseUrl}api/profile_assets.php?asset=photo` : '',
                logo: data.logo_available === true ? `${this.baseUrl}api/profile_assets.php?asset=logo` : ''
              } };
            })
          );
          
        }
        getprofil(){
          // console.log(this.user)
          return this.http.get<admin[]>(this.baseUrl+'view7.php', { withCredentials: true });
          
        }

       editadmin(data: any) {
  return this.securePost<any>('api/profile.php', { ...data, password: undefined, action: 'update', request_id: this.newRequestId() });
}

changeAdminPassword(currentPassword: string, newPassword: string) {
  return this.securePost<any>('api/profile.php', { action: 'change_password', current_password: currentPassword, new_password: newPassword, request_id: this.newRequestId() });
}
        
              imageUpload( profileImage:File):Observable<any>{
                var formData:any=new FormData();
                formData.append("fileToUpload",profileImage);
                return this.secureFormPost<any>('api/profile_assets.php?action=photo', formData).pipe(catchError((err:any) =>{

                  alert(err.message);
                  return throwError(err.message)
                }))

              } 
              
              getdepense(centre = '', from = '', to = ''){
                // Fetch all centres for the centre KPI cards; PHP applies the
                // authenticated user's centre scope before returning rows.
                let params = new HttpParams().set('kind', 'depense');
                if (centre) params = params.set('centre', centre);
                if (from) params = params.set('from', from);
                if (to) params = params.set('to', to);
                return this.http.get<any>(this.baseUrl+'api/finance_legacy_read.php', { params, withCredentials: true });
                
              }
              getSignledepense(id:any){
                // console.log(this.user)
                let params = new HttpParams().set('kind', 'depense').set('id', String(id));
                if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
                return this.http.get<any>(this.baseUrl + 'api/finance_legacy_read.php', { params, withCredentials: true });
              }
    DeletePatient2(id:any){
      console.log(id)
      return this.http.delete(this.baseUrl+'delete4.php?id='+id)
              }

              editeffect(med:Med){
                // this.user.push(user)
                // console.log(this.user)
                return this.http.put(this.baseUrl+'e_accpetation.php',med)
              }


searchPatient(q: string) {
  let params = new HttpParams().set('q', q);
  if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
  return this.http.get(this.baseUrl + 'api/patients.php', { params, withCredentials: true });
}

getFacturePatient() {
  let params = new HttpParams();
  if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
  return this.http.get(this.baseUrl + 'api/invoices.php', { params, withCredentials: true });
}

addFacturePatient(data: any) {
  return this.securePost<any>('api/invoices.php', { ...data, action: 'create', request_id: this.newRequestId() });
}

updateFacturePatient(data: any) {
  return this.securePost<any>('api/invoices.php', { ...data, action: 'update', request_id: this.newRequestId() });
}

deleteFacturePatient(id: any) {
  return this.securePost<any>('api/invoices.php', { id, action: 'delete', request_id: this.newRequestId() });
}

archiveFacturePatient(id: any) {
  return this.securePost<any>('api/invoices.php', { id, action: 'archive', request_id: this.newRequestId() });
}

uploadDepenseFile(ledgerId: number, file: File, requestId = this.newRequestId()) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('ledger_id', String(ledgerId));
  formData.append('request_id', requestId);
  return this.secureFormPost<any>('api/finance_attachments.php', formData);
}

uploadExpenseDocument(source: string, id: number, file: File, requestId = this.newRequestId()) {
  const form = new FormData();
  form.append('source', source);
  form.append('expense_id', String(id));
  form.append('file', file);
  form.append('request_id', requestId);
  return this.secureFormPost<any>('api/expense_documents.php', form);
}

getExpenseDocument(source: string, id: number) {
  return this.http.get<any>(
    this.baseUrl + 'api/expense_documents.php?source=' +
    encodeURIComponent(source) + '&expense_id=' +
    encodeURIComponent(id) + '&action=metadata',
    { withCredentials: true }
  );
}
downloadFinanceAttachment(id: number): Observable<Blob> {
  return this.http.get(this.baseUrl + 'api/finance_attachments.php?id=' + encodeURIComponent(id), { withCredentials: true, responseType: 'blob' });
}
       
 getEvents(start: DayPilot.Date, end: DayPilot.Date): Observable<EventData[]> {
  let params = new HttpParams().set('start', start.toString()).set('end', end.toString());
  if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
  return this.http.get<EventData[]>(this.url + 'api/backend_events.php', { params, withCredentials: true });
}

createEvent(params: CreateEventParams): Observable<BackendResult> {
  return this.securePost<BackendResult>("api/appointments_create.php", params);
}

updateEvent(params: any): Observable<BackendResult> {
  return this.securePost<BackendResult>("api/backend_update.php", params);
}

correctAppointment(data: {
  id: number;
  patient_id: number;
  centre: string;
  start: string;
  end: string;
  status: 'Pending' | 'Confirmed' | 'Completed' | 'Cancelled';
  reason: string;
  expected_version: number;
  request_id: string;
}): Observable<any> {
  return this.securePost<any>('api/appointment_correct.php', data);
}

  newAppointmentCorrectionRequestId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

completeEvent(id: EventId): Observable<any> {
  return this.securePost<any>("api/appointment_complete.php", { id });
}

deleteEvent(id: EventId): Observable<BackendResult> {
  return this.securePost<BackendResult>("api/backend_delete.php", { id: id });
}

moveEvent(params: MoveEventParams): Observable<BackendResult> {
  return this.securePost<BackendResult>("api/backend_move.php", params);
}







getMarketingCampaigns(centre = '') {
  const params = centre ? new HttpParams().set('centre', centre) : new HttpParams();
  return this.http.get<any>(this.baseUrl + 'api/marketing_campaigns_read.php', { params, withCredentials: true });
}

addMarketingCampaign(data: any) {
  return this.securePost<any>('api/marketing_campaign_mutation.php', { ...data, action: 'create', request_id: this.newRequestId() });
}

updateMarketingCampaign(data: any) {
  return this.securePost<any>('api/marketing_campaign_mutation.php', { ...data, action: 'update', request_id: this.newRequestId() });
}

deleteMarketingCampaign(id: any, centre: string) {
  return this.securePost<any>('api/marketing_campaign_mutation.php', { id, centre, action: 'archive', request_id: this.newRequestId() });
}

getMarketingReminders() {
  return this.http.get<any>(this.baseUrl + 'api/marketing_reminders.php', { withCredentials: true });
}
getMarketingSocial(centre = '') {
  let params = new HttpParams().set('view', 'social');
  if (centre) params = params.set('centre', centre);
  return this.http.get(this.baseUrl + 'api/marketing_events.php', { params, withCredentials: true });
}
getMarketingEvents(centre = '') {
  let params = new HttpParams().set('view', 'events');
  if (centre) params = params.set('centre', centre);
  return this.http.get(this.baseUrl + 'api/marketing_events.php', { params, withCredentials: true });
}

addMarketingEvent(data: any) {
  return this.securePost<any>('api/marketing_events.php', { ...data, action: 'create', request_id: this.newRequestId() });
}

updateMarketingEvent(data: any) {
  return this.securePost<any>('api/marketing_events.php', { ...data, action: 'update', request_id: this.newRequestId() });
}

deleteMarketingEvent(id: any) {
  return this.securePost<any>('api/marketing_events.php', { id, action: 'archive', request_id: this.newRequestId() });
}

sendMarketingSms(data: any) {
  return this.securePost<any>('api/marketing_sms.php', { ...data, action: 'send', request_id: this.newRequestId() });
}
// service.service.ts
// getFacebookStats() {
//   return this.http.get(this.baseUrl + 'viewFacebookStats.php');
// }
// getFacebookAdsStats() {
//   return this.http.get(this.baseUrl + 'viewFacebookAdsStats.php');
// }
// getInstagramStats() {
//   return this.http.get<any>('https://server.oxyboreal.com/api/viewInstagramStats.php');
// }

// getInstagramHistory(period: string) {
//   return this.http.get<any>(
//     `https://server.oxyboreal.com/api/viewInstagramHistory.php?period=${period}`
//   );
// }



logoUpload(file: File) {
  const formData = new FormData();
  formData.append('logo', file);

  return this.http.post(
    this.baseUrl + 'api/profile_assets.php?action=logo',
    formData,
    {
      reportProgress: true,
      observe: 'events',
      withCredentials: true,
      headers: new HttpHeaders({ 'X-CSRF-Token': this.csrfToken })
    }
  );
}
deleteLogo() {
  return this.securePost<any>('api/profile_assets.php', { action: 'delete_logo', request_id: this.newRequestId() });
}

adminPhotoUpload(file: File) {
  const formData = new FormData();
  formData.append('photo', file);

  return this.http.post(this.baseUrl + 'api/profile_assets.php?action=photo', formData, {
    reportProgress: true,
    observe: 'events',
    withCredentials: true,
    headers: new HttpHeaders({ 'X-CSRF-Token': this.csrfToken })
  });
}

getAdminDashboard(filters: { period?: string; year?: number; dateFrom?: string; dateTo?: string } = {}) {
  let params = new HttpParams();
  if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
  if (filters.period) params = params.set('period', filters.period);
  if (filters.year) params = params.set('year', String(filters.year));
  if (filters.dateFrom) params = params.set('date_from', filters.dateFrom);
  if (filters.dateTo) params = params.set('date_to', filters.dateTo);
  return this.http.get<any>(this.baseUrl + 'api/admin_dashboard.php', { params, withCredentials: true });
}



payMarketingReminder(id: any) {
  return this.securePost<any>('api/marketing_reminders.php', { id, action: 'confirm_payment', request_id: this.newRequestId() });
}



// ================================
// RFID
// ================================

rfidLookup(uid: string) {
  let params = new HttpParams().set('uid', uid);
  if (this.centerContext.selectedCentre) params = params.set('centre', this.centerContext.selectedCentre);
  return this.http.get<any>(
    this.baseUrl + 'api/rfid_lookup.php',
    { params, withCredentials: true }
  );
}

  
  deletePatientPack(packId: number): Observable<any> {
    return this.securePost<any>(
      'api/patient_packs_modern.php?action=delete',
      { pack_id: packId }
    );
  }
getPatientPacks(patientId?: number, centre?: string, filters: Record<string, string> = {}) {
  let params = new HttpParams();
  if (patientId) params = params.set('patient_id', String(patientId));
  const selectedCentre = centre ?? this.centerContext.selectedCentre;
  if (selectedCentre) params = params.set('centre', selectedCentre);
  Object.keys(filters).forEach(key => { if (filters[key] !== '') params = params.set(key, filters[key]); });
  return this.http.get<any>(this.baseUrl + 'api/patient_packs_modern.php', { params, withCredentials: true });
}

getPatientHistory(patientId: number) {
  const params = new HttpParams().set('patient_id', String(patientId));
  return this.http.get<any>(this.baseUrl + 'api/patient_history.php', { params, withCredentials: true });
}

  getPatientMedicalRecord(patientId: number) {
    const params = new HttpParams().set('patient_id', String(patientId));
    return this.http.get<any>(this.baseUrl + 'api/patient_prescriptions.php', { params, withCredentials: true });
  }
  getReferringDoctors(query = '', centre = '') {
    let params = new HttpParams();
    if (query.trim()) params = params.set('q', query.trim());
    if (centre.trim()) params = params.set('centre', centre.trim());
    return this.http.get<any>(this.baseUrl + 'api/referring_doctors.php', { params, withCredentials: true });
  }
  updatePatientPrescriptions(action: 'create' | 'update' | 'archive' | 'archive_file', values: Record<string, unknown>) {
    return this.securePost<any>('api/patient_prescriptions.php', { ...values, action });
  }
  uploadPatientPrescription(patientId: number, file: File, prescriptionId?: number) {
    const form = new FormData(); form.append('action', 'upload'); form.append('patient_id', String(patientId));
    if (prescriptionId) form.append('prescription_id', String(prescriptionId)); form.append('file', file);
    return this.secureFormPost<any>('api/patient_prescriptions.php', form);
  }
  downloadPatientPrescription(fileId: number) {
    const params = new HttpParams().set('action', 'download').set('file_id', String(fileId));
    return this.http.get(this.baseUrl + 'api/patient_prescriptions.php', { params, withCredentials: true, responseType: 'blob' });
  }
  updatePatientTreatment(data: Record<string, unknown>) { return this.securePost<any>('api/patient_treatment_update.php', data); }
  correctPatientPackPayments(data: Record<string, unknown>) { return this.securePost<any>('api/patient_pack_payment_correction.php', data); }

renewPatientPack(patientId: number, sessions: number, amount: number | null, requestId: string, metadata: any = {}) {
  return this.securePost<any>('api/patient_pack_renew_modern.php', {
    patient_id: patientId,
    sessions,
    amount,
    request_id: requestId,
    ...metadata
  });
}

rfidValidateSession(cardUid: string, requestId: string, eventId: number | null) {
  return this.securePost<any>('api/rfid_validate_session_modern.php', { card_uid: cardUid, request_id: requestId, event_id: eventId, centre: this.centerContext.selectedCentre });
}

getRfidCardOptions(patientId: number) {
  const params = new HttpParams().set('patient_id', String(patientId));
  return this.http.get<any>(this.baseUrl + 'api/rfid_card_options.php', { params, withCredentials: true });
}

rfidAssociate(patientId: number, cardUid: string) {
  return this.securePost<any>(
    'api/rfid_associate_modern.php',
    {
      patient_id: patientId,
      card_uid: cardUid
    }
  );
}

rfidRenewPack(cardUid: string, sessions: number, amount: number, requestId: string) {
  return this.securePost<any>(
    'api/rfid_renew_pack_modern.php',
    {
      card_uid: cardUid,
      sessions: sessions,
      amount: amount,
      request_id: requestId
    }
  );
}
rfidDisable(cardUid: string) {
  return this.securePost<any>(
    'api/rfid_disable_modern.php',
    {
      card_uid: cardUid
    }
  );
}

rfidReplace(patientId: number, newCardUid: string) {
  return this.securePost<any>(
    'api/rfid_replace_modern.php',
    {
      patient_id: patientId,
      new_card_uid: newCardUid
    }
  );
}


}
       export interface CreateEventParams {
  id?: string | number;
  start: string;
  end: string;
  text: string;
  barColor: string;
}

export interface MoveEventParams {
  id: EventId;
  newStart: DayPilot.Date;
  newEnd: DayPilot.Date;
}

export interface BackendResult {
  id: EventId;
  result: string;
  message: string;
}
      
      
      
