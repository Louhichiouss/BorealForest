import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { FormBuilder, Validators, FormGroup } from '@angular/forms';
import { admin } from '../model/user';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';

@Component({
  selector: 'app-parametre',
  templateUrl: './parametre.component.html',
  styleUrls: ['./parametre.component.css']
})
export class ParametreComponent implements OnInit, OnDestroy {
  apiAuthenticated = false;
  profileEnabled = false;
  profileAssetsEnabled = false;
  profilePasswordEnabled = false;
  addForm: FormGroup;
  passwordForm: FormGroup;

  admin: admin[] = [];
  admin_id: any = 1;
  am: any = 0;

  selectedPhoto: File | null = null;
  selectedLogo: File | null = null;

  previewPhoto = '';
  previewLogo = '';

  showCurrentPassword = false;
  showNewPassword = false;
  showConfirmPassword = false;

  currentDate = '';

  constructor(
    private appcomponent: AppComponent,
    private service: ServiceService,
    private formbuilder: FormBuilder,
    private cdr: ChangeDetectorRef,
    private authState: AuthSessionStateService,
    private popup: AdminPopupService
  ) {
    this.addForm = this.formbuilder.group({
      id: [],
      nom: ['', Validators.required],
      prenom: [''],
      tel: ['', Validators.required],
      email: ['', Validators.required],
      password: [''],
      img: [null],
      logo: [null]
    });

    this.passwordForm = this.formbuilder.group({
      currentPassword: ['', Validators.required],
      newPassword: ['', Validators.required],
      confirmPassword: ['', Validators.required]
    });
  }

  ngOnInit(): void {
    this.setCurrentDate();
    this.authSubscription = this.authState.user$.subscribe(user => {
      this.apiAuthenticated = !!user;
      if (user) { this.loadAdmin(); this.loadNotifications(); this.loadCapabilities(); }
      else {
        this.admin = [];
        this.profileEnabled = this.profileAssetsEnabled = this.profilePasswordEnabled = false;
        this.am = 0;
        this.previewPhoto = '';
        this.previewLogo = '';
        this.addForm.reset();
        this.passwordForm.reset();
      }
    });
  }

  private authSubscription?: Subscription;
  ngOnDestroy(): void { this.authSubscription?.unsubscribe(); }

  private loadCapabilities(): void {
    this.service.getMutationCapabilities().subscribe({
      next: (r: any) => {
        this.profileEnabled = Number(r?.success) === 1 && r?.capabilities?.profile === true;
        this.profileAssetsEnabled = Number(r?.success) === 1 && r?.capabilities?.profileAssets === true;
        this.profilePasswordEnabled = Number(r?.success) === 1 && r?.capabilities?.profilePassword === true;
      },
      error: () => { this.profileEnabled = this.profileAssetsEnabled = this.profilePasswordEnabled = false; }
    });
  }

  setCurrentDate(): void {
    const today = new Date();

    const jours = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
    const mois = [
      'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin',
      'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'
    ];

    this.currentDate =
      `${jours[today.getDay()]} ${today.getDate()} ${mois[today.getMonth()]} ${today.getFullYear()}`;
  }

  loadAdmin(): void {
    this.service.getSignladmin(this.admin_id).subscribe({
      next: (res: any) => {
        const adminData = res?.data || res || {};

        this.addForm.patchValue(adminData);

        this.previewLogo = adminData.logo || '';
        this.previewPhoto = adminData.img || '';

        this.cdr.detectChanges();
      },
      error: () => console.log('Erreur chargement admin')
    });
  }

  loadNotifications(): void {
    this.service.getpinterface().subscribe({
      next: (result: any) => {
        const rows = result?.data || result || [];
        this.am = rows.length || 0;
      },
      error: () => {
        this.am = 0;
      }
    });
  }

  uploadPhoto(event: any): void {
    if (!this.apiAuthenticated || !this.profileAssetsEnabled) return;
    const file = event.target.files?.[0];
    if (!file) return;

    this.selectedPhoto = file;
    this.addForm.patchValue({ img: file });
    this.addForm.get('img')?.updateValueAndValidity();

    const reader = new FileReader();
    reader.onload = () => {
      this.previewPhoto = String(reader.result);
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }

  uploadLogo(event: any): void {
    if (!this.apiAuthenticated || !this.profileAssetsEnabled) return;
    const file = event.target.files?.[0];
    if (!file) return;

    this.selectedLogo = file;

    const reader = new FileReader();
    reader.onload = () => {
      this.previewLogo = String(reader.result);
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);

    this.service.logoUpload(file).subscribe({
      next: () => this.loadAdmin(),
      error: () => this.popup.notify('Erreur upload logo.', 'error')
    });
  }

  saveProfile(): void {
    if (!this.apiAuthenticated || !this.profileEnabled) return;
    const data = { nom: this.addForm.value.nom, prenom: this.addForm.value.prenom, tel: this.addForm.value.tel, email: this.addForm.value.email };
    this.service.editadmin(data).subscribe({
      next: () => {
        if (!this.selectedPhoto) { this.popup.notify('Profil enregistré.', 'success'); this.loadAdmin(); return; }
        if (!this.profileAssetsEnabled) { this.popup.notify('Profil enregistré, photo non envoyée : capacité indisponible.', 'error'); return; }
        this.service.adminPhotoUpload(this.selectedPhoto).subscribe({
          next: () => { this.selectedPhoto = null; this.popup.notify('Profil et photo enregistrés.', 'success'); this.loadAdmin(); },
          error: () => { this.popup.notify('Profil enregistré, mais l’envoi de la photo a échoué.', 'error'); this.loadAdmin(); }
        });
      },
      error: (error: any) => this.popup.notify(error?.error?.message || 'Échec de l’enregistrement du profil.', 'error')
    });
  }
  updatePassword(): void {
    if (!this.apiAuthenticated || !this.profilePasswordEnabled) return;
    if (this.passwordForm.invalid) { this.popup.notify('Veuillez remplir tous les champs du mot de passe.', 'error'); return; }
    if (this.passwordForm.value.newPassword !== this.passwordForm.value.confirmPassword) { this.popup.notify('Le nouveau mot de passe et la confirmation ne correspondent pas.', 'error'); return; }
    this.service.changeAdminPassword(this.passwordForm.value.currentPassword, this.passwordForm.value.newPassword).subscribe({
      next: () => { this.passwordForm.reset(); this.popup.notify('Mot de passe modifié. Reconnectez-vous.', 'success'); },
      error: (error: any) => this.popup.notify(error?.error?.message || 'Échec du changement de mot de passe.', 'error')
    });
  }
  removeLogo(): void {
    if (!this.apiAuthenticated || !this.profileAssetsEnabled) return;
    this.service.deleteLogo().subscribe({
      next: () => {
        this.previewLogo = '';
        this.selectedLogo = null;
        this.addForm.patchValue({ logo: null });
        this.popup.notify('Logo supprimé avec succès.', 'success');
        this.loadAdmin();
      },
      error: () => this.popup.notify('Erreur suppression logo.', 'error')
    });
  }
}
