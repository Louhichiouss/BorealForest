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
  office_address: string;
  establishment: string;
  city: string;
  centre: ReferralCentre;
  status: DoctorStatus;
  notes: string;
  referrals_count?: number | null;
  referrals_this_month?: number | null;
  last_referral_at: string | null;
}

export interface DoctorReferral {
  id: number;
  patient_name: string;
  doctor_id: number;
  doctor_name: string;
  doctor_specialty: string;
  referral_date: string;
  centre: ReferralCentre;
  observation: string;
}

export interface DoctorStats {
  total_doctors: number;
  total_referrals: number;
  referrals_this_month: number;
  active_doctors: number;
}

export interface DoctorDraft {
  first_name: string; last_name: string; specialty: string; phone: string; whatsapp: string;
  email: string; office_address: string; establishment: string; city: string;
  centre: ReferralCentre; status: DoctorStatus; notes: string;
}

export interface ReferralDraft {
  patient_name: string; doctor_id: number | null; referral_date: string;
  centre: ReferralCentre; observation: string;
}
