export type ReferralCentre = 'Tunis' | 'Sousse' | 'Sfax';
export type DoctorStatus = 'active' | 'inactive';

export interface ReferringDoctor {
  id: number;
  first_name: string;
  last_name: string;
  specialty: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  establishment: string;
  city: string;
  centre: ReferralCentre;
  status: DoctorStatus;
  notes: string;
  patient_count?: number | null;
  patients_this_month?: number | null;
  last_referral_date: string | null;
}

export interface DoctorReferral {
  id: number;
  patient_first_name: string;
  patient_last_name: string;
  doctor_id: number;
  doctor_name: string;
  doctor_specialty: string;
  referral_date: string;
  centre: ReferralCentre;
  notes: string;
  patient_id?: number | null;
  patient_link_confirmed_at?: string | null;
}

export interface DoctorStats {
  total_doctors: number | null;
  total_patients_referred: number | null;
  patients_referred_this_month: number | null;
  active_doctors: number | null;
}

export interface DoctorDraft {
  first_name: string; last_name: string; specialty: string; phone: string; whatsapp: string;
  email: string; address: string; establishment: string; city: string;
  centre: ReferralCentre; status: DoctorStatus; notes: string;
}

export interface ReferralDraft {
  patient_first_name: string; patient_last_name: string; doctor_id: number | null; referral_date: string;
  centre: ReferralCentre; notes: string; patient_id?: number | null; patient_link_confirmed?: boolean;
}
