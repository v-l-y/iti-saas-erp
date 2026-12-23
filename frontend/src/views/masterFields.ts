/** Field descriptions for the platform masters forms. Labels go through t(), so they are translated. */
export type MasterFieldType = 'text' | 'number' | 'date' | 'select' | 'checkbox' | 'file';

export interface MasterField {
  key: string;
  label: string;
  type: MasterFieldType;
  required?: boolean;
  step?: string;
  min?: number;
  max?: number;
  maxlength?: number;
  hint?: string;
  options?: { value: string; label: string }[];
  /** The API takes a number, although the form holds text (an id chosen in a list). */
  numeric?: boolean;
}

export const TRADE_FIELDS: MasterField[] = [
  { key: 'dgt_trade_code', label: 'Trade code', type: 'text', required: true, maxlength: 30, hint: 'The code in the DGT syllabus, for example DGT/1001.' },
  { key: 'name', label: 'Trade name', type: 'text', required: true, maxlength: 150 },
  { key: 'name_hi', label: 'Trade name in Hindi', type: 'text', maxlength: 150 },
  { key: 'sector', label: 'Sector', type: 'text', maxlength: 100 },
  {
    key: 'trade_type', label: 'Trade type', type: 'select', required: true,
    options: [{ value: 'ENGINEERING', label: 'ENGINEERING' }, { value: 'NON_ENGINEERING', label: 'NON_ENGINEERING' }],
  },
  {
    key: 'duration_months', label: 'Duration (months)', type: 'select', required: true,
    options: [
      { value: '6', label: '6 months' },
      { value: '12', label: '12 months' },
      { value: '24', label: '24 months' },
    ],
  },
  {
    key: 'min_qualification', label: 'Minimum qualification', type: 'select', required: true,
    options: [
      { value: '8TH', label: '8th pass' },
      { value: '10TH', label: '10th pass' },
      { value: '12TH', label: '12th pass' },
    ],
  },
  {
    key: 'tenth_subject_rule', label: 'Class 10 subjects needed', type: 'select', required: true,
    options: [
      { value: 'ANY', label: 'Any subjects' },
      { value: 'SCIENCE_MATHS', label: 'Science and Mathematics' },
      { value: 'SCIENCE_MATHS_OR_VOCATIONAL', label: 'Science and Mathematics, or vocational in the same sector' },
    ],
    hint: 'As printed in the DGT trade list, for example for Electrician and Fitter.',
  },
  { key: 'min_age_years', label: 'Minimum age (years)', type: 'number', required: true, min: 14, max: 40 },
  { key: 'seats_per_unit', label: 'Seats per unit', type: 'number', required: true, min: 1, max: 60 },
  { key: 'nsqf_level', label: 'NSQF level', type: 'number', min: 1, max: 8, step: '0.5' },
  { key: 'curriculum_version', label: 'Curriculum version', type: 'text', maxlength: 30 },
];

export const ASSESSMENT_OPTIONS = [
  { value: 'TRADE_THEORY', label: 'Trade theory' },
  { value: 'WORKSHOP_CALC_SCIENCE', label: 'Workshop calculation and science' },
  { value: 'ENGINEERING_DRAWING', label: 'Engineering drawing' },
  { value: 'EMPLOYABILITY_SKILLS', label: 'Employability skills' },
  { value: 'TRADE_PRACTICAL', label: 'Trade practical' },
  { value: 'FORMATIVE', label: 'Formative' },
  { value: 'OJT_PROJECT', label: 'OJT project' },
  { value: 'OTHER', label: 'Other' },
];

export function subjectFields(trades: { id: number; name: string }[]): MasterField[] {
  return [
    {
      key: 'cts_trade_id', label: 'Trade', type: 'select', required: true,
      options: trades.map((tr) => ({ value: String(tr.id), label: tr.name })),
    },
    {
      key: 'course_year', label: 'Year', type: 'select', required: true,
      options: [{ value: '1', label: 'Year 1' }, { value: '2', label: 'Year 2' }],
    },
    { key: 'subject_code', label: 'Subject code', type: 'text', required: true, maxlength: 30 },
    { key: 'name', label: 'Subject name', type: 'text', required: true, maxlength: 150 },
    { key: 'assessment_type', label: 'Assessment type', type: 'select', required: true, options: ASSESSMENT_OPTIONS },
    { key: 'max_marks', label: 'Maximum marks', type: 'number', required: true, min: 1, max: 1000 },
    { key: 'pass_marks', label: 'Pass marks', type: 'number', required: true, min: 0, max: 999, hint: 'Not more than the maximum marks.' },
  ];
}

