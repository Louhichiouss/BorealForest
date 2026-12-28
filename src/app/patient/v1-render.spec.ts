import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';

import { PatientComponent } from './patient.component';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { of, throwError } from 'rxjs';

describe('PatientComponent', () => {
  let component: PatientComponent;
  let fixture: ComponentFixture<PatientComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ PatientComponent ],
      imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterTestingModule],
      providers: [
        { provide: AppComponent, useValue: { hideHeaderAndFooter: false } },
        { provide: ServiceService, useValue: {} }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PatientComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });


  it('renders synthetic pack and directory examples',async()=>{
    const render=(await import('html2canvas')).default;
    Object.assign(component,{apiAuthenticated:true,apiRole:'admin',patientCreateEnabled:true,patientMedicalDocumentsEnabled:true,packMutationsEnabled:true,packPaymentMutationsEnabled:true,patientsCreateWithPackEnabled:true});
    component.openAddModal();
    component.selectTreatmentType('pack');
    component.patientForm.patchValue({P_region:'Tunis',treatment_name:'Exemple OHB',treatment_sessions:10,treatment_done:3,treatment_price:'900',treatment_amount_paid:'700',treatment_started_on:'2026-12-01'});
    component.prescriptionEntries=[{doctor_name:'Emi',pendingFiles:[],matches:[{first_name:'Émile',last_name:'Exemple',specialty:'ORL',establishment:'Clinique fictive'}]}];
    fixture.detectChanges();
    await fixture.whenStable();
    for(const name of ['treatment-section','prescription-entry']){
      const el=fixture.nativeElement.querySelector('.'+name);
      const canvas=await render(el,{logging:false,scale:1,backgroundColor:'#ffffff'});
      const png=canvas.toDataURL().split(',')[1];
      for(let i=0;i<png.length;i+=2000) console.log('V1PNG_'+name+'_'+png.slice(i,i+2000));
    }
  },30000);
});
