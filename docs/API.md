# API reference (Phase 1)

Machine-readable spec: [openapi.json](openapi.json) (OpenAPI 3.1, generated from the request validation
schemas by `npm run docs:openapi`).

Base URL: `https://<host>/api` in production (Nginx forwards `/api` to the API), `http://localhost:3000` locally.
All bodies are JSON. Authenticated calls send `Authorization: Bearer <token>`.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "RULE_VIOLATION", "message": "The data breaks a business rule", "details": { "constraint": "chk_tu_third_shift_dst" } } }
```

| HTTP | Code | Meaning |
|---|---|---|
| 401 | `UNAUTHORIZED` | No or expired session |
| 401 | `INVALID_LOGIN` | Wrong login or password (also when accepting an invite with a wrong existing password) |
| 403 | `FORBIDDEN` | Signed in, but no permission or no role in that organization/institute |
| 403 | `ORGANIZATION_READ_ONLY` | Organization suspended or cancelled; only reads allowed |
| 403 | `NO_SUBSCRIPTION` | No live, unexpired subscription; organization writes only (reads still work) |
| 403 | `PLAN_LIMIT` | Plan limit reached (institutes, or trainees under training) |
| 403 | `SELF_APPROVAL` | You made this request, so another person must approve it (or pay it out, if you also approved it) |
| 403 | `STUDENT_IN_OTHER_INSTITUTE` | The trainee belongs to an institute where you have no `admission.view` |
| 403 | `CANNOT_GRANT` | Tried to give (by role, custom role or override) a permission you do not hold yourself |
| 403 | `USER_NOT_ACTIVE` | The invited person's account is disabled or is not a staff account |
| 404 | `NOT_FOUND` | Record not found in this organization |
| 404 | `INVITATION_INVALID` | Invitation unknown or already used |
| 409 | `DUPLICATE` | Unique key clash; `details.key` names it |
| 409 | `IN_USE` | Record referenced elsewhere |
| 409 | `LAST_ADMIN` | Revoking this membership would leave the organization without an active ORG_ADMIN |
| 409 | `ROLE_IN_USE` | A custom role was given to a person, now or earlier, or has a pending invitation, so it stays on record |
| 409 | `INVITATION_SUPERSEDED` | The access was revoked after this invitation was sent |
| 409 | `SUBSCRIPTION_CHANGED` | The subscription was renewed or changed after the page was loaded |
| 410 | `INVITATION_EXPIRED` | Invitation past its expiry |
| 410 | `RESET_LINK_INVALID` | Password-reset link unknown, used or expired |
| 422 | `VALIDATION` | Input failed validation (including unknown fields on PATCH and impossible dates); `details` lists fields |
| 422 | `RULE_VIOLATION` | Database CHECK refused it; `details.constraint` names the rule |
| 422 | `INVALID_REFERENCE` | Referenced record missing in this organization |
| 422 | `TOO_LONG` | A value exceeds its column length |
| 422 | `INVALID_VALUE` | A value is not valid for its column (e.g. out of range) |
| 422 | `THIRD_SHIFT_DST_ONLY` | Third-shift unit (SIDH shift 3, and 8 by default) outside DST mode |
| 422 | `UNIT_DE_AFFILIATED` | A de-affiliated trade unit cannot be reactivated |
| 422 | `DUPLICATE_UNIT` | Seat matrix has more than one row for the same trade unit |
| 422 | `UNKNOWN_TRADE_UNIT` | Seat-matrix unit does not exist in this institute |
| 422 | `MATRIX_ABOVE_SANCTIONED` | Seat-matrix seats exceed the unit's sanctioned seats |
| 422 | `MATRIX_NO_INSTRUCTOR` | Seat-matrix seats need at least one mapped instructor |
| 422 | `UNKNOWN_SESSION` | Seat-matrix academic session does not exist |
| 422 | `UNKNOWN_PERMISSION` | A permission code that does not exist |
| 422 | `DUPLICATE_OVERRIDE` | The same permission listed twice in one override request |
| 422 | `ADMIN_OVERRIDE` | Overrides cannot be set on an ORG_ADMIN membership; give another role instead |
| 422 | `ROLE_SCOPE` | Organization role given an institute, or institute role without one |
| 422 | `UNKNOWN_PLAN` / `UNKNOWN_ROLE` / `UNKNOWN_TRADE` | Unknown code or id |
| 422 | `SHIFT_NOT_ALLOWED` | SIDH shift 6/7/8 on a trade that is not 6-month |
| 422 | `INVALID_TIME` | Shift ends before it starts |
| 422 | `WEAK_PASSWORD` | Under 10 characters, or no letter or digit |
| 422 | `NOTHING_TO_UPDATE` | PATCH with no fields |
| 403 | `INVALID_SIGNATURE` | This file link is invalid or has expired |
| 403 | `NOT_DRAWER_OWNER` | Only the collector who opened this drawer can operate it |
| 409 | `ALREADY_OPEN` | This enrollment already has a fee account |
| 409 | `DRAWER_ALREADY_OPEN` | You already have an open cash drawer in this institute |
| 409 | `IDEMPOTENCY_CONFLICT` | This idempotency key was already used with a different payment payload |
| 409 | `OPEN_REVERSAL_EXISTS` | This payment already has an open reversal request |
| 409 | `SEATS_FULL` | No seats are available in this batch |
| 422 | `AADHAAR_NUMBER_NOT_STORED` | Do not store the Aadhaar number in document_number; use the vault reference and last 4 digits on the student |
| 422 | `ACCOUNT_CLOSED` | The fee account is closed and has no dues |
| 422 | `ADMISSION_NOT_APPROVED` | Enrollment can be created only from an approved admission |
| 422 | `ALREADY_ACTIVE` | This enrollment is already active with a PRN |
| 422 | `APPROVAL_REQUIRED` | Reversal approval record is missing |
| 422 | `CAPACITY_ABOVE_SANCTIONED` | Batch capacity cannot exceed the sanctioned seats |
| 422 | `CASH_DRAWER_REQUIRED` | Open your cash drawer before collecting cash |
| 422 | `CHANGE_REASON_REQUIRED` | A change reason is required when an intake date changes |
| 422 | `CLOSING_NOTE_REQUIRED` | A cash difference needs a closing note |
| 422 | `CONSENT_REQUIRED` | Collect the consent form before Aadhaar / APAAR verification |
| 422 | `COUNSELLING_DETAILS_REQUIRED` | ITICAT and counselling admissions need the counselling round; in Bihar also a DISTRICT or OPEN seat pool |
| 422 | `COURSE_YEAR_DATES_REQUIRED` | Provide both training_start_date and expected_end_date to confirm the course year |
| 422 | `DRAWER_CLOSED` | This cash drawer is closed |
| 422 | `DUPLICATE_CHARGE_ALLOCATION` | A charge is listed twice in allocations |
| 422 | `DUPLICATE_FEE_YEAR` | Each fee year can appear only once |
| 422 | `DUPLICATE_STRUCTURE_ITEM` | One item per fee head and course year |
| 422 | `EMPTY_FILE` | The uploaded file is empty |
| 422 | `FEE_HEAD_INACTIVE` | Fee head is inactive |
| 422 | `FEE_YEAR_MISMATCH` | fee_year in the body must match the URL |
| 422 | `FILE_TOO_LARGE` | File exceeds `MAX_UPLOAD_BYTES` |
| 422 | `IDEMPOTENCY_KEY_REQUIRED` | Send an idempotency_key or Idempotency-Key header |
| 422 | `IDEMPOTENCY_KEY_TOO_LONG` | Idempotency key is limited to 100 characters |
| 422 | `INSUFFICIENT_DRAWER_CASH` | Cash outflow cannot exceed the cash held in the drawer |
| 422 | `INVALID_ALLOCATION` | Allocation amount must be positive |
| 422 | `INVALID_CATEGORY` | Reservation category does not belong to the institute state |
| 422 | `INVALID_COURSE_YEAR_DATES` | expected_end_date must be on or after training_start_date |
| 422 | `INVALID_DATE_RANGE` | The end date is before the start date |
| 422 | `INVALID_EFFECTIVE_DATES` | effective_to must be on or after effective_from |
| 422 | `INVALID_ENROLLMENT_STATUS` | A fee account can be opened only for a live or completed enrollment |
| 422 | `INVALID_FILE_NAME` | Invalid file name |
| 422 | `INVALID_QUOTA` | Horizontal quota does not belong to the institute state |
| 422 | `INVALID_STATUS` | The record is not in a status that allows this action |
| 422 | `ITICAT_ROLL_REQUIRED` | ITICAT admissions need the ITICAT roll number |
| 422 | `ITICAT_ONLY_BIHAR` | ITICAT chosen for an ITI outside Bihar |
| 422 | `EMPTY_EXCEPTION` | Entry rule of a State for a trade without an age, a qualification or the Science rule |
| 422 | `MEDICAL_FITNESS_REQUIRED` | The State asks for a medical fitness date before approval (`medical_rule` of its admission policy) |
| 422 | `NODAL_ITI_REQUIRED` | Non-Aadhaar verification needs the Nodal ITI MIS code and a reason |
| 422 | `NORMATIVE_FEE_EXCEEDED` | A private ITI cannot charge above the applicable normative fee |
| 422 | `NOT_ELIGIBLE_AGE` | Below the minimum age on the cut-off date |
| 422 | `NOT_ELIGIBLE_QUALIFICATION` | Below the minimum qualification of the trade |
| 422 | `NOT_ELIGIBLE_SCIENCE` | The trade needs Science and Mathematics (or a vocational subject) in class 10 |
| 422 | `TENTH_SUBJECTS_REQUIRED` | The trade needs class 10 subjects and the student has none entered |
| 422 | `SEAT_MATRIX_REQUIRED` | The trade unit is not in the seat matrix of the session |
| 422 | `DOMICILE_REQUIRED` | Counselling seat kept for residents of the State: the domicile state of the student is not entered |
| 422 | `NOT_DOMICILED` | Counselling seat kept for residents of the State, for someone who is not one |
| 422 | `DOCUMENTS_PENDING` | Needed documents are not verified and no `missing_documents_reason` was given; `details.documents` lists them |
| 422 | `SEAT_HELD_BY_PRN` | `release_seat` for a trainee who has a PRN |
| 422 | `NO_FEE_STRUCTURE` | No active fee structure applies to this enrollment on the admission date |
| 422 | `OUTSIDE_INTAKE_WINDOW` | Date is outside the admission window |
| 422 | `OVER_ADJUSTMENT` | Credit adjustment exceeds the charge outstanding |
| 422 | `OVER_ALLOCATION` | Refund allocations cannot exceed the refund amount |
| 422 | `PAYMENT_ALREADY_REFUNDED` | A cash payment cannot be reversed for more than the money still held after refunds |
| 422 | `PAYMENT_NOT_POSTED` | Only a posted payment can be reversed |
| 422 | `PAYMENT_REFERENCE_REQUIRED` | Non-cash payments need a reference number |
| 422 | `PRN_REQUIRED` | A verified trainee needs the issued PRN |
| 422 | `PWD_CATEGORY_REQUIRED` | pwd_category is required exactly when is_pwd is true |
| 422 | `PAYMENT_ABOVE_DUES` | A closed fee account accepts only the amount due |
| 422 | `PAYMENT_DATE_IN_FUTURE` | The payment date cannot be in the future |
| 422 | `UNSUPPORTED_FILE_TYPE` | Only PDF, JPEG, PNG and WEBP files, checked by content |
| 422 | `ADMISSION_ENROLLED` | The trainee is enrolled; withdraw the enrollment instead |
| 422 | `COURSE_YEAR_NOT_CONFIRMED` | Confirm this course year with its training dates first |
| 422 | `DATE_OUTSIDE_TRAINING` | The date is outside the training period of this course year |
| 422 | `DAY_HAS_ATTENDANCE` | Attendance is already marked on this day |
| 422 | `DUPLICATE_DAY` | A date is listed twice |
| 422 | `DAY_NOT_RECORDED` | Record this date in the calendar as a working day first |
| 422 | `DAY_IS_HOLIDAY` | This date is a holiday |
| 422 | `ATTENDANCE_IN_FUTURE` | Attendance cannot be entered for a future date or month |
| 422 | `NOT_AN_OJT_DAY` | OJT attendance can be marked only on an OJT day |
| 422 | `DUPLICATE_TRAINEE` | A trainee is listed twice |
| 422 | `UNKNOWN_TRAINEE` | This trainee is not in this batch course year |
| 422 | `TRAINEE_HAS_LEFT` | This trainee had left before this date or month |
| 422 | `CORRECTION_REASON_REQUIRED` | Give a reason to change attendance after the day |
| 422 | `MONTHLY_TOTAL_EXISTS` | A monthly total is already entered for this month |
| 422 | `DAILY_ATTENDANCE_EXISTS` | This month already has daily attendance for this trainee |
| 422 | `INVALID_WORKING_DAYS` | The month has fewer days than that |
| 422 | `PRESENT_ABOVE_WORKING_DAYS` | Days present cannot be more than the working days |
| 422 | `MAKEUP_NOT_ALLOWED` | This exam cycle does not allow makeup of attendance |
| 422 | `ATTENDANCE_OUTSIDE_DATES` | Attendance is already recorded outside these training dates |
| 422 | `ATTENDANCE_INCOMPLETE` | Mark every working day of this trainee first |
| 422 | `ATTENDANCE_NOT_IN_MAKEUP_RANGE` | Makeup is only for attendance between the makeup limit and the minimum |
| 422 | `MAKEUP_NOT_FINISHED` | The makeup classes have not ended yet |
| 422 | `FA_MARKS_ABOVE_MAX` | Marks cannot be more than the maximum marks |
| 422 | `FA_LOCKED` | These marks are already uploaded to SIDH and cannot be changed |
| 422 | `ASSESSMENT_DATE_INVALID` | The assessment date must be after training started and not in the future |
| 422 | `INDUSTRY_MARKS_DST_ONLY` | Only a DST batch has marks from the industry partner |
| 422 | `EXAM_CYCLE_NOT_FOR_BATCH` | This exam cycle is for another training pattern |
| 422 | `NIMI_DEPOSIT_GOVT_ONLY` | Only Government ITIs may deposit the exam fee in the NIMI account |
| 422 | `PROOF_REQUIRED` | Attach the proof of the NIMI deposit |
| 422 | `EXAM_FEE_TOO_LOW` | The amount is less than the fee of this exam cycle |
| 422 | `EXAM_FEE_ALREADY_PAID` | This fee is already recorded for the trainee in this exam cycle |
| 422 | `ELIGIBILITY_NOT_FINALISED` | Finalise the eligibility of this trainee first |
| 429 | `RATE_LIMITED` | Too many requests. Wait a minute and try again. |
| 403 | `STEP_UP_REQUIRED` | Enter your password again for this action |
| 401 | `MFA_REQUIRED` | Enter the 6-digit code of your authenticator app |
| 401 | `MFA_CODE_WRONG` | The code is wrong or was used already; wait for the next one |
| 422 | `WRONG_PASSWORD` | The password is wrong |
| 503 | `MFA_NOT_CONFIGURED` | Two-step sign-in is not set up on this server |
| 409 | `MFA_ALREADY_ON` | Two-step sign-in is on already; turn it off first to change the phone |
| 503 | `SCANNER_UNAVAILABLE` | The virus scanner does not answer; try again later |
| 422 | `VIRUS_FOUND` | The virus scanner refused this file |
| 422 | `RECORDS_MUST_BE_KEPT` | This person was enrolled; training, exam and fee records must be kept |
| 422 | `ADMISSION_OPEN` | Reject or cancel the open application of this person first |
| 422 | `TRADE_ALREADY_CERTIFIED` | This person already holds the NTC of this trade; admission is possible only in another trade |
| 422 | `DUES_PENDING` | The trainee still owes fees; a transfer needs all dues paid |
| 422 | `TRANSFER_NOT_ALLOWED` | DGT allows no change of ITI for admissions of the extended period; an exception needs an order |
| 422 | `TRANSFER_NEEDED` | This admission is dated after the closing date; it can be used only for the transfer of a trainee |
| 422 | `TRANSFER_TOO_LATE` | A transfer is possible only up to the 25th week of the training year; an exception needs an order |
| 422 | `RESERVATION_TOTAL` | The percentages of the categories must add up to 100 |
| 422 | `DUPLICATE_CATEGORY` | Each category and quota can appear only once |
| 422 | `CHANNEL_NOT_CONFIGURED` | This kind of message is not set up on the server yet; ask the platform team |
| 403 | `FEATURE_NOT_IN_PLAN` | This module is not part of your plan; existing data can still be read |
| 422 | `SELLER_NOT_CONFIGURED` | Set the name of the seller (PLATFORM_LEGAL_NAME) on the server before the first invoice |
| 409 | `INVOICE_OPEN` | This organization already has an unpaid invoice; record its payment or cancel it first |
| 422 | `PLAN_IS_FREE` | This plan has no price; choose a paid plan |
| 422 | `PAYMENT_ABOVE_INVOICE` | The payment is more than the open amount of the invoice |
| 422 | `INVOICE_HAS_PAYMENTS` | Cancel the payments of this invoice first |
| 422 | `REASON_REQUIRED` | Give a reason for this |
| 422 | `DST_MOU_REQUIRED` | This DST unit has no approved MoU with an industry partner on the admission date |
| 422 | `PRIVATE_CANDIDATE_GOVT_ONLY` | Only a government ITI can admit private candidates |
| 422 | `GRADING_TOO_LOW` | Private candidates need a recorded DGT grading of 2.0 or more |
| 422 | `ORDER_REQUIRED` | Enter the number and date of the order |
| 422 | `STAFF_RELIEVED` | This staff member has left the institute |
| 422 | `DATE_IN_FUTURE` | This date cannot be in the future |
| 422 | `STAFF_NOT_INSTRUCTOR` | Only an instructor is registered on NIMS and mapped to units |
| 422 | `IPRN_REQUIRED` | Enter the IPRN that NIMS issued on approval |
| 422 | `DATES_REVERSED` | The end date cannot be before the start date |
| 422 | `ASSIGNED_BEFORE_JOINING` | The assignment cannot start before the joining date |
| 409 | `ALREADY_ASSIGNED` | This instructor already has this unit and subject |
| 422 | `INSTRUCTOR_NOT_APPROVED` | Only an instructor approved on NIMS with an IPRN can be mapped to a unit |
| 422 | `DST_MOU_TOO_SHORT` | The MoU must run at least 3 years for an engineering trade and 2 years for others |
| 422 | `DST_INDUSTRY_TOO_SMALL` | The industry needs at least 40 employees and ₹1 crore turnover for an engineering trade, 6 employees and ₹10 lakh for others |
| 422 | `DST_FILES_MISSING` | Upload the signed MoU and the OJT plan signed by the Principal, the instructor and the company first |
| 422 | `EVENT_UNIT_REQUIRED` | Choose the trade unit this is about |
| 422 | `EVENT_MERGER_INSTITUTE` | A merger needs the other institute of the organization it merges into |
| 422 | `EVENT_NEW_VALUE_REQUIRED` | Enter the new name or the new address |
| 422 | `ALREADY_PASSED` | This trainee has already passed this course year |
| 422 | `PREVIOUS_RESULT_PENDING` | The result of the previous attempt is not declared yet |
| 422 | `ATTEMPTS_EXHAUSTED` | One main and three supplementary attempts are used up |
| 422 | `UNKNOWN_TRADE` | Trade not found or inactive |
| 422 | `RESULT_NOT_DECLARED` | The result is not declared yet |
| 422 | `ITI_MARKS_MISSING` | Enter the OJT or project marks first; without them there is no marksheet or certificate |
| 422 | `NOT_PASSED` | The trainee has not passed every course year |
| 422 | `CERTIFICATE_DATE_INVALID` | The dates of a certificate cannot be in the future |
| 422 | `CERTIFICATE_NUMBER_AND_DATE` | Enter both the number and the issue date of the certificate, or neither while it is awaited |
| 422 | `COURSE_YEAR_INVALID` | Choose a course year of this trade for the marksheet |
| 422 | `TRAINEE_NOT_LEFT` | A transfer certificate is for a trainee who has left or completed the training |
| 409 | `CERTIFICATE_ALREADY_RECORDED` | This certificate is already recorded; cancel it before a new or duplicate copy |
| 422 | `RESULT_EXISTS` | Exam marks of this trainee are already entered for this exam cycle |
| 422 | `UNKNOWN_ROLE` | Role ${body.base_role_code} does not exist |
| 422 | `RESULT_REFERENCE_REQUIRED` | Enter where the result was published, for example the result order or the SIDH page |
| 422 | `RESULT_DATE_INVALID` | The result date must be after the exam began and not in the future |
| 422 | `TRADE_SUBJECTS_MISSING` | This trade has no subjects for the course year; the platform administrator adds them under Masters |
| 422 | `ELIGIBILITY_REQUIRED` | The eligibility of this trainee for the exam is not uploaded to SIDH |
| 422 | `AITT_REGISTRATION_EXPIRED` | The AITT registration of this trainee ended before this exam |
| 422 | `SUBJECT_ALREADY_PASSED` | The trainee has already passed this subject |
| 422 | `UNKNOWN_SUBJECT` | This subject does not belong to the course year |
| 422 | `RESULT_DECLARED` | The result is declared; change marks only as a correction with an order |
| 422 | `FORMATIVE_FROM_ELIGIBILITY` | Formative marks are the ones uploaded to SIDH with the eligibility |
| 422 | `ABSENT_WITH_MARKS` | An absent trainee has no marks |
| 422 | `MARKS_ABOVE_MAX` | The marks are more than the maximum of the subject |
| 422 | `CERTIFICATE_EXISTS` | Cancel the marksheet or certificate made from the old marks first |
| 422 | `ELIGIBILITY_OUTDATED` | The records of this trainee changed after finalising; finalise again |
| 422 | `ELIGIBILITY_UPLOADED` | The eligibility of a trainee is already uploaded to SIDH; reopen it first |
| 422 | `HALL_TICKET_NOT_ALLOWED` | A hall ticket is only for an eligible trainee whose eligibility is uploaded to SIDH |
| 422 | `HALL_TICKET_ISSUED` | Remove the hall ticket number first |
| 422 | `RECEIPT_VOID` | A void receipt cannot be printed as valid |
| 422 | `NOTHING_TO_SETTLE` | There is nothing to refund on this fee account |
| 422 | `OPEN_REFUND_EXISTS` | Pay or cancel the open refund of this fee account first |
| 422 | `TRAINING_NOT_ENDED` | Settle the fee account after the trainee has left or the training period is over |
| 422 | `REFUND_EXCEEDS_CREDIT` | Refund amount exceeds the verified credit balance of the fee account |
| 422 | `REFUND_REFERENCE_REQUIRED` | Non-cash refunds need a reference number |
| 422 | `RESERVATION_RULE_MISMATCH` | The seat category is not in the state reservation rules for this admission year |
| 422 | `SAME_INSTITUTE` | Transfer must be to another institute |
| 422 | `SEAT_DISTRICT_REQUIRED` | District seat pool needs the seat district |
| 422 | `STRUCTURE_EMPTY` | Add at least one fee item before activation |
| 422 | `STRUCTURE_NOT_DRAFT` | Only draft fee structures can be edited; create a new version instead |
| 422 | `STUDENT_MISMATCH` | Target admission belongs to a different student |
| 422 | `UNIT_NOT_ACTIVE` | Trade unit must be active |
| 422 | `UNKNOWN_STAFF` | This person is not on the staff of the institute |
| 422 | `INSTITUTE_INACTIVE` | This institute is inactive; it takes no new batches or admissions |
| 422 | `LOGO_NOT_A_PICTURE` | Upload the logo as a JPEG, PNG or WEBP picture |
| 422 | `QUALIFICATION_RESULT_REQUIRED` | Enter the result as it is on the marksheet |
| 422 | `PASSING_YEAR_INVALID` | The passing year must be after the year of birth and not in the future |
| 422 | `UNKNOWN_DOCUMENT` | Choose a document of this trainee |
| 422 | `UNKNOWN_ADMISSION` | Target admission not found |
| 422 | `UNKNOWN_CATEGORY` | Reservation category not found |
| 422 | `UNKNOWN_CHARGE` | Charge not found in this institute |
| 422 | `UNKNOWN_FEE_HEAD` | Fee head not found in this organization |
| 422 | `UNKNOWN_FILE` | Supporting file not found in this organization |
| 422 | `UNKNOWN_INSTITUTE` | Institute not found in this organization |
| 422 | `UNKNOWN_INTAKE` | Academic intake not found |
| 422 | `UNKNOWN_STATE` | State not found |
| 422 | `WAIVER_EXCEEDS_OUTSTANDING` | Waiver amount exceeds the unpaid charges |
| 429 | `TOO_MANY_ATTEMPTS` | 5 failed sign-ins from one address, or 20 from any addresses, for one login within 15 minutes (login and invitation acceptance) |

The `constraint` names map to rules in [REGULATORY_COMPLIANCE.md](REGULATORY_COMPLIANCE.md) and the schema.

Organization writes (anything other than `*.view`) need a live subscription that has not expired:
`TRIALING` while `trial_ends_at` is in the future, or `ACTIVE`/`PAST_DUE` until `SUBSCRIPTION_GRACE_DAYS`
(7) after `current_period_end`. Otherwise they return `403 NO_SUBSCRIPTION`. Reads stay available, and
platform-administrator routes are not tied to an organization subscription.

## Authentication

### POST /auth/login
```json
{ "login": "admin@example.in", "password": "...", "code": "123456" }
```
`login` is an email or a 10-digit mobile. `code` is needed only with two-step sign-in (`MFA_REQUIRED`). Response:
```json
{ "token": "…", "expiresInHours": 12, "user": { "id": 7, "name": "Org Admin", "userType": "STAFF" } }
```

### POST /auth/logout
Ends the current session. `204`.

### GET /auth/me
```json
{
  "user": { "id": 7, "name": "Org Admin", "userType": "STAFF", "mfaEnabled": false },
  "memberships": [
    { "membershipId": 3, "organization": { "id": 2, "name": "Shiksha Society", "status": "ACTIVE" },
      "institute": null, "role": { "code": "ORG_ADMIN", "name": "Organization administrator" },
      "permissions": ["audit.view", "fees.approve", "..."] }
  ]
}
```
`permissions` is the effective list for that membership: the role's permissions plus `GRANT`
overrides, minus `DENY` overrides. The web app shows or hides actions from it; the API still checks.

### POST /auth/invitations/accept
```json
{ "token": "<from the invitation message>", "name": "Ravi Kumar", "password": "…" }
```
Creates the user (or reuses one with the same email/mobile, whose current password must then be
given; wrong passwords count towards the sign-in lock) and activates the membership. Refused for a
suspended or cancelled organization, a disabled account, or when the access was revoked after the
invitation was sent. Response `{ "userId": 9, "organizationId": 2 }`.

### POST /auth/password/forgot
`{ "login": "admin@example.in" }` → `202 { "ok": true }`, whether or not the account exists. Sends a link to
the account's email (or mobile, if it has no email) through the outbox worker; at most 3 an hour.

### POST /auth/password/reset
`{ "token": "<from the message>", "password": "…" }`. The link works once, for `PASSWORD_RESET_TTL_MINUTES`
(60). Signs the account out everywhere and clears its sign-in lock.

### POST /auth/mfa/setup
Starts two-step sign-in: `{ "password": "…" }` → `{ "secret": "…", "uri": "otpauth://…" }`. Not on yet. Codes are the usual 6-digit ones (TOTP, RFC 6238), and each works once. Needs `MFA_SECRET_KEY` on the server.

### POST /auth/mfa/enable
`{ "code": "123456" }`: the first code of the app turns it on.

### POST /auth/mfa/disable
`{ "password": "…", "code": "123456" }` turns it off.

### POST /auth/step-up
`{ "password": "…", "code": "123456" }` (`code` only with two-step sign-in). Sensitive actions answer
`403 STEP_UP_REQUIRED` when the password was entered more than `STEP_UP_MINUTES` (15) ago: approving a waiver,
adjustment, refund or reversal, paying a refund, executing a reversal, settling an account, changing roles or permissions,
the status of an organization, and the export or erasure of a person's data. Call this, then send the request again.

## Platform (platform administrators only)

### POST /platform/organizations
```json
{
  "code": "shiksha-society",
  "legal_name": "Shiksha Seva Society", "display_name": "Shiksha Society", "org_type": "SOCIETY",
  "pan": "ABCDE1234F", "state_id": 4, "contact_mobile": "9876543210",
  "plan_code": "TRIAL",
  "admin": { "email": "admin@shiksha.in" }
}
```
Creates the organization, its subscription (trial when the plan has trial days) and an ORG_ADMIN
invitation. Response `201 { "organizationId": 2, "invitation": { "invitationId": 5, "token": "…" } }`
(the token is returned only outside production; in production it is sent by the outbox worker).

### GET /platform/organizations
All organizations with plan and subscription status.

### POST /platform/organizations/:orgId/subscription/renew
```json
{ "plan_code": "YEARLY", "expected_period_end": "2026-12-31", "payment_reference": "NEFT 123" }
```
Starts or extends the paid period with the plan's current price and limits. An `ACTIVE` or `PAST_DUE` period
continues from its last day; after a trial or an ended subscription the new period starts today. Leave
the plan out to keep the current one. `expected_period_end` is the end date shown to the caller: if it no longer
matches, nothing changes (`409 SUBSCRIPTION_CHANGED`). A suspension is not lifted.

### GET /platform/plans
Active plans with billing cycle, price, limits and trial days. The onboarding form reads this list.

## Organization

| Method | Path | Permission | Body / notes |
|---|---|---|---|
| GET | `/orgs/:orgId` | `org.view` | Organization + live subscription |
| PATCH | `/orgs/:orgId` | `org.manage` | Any of the profile fields |
| GET | `/orgs/:orgId/members?institute_id=` | `members.view` | Org-wide admins see all; others see their institutes |
| POST | `/orgs/:orgId/invitations` | `members.manage` at the role's scope | `{ email?, mobile?, role_code, institute_id? }` |
| POST | `/orgs/:orgId/members/:membershipId/revoke` | `members.manage` | Not yourself, not the last active ORG_ADMIN; expires that person's pending invitations for the same role |
| GET | `/orgs/:orgId/roles?institute_id=` | `members.view` | `{ roles: [{ id, code, name, scope, custom, permissions }], permissions: [{ code, module, description }] }` |
| POST | `/orgs/:orgId/roles` | `members.manage` org-wide | `{ code, name, scope: ORGANIZATION\|INSTITUTE, permissions[], base_role_code? }`; built-in codes reserved |
| PATCH | `/orgs/:orgId/roles/:roleId` | `members.manage` org-wide | `{ name?, permissions? }`; custom roles only (built-in → 404) |
| DELETE | `/orgs/:orgId/roles/:roleId` | `members.manage` org-wide | `204`; refused once given to a person, or while invited (`ROLE_IN_USE`) |
| GET | `/orgs/:orgId/members/:membershipId/permissions` | `members.view` | `{ overrides: [{ permission_code, effect }] }` |
| PUT | `/orgs/:orgId/members/:membershipId/permissions` | `members.manage` org-wide | `{ overrides: [{ permission_code, effect: GRANT\|DENY }] }` replaces all; not on yourself or an ORG_ADMIN |

The invite form, custom roles and `GRANT` overrides all follow one rule: **you can only give
permissions you hold yourself** (`403 CANNOT_GRANT`). Removing a permission is always allowed.

## Institutes

| Method | Path | Permission |
|---|---|---|
| GET | `/orgs/:orgId/institutes` | `institute.view` (org-wide) or any role in the institute |
| POST | `/orgs/:orgId/institutes` | `institute.manage`, within the plan limit |
| GET | `/orgs/:orgId/institutes/:instId` | `institute.view` |
| PATCH | `/orgs/:orgId/institutes/:instId` | `institute.manage` |
| PUT | `/orgs/:orgId/institutes/:instId/logo` | `institute.manage` |
| DELETE | `/orgs/:orgId/institutes/:instId/logo` | `institute.manage` |

Create body (`state_id` and `district_id` come from `/masters/states` and `/masters/districts`; the
district must belong to that state, otherwise `422 INVALID_REFERENCE` with constraint `fk_inst_district`):
```json
{
  "official_name": "Govt ITI Patna", "mis_code": "GR10000032", "ownership": "GOVT",
  "address_line": "Main Road", "village_city": "Patna", "district_id": 26, "state_id": 4, "pin_code": "800001",
  "affiliation_granted_on": "2022-08-01", "affiliation_valid_until": "2028-07-31"
}
```

## Institute setup

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/orgs/:orgId/institutes/:instId/shifts` | `setup.view` / `setup.manage` |
| GET / POST | `/orgs/:orgId/institutes/:instId/trade-units` | `setup.view` / `setup.manage` |
| PATCH | `/orgs/:orgId/institutes/:instId/trade-units/:unitId` | `setup.manage` |
| GET / PUT | `/orgs/:orgId/institutes/:instId/seat-matrix` | `setup.view` / `setup.manage` |
| GET | `/orgs/:orgId/institutes/:instId/seat-reservation` (`session_id`): seats by category, a guide only | `setup.view` |

