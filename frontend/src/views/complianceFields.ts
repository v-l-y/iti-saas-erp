/** Forms and labels of the compliance screen. Built inside functions, so they follow the chosen language. */
import { t } from '../i18n';
import { formatDate } from '../format';
import type { AffiliationEvent, AffiliationEventType, ComplianceRecordType, Reminder, StaffType, SubjectRole } from '../api/types';
import type { MasterField } from './masterFields';

export type Values = Record<string, string>;
type Option = { value: string; label: string };
const options = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

export const staffTypeLabels = (): Record<StaffType, string> => ({
  PRINCIPAL: t('Principal'), TRADE_INSTRUCTOR: t('Trade instructor'), WORKSHOP_CALC_SCIENCE: t('Workshop calculation and science'), ENGINEERING_DRAWING: t('Engineering drawing'),
  EMPLOYABILITY_SKILLS: t('Employability skills'), OFFICE: t('Office staff'), OTHER: t('Other'),
});
export const subjectLabels = (): Record<SubjectRole, string> => ({ TRADE: t('Trade'), WORKSHOP_CALC_SCIENCE: t('Workshop calculation and science'), ENGINEERING_DRAWING: t('Engineering drawing'), EMPLOYABILITY_SKILLS: t('Employability skills') });
export const nimsLabels = () => ({ NOT_REGISTERED: t('Not registered'), REGISTERED: t('Registered'), SENT_BACK: t('Sent back'), APPROVED: t('Approved'), REJECTED: t('Rejected') });
export const statusLabels = (): Record<string, string> => ({
  DRAFT: t('Draft'), SUBMITTED: t('Submitted'), APPLIED: t('Applied'), UNDER_INSPECTION: t('Under inspection'), APPROVED: t('Approved'), REJECTED: t('Rejected'), WITHDRAWN: t('Withdrawn'), EXPIRED: t('Expired'), TERMINATED: t('Terminated'),
});
export const eventLabels = (): Record<AffiliationEventType, string> => ({
  RENEWAL: t('Renewal of affiliation'), NEW_AFFILIATION: t('New affiliation'), ADD_TRADE_UNIT: t('New trade or unit'), DST_CONVERSION: t('Conversion to DST'), SCVT_TO_NCVET_CONVERSION: t('SCVT to NCVET'),
  NAME_CHANGE: t('Change of name'), SHIFTING_LOCATION: t('Change of place'), MERGER: t('Merger'), DE_AFFILIATION: t('De-affiliation of a unit'), GRADING: t('Grading'), INSPECTION: t('Inspection'), OTHER: t('Other'),
});
export const recordLabels = (): Record<ComplianceRecordType, string> => ({
  WATER_QUALITY_TEST: t('Water quality test'), WATER_DISINFECTION_LOG: t('Water tank disinfection'), EVACUATION_DRILL: t('Evacuation drill'), EVACUATION_TEAM_TRAINING: t('Training of the evacuation team'),
  STRUCTURAL_AUDIT: t('Structural audit'), STRUCTURAL_SAFETY_CERTIFICATE: t('Structural safety certificate'), FIRE_SAFETY_CERTIFICATE: t('Fire safety certificate'), LAND_LEASE_DEED: t('Land or lease deed'),
  ELECTRICITY_BILL: t('Electricity bill'), STAFF_SALARY_PROOF: t('Proof of staff salaries'), GEO_TAGGED_PHOTOS: t('Geo-tagged photos'), OTHER: t('Other'),
});

export function reminderText(r: Reminder): string {
  const subject = r.subject ?? '';
  const date = formatDate(r.due_date);
  switch (r.code) {
    case 'AFFILIATION_EXPIRED': return t('The affiliation ended on {date}.', { date });
    case 'AFFILIATION_RENEWAL_DUE': return t('The affiliation ends on {date}. Apply for renewal one year before.', { date });
    case 'AFFILIATION_DATE_MISSING': return t('The end date of the affiliation is not entered. Record the last affiliation or renewal order.');
    case 'DST_MOU_MISSING': return t('{subject}: DST unit without an approved MoU. It cannot admit trainees.', { subject });
    case 'DST_REAPPLY_DUE': return t('{subject}: the DST MoU ends on {date}. Apply again six months before.', { subject, date });
    case 'THIRD_SHIFT_EXCESS': return t('{subject}: more third-shift DST units than units in the other shifts.', { subject });
    case 'RECORD_OVERDUE': return t('{subject}: was due on {date}.', { subject: recordLabels()[subject as ComplianceRecordType] ?? subject, date });
    case 'RECORD_DUE': return t('{subject}: due on {date}.', { subject: recordLabels()[subject as ComplianceRecordType] ?? subject, date });
    case 'INSTRUCTOR_NO_IPRN': return t('{subject}: not approved on NIMS, no IPRN.', { subject });
    case 'UNIT_NO_INSTRUCTOR': return t('{subject}: no trade instructor mapped on NIMS, so SIDH gives no seats.', { subject });
  }
}

