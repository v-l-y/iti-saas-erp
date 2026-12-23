export interface ValidationIssue {
  path?: string;
  message?: string;
}

export interface ApiErrorDetails {
  constraint?: string | null;
  key?: string | null;
  [key: string]: unknown;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Database CHECK constraint names mapped to plain messages (see docs/API.md and the schema). */
export const CONSTRAINT_MESSAGES: Record<string, string> = {
  chk_tu_third_shift_dst: 'Third shift is allowed only in DST mode',
  chk_tu_unit: 'Unit number must be between 1 and 40',
  chk_tu_seats: 'Sanctioned seats must be between 1 and 60',
  chk_tu_dates: 'Affiliation end date cannot be before the start date',
  chk_tu_shift: 'SIDH shift number must be 1, 2, 3, 6, 7 or 8',
  fk_inst_district: 'The district does not belong to the selected state',
  fk_org_district: 'The district does not belong to the selected state',
  chk_org_district_state: 'Choose a state before choosing a district',
  chk_org_pin: 'PIN code must be 6 digits',
  chk_inst_pin: 'PIN code must be 6 digits',
  fk_tu_shift: 'The shift does not belong to this institute',
  fk_tu_trade: 'The selected trade does not exist',
  chk_invite_contact: 'Enter an email or a mobile number',
  chk_student_pwd: 'PwD category is required when PwD is selected',
  chk_adm_iticat: 'ITICAT admissions need the ITICAT roll number',
  chk_adm_counselling: 'ITICAT / counselling admissions need a counselling round and seat pool',
  chk_adm_district_pool: 'District seat pool needs the seat district',
  chk_pay_drawer: 'Cash payment needs an open cash drawer',
  chk_pay_ref: 'Non-cash payment needs a reference number',
  chk_tv_consent: 'Consent is needed before Aadhaar / APAAR verification',
  chk_tv_nodal: 'Non-Aadhaar verification needs the Nodal ITI MIS code and reason',
  chk_tv_verified: 'A verified trainee needs the issued PRN',
  chk_cds_close: 'A cash difference needs a closing note',
  chk_rf_cash: 'Cash refund needs an open cash drawer',
  chk_rf_ref: 'Non-cash refund needs a reference number',
};

/** Unique key names mapped to plain messages (details.key). */
export const KEY_MESSAGES: Record<string, string> = {
  uq_shift_code: 'A shift with this code already exists in this institute',
  uq_institute_mis: 'An institute with this MIS code already exists',
  uq_trade_unit: 'This trade unit already exists for this trade, shift and unit number',
  uq_org_code: 'An organization with this code already exists',
  uq_membership: 'This person already has this role in this organization or institute',
  uq_user_email: 'A user with this email already exists',
  uq_user_mobile: 'A user with this mobile number already exists',
  uq_batch_code: 'A batch with this code already exists in this institute',
  uq_batch_unit_intake: 'A batch already exists for this trade unit and intake',
  uq_enrollment_admission: 'An enrollment already exists for this admission',
  uq_student_email: 'A student with this email already exists in this organization',
  uq_student_apaar: 'Another student already has this APAAR ID',
  uq_student_qual: 'This examination and passing year is already entered',
  uq_student_mobile: 'A student with this mobile number already exists in this organization',
  uq_district: 'This state already has a district with this name',
  uq_district_lgd: 'Another district already has this LGD code',
  uq_reservation_category: 'This state already has a category with this code',
  uq_horizontal_quota: 'This state already has a quota with this code',
  uq_iticat_roll: 'This ITICAT roll number already has an open admission in this institute',
  uq_state_reg_number: 'This state registration number already has an open admission',
  uq_student_code: 'A student with this code already exists in this organization',
  uq_fee_head_code: 'A fee head with this code already exists',
  uq_fee_account_enrollment: 'This enrollment already has a fee account',
  uq_open_drawer: 'You already have an open cash drawer in this institute',
  uq_payment_idempotency: 'This payment was already submitted',
};

/** Error codes mapped to plain fallback messages when the server message is empty. */
export const CODE_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Your session has expired. Please sign in again.',
  INVALID_LOGIN: 'Wrong login or password',
  FORBIDDEN: 'You do not have permission for this action',
  ORGANIZATION_READ_ONLY: 'This organization is suspended or cancelled; changes are not allowed',
  NO_SUBSCRIPTION: 'This organization has no active subscription',
  PLAN_LIMIT: 'Your plan limit has been reached',
  USER_NOT_ACTIVE: 'This account cannot be used for this action',
  NOT_FOUND: 'The record was not found',
  INVITATION_INVALID: 'This invitation is invalid or has already been used',
  INVITATION_EXPIRED: 'This invitation has expired',
  INVITATION_SUPERSEDED: 'This access was revoked after the invitation was sent; ask for a new invitation',
  DUPLICATE: 'A record with these details already exists',
  IN_USE: 'The record is in use and cannot be removed',
  LAST_ADMIN: 'The organization must keep at least one active administrator',
  VALIDATION: 'Please check the input and try again',
  RULE_VIOLATION: 'The data breaks a business rule',
  INVALID_REFERENCE: 'A referenced record does not exist in this organization',
  TOO_LONG: 'A value is too long',
  INVALID_VALUE: 'A value is not valid for its field',
  THIRD_SHIFT_DST_ONLY: 'Third shift is allowed only in DST mode',
  UNIT_DE_AFFILIATED: 'A de-affiliated unit cannot be reactivated; record a new affiliation instead',
  ROLE_SCOPE: 'This role needs a different scope (organization-wide or one institute)',
  UNKNOWN_PLAN: 'Unknown plan',
  UNKNOWN_ROLE: 'Unknown role',
  UNKNOWN_TRADE: 'Unknown or inactive trade',
  SHIFT_NOT_ALLOWED: 'SIDH shifts 6, 7 and 8 are only for 6-month trades (session II)',
  INVALID_TIME: 'Shift must end after it starts',
  WEAK_PASSWORD: 'Password must be at least 10 characters and include a letter and a digit',
  NOTHING_TO_UPDATE: 'Nothing has changed',
  TOO_MANY_ATTEMPTS: 'Too many failed attempts. Try again later.',
  NETWORK_ERROR: 'Could not reach the server. Check your connection and try again.',
  CANNOT_GRANT: 'You cannot give a permission that you do not have yourself',
  ROLE_IN_USE: 'This role has been given to a person or has a pending invitation, so it stays on record',
  ADMIN_OVERRIDE: 'Organization administrators have every permission; give another role instead',
  UNKNOWN_PERMISSION: 'Unknown permission',
  DUPLICATE_OVERRIDE: 'A permission is listed twice',
  SEATS_FULL: 'No seats are available in this batch',
  OUTSIDE_INTAKE_WINDOW: 'The date is outside the admission window',
  NOT_ELIGIBLE_AGE: 'The student does not meet the minimum age',
  NOT_ELIGIBLE_QUALIFICATION: 'The student does not meet the minimum qualification',
  NOT_ELIGIBLE_SCIENCE: 'This trade needs Science and Mathematics in class 10',
  TENTH_SUBJECTS_REQUIRED: 'Enter the class 10 subjects of the student first',
  SEAT_MATRIX_REQUIRED: 'This trade unit is not in the seat matrix of the session; enter the SIDH seat matrix first',
  DOMICILE_REQUIRED: 'Enter the domicile state of the student first',
  NOT_DOMICILED: 'These seats are for permanent residents of the state of the ITI',
  DOCUMENTS_PENDING: 'Verify the needed documents first, or give a reason',
  SEAT_HELD_BY_PRN: 'A PRN was issued to this trainee, so the seat cannot be given to someone else',
  MEDICAL_FITNESS_REQUIRED: 'This state needs a medical fitness date before approval',
  INVALID_STATUS: 'The record is not in the right status for this action',
  ADMISSION_NOT_APPROVED: 'Enrollment needs an approved admission',
  ITICAT_ONLY_BIHAR: 'ITICAT is the entrance test of Bihar; choose Counselling or Merit for an ITI of another state',
  EMPTY_EXCEPTION: 'Enter an age, a qualification or the Science rule for this trade',
  ITICAT_ROLL_REQUIRED: 'ITICAT admissions need the ITICAT roll number',
  COUNSELLING_DETAILS_REQUIRED: 'Counselling admissions need the counselling round; in Bihar also a DISTRICT or OPEN seat pool',
  SEAT_DISTRICT_REQUIRED: 'District seat pool needs the seat district',
  CONSENT_REQUIRED: 'Collect the consent form before verification',
  PRN_REQUIRED: 'A verified trainee needs the issued PRN',
  NODAL_ITI_REQUIRED: 'Non-Aadhaar verification needs the Nodal ITI MIS code and reason',
  NO_FEE_STRUCTURE: 'No active fee structure applies on the admission date',
  ACCOUNT_CLOSED: 'The fee account is closed',
  ALREADY_OPEN: 'This enrollment already has a fee account',
  PAYMENT_REFERENCE_REQUIRED: 'Non-cash payments need a reference number',
  CASH_DRAWER_REQUIRED: 'Open your cash drawer before collecting cash',
  IDEMPOTENCY_KEY_REQUIRED: 'The payment needs an idempotency key',
  DRAWER_ALREADY_OPEN: 'You already have an open cash drawer in this institute',
  DRAWER_CLOSED: 'This cash drawer is closed',
  CLOSING_NOTE_REQUIRED: 'A cash difference needs a closing note',
  INSUFFICIENT_DRAWER_CASH: 'Cash outflow cannot exceed the cash in the drawer',
  WAIVER_EXCEEDS_OUTSTANDING: 'Waiver amount exceeds the unpaid charges',
  REFUND_EXCEEDS_CREDIT: 'Refund amount exceeds the credit balance',
  TRAINING_NOT_ENDED: 'Settle the fee account after the trainee has left or the training period is over',
  OPEN_REFUND_EXISTS: 'Pay or cancel the open refund of this fee account first',
  NOTHING_TO_SETTLE: 'There is nothing to refund on this fee account',
  REFUND_REFERENCE_REQUIRED: 'Non-cash refunds need a reference number',
  PAYMENT_NOT_POSTED: 'Only a posted payment can be reversed',
  PAYMENT_ABOVE_DUES: 'This account is closed: take only the amount that is due',
  PAYMENT_DATE_IN_FUTURE: 'The payment date cannot be in the future',
  UNSUPPORTED_FILE_TYPE: 'Upload a PDF, JPEG, PNG or WEBP file',
  FILE_TOO_LARGE: 'The file is too large',
  ADMISSION_ENROLLED: 'The trainee is enrolled; withdraw the enrollment instead',
  COURSE_YEAR_NOT_CONFIRMED: 'Confirm this course year with its training dates first',
  DATE_OUTSIDE_TRAINING: 'The date is outside the training period',
  DAY_HAS_ATTENDANCE: 'Attendance is already marked on this day',
  DAY_NOT_RECORDED: 'Add this date to the calendar first',
  DAY_IS_HOLIDAY: 'This date is a holiday',
  ATTENDANCE_IN_FUTURE: 'Attendance cannot be entered for the future',
  MONTHLY_TOTAL_EXISTS: 'A monthly total is already entered for this month; remove it to mark daily',
  DAILY_ATTENDANCE_EXISTS: 'This month already has daily attendance for this trainee',
  PRESENT_ABOVE_WORKING_DAYS: 'Days present cannot be more than the working days',
  INVALID_WORKING_DAYS: 'The month has fewer days than that',
  TRAINEE_HAS_LEFT: 'This trainee had already left',
  CORRECTION_REASON_REQUIRED: 'Give a reason to change attendance after the day',
  MAKEUP_NOT_ALLOWED: 'This exam cycle does not allow makeup of attendance',
  ATTENDANCE_OUTSIDE_DATES: 'Attendance is already recorded outside these training dates',
  ATTENDANCE_INCOMPLETE: 'Mark every working day of this trainee first',
  ATTENDANCE_NOT_IN_MAKEUP_RANGE: 'Makeup is only for attendance between the makeup limit and the minimum',
  MAKEUP_NOT_FINISHED: 'The makeup classes have not ended yet',
  SELF_APPROVAL: 'Another person must do this step, because you made the request',
  PAYMENT_ALREADY_REFUNDED: 'Part of this money was already refunded; refund the rest instead of reversing the payment',
  STUDENT_IN_OTHER_INSTITUTE: 'This trainee belongs to another institute; ask an organization administrator to create this admission',
  NORMATIVE_FEE_EXCEEDED: 'A private ITI cannot charge above the applicable normative fee',
  SUBSCRIPTION_CHANGED: 'This subscription was changed meanwhile; reload the page',
  RESET_LINK_INVALID: 'This reset link is invalid, used or expired; ask for a new one',
  FA_MARKS_ABOVE_MAX: 'Marks cannot be more than the maximum marks',
  FA_LOCKED: 'These marks are already uploaded to SIDH and cannot be changed',
  ASSESSMENT_DATE_INVALID: 'The assessment date must be after training started and not in the future',
  INDUSTRY_MARKS_DST_ONLY: 'Only a DST batch has marks from the industry partner',
  EXAM_CYCLE_NOT_FOR_BATCH: 'This exam cycle is for another training pattern',
  NIMI_DEPOSIT_GOVT_ONLY: 'Only Government ITIs may deposit the exam fee in the NIMI account',
  PROOF_REQUIRED: 'Attach the proof of the NIMI deposit',
  EXAM_FEE_TOO_LOW: 'The amount is less than the fee of this exam cycle',
  EXAM_FEE_ALREADY_PAID: 'This fee is already recorded for the trainee in this exam cycle',
  ELIGIBILITY_NOT_FINALISED: 'Finalise the eligibility of this trainee first',
  ELIGIBILITY_OUTDATED: 'The records of this trainee changed after finalising; finalise again',
  ELIGIBILITY_UPLOADED: 'The eligibility of a trainee is already uploaded to SIDH; reopen it first',
  HALL_TICKET_NOT_ALLOWED: 'A hall ticket is only for an eligible trainee whose eligibility is uploaded to SIDH',
  HALL_TICKET_ISSUED: 'Remove the hall ticket number first',
  YEAR2_NOT_CONFIRMED: 'Confirm the batch course year before posting Year 2 charges',
  ABSENT_WITH_MARKS: 'An absent trainee has no marks',
  AITT_REGISTRATION_EXPIRED: 'The AITT registration of this trainee ended before this exam',
  ALREADY_PASSED: 'This trainee has already passed this course year',
  ATTEMPTS_EXHAUSTED: 'One main and three supplementary attempts are used up',
  CERTIFICATE_ALREADY_RECORDED: 'This certificate is already recorded; cancel it before a new or duplicate copy',
  CERTIFICATE_DATE_INVALID: 'The dates of a certificate cannot be in the future',
  CERTIFICATE_EXISTS: 'Cancel the marksheet or certificate made from the old marks first',
  CERTIFICATE_NUMBER_AND_DATE: 'Enter both the number and the issue date of the certificate, or neither while it is awaited',
  COURSE_YEAR_INVALID: 'Choose a course year of this trade for the marksheet',
  ELIGIBILITY_REQUIRED: 'The eligibility of this trainee for the exam is not uploaded to SIDH',
  FORMATIVE_FROM_ELIGIBILITY: 'Formative marks are the ones uploaded to SIDH with the eligibility',
  ITI_MARKS_MISSING: 'Enter the OJT or project marks first; without them there is no marksheet or certificate',
  MARKS_ABOVE_MAX: 'The marks are more than the maximum of the subject',
  NOT_PASSED: 'The trainee has not passed every course year',
  PREVIOUS_RESULT_PENDING: 'The result of the previous attempt is not declared yet',
  RESULT_DATE_INVALID: 'The result date must be after the exam began and not in the future',
  RESULT_DECLARED: 'The result is declared; change marks only as a correction with an order',
  RESULT_EXISTS: 'Exam marks of this trainee are already entered for this exam cycle',
  RESULT_NOT_DECLARED: 'The result is not declared yet',
  RESULT_REFERENCE_REQUIRED: 'Enter where the result was published, for example the result order or the SIDH page',
  SUBJECT_ALREADY_PASSED: 'The trainee has already passed this subject',
  TRADE_SUBJECTS_MISSING: 'This trade has no subjects for the course year; the platform administrator adds them under Masters',
  TRAINEE_NOT_LEFT: 'A transfer certificate is for a trainee who has left or completed the training',
  UNKNOWN_SUBJECT: 'This subject does not belong to the course year',
  EVENT_MERGER_INSTITUTE: 'A merger needs the other institute of the organization it merges into',
  EVENT_UNIT_REQUIRED: 'Choose the trade unit this is about',
  IPRN_REQUIRED: 'Enter the IPRN that NIMS issued on approval',
  EVENT_NEW_VALUE_REQUIRED: 'Enter the new name or the new address',
  ORDER_REQUIRED: 'Enter the number and date of the order',
  PRIVATE_CANDIDATE_GOVT_ONLY: 'Only a government ITI can admit private candidates',
  INSTRUCTOR_NOT_APPROVED: 'Only an instructor approved on NIMS with an IPRN can be mapped to a unit',
  STAFF_NOT_INSTRUCTOR: 'Only an instructor is registered on NIMS and mapped to units',
  GRADING_TOO_LOW: 'Private candidates need a recorded DGT grading of 2.0 or more',
  DST_MOU_TOO_SHORT: 'The MoU must run at least 3 years for an engineering trade and 2 years for others',
  ASSIGNED_BEFORE_JOINING: 'The assignment cannot start before the joining date',
  DATES_REVERSED: 'The end date cannot be before the start date',
  DST_INDUSTRY_TOO_SMALL: 'The industry needs at least 40 employees and ₹1 crore turnover for an engineering trade, 6 employees and ₹10 lakh for others',
  DST_MOU_REQUIRED: 'This DST unit has no approved MoU with an industry partner on the admission date',
  DATE_IN_FUTURE: 'This date cannot be in the future',
  ALREADY_ASSIGNED: 'This instructor already has this unit and subject',
  STAFF_RELIEVED: 'This staff member has left the institute',
  DST_FILES_MISSING: 'Upload the signed MoU and the OJT plan signed by the Principal, the instructor and the company first',
  FEATURE_NOT_IN_PLAN: 'This module is not part of your plan; existing data can still be read',
  INVOICE_HAS_PAYMENTS: 'Cancel the payments of this invoice first',
  INVOICE_OPEN: 'This organization already has an unpaid invoice; record its payment or cancel it first',
  PAYMENT_ABOVE_INVOICE: 'The payment is more than the open amount of the invoice',
  PLAN_IS_FREE: 'This plan has no price; choose a paid plan',
  REASON_REQUIRED: 'Give a reason for this',
  SELLER_NOT_CONFIGURED: 'Set the name of the seller (PLATFORM_LEGAL_NAME) on the server before the first invoice',
  CHANNEL_NOT_CONFIGURED: 'This kind of message is not set up on the server yet; ask the platform team',
  DUES_PENDING: 'The trainee still owes fees; a transfer needs all dues paid',
  DUPLICATE_CATEGORY: 'Each category and quota can appear only once',
  RESERVATION_TOTAL: 'The percentages of the categories must add up to 100',
  TRADE_ALREADY_CERTIFIED: 'This person already holds the NTC of this trade; admission is possible only in another trade',
  TRANSFER_NOT_ALLOWED: 'DGT allows no change of ITI for admissions of the extended period; an exception needs an order',
  TRANSFER_TOO_LATE: 'A transfer is possible only up to the 25th week of the training year; an exception needs an order',
  TRANSFER_NEEDED: 'This admission is dated after the closing date; it can be used only for the transfer of a trainee',
  MFA_REQUIRED: 'Enter the 6-digit code of your authenticator app',
  STEP_UP_REQUIRED: 'Enter your password again for this action',
  ADMISSION_OPEN: 'Reject or cancel the open application of this person first',
  MFA_CODE_WRONG: 'The code is wrong or was used already; wait for the next one',
  WRONG_PASSWORD: 'The password is wrong',
  SCANNER_UNAVAILABLE: 'The virus scanner does not answer; try again later',
  VIRUS_FOUND: 'The virus scanner refused this file',
  RECORDS_MUST_BE_KEPT: 'This person was enrolled; training, exam and fee records must be kept',
  RATE_LIMITED: 'Too many requests. Wait a minute and try again.',
  MFA_NOT_CONFIGURED: 'Two-step sign-in is not set up on this server',
  MFA_ALREADY_ON: 'Two-step sign-in is on already; turn it off first to change the phone',
};