Shift: `{ "code": "S1", "name": "Shift 1", "start_time": "08:00", "end_time": "13:00" }`

Trade unit (ITSU):
```json
{
  "cts_trade_id": 1, "shift_id": 1, "sidh_shift_no": 1, "unit_no": 1,
  "affiliation_body": "NCVT", "training_mode": "REGULAR", "sanctioned_seats": 20,
  "affiliation_order_ref": "DGT order ...", "affiliated_from": "2022-08-01"
}
```
The same rules apply on create and PATCH. Refused by the API: shift 6/7/8 on a non-6-month trade
(`SHIFT_NOT_ALLOWED`), third shift outside DST (`THIRD_SHIFT_DST_ONLY`; codes from
`THIRD_SHIFT_SIDH_CODES`, default 3 and 8), reviving a de-affiliated unit (`UNIT_DE_AFFILIATED`). Refused by the
database as a backstop: shift 3 outside DST (`chk_tu_third_shift_dst`), unit outside 1–40, seats outside 1–60.
`mis_code` and `cts_trade_id` cannot be changed; unknown fields are refused.

Seat matrix (SIDH seats and approved instructors per trade unit, one academic session):
```json
{
  "academic_session_id": 1,
  "rows": [{ "trade_unit_id": 1, "seats_in_matrix": 20, "mapped_instructors": 2 }]
}
```
PUT replaces the matrix of that session (rows left out are removed). Refused: a unit of another
institute (`UNKNOWN_TRADE_UNIT`), two rows for one unit (`DUPLICATE_UNIT`), seats above the
sanctioned seats (`MATRIX_ABOVE_SANCTIONED`), seats without an approved instructor
(`MATRIX_NO_INSTRUCTOR`), an unknown session (`UNKNOWN_SESSION`). Each save is audited
(`SEAT_MATRIX_SAVED`).