export const SESSION_FIELDS: MasterField[] = [
  { key: 'session_year', label: 'Session year', type: 'number', required: true, min: 2000, max: 2100 },
  { key: 'session_code', label: 'Session code', type: 'text', required: true, maxlength: 20 },
  { key: 'label', label: 'Session label', type: 'text', required: true, maxlength: 20, hint: 'For example 2027-28.' },
];

export const CYCLE_FIELDS: MasterField[] = [
  { key: 'code', label: 'Cycle code', type: 'text', required: true, maxlength: 40 },
  { key: 'name', label: 'Cycle name', type: 'text', required: true, maxlength: 150 },
  {
    key: 'cycle_type', label: 'Cycle type', type: 'select', required: true,
    options: [
      { value: 'MAINS', label: 'Mains' },
      { value: 'SUPPLEMENTARY', label: 'Supplementary' },
      { value: 'LEFTOVER', label: 'Leftover' },
    ],
  },
  {
    key: 'training_pattern', label: 'Pattern', type: 'select', required: true,
    options: [
      { value: 'ALL', label: 'All patterns' },
      { value: 'REGULAR', label: 'Regular' },
      { value: 'BATCH_I', label: 'Batch I' },
      { value: 'BATCH_II', label: 'Batch II' },
    ],
  },
  { key: 'eligibility_entry_start', label: 'Entry starts', type: 'date', required: true },
  { key: 'eligibility_entry_end', label: 'Entry ends', type: 'date', required: true },
  { key: 'exam_start_date', label: 'Exam starts', type: 'date' },
  { key: 'exam_end_date', label: 'Exam ends', type: 'date' },
  { key: 'min_attendance_pct', label: 'Min attendance %', type: 'number', required: true, step: '0.01', min: 0, max: 100 },
  { key: 'min_fa_pct', label: 'Min FA %', type: 'number', required: true, step: '0.01', min: 0, max: 100 },
  { key: 'min_makeup_attendance_pct', label: 'Min makeup attendance %', type: 'number', step: '0.01', min: 0, max: 100 },
  { key: 'fa_max_marks', label: 'FA maximum marks', type: 'number', min: 1 },
  { key: 'cbt_fee_per_trainee', label: 'CBT fee per trainee', type: 'number', step: '0.01', min: 0 },
  { key: 'cbt_fee_required', label: 'CBT fee required', type: 'checkbox' },
  { key: 'practical_fee_required', label: 'Practical fee required', type: 'checkbox' },
  { key: 'source_order_reference', label: 'Source order reference', type: 'text', required: true, maxlength: 255 },
];

export const PLAN_FIELDS: MasterField[] = [
  { key: 'code', label: 'Plan code', type: 'text', required: true, maxlength: 40, hint: 'Capital letters, digits, underscore or hyphen.' },
  { key: 'name', label: 'Plan name', type: 'text', required: true, maxlength: 100 },
  {
    key: 'billing_cycle', label: 'Billing cycle', type: 'select', required: true,
    options: [
      { value: 'MONTHLY', label: 'MONTHLY' },
      { value: 'QUARTERLY', label: 'QUARTERLY' },
      { value: 'YEARLY', label: 'YEARLY' },
    ],
  },
  { key: 'price', label: 'Price', type: 'number', required: true, step: '0.01', min: 0 },
  { key: 'currency', label: 'Currency', type: 'text', maxlength: 3 },
  { key: 'max_institutes', label: 'Max institutes', type: 'number', min: 1 },
  { key: 'max_students', label: 'Max students', type: 'number', min: 1 },
  { key: 'max_users', label: 'Max users', type: 'number', min: 1 },
  { key: 'trial_days', label: 'Trial days', type: 'number', min: 0, max: 365 },
  { key: 'is_public', label: 'Public plan', type: 'checkbox' },
  {
    key: 'status', label: 'Status', type: 'select',
    options: [{ value: 'ACTIVE', label: 'ACTIVE' }, { value: 'RETIRED', label: 'RETIRED' }],
  },
];

