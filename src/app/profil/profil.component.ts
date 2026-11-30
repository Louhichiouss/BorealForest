import { HttpEventType } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';

interface AdminProfile {
  id?: number;
  nom?: string;
  prenom?: string;
  tel?: string;
  email?: string;
  role?: string;
  img?: string;
  logo?: string;
}

@Component({
  selector: 'app-profil',
  templateUrl: './profil.component.html',
  styleUrls: ['./profil.component.css']
})
export class ProfilComponent implements OnInit {
  readonly profile: FormGroup;
  readonly passwordForm: FormGroup;

  adminProfile: AdminProfile | null = null;
  imageur = '';
  logour = '';
  loading = true;
  savingProfile = false;
  savingPassword = false;
  uploadingPhoto = false;
  uploadingLogo = false;
  profileEnabled = false;
  assetsEnabled = false;
  passwordEnabled = false;
  profileError = '';
  profileNotice = '';

  constructor(private appcomponent: AppComponent, private service: ServiceService, private fb: FormBuilder) {
    this.profile = this.fb.group({
      nom: ['', [Validators.required, Validators.maxLength(120)]],
      prenom: ['', Validators.maxLength(120)],
      tel: ['', Validators.maxLength(40)],
      email: ['', [Validators.email, Validators.maxLength(254)]]
    });
    this.passwordForm = this.fb.group({
      currentPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(200)]],
      confirmPassword: ['', Validators.required]
    });
  }

  ngOnInit(): void {
    this.service.getMutationCapabilities().subscribe({
      next: response => {
        const caps = Number(response?.success) === 1 ? response?.capabilities || {} : {};
        this.profileEnabled = caps.profile === true;
        this.assetsEnabled = caps.profileAssets === true;
        this.passwordEnabled = caps.profilePassword === true;
      },
      error: () => {
        this.profileEnabled = this.assetsEnabled = this.passwordEnabled = false;
      }
    });
    this.loadProfile();
  }

  loadProfile(): void {
    this.loading = true;
    this.service.getSignladmin(1).subscribe({
      next: response => {
        const value = response?.data;
        const profile = Array.isArray(value) ? value[0] : value;
        if (!profile || typeof profile !== 'object') {
          this.profileError = response?.message || 'Le profil est indisponible.';
          return;
        }
        this.adminProfile = profile as AdminProfile;
        this.profile.patchValue({ nom: profile.nom || '', prenom: profile.prenom || '', tel: profile.tel || '', email: profile.email || '' });
        this.imageur = typeof profile.img === 'string' ? profile.img : '';
        this.logour = typeof profile.logo === 'string' ? profile.logo : '';
        this.profileError = '';
      },
      error: error => {
        this.loading = false;
        this.profileError = error?.error?.message || (error?.status === 401
          ? 'Connectez-vous pour consulter le profil.'
          : error?.status === 403 ? 'Votre compte ne peut pas consulter ce profil.'
          : `Chargement du profil impossible (HTTP ${error?.status || 'réseau'}).`);
      },
      complete: () => { this.loading = false; }
    });
  }

  saveProfile(): void {
    if (!this.profileEnabled || this.profile.invalid || this.savingProfile) {
      this.profile.markAllAsTouched();
      return;
    }
    this.savingProfile = true;
    this.profileError = '';
    this.profileNotice = '';
    this.service.editadmin(this.profile.getRawValue()).subscribe({
      next: response => {
        if (Number(response?.success) !== 1) {
          this.profileError = response?.message || 'La mise à jour du profil a été refusée.';
          return;
        }
        this.profileNotice = response?.message || 'Profil enregistré.';
        this.loadProfile();
      },
      error: error => { this.savingProfile = false; this.profileError = error?.error?.message || `Enregistrement refusé (HTTP ${error?.status || 'réseau'}).`; },
      complete: () => { this.savingProfile = false; }
    });
  }

  changePassword(): void {
    if (!this.passwordEnabled || this.passwordForm.invalid || this.savingPassword) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword, confirmPassword } = this.passwordForm.getRawValue();
    if (newPassword !== confirmPassword) {
      this.profileError = 'La confirmation du nouveau mot de passe ne correspond pas.';
      return;
    }
    this.savingPassword = true;
    this.profileError = '';
    this.profileNotice = '';
    this.service.changeAdminPassword(currentPassword || '', newPassword || '').subscribe({
      next: response => {
        if (Number(response?.success) !== 1) {
          this.profileError = response?.message || 'Le changement de mot de passe a été refusé.';
          return;
        }
        this.passwordForm.reset();
        this.profileNotice = 'Mot de passe modifié. Reconnectez-vous pour continuer.';
      },
      error: error => { this.savingPassword = false; this.profileError = error?.error?.message || `Changement refusé (HTTP ${error?.status || 'réseau'}).`; },
      complete: () => { this.savingPassword = false; }
    });
  }

  uploadPhoto(file?: File): void {
    if (!file || !this.assetsEnabled || this.uploadingPhoto) return;
    this.uploadingPhoto = true;
    this.profileError = '';
    this.service.adminPhotoUpload(file).subscribe({
      next: event => {
        if (event.type === HttpEventType.Response) {
          const body: any = event.body;
          if (Number(body?.success) !== 1) this.profileError = body?.message || 'Le téléversement de la photo a été refusé.';
          else { this.profileNotice = 'Photo mise à jour.'; this.loadProfile(); }
        }
      },
      error: error => { this.profileError = error?.error?.message || `Téléversement refusé (HTTP ${error?.status || 'réseau'}).`; this.uploadingPhoto = false; },
      complete: () => { this.uploadingPhoto = false; }
    });
  }

  uploadLogo(file?: File): void {
    if (!file || !this.assetsEnabled || this.uploadingLogo) return;
    this.uploadingLogo = true;
    this.profileError = '';
    this.service.logoUpload(file).subscribe({
      next: event => {
        if (event.type === HttpEventType.Response) {
          const body: any = event.body;
          if (Number(body?.success) !== 1) this.profileError = body?.message || 'Le téléversement du logo a été refusé.';
          else { this.profileNotice = 'Logo mis à jour.'; this.loadProfile(); }
        }
      },
      error: error => { this.profileError = error?.error?.message || `Téléversement refusé (HTTP ${error?.status || 'réseau'}).`; this.uploadingLogo = false; },
      complete: () => { this.uploadingLogo = false; }
    });
  }
}