## Masters (any signed-in user)

| Path | Query |
|---|---|
| `/masters/states` | — |
| `/masters/districts` | `state_id` |
| `/masters/trades` | — |
| `/masters/trade-subjects` | `trade_id` |
| `/masters/academic-sessions` | — |
| `/masters/intakes` | `session_id` |
| `/masters/exam-cycles` | — |
| `/masters/reservation-categories` | `state_id` (includes central ones) |
| `/masters/horizontal-quotas` | `state_id` |
| `/masters/admission-policy` | `state_id`; `policy` is null when no rule of the State is entered |
| `/masters/normative-fees` | `state_id` (includes the DGT norm) |

## Platform masters (platform administrators)

Only a platform administrator can change the global lists. Every change is written to the audit log.

| Method | Path | Body |
|---|---|---|
| POST | `/platform/trades` | trade fields, see below |
| PATCH | `/platform/trades/:tradeId` | any field except the id; unknown fields are refused |
| POST | `/platform/trade-subjects` | subject fields, see below |
| PATCH | `/platform/trade-subjects/:subjectId` | any field except `cts_trade_id` |
| POST | `/platform/academic-sessions` | `{ "session_year": 2027, "session_code": "S27", "label": "2027-28" }` |
| PATCH | `/platform/academic-sessions/:sessionId` | any of `session_year`, `session_code`, `label` |
| POST | `/platform/exam-cycles` | cycle fields, see below |
| PATCH | `/platform/exam-cycles/:cycleId` | any field except the id |