export interface DescribedError {
  message: string;
  /** API error code, if the error came from the API. */
  code: string | null;
  /** The machine-readable code and constraint/key, shown in small text so support can trace it. */
  technical: string | null;
}

export function describeError(error: unknown): DescribedError {
  if (!(error instanceof ApiError)) {
    const message = error instanceof Error && error.message ? error.message : 'Something went wrong';
    return { message, code: null, technical: null };
  }

  const details =
    error.details && typeof error.details === 'object' && !Array.isArray(error.details)
      ? (error.details as ApiErrorDetails)
      : undefined;
  const constraint = typeof details?.constraint === 'string' ? details.constraint : null;
  const key = typeof details?.key === 'string' ? details.key : null;

  let message = '';
  if (error.code === 'VALIDATION' && Array.isArray(error.details)) {
    const issues = error.details as ValidationIssue[];
    const parts = issues
      .map((issue) => {
        const text = issue.message?.trim() || 'is invalid';
        return issue.path ? `${issue.path}: ${text}` : text;
      })
      .filter(Boolean);
    message = parts.length ? `Please check the input — ${parts.join('; ')}` : CODE_MESSAGES.VALIDATION!;
  } else if (constraint && CONSTRAINT_MESSAGES[constraint]) {
    message = CONSTRAINT_MESSAGES[constraint]!;
  } else if (key && KEY_MESSAGES[key]) {
    message = KEY_MESSAGES[key]!;
  } else if (error.message) {
    message = error.message;
  } else {
    message = CODE_MESSAGES[error.code] ?? 'Request failed';
  }

  const codeText = error.status > 0 ? `${error.code} (HTTP ${error.status})` : error.code;
  const technical = [
    codeText,
    constraint ? `constraint: ${constraint}` : null,
    key ? `key: ${key}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return { message, code: error.code, technical };
}