export function intakeFields(sessions: { id: number; label: string }[]): MasterField[] {
  return [
    {
      key: 'academic_session_id', label: 'Academic session', type: 'select', required: true,
      options: sessions.map((s) => ({ value: String(s.id), label: s.label })),
    },
    {
      key: 'training_pattern', label: 'Pattern', type: 'select', required: true,
      options: [
        { value: 'REGULAR', label: 'Regular' },
        { value: 'BATCH_I', label: 'Batch I' },
        { value: 'BATCH_II', label: 'Batch II' },
      ],
    },
    { key: 'admission_start_date', label: 'Admission starts', type: 'date' },
    { key: 'admission_end_date', label: 'Admission ends', type: 'date', required: true },
    { key: 'training_start_date', label: 'Training starts', type: 'date', required: true },
    { key: 'training_period_end_date', label: 'Training ends', type: 'date', required: true },
    { key: 'expected_exam_period', label: 'Expected exam period', type: 'text', maxlength: 80 },
    { key: 'age_cutoff_date', label: 'Age cut-off date', type: 'date' },
    { key: 'verification_start_date', label: 'Verification starts', type: 'date' },
    { key: 'prn_cutoff_date', label: 'PRN cut-off date', type: 'date' },
    { key: 'no_transfer_from', label: 'No change of ITI from', type: 'date', hint: 'First day of an extended admission period. Trainees admitted on or after it cannot be transferred.' },
    { key: 'source_order_reference', label: 'Source order reference', type: 'text', required: true, maxlength: 255 },
    {
      key: 'status', label: 'Status', type: 'select',
      options: [
        { value: 'PLANNED', label: 'PLANNED' },
        { value: 'ACTIVE', label: 'ACTIVE' },
        { value: 'COMPLETED', label: 'COMPLETED' },
      ],
    },
    { key: 'change_reason', label: 'Change reason', type: 'text', maxlength: 255, hint: 'Required when a date changes.' },
  ];
}

export function normativeFields(states: { id: number; name: string }[]): MasterField[] {
  return [
    {
      key: 'state_id', label: 'State', type: 'select',
      options: [
        { value: '', label: 'National (DGT)' },
        ...states.map((s) => ({ value: String(s.id), label: s.name })),
      ],
    },
    {
      key: 'trade_type', label: 'Trade type', type: 'select', required: true,
      options: [{ value: 'ENGINEERING', label: 'ENGINEERING' }, { value: 'NON_ENGINEERING', label: 'NON_ENGINEERING' }],
    },
    { key: 'base_annual_fee', label: 'Base annual fee', type: 'number', required: true, step: '0.01', min: 0 },
    { key: 'escalation_pct', label: 'Escalation %', type: 'number', step: '0.01', min: 0, max: 100 },
    { key: 'escalation_start_year', label: 'Escalation start year', type: 'number', min: 2000, max: 2100 },
    {
      key: 'escalation_method', label: 'Escalation method', type: 'select',
      options: [
        { value: 'SIMPLE', label: 'SIMPLE' },
        { value: 'COMPOUND', label: 'COMPOUND' },
        { value: 'NOT_SPECIFIED', label: 'NOT_SPECIFIED' },
      ],
    },
    { key: 'effective_from', label: 'Effective from', type: 'date', required: true },
    { key: 'effective_to', label: 'Effective to', type: 'date' },
    { key: 'review_due_year', label: 'Review due year', type: 'number', min: 2000, max: 2100 },
    { key: 'source_order_reference', label: 'Source order reference', type: 'text', required: true, maxlength: 255 },
  ];
}

/** Starting values of a new record; checkbox values are '1' or '0'. */
const QUALIFICATIONS = [{ value: '8TH', label: '8th pass' }, { value: '10TH', label: '10th pass' }, { value: '12TH', label: '12th pass' }];
const NOT_SET = { value: 'NOT_SET', label: 'Not known' };