Trade:
```json
{
  "dgt_trade_code": "ELEC", "name": "Electrician", "trade_type": "ENGINEERING",
  "duration_months": 24, "min_qualification": "10TH", "seats_per_unit": 20, "min_age_years": 14
}
```
`duration_months` is 6, 12 or 24; `min_age_years` defaults to 14 and `status` to `ACTIVE`. A trade
that still has units on SIDH shift 6, 7 or 8 cannot be changed away from a 6-month duration
(`422 SHIFT_NOT_ALLOWED`).

Trade subject:
```json
{
  "cts_trade_id": 1, "course_year": 1, "subject_code": "TT1", "name": "Trade Theory 1",
  "assessment_type": "TRADE_THEORY", "max_marks": 100, "pass_marks": 33
}
```
Refused: an unknown trade (`UNKNOWN_TRADE`), pass marks above maximum marks (`RULE_VIOLATION`,
constraint `chk_subject_marks`), the same subject code twice in one trade and year (`DUPLICATE`).

Exam cycle:
```json
{
  "code": "AITT-2027-07-MAINS", "name": "AITT Mains 2027", "cycle_type": "MAINS",
  "eligibility_entry_start": "2027-04-01", "eligibility_entry_end": "2027-04-30",
  "min_attendance_pct": 80, "min_fa_pct": 60, "cbt_fee_per_trainee": 213,
  "source_order_reference": "DGT-15013/2027"
}
```
Refused (`RULE_VIOLATION`): an entry window that ends before it starts (`chk_ec_entry`), an exam window in
the wrong order (`chk_ec_exam`), a makeup limit above the minimum attendance (`chk_ec_pct`).

