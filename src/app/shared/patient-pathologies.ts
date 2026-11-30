export interface PatientPathologyGroup {
  category: string;
  values: string[];
}

export const PATIENT_PATHOLOGY_GROUPS: PatientPathologyGroup[] = [
  { category: 'Neurologie', values: ['AVC', 'Paralysie faciale', 'Migraine', 'Sclérose en plaques', 'Parkinson', 'Neuropathie périphérique'] },
  { category: 'Diabète', values: ['Diabète', 'Pied diabétique', 'Plaies diabétiques'] },
  { category: 'Cicatrisation', values: ['Plaies chroniques', 'Brûlures', 'Escarres', 'Retard de cicatrisation'] },
  { category: 'ORL', values: ['Surdité brusque', 'Acouphènes', 'Vertiges'] },
  { category: 'Rhumatologie', values: ['Arthrose', 'Arthrite', 'Fibromyalgie', 'Douleurs chroniques'] },
  { category: 'Traumatologie', values: ['Fracture', 'Traumatisme musculaire', 'Blessure sportive'] },
  { category: 'Oncologie', values: ['Cancer', 'Suivi post-chimiothérapie', 'Lésions post-radiothérapie'] },
  { category: 'Développement', values: ['Autisme', 'Paralysie cérébrale'] },
  { category: 'Santé mentale', values: ['Dépression', 'Anxiété', 'Stress chronique'] },
  { category: 'Sommeil', values: ['Insomnie', 'Apnée du sommeil'] },
  { category: 'Récupération', values: ['Rétablissement après opération', 'Fatigue chronique', 'Récupération sportive'] },
  { category: 'Bien-être et autres motifs', values: ['Bien-être général'] }
];

export const PATIENT_PATHOLOGY_OPTIONS = PATIENT_PATHOLOGY_GROUPS.flatMap(group => group.values);
export const PATIENT_PATHOLOGY_OTHER = '__patient_pathology_other__';
export const PATIENT_PATHOLOGY_LEGACY = '__patient_pathology_legacy__';