/** Admission rules of a State (Masters > States). */
export const POLICY_FIELDS: MasterField[] = [
  { key: 'authority_name', label: 'Authority that runs the admission', type: 'text', maxlength: 200 },
  { key: 'portal_url', label: 'Website', type: 'text', maxlength: 255, hint: 'With https://' },
  { key: 'counselling_name', label: 'Name of the counselling', type: 'text', maxlength: 60, hint: 'For example ITICAT in Bihar.' },
  {
    key: 'domicile_rule', label: 'Residents of the state', type: 'select', required: true,
    options: [NOT_SET, { value: 'NOT_REQUIRED', label: 'No residence rule' }, { value: 'CERTIFICATE', label: 'Residence certificate needed' }, { value: 'COUNSELLING_SEATS', label: 'Counselling seats only for residents' }],
  },
  {
    key: 'medical_rule', label: 'Medical fitness before approval', type: 'select', required: true,
    options: [NOT_SET, { value: 'NOT_REQUIRED', label: 'Not needed' }, { value: 'GOVT_ITI', label: 'Government ITIs' }, { value: 'ALL_ITI', label: 'All ITIs' }],
  },
  { key: 'dst_min_age_years', label: 'Minimum age in DST units', type: 'number', min: 14, max: 40, hint: 'Empty: the age of the trade.' },
  {
    key: 'caution_money_rule', label: 'Caution money of government ITIs', type: 'select', required: true,
    options: [NOT_SET, { value: 'ON_LEAVING', label: 'Returned whenever the trainee leaves' }, { value: 'AFTER_COMPLETION', label: 'Returned only after completion' }],
    hint: 'Not known: returned whenever the trainee leaves, less dues.',
  },
  { key: 'notes', label: 'Notes', type: 'text', maxlength: 1000 },
  { key: 'source_reference', label: 'Source order reference', type: 'text', required: true, maxlength: 500, hint: 'Prospectus or order with its year.' },
];

export const CATEGORY_FIELDS: MasterField[] = [
  { key: 'code', label: 'Code', type: 'text', required: true, maxlength: 20, hint: 'Capital letters, for example BC-A. Use EWS for the economically weaker section.' },
  { key: 'name', label: 'Name', type: 'text', required: true, maxlength: 100 },
  {
    key: 'sidh_category', label: 'Category on SIDH', type: 'select', required: true,
    options: ['GENERAL', 'OBC', 'SC', 'ST'].map((value) => ({ value, label: value })),
  },
];

export const QUOTA_FIELDS: MasterField[] = [
  { key: 'code', label: 'Code', type: 'text', required: true, maxlength: 20 },
  { key: 'name', label: 'Name', type: 'text', required: true, maxlength: 100 },
  { key: 'is_disability', label: 'Needs a disability certificate', type: 'checkbox' },
];

export const DISTRICT_FIELDS: MasterField[] = [
  { key: 'name', label: 'Name', type: 'text', required: true, maxlength: 100 },
  { key: 'lgd_code', label: 'LGD code', type: 'number', min: 1, max: 65535, hint: 'From the Local Government Directory. It stays the same when the name changes.' },
];

export const exceptionFields = (trades: { id: number; name: string }[]): MasterField[] => [
  { key: 'cts_trade_id', label: 'Trade', type: 'select', required: true, options: trades.map((x) => ({ value: String(x.id), label: x.name })) },
  { key: 'min_age_years', label: 'Minimum age', type: 'number', min: 14, max: 40 },
  { key: 'min_qualification', label: 'Minimum qualification', type: 'select', options: [{ value: '', label: '—' }, ...QUALIFICATIONS] },
  { key: 'science_required', label: 'Science and Mathematics needed', type: 'checkbox' },
  { key: 'source_reference', label: 'Source order reference', type: 'text', required: true, maxlength: 255 },
];

export function emptyValues(fields: MasterField[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.key, f.type === 'checkbox' ? '0' : '']));
}

export const TRADE_DEFAULTS = { min_age_years: '14' };
export const INTAKE_DEFAULTS = { training_pattern: 'REGULAR', status: 'PLANNED' };
export const PLAN_DEFAULTS = { billing_cycle: 'YEARLY', currency: 'INR', trial_days: '0', is_public: '1', status: 'ACTIVE' };
export const NORMATIVE_DEFAULTS = { escalation_pct: '0', escalation_method: 'NOT_SPECIFIED' };
export const CYCLE_DEFAULTS = {
  training_pattern: 'ALL',
  min_attendance_pct: '80',
  min_fa_pct: '60',
  cbt_fee_required: '1',
  practical_fee_required: '1',
};