## Health

`GET /health` → `{ "status": "ok" }` when the database answers.

## Admission and enrollment

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/orgs/:orgId/students` | `admission.view` | List students |
| POST | `/orgs/:orgId/students` | `admission.manage` | Add a trainee; the student code is numbered automatically |
| GET | `/orgs/:orgId/students/:studentId` | `admission.view` | One student with documents, earlier examinations and short-lived links to photo and signature (the last uploaded picture that is not rejected) |
| PATCH | `/orgs/:orgId/students/:studentId` | `admission.manage` | Change the student |
| GET | `/orgs/:orgId/students/:studentId/export` | `org.manage` | Everything stored about one person as JSON, for a request of the person. Needs the password again |
| POST | `/orgs/:orgId/students/:studentId/erase` | `org.manage` | Erase the personal data of a person who was never enrolled (`reason`). Needs the password again |
| POST | `/orgs/:orgId/students/:studentId/documents` | `admission.manage` | Upload a PDF, JPEG, PNG or WEBP (base64, up to `MAX_UPLOAD_BYTES`) |
| GET | `/orgs/:orgId/students/:studentId/documents` | `admission.view` | List documents |
| PATCH | `/orgs/:orgId/students/:studentId/documents/:docId` | `admission.manage` | Change the document |
| GET | `/orgs/:orgId/students/:studentId/documents/:docId/url` | `admission.view` | Short-lived signed link to the file |
| POST | `/orgs/:orgId/students/:studentId/qualifications` | `admission.manage` | Add an examination the trainee passed before admission; the percentage is worked out from the marks |
| PUT | `/orgs/:orgId/students/:studentId/qualifications/:qualificationId` | `admission.manage` | Replace the entry; it has to be verified again |
| POST | `/orgs/:orgId/students/:studentId/qualifications/:qualificationId/verify` | `admission.manage` | Mark the entry as checked against the marksheet |
| DELETE | `/orgs/:orgId/students/:studentId/qualifications/:qualificationId` | `admission.manage` | Remove the entry |
| GET | `/orgs/:orgId/institutes/:instId/batches` | `admission.view` | List batches |
| POST | `/orgs/:orgId/institutes/:instId/batches` | `admission.manage` | Create a batch |
| GET | `/orgs/:orgId/institutes/:instId/admissions` | `admission.view` | List admissions |
| POST | `/orgs/:orgId/institutes/:instId/admissions` | `admission.manage` | Create a draft admission |
| GET | `/orgs/:orgId/institutes/:instId/admissions/:admissionId` | `admission.view` | One admission with details |
| PATCH | `/orgs/:orgId/institutes/:instId/admissions/:admissionId` | `admission.manage` | Change the admission |
| POST | `/orgs/:orgId/institutes/:instId/admissions/:admissionId/submit` | `admission.manage` | Submit; checks age, qualification, window and seats |
| POST | `/orgs/:orgId/institutes/:instId/admissions/:admissionId/review` | `admission.manage` | Move to under review |
| POST | `/orgs/:orgId/institutes/:instId/admissions/:admissionId/approve` | `admission.approve` | Approve |
| POST | `/orgs/:orgId/institutes/:instId/admissions/:admissionId/reject` | `admission.approve` | Reject with a reason |
| POST | `/orgs/:orgId/institutes/:instId/admissions/:admissionId/return` | `admission.approve` | Return for correction |
| POST | `/orgs/:orgId/institutes/:instId/admissions/:admissionId/cancel` | `admission.approve` | Cancel an admission that has no enrollment and free its seat |
| GET | `/orgs/:orgId/institutes/:instId/enrollments` | `admission.view` | List enrollments |
| POST | `/orgs/:orgId/institutes/:instId/enrollments` | `admission.manage` | Enroll from an approved admission; opens the fee account |
| GET | `/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId` | `admission.view` | One enrollment with details |
| POST | `/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/verification` | `admission.manage` | Record a SIDH verification attempt; a PRN activates the enrollment |
| POST | `/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/withdraw` | `admission.manage` | Withdraw the trainee; releases the seat unless told otherwise |
| POST | `/orgs/:orgId/institutes/:instId/enrollments/complete` | `admission.approve` | Mark the training of the listed trainees as completed, after the last day of the course |
| POST | `/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/transfer` | `admission.manage` | Transfer to an approved admission in another institute |
| GET | `/files/:fileId` | signed link | Download a file through its signed link |

Body fields are in [openapi.json](openapi.json); rules are in [modules/ADMISSION.md](modules/ADMISSION.md).

## Attendance

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/orgs/:orgId/institutes/:instId/attendance/course-years` | `training.view` | Confirmed batch years, for choosing a class |
| GET | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days` | `training.view` | Calendar of a batch year, optionally one `month` (YYYY-MM) |
| PUT | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days` | `training.manage` | Set the type of days: working, holiday, exam or OJT |
| POST | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days/fill` | `training.manage` | Add the missing days of a period, with weekly offs as holidays |
| DELETE | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days/:workDate` | `training.manage` | Remove a day that has no attendance |
| GET | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/daily` | `training.view` | Trainees and their marks on a `date` |
| PUT | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/daily` | `training.manage` | Mark a day; changing a mark after the day needs a reason |
| GET | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/monthly` | `training.view` | Totals of a `month` from the paper register |
| PUT | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/monthly` | `training.manage` | Enter or remove totals of a month |
| GET | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/summary` | `training.view` | Attendance percentage per trainee, against an exam cycle if given, and makeups |
| POST | `/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/makeups` | `exam.manage` | Approve makeup classes for a trainee short of attendance |
| PATCH | `/orgs/:orgId/institutes/:instId/attendance/makeups/:makeupId` | `exam.manage` | Complete or cancel planned makeup classes |

Rules are in [modules/TRAINING_AND_EXAM.md](modules/TRAINING_AND_EXAM.md).

## Assessment and exam

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/orgs/:orgId/institutes/:instId/assessment/course-years/:courseYearId/marks` | `training.view` | Formative marks of a batch year: components, marks per trainee, total and percentage |
| PUT | `/orgs/:orgId/institutes/:instId/assessment/course-years/:courseYearId/marks` | `training.manage` | Enter, change or remove the marks of one component |
| GET | `/orgs/:orgId/institutes/:instId/exams/fees` | `exam.view` | Exam fee payments of an `exam_cycle_id`, with the trainees of each |
| POST | `/orgs/:orgId/institutes/:instId/exams/fees` | `exam.manage` | Record a CBT or practical fee paid for one or many trainees, with the proof (base64) if any |
| GET | `/orgs/:orgId/institutes/:instId/exams/fees/:paymentId/proof` | `exam.view` | Short-lived signed link to the proof |
| POST | `/orgs/:orgId/institutes/:instId/exams/fees/:paymentId/cancel` | `exam.manage` | Remove a wrong entry, with a reason |
| GET | `/orgs/:orgId/institutes/:instId/exams/eligibility` | `exam.view` | Hall-ticket eligibility of a class (query: exam cycle id and course year id) as the records are now, next to the finalised result |
| POST | `/orgs/:orgId/institutes/:instId/exams/eligibility/finalise` | `exam.manage` | Save the result of the listed trainees, with learning hours and the declaration for makeup cases |
| POST | `/orgs/:orgId/institutes/:instId/exams/eligibility/uploaded` | `exam.manage` | Mark finalised results as uploaded to SIDH; locks the formative marks |
| PATCH | `/orgs/:orgId/institutes/:instId/exams/eligibility/:eligibilityId` | `exam.manage` | Enter or clear the hall ticket number |
| POST | `/orgs/:orgId/institutes/:instId/exams/eligibility/:eligibilityId/reopen` | `exam.manage` | Undo the upload, with a reason; unlocks the formative marks |
| GET | `/orgs/:orgId/institutes/:instId/exams/results` | `exam.view` | Attempts and marks of a class (query: exam cycle id and course year id), with the subjects still open for each trainee |
| POST | `/orgs/:orgId/institutes/:instId/exams/results` | `exam.manage` | Save marks as a draft, or declare the result; numbers the attempts and works out the results |
| POST | `/orgs/:orgId/institutes/:instId/exams/results/:attemptId/remove` | `exam.manage` | Take back an attempt whose result is not declared |
| GET | `/orgs/:orgId/institutes/:instId/exams/results/:attemptId/corrections` | `exam.view` | Corrections of an attempt with their orders |
| POST | `/orgs/:orgId/institutes/:instId/exams/results/:attemptId/corrections` | `exam.manage` | Correct a declared mark by an order; works out this and later attempts again |
| GET | `/orgs/:orgId/institutes/:instId/exams/certificates` | `exam.view` | Results of every year and the certificates of a class (query: course year id), with what still blocks a marksheet or NTC |
| POST | `/orgs/:orgId/institutes/:instId/exams/certificates` | `exam.manage` | Record a marksheet or NTC (awaited or received), or write a certificate of the ITI itself |
| POST | `/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/receive` | `exam.manage` | An awaited marksheet or NTC has arrived |
| POST | `/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/hand-over` | `exam.manage` | Record who took the certificate, and when |
| POST | `/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/cancel` | `exam.manage` | Cancel a lost or wrong certificate, with a reason; its number can be used again |
| GET | `/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/file` | `exam.view` | Short-lived signed link to the scan |

