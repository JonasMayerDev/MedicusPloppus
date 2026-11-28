// Mirrors backend/patient/engine.py public_catalog().
export type Trait = {
  id: string;
  left: string;
  right: string;
  description: string;
  /** Difficulty points at the far left / far right end of the slider. */
  weights: [number, number];
};

export type Symptom = { id: string; label: string; chief: boolean; key: boolean; sensitive: boolean };

export type Disease = {
  id: string;
  specialty: string;
  name: string;
  difficulty: number;
  summary: string;
  patient: { name: string; age: number; sex: string; occupation: string };
  symptoms: Symptom[];
};

export type Catalog = {
  traits: Trait[];
  specialties: { id: string; name: string }[];
  diseases: Disease[];
};

/** Sent to POST /api/voice/sessions as `patient`. */
export type PatientSettings = {
  disease_id: string;
  symptom_ids: string[];
  traits: Record<string, number>;
};
