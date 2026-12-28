import { NgModule } from '@angular/core';
import { AdminLayoutComponent } from '../shared/admin-layout/admin-layout.component';
import { CommonModule } from '@angular/common';
import { RouterModule, Routes } from '@angular/router';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { NgApexchartsModule } from 'ng-apexcharts';
import { DayPilotModule } from '@daypilot/daypilot-lite-angular';

import { AdminComponent } from '../admin/admin.component';
import { MedecinComponent } from '../medecin/medecin.component';
import { PatientComponent } from '../patient/patient.component';
import { AjoutepatientComponent } from '../ajoutepatient/ajoutepatient.component';
import { MatrielComponent } from '../matriel/matriel.component';
import { RendezvousComponent } from '../rendezvous/rendezvous.component';
import { RecetteComponent } from '../recette/recette.component';
import { ParametreComponent } from '../parametre/parametre.component';
import { PinterfaceComponent } from '../pinterface/pinterface.component';
import { ProfilComponent } from '../profil/profil.component';
import { NotificationComponent } from '../notification/notification.component';
import { DepenseComponent } from '../depense/depense.component';
import { MarketingComponent } from '../marketing/marketing.component';
import { FactureComponent } from '../facture/facture.component';
import { RfidComponent } from '../rfid/rfid.component';
import { PacksComponent } from '../packs/packs.component';
import { OhbBannerComponent } from '../shared/ohb-banner/ohb-banner.component';
import { KpiIconComponent } from '../shared/kpi-icon/kpi-icon.component';
import { VirementsComponent } from '../virements/virements.component';
import { ApiAuthPanelComponent } from '../shared/api-auth-panel/api-auth-panel.component';
import { RapportsComponent } from '../rapports/rapports.component';
import { AdminEntryComponent } from './admin-entry.component';
import { AdminSessionGuard } from './admin-session.guard';
import { AdminPopupHostComponent } from '../shared/admin-popup-host.component';
import { ReferringDoctorsComponent } from '../medecins-referents/referring-doctors.component';
import { CashClosureComponent } from '../cloture-caisse/cash-closure.component';
import { PrescriptionOcrComponent } from '../shared/prescription-ocr.component';

const routes: Routes = [
  // The fixed password-only Admin entry must remain reachable without a session.
  { path: 'admin', pathMatch: 'full', component: AdminEntryComponent },
  {
    path: '',
    canActivateChild: [AdminSessionGuard],
    children: [
      { path: 'admin', children: [{ path: 'dashboard', component: AdminComponent }] },
      { path: 'medecin', component: MedecinComponent },
      { path: 'patient', component: PatientComponent },
      { path: 'patient/:id', component: PatientComponent },
      { path: 'ajoutepatient', component: AjoutepatientComponent },
      { path: 'matriel', component: MatrielComponent },
      { path: 'matriel/:id', component: MatrielComponent },
      { path: 'rendezvous', component: RendezvousComponent },
      { path: 'recette', component: RecetteComponent },
      { path: 'recette/:id', component: RecetteComponent },
      { path: 'parametre', component: ParametreComponent },
      { path: 'parametres', pathMatch: 'full', redirectTo: 'parametre' },
      { path: 'pinterface', component: PinterfaceComponent },
      { path: 'pinterface/:id', component: PinterfaceComponent },
      { path: 'pinterface/:id/:id', component: PinterfaceComponent },
      { path: 'profil', component: ProfilComponent },
      { path: 'profil/:id', component: ProfilComponent },
      { path: 'notification', component: NotificationComponent },
      { path: 'notification/:id', component: NotificationComponent },
      { path: 'depense', component: DepenseComponent },
      { path: 'depense/:id', component: DepenseComponent },
      { path: 'cloture-caisse', component: CashClosureComponent },
      { path: 'marketing', component: MarketingComponent },
      { path: 'rfid', component: RfidComponent },
      { path: 'packs', component: PacksComponent },
      { path: 'facture', component: FactureComponent },
      { path: 'virements', component: VirementsComponent },
      { path: 'medecins-referents', component: ReferringDoctorsComponent },
      { path: 'rapports', component: RapportsComponent }
    ]
  }
];

@NgModule({
  declarations: [
    AdminEntryComponent,
    AdminComponent,
    MedecinComponent,
    PatientComponent,
    AjoutepatientComponent,
    MatrielComponent,
    RendezvousComponent,
    RecetteComponent,
    ParametreComponent,
    PinterfaceComponent,
    ProfilComponent,
    NotificationComponent,
    DepenseComponent,
    MarketingComponent,
    FactureComponent,
    RfidComponent,
    PacksComponent,
    VirementsComponent,
    RapportsComponent,
    ReferringDoctorsComponent,
    CashClosureComponent,
    PrescriptionOcrComponent,
    ApiAuthPanelComponent,
    AdminLayoutComponent,
    AdminPopupHostComponent,
    OhbBannerComponent,
    KpiIconComponent
  ],
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    NgApexchartsModule,
    DayPilotModule,
    RouterModule.forChild(routes)
  ]
})
export class AdminAreaModule {}