Marks of one component:
```json
{
  "assessment_component": "Unit Test 1", "assessed_by_party": "ITI", "max_marks": 30, "assessed_on": "2026-01-10",
  "marks": [{ "enrollment_id": 1, "marks_obtained": 24.5 }, { "enrollment_id": 2, "marks_obtained": null }]
}
```
`null` removes a mark; trainees left out keep theirs. The maximum and the date belong to the component.
Eligibility reasons: `ATTENDANCE`, `DECLARATION`, `FA`, `FA_INCOMPLETE`, `CBT_FEE`, `PRACTICAL_FEE`,
`LEARNING_HOURS`, `OJT_HOURS`, `PRN`. The rules are in [modules/TRAINING_AND_EXAM.md](modules/TRAINING_AND_EXAM.md).

## Institute compliance

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/orgs/:orgId/institutes/:instId/compliance/overview` | `compliance.view` | Affiliation, gradings and everything the institute has to act on (reminders) |
| PUT | `/orgs/:orgId/institutes/:instId/compliance/gradings` | `compliance.manage` | Record the DGT grading of a session |
| GET | `/orgs/:orgId/institutes/:instId/compliance/staff` | `compliance.view` | Staff with NIMS status, IPRN and units |
| POST | `/orgs/:orgId/institutes/:instId/compliance/staff` | `compliance.manage` | Add a staff member |
| PATCH | `/orgs/:orgId/institutes/:instId/compliance/staff/:staffId` | `compliance.manage` | Change a staff member |
| POST | `/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/nims` | `compliance.manage` | Record the NIMS stage; approval needs the IPRN |
| POST | `/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/relieve` | `compliance.manage` | The staff member left; ends the assignments |
| POST | `/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/assignments` | `compliance.manage` | Give an instructor a trade unit and subject |
| PATCH | `/orgs/:orgId/institutes/:instId/compliance/assignments/:assignmentId` | `compliance.manage` | Record the NIMS mapping, or end the assignment |
| GET | `/orgs/:orgId/institutes/:instId/compliance/dst-mous` | `compliance.view` | DST MoUs with industry partners |
| POST | `/orgs/:orgId/institutes/:instId/compliance/dst-mous` | `compliance.manage` | Add a DST MoU (draft) |
| PATCH | `/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId` | `compliance.manage` | Change a draft or rejected MoU |
| POST | `/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/status` | `compliance.manage` | Submit, approve with the DGT order, reject or terminate |
| PUT | `/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/files/:kind` | `compliance.manage` | Upload the MoU (`mou`) or the OJT plan (`ojt-plan`) |
| GET | `/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/files/:kind` | `compliance.view` | Short-lived link to that file |
| GET | `/orgs/:orgId/institutes/:instId/compliance/affiliation-events` | `compliance.view` | Applications and orders about the affiliation |
| POST | `/orgs/:orgId/institutes/:instId/compliance/affiliation-events` | `compliance.manage` | Start an application (renewal, new unit, name change and others) |
| POST | `/orgs/:orgId/institutes/:instId/compliance/affiliation-events/:eventId/status` | `compliance.manage` | Move it forward; approval needs the order and applies the change |
| GET | `/orgs/:orgId/institutes/:instId/compliance/affiliation-events/:eventId/file` | `compliance.view` | Short-lived link to the order |
| GET | `/orgs/:orgId/institutes/:instId/compliance/records` | `compliance.view` | Water tests, certificates, drills and other inspection records |
| POST | `/orgs/:orgId/institutes/:instId/compliance/records` | `compliance.manage` | Add a record with its next due date |
| GET | `/orgs/:orgId/institutes/:instId/compliance/records/:recordId/file` | `compliance.view` | Short-lived link to its file |
| POST | `/orgs/:orgId/institutes/:instId/compliance/records/:recordId/remove` | `compliance.manage` | Remove a record entered by mistake |

Uploads are PDF or photo, base64 in `content_base64`. Rules and sources: `docs/modules/COMPLIANCE.md`.

## Billing

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/platform/invoices` | platform admin | Invoices of all organizations; `?status=ISSUED\|PAID\|VOID`, `?organization_id=` |
| GET | `/platform/invoices/:invoiceId` | platform admin | One invoice with its payments |
| POST | `/platform/organizations/:orgId/invoices` | platform admin | Issue the invoice of the next period on the present or another plan; one unpaid invoice at a time |
| POST | `/platform/invoices/:invoiceId/payments` | platform admin | Record money received; the payment that completes the invoice starts the paid period |
| POST | `/platform/invoices/:invoiceId/payments/:paymentId/cancel` | platform admin | Bounced cheque or wrong entry: the invoice is open again, the paid period stays |
| POST | `/platform/invoices/:invoiceId/void` | platform admin | Cancel an invoice without payments; its number stays used |
| GET | `/platform/organizations/:orgId/usage` | platform admin | Usage, limits of the plan and the last 31 daily figures |
| POST | `/platform/organizations/:orgId/status` | platform admin | Suspend, reactivate or close an organization; a reason is needed except for `ACTIVE` |
| GET | `/orgs/:orgId/usage` | `org.view` | Own usage, limits of the plan and the last 31 daily figures |
| GET | `/orgs/:orgId/invoices` | `org.view` | Own invoices |
| GET | `/orgs/:orgId/invoices/:invoiceId` | `org.view` | One own invoice with its payments |

