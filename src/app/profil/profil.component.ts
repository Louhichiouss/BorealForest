import { Component, OnInit } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';

interface AdminProfile {
  id?: number;
  nom?: string;
  prenom?: string;
  tel?: string;
  email?: string;
  logo?: string;
  img?: string;
}

@Component({
  selector: 'app-profil',
  templateUrl: './profil.component.html',
  styleUrls: ['./profil.component.css']
})
export class ProfilComponent implements OnInit {
  readonly profileUpdatesAvailable = false;
  readonly profile;
  adminProfile: AdminProfile | null = null;
  imageur = '';
  logour = '';
  loading = true;
  profileError = '';

  constructor(private appcomponent: AppComponent, private service: ServiceService, fb: FormBuilder) {
    this.profile = fb.group({ nom: [''], prenom: [''], tel: [''], email: [''] });
  }

  ngOnInit(): void {
    this.service.getSignladmin(1).subscribe({
      next: (response: any) => {
        const value = response?.data;
        const profile = Array.isArray(value) ? value[0] : value;
        if (!profile || typeof profile !== 'object') {
          this.profileError = 'Le profil administrateur est indisponible.';
          return;
        }
        this.adminProfile = profile as AdminProfile;
        this.profile.patchValue({ nom: profile.nom || '', prenom: profile.prenom || '', tel: profile.tel || '', email: profile.email || '' });
        const photoName = String(profile.img || '').split(/[\\/]/).pop() || '';
        this.imageur = photoName ? this.service.baseUrl + 'AngularImageUpload/uploads/' + encodeURIComponent(photoName) : '';
        const logoName = String(profile.logo || '').split(/[\\/]/).pop() || '';
        this.logour = logoName ? this.service.baseUrl + 'AngularImageUpload/uploads/' + encodeURIComponent(logoName) : '';
      },
      error: (error: any) => {
        this.loading = false;
        this.profileError = error?.status === 401 ? 'Connectez-vous pour consulter le profil.'
          : error?.status === 403 ? 'Votre compte ne peut pas consulter ce profil.'
          : `Chargement du profil impossible (HTTP ${error?.status || 'réseau'}).`;
      },
      complete: () => { this.loading = false; }
    });
  }
}
