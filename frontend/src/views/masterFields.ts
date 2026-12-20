/** Field descriptions for the platform masters forms. Labels go through t(), so they are translated. */
export type MasterFieldType = 'text' | 'number' | 'date' | 'select' | 'checkbox';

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
}

export const TRADE_FIELDS: MasterField[] = [
  { key: 'dgt_trade_code', label: 'Trade code', type: 'text', required: true, maxlength: 30, hint: 'The DGT code, for example ELEC.' },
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
  { key: 'min_age_years', label: 'Minimum age (years)', type: 'number', required: true, min: 14, max: 40 },
  { key: 'seats_per_unit', label: 'Seats per unit', type: 'number', required: true, min: 1, max: 60 },
  { key: 'nsqf_level', label: 'NSQF level', type: 'number', min: 1, max: 8 },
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

/** Starting values of a new record; checkbox values are '1' or '0'. */
export function emptyValues(fields: MasterField[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.key, f.type === 'checkbox' ? '0' : '']));
}

export const TRADE_DEFAULTS = { min_age_years: '14' };
export const CYCLE_DEFAULTS = {
  training_pattern: 'ALL',
  min_attendance_pct: '80',
  min_fa_pct: '60',
  cbt_fee_required: '1',
  practical_fee_required: '1',
};