Amounts are rupees with two decimals. With `PLATFORM_GSTIN` set, GST is split into CGST and SGST inside the state of the seller and IGST for another state; the state of the customer comes from its GSTIN, else from its address. `REASON_REQUIRED`, `INVOICE_OPEN` and the other codes are in the table above.

## Dashboard and messages

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/orgs/:orgId/dashboard` | any member | Figures of every active institute the person can see, and their totals; a figure is `null` without the permission for it |
| GET | `/orgs/:orgId/audit-logs` | `audit.view` | Audit trail, newest first, 50 at a time; `?institute_id=`, `date_from`, `date_to`, `entity_type`, `entity_id`, `outcome`, `q` (person or action), `limit`, `offset`. Without `institute_id`: every ITI where the person holds the permission |
| GET | `/orgs/:orgId/institutes/:instId/sidh-trainees` | `admission.manage` | Trainees in the format of the SIDH admission upload, each with the fields SIDH would refuse; `?batch_id=`, `without_prn=false` for all. `UIDNumber` is always empty |
| GET | `/masters/calendar` | any signed-in user | Dates of intakes, exam cycles and calendar events; `?from=&to=` (default: the next 120 days) |
| GET | `/orgs/:orgId/institutes/:instId/notifications` | `setup.view` | Rules, channels set up on the server, and the last 100 messages with masked recipients |
| PUT | `/orgs/:orgId/institutes/:instId/notifications/rules/:ruleCode` | `setup.manage` | Switch `FEE_DUE` or `COMPLIANCE_DIGEST` on or off, with channel, language and the days between two messages |
| POST | `/orgs/:orgId/institutes/:instId/notifications/messages/:messageId/retry` | `setup.manage` | Send a `FAILED` message again |

Automatic messages are off until an institute switches them on. Rules: `docs/modules/SAAS.md`.

## Fees

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/orgs/:orgId/fee-heads` | `fees.view` | List fee heads |
| POST | `/orgs/:orgId/fee-heads` | `fees.manage` org-wide | Create: fee heads |
| PATCH | `/orgs/:orgId/fee-heads/:headId` | `fees.manage` org-wide | Change the fee head |
| GET | `/orgs/:orgId/fee-structures` | `fees.view` | List fee structures |
| POST | `/orgs/:orgId/fee-structures` | `fees.manage` org-wide | Create: fee structures |
| GET | `/orgs/:orgId/fee-structures/:structureId` | `fees.view` | One fee structure with details |
| PATCH | `/orgs/:orgId/fee-structures/:structureId` | `fees.manage` | Change the fee structure |
| POST | `/orgs/:orgId/fee-structures/:structureId/activate` | `fees.manage` | Activate a draft structure |
| POST | `/orgs/:orgId/fee-structures/:structureId/copy` | `fees.manage` | Copy to a new draft version |
| GET | `/orgs/:orgId/institutes/:instId/fee-structures` | `fees.view` | List fee structures |
| POST | `/orgs/:orgId/institutes/:instId/fee-structures` | `fees.manage` | Create: fee structures |
| GET | `/orgs/:orgId/institutes/:instId/fee-structures/:structureId` | `fees.view` | One fee structure with details |
| PATCH | `/orgs/:orgId/institutes/:instId/fee-structures/:structureId` | `fees.manage` | Change the fee structure |
| POST | `/orgs/:orgId/institutes/:instId/fee-structures/:structureId/activate` | `fees.manage` | Activate a draft structure |
| POST | `/orgs/:orgId/institutes/:instId/fee-structures/:structureId/copy` | `fees.manage` | Copy to a new draft version |
| GET | `/orgs/:orgId/institutes/:instId/fee-accounts` | `fees.view` | List fee accounts |
| POST | `/orgs/:orgId/institutes/:instId/fee-accounts` | `fees.manage` | Open a fee account by hand |
| GET | `/orgs/:orgId/institutes/:instId/fee-accounts/:accountId` | `fees.view` | One fee account with details |
| POST | `/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/charges` | `fees.manage` | Add a miscellaneous charge or late fine |
| POST | `/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/year2-charges` | `fees.manage` | Post Year 2 charges for one account |
| PATCH | `/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/due-date` | `fees.manage` | Change the next due date |
| POST | `/orgs/:orgId/institutes/:instId/batches/:batchId/fee-due-date` | `fees.manage` | The same due date for every open account of the batch that still has dues |
| GET | `/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement` | `fees.view` | What the refund rule gives back when training has ended |
| POST | `/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement` | `fees.approve` | Settle the account: credit the refundable charges and approve the refund |
| POST | `/orgs/:orgId/institutes/:instId/batches/:batchId/course-years/:courseYear/confirm` | `fees.manage` | Confirm a course year and post its charges for the batch; Year 2 also moves its trainees into Year 2 |
| GET | `/orgs/:orgId/institutes/:instId/cash-drawers` | `fees.view` | List cash drawers |
| GET | `/orgs/:orgId/institutes/:instId/cash-drawers/current` | `fees.collect` | The caller's open drawer with its movements, or `null` |
| POST | `/orgs/:orgId/institutes/:instId/cash-drawers` | `fees.collect` | Open a cash drawer |
| GET | `/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId` | `fees.view` | One cash drawer with details |
| POST | `/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId/movements` | `fees.collect` | Record a cash adjustment or bank deposit |
| POST | `/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId/close` | `fees.collect` | Close the drawer; a difference needs a note |
| GET | `/orgs/:orgId/institutes/:instId/fee-payments` | `fees.view` | List fee payments |
| POST | `/orgs/:orgId/institutes/:instId/fee-payments` | `fees.collect` | Collect a payment and issue its receipt; needs an idempotency key |
| GET | `/orgs/:orgId/institutes/:instId/fee-payments/:paymentId` | `fees.view` | One fee payment with details |
| GET | `/orgs/:orgId/institutes/:instId/fee-payments/:paymentId/receipt` | `fees.view` | Receipt of a payment |
| POST | `/orgs/:orgId/institutes/:instId/fee-payments/:paymentId/receipt/print` | `fees.view` | Count a receipt print |
| GET | `/orgs/:orgId/institutes/:instId/fee-receipts` | `fees.view` | List fee receipts |
| GET | `/orgs/:orgId/institutes/:instId/fee-receipts/:receiptId` | `fees.view` | One fee receipt with details |
| GET | `/orgs/:orgId/institutes/:instId/fee-waivers` | `fees.view` | List fee waivers |
| GET | `/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId` | `fees.view` | One fee waiver with details |
| POST | `/orgs/:orgId/institutes/:instId/fee-waivers` | `fees.manage` | Request a waiver |
| POST | `/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/approve` | `fees.approve` | Approve |
| POST | `/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/reject` | `fees.approve` | Reject with a reason |
| POST | `/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/cancel` | `fees.manage` | Cancel before completion |
| GET | `/orgs/:orgId/institutes/:instId/fee-adjustments` | `fees.view` | List fee adjustments |
| GET | `/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId` | `fees.view` | One fee adjustment with details |
| POST | `/orgs/:orgId/institutes/:instId/fee-adjustments` | `fees.manage` | Request a charge adjustment |
| POST | `/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/approve` | `fees.approve` | Approve |
| POST | `/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/reject` | `fees.approve` | Reject with a reason |
| GET | `/orgs/:orgId/institutes/:instId/fee-refunds` | `fees.view` | List fee refunds |
| GET | `/orgs/:orgId/institutes/:instId/fee-refunds/:refundId` | `fees.view` | One fee refund with details |
| POST | `/orgs/:orgId/institutes/:instId/fee-refunds` | `fees.manage` | Request a refund of credit |
| POST | `/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/approve` | `fees.approve` | Approve |
| POST | `/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/reject` | `fees.approve` | Reject with a reason |
| POST | `/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/cancel` | `fees.manage` | Cancel before completion |
| POST | `/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/pay` | `fees.manage` | Mark an approved refund paid |
| GET | `/orgs/:orgId/institutes/:instId/fee-payment-reversals` | `fees.view` | List fee payment reversals |
| GET | `/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId` | `fees.view` | One fee payment reversal with details |
| POST | `/orgs/:orgId/institutes/:instId/fee-payment-reversals` | `fees.manage` | Request a reversal, e.g. a bounced cheque |
| POST | `/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/approve` | `fees.approve` | Approve |
| POST | `/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/reject` | `fees.approve` | Reject with a reason |
| POST | `/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/cancel` | `fees.manage` | Cancel before completion |
| POST | `/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/execute` | `fees.manage` | Execute an approved reversal; voids the receipt |
| GET | `/orgs/:orgId/institutes/:instId/fee-reports/day-book` | `reports.view` | Day book: collection by mode |
| GET | `/orgs/:orgId/fee-reports/head-wise-collection` | `reports.view` | Collection by fee head |
| GET | `/orgs/:orgId/institutes/:instId/fee-reports/outstanding` | `reports.view` | Outstanding by session and batch |
| GET | `/orgs/:orgId/institutes/:instId/fee-reports/defaulters` | `reports.view` | Accounts past their due date |
| GET | `/orgs/:orgId/institutes/:instId/fee-reports/drawer-reconciliation` | `reports.view` | Drawer reconciliation |
| GET | `/orgs/:orgId/fee-reports/waiver-refund-register` | `reports.view` | Register of waivers and refunds |