export const staffFields = (): MasterField[] => [
  { key: 'employee_code', label: t('Employee code'), type: 'text', required: true, maxlength: 40 },
  { key: 'full_name', label: t('Full name'), type: 'text', required: true, maxlength: 150 },
  { key: 'staff_type', label: t('Kind of staff'), type: 'select', required: true, options: options(staffTypeLabels()) },
  { key: 'designation', label: t('Designation'), type: 'text', required: true, maxlength: 100 },
  { key: 'mobile', label: t('Mobile (10 digits)'), type: 'text', required: true, maxlength: 10 },
  { key: 'email', label: t('Email'), type: 'text', maxlength: 191 },
  { key: 'employment_type', label: t('Employment'), type: 'select', required: true, options: options({ REGULAR: t('Regular'), CONTRACT: t('Contract'), GUEST: t('Guest') }) },
  { key: 'joining_date', label: t('Joining date'), type: 'date', required: true },
  { key: 'date_of_birth', label: t('Date of birth'), type: 'date' },
  { key: 'father_name', label: t("Father's name"), type: 'text', maxlength: 150 },
  { key: 'highest_qualification', label: t('Highest qualification'), type: 'text', maxlength: 150 },
  { key: 'technical_qualification', label: t('Technical qualification (degree, diploma, NTC, NAC)'), type: 'text', maxlength: 150 },
  { key: 'cits_certificate_no', label: t('CITS certificate number'), type: 'text', maxlength: 80 },
  { key: 'experience_years', label: t('Experience (years)'), type: 'number', numeric: true, min: 0, max: 60, step: '0.5' },
];
export const nimsFields = (): MasterField[] => [
  { key: 'status', label: t('NIMS status'), type: 'select', required: true, options: options(nimsLabels()) },
  { key: 'on', label: t('Date'), type: 'date', required: true },
  { key: 'authorized_iti_mis_code', label: t('MIS code of the Authorized ITI'), type: 'text', maxlength: 30 },
  { key: 'iprn', label: t('IPRN'), type: 'text', maxlength: 40, hint: t('Needed for the status Approved.') },
];
export const assignmentFields = (units: Option[]): MasterField[] => [
  { key: 'trade_unit_id', label: t('Trade unit'), type: 'select', required: true, numeric: true, options: units },
  { key: 'subject_role', label: t('Subject'), type: 'select', required: true, options: options(subjectLabels()) },
  { key: 'assigned_from', label: t('From'), type: 'date', required: true },
];
export const mouFields = (units: Option[], states: Option[]): MasterField[] => [
  { key: 'trade_unit_id', label: t('Trade unit'), type: 'select', required: true, numeric: true, options: units },
  { key: 'conversion_type', label: t('Kind of DST unit'), type: 'select', required: true, options: options({ NEW_UNIT: t('New unit'), CONVERSION_OF_EXISTING_UNIT: t('Existing unit converted to DST') }) },
  { key: 'industry_name', label: t('Company'), type: 'text', required: true, maxlength: 200 },
  { key: 'industry_address', label: t('Address of the company'), type: 'text', required: true, maxlength: 500 },
  { key: 'industry_state_id', label: t('State'), type: 'select', required: true, numeric: true, options: states },
  { key: 'industry_contact_name', label: t('Contact person'), type: 'text', maxlength: 150 },
  { key: 'industry_contact_mobile', label: t('Mobile (10 digits)'), type: 'text', maxlength: 10 },
  { key: 'industry_gstin', label: t('GSTIN'), type: 'text', maxlength: 15 },
  { key: 'industry_employees', label: t('Employees'), type: 'number', numeric: true, min: 0, hint: t('Engineering trade: 40 or more. Other trades: 6 or more.') },
  { key: 'industry_avg_turnover', label: t('Average yearly turnover (₹)'), type: 'number', numeric: true, min: 0, hint: t('Engineering trade: ₹1 crore or more. Other trades: ₹10 lakh or more.') },
  { key: 'mou_start_date', label: t('MoU from'), type: 'date', required: true },
  { key: 'mou_end_date', label: t('MoU until'), type: 'date', required: true, hint: t('At least 3 years for an engineering trade, 2 years for others.') },
];
export const eventFields = (units: Option[], institutes: Option[]): MasterField[] => [
  { key: 'event_type', label: t('What is it about'), type: 'select', required: true, options: options(eventLabels()) },
  { key: 'trade_unit_id', label: t('Trade unit'), type: 'select', numeric: true, options: units, hint: t('For DST conversion and de-affiliation.') },
  { key: 'portal_application_no', label: t('Application number on the DGT portal'), type: 'text', maxlength: 80 },
  { key: 'applied_on', label: t('Applied on'), type: 'date' },
  { key: 'new_name', label: t('New name'), type: 'text', maxlength: 200, hint: t('Only for a change of name.') },
  { key: 'new_address', label: t('New address'), type: 'text', maxlength: 255, hint: t('Only for a change of place.') },
  ...(institutes.length > 0 ? [{ key: 'merged_into_institute_id', label: t('Merges into'), type: 'select' as const, numeric: true, options: institutes, hint: t('Only for a merger.') }] : []),
  { key: 'remarks', label: t('Remarks'), type: 'text', maxlength: 500 },
];
export const eventStatusFields = (event: AffiliationEvent): MasterField[] => [
  { key: 'status', label: t('Status'), type: 'select', required: true, options: options(statusLabels()).filter((o) => ['APPLIED', 'UNDER_INSPECTION', 'APPROVED', 'REJECTED', 'WITHDRAWN'].includes(o.value)) },
  { key: 'portal_application_no', label: t('Application number on the DGT portal'), type: 'text', maxlength: 80 },
  { key: 'order_number', label: t('Order number'), type: 'text', maxlength: 255, hint: t('Needed for the status Approved.') },
  { key: 'order_date', label: t('Order date'), type: 'date' },
  { key: 'effective_date', label: t('Effective from'), type: 'date', hint: t('Empty = the order date.') },
  ...(['RENEWAL', 'NEW_AFFILIATION'].includes(event.event_type) ? [{ key: 'valid_until', label: t('Valid until'), type: 'date' as const, hint: t('Empty = six years.') }] : []),
  { key: 'file', label: t('Order (PDF or photo)'), type: 'file' },
];
export const recordFields = (): MasterField[] => [
  { key: 'record_type', label: t('Kind of record'), type: 'select', required: true, options: options(recordLabels()) },
  { key: 'title', label: t('Title'), type: 'text', required: true, maxlength: 200 },
  { key: 'record_date', label: t('Date'), type: 'date', required: true },
  { key: 'valid_until', label: t('Valid until'), type: 'date' },
  { key: 'next_due_date', label: t('Next due on'), type: 'date', hint: t('A water test is due again after three months if this is empty.') },
  { key: 'issued_by', label: t('Issued by'), type: 'text', maxlength: 200 },
  { key: 'file', label: t('Scan (PDF or photo)'), type: 'file' },
];
export const gradingFields = (sessions: Option[]): MasterField[] => [
  { key: 'academic_session_id', label: t('Academic session'), type: 'select', required: true, numeric: true, options: sessions },
  { key: 'grading_score', label: t('Grade (score)'), type: 'number', required: true, numeric: true, min: 0, max: 10, step: '0.01' },
  { key: 'source_reference', label: t('Order or list it comes from'), type: 'text', required: true, maxlength: 255 },
];
export const reasonFields = (label: string): MasterField[] => [{ key: 'reason', label, type: 'text', required: true, maxlength: 255 }];
export const oneDateField = (key: string, label: string): MasterField[] => [{ key, label, type: 'date', required: true }];

/** Form text to API values: empty becomes null, chosen ids and numbers become numbers. Returns the first empty required field, if any. */
export function toBody(fields: MasterField[], values: Values): { body: Record<string, unknown>; missing: string | null } {
  const body: Record<string, unknown> = {};
  let missing: string | null = null;
  for (const f of fields) {
    if (f.type === 'file') continue;
    const value = (values[f.key] ?? '').toString().trim();
    if (!value && f.required) missing ??= f.label;
    body[f.key] = !value ? null : f.numeric ? Number(value) : value;
  }
  return { body, missing };
}