Send `idempotency_key` (or an `Idempotency-Key` header) with every payment: repeating the same request
returns the first payment with `200`, and a changed request gets `409 IDEMPOTENCY_CONFLICT`. Rules are in
[modules/FEE.md](modules/FEE.md).

## Platform plans, intakes and normative fees

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | `/platform/plans/manage` | platform admin | All plans, including inactive |
| POST | `/platform/plans` | platform admin | Create: plans |
| PATCH | `/platform/plans/:planId` | platform admin | Change the plan |
| POST | `/platform/intakes` | platform admin | Create: intakes |
| GET | `/platform/intakes/:intakeId/history` | platform admin | Date changes of an intake with their source orders |
| PATCH | `/platform/intakes/:intakeId` | platform admin | Change the intake |
| GET | `/platform/calendar-events` | platform admin | Events of the intakes: exam form, exams, result, holidays |
| POST | `/platform/calendar-events` | platform admin | Add an event; a `HOLIDAY` is used when an ITI fills its working days |
| PUT | `/platform/calendar-events/:eventId` | platform admin | Replace the event |
| DELETE | `/platform/calendar-events/:eventId` | platform admin | Remove the event |
| GET | `/platform/normative-fees` | platform admin | List normative fees |
| POST | `/platform/normative-fees` | platform admin | Create: normative fees |
| PATCH | `/platform/normative-fees/:capId` | platform admin | Change the normative fee |
| GET | `/platform/reservation-rules` | platform admin | Reservation percentages of a state and year (`state_id`, `admission_year`) |
| PUT | `/platform/reservation-rules` | platform admin | Replace the percentages of a state and year |
| GET | `/platform/states` | platform admin | Every State and UT with its districts, institutes, latest reservation year and whether its rules are entered |
| PUT | `/platform/states/:stateId/policy` | platform admin | Save how the State admits (authority, residence, medical, DST age, caution money, source) |
| POST | `/platform/reservation-categories` | platform admin | Create a seat category of a State |
| PATCH | `/platform/reservation-categories/:rowId` | platform admin | Change its name or SIDH category; the code stays |
| POST | `/platform/horizontal-quotas` | platform admin | Create a quota of a State |
| PATCH | `/platform/horizontal-quotas/:rowId` | platform admin | Change its name, or whether it needs a disability certificate |
| POST | `/platform/districts` | platform admin | Create a district |
| PATCH | `/platform/districts/:rowId` | platform admin | Change its name or LGD code |
| GET | `/platform/states/:stateId/trade-exceptions` | platform admin | Trades for which the State has its own entry rules |
| PUT | `/platform/states/:stateId/trade-exceptions/:tradeId` | platform admin | Save the entry rule of a trade |
| DELETE | `/platform/states/:stateId/trade-exceptions/:tradeId` | platform admin | Remove it; the rule of DGT applies again |
| PUT | `/platform/normative-fees/:capId/yearly/:feeYear` | platform admin | Set the confirmed fee of one year |
