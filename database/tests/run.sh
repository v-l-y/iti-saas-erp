#!/usr/bin/env bash
# Database rule tests.
#   1. Loads database/schema.sql into a fresh database.
#   2. Loads valid sample data (fixtures.sql) — every row must be accepted.
#   3. Runs rule checks: each "reject" case must be refused by the database,
#      each "accept" case must succeed. Accepted changes are rolled back.
#
# Usage:  DB_CLIENT="mysql -uroot -proot -h127.0.0.1" database/tests/run.sh
# Default client: "mysql -uroot" (works with MariaDB too).

set -u
cd "$(dirname "$0")/../.."
CLIENT=${DB_CLIENT:-"mysql -uroot"}
DB=iti_erp
PASS=0
FAIL=0

run() { $CLIENT "$@" 2>&1; }

echo "== Loading schema"
run -e "DROP DATABASE IF EXISTS $DB" >/dev/null
if ! out=$(run < database/schema.sql); then echo "$out"; echo "SCHEMA FAILED TO LOAD"; exit 1; fi
tables=$($CLIENT -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_type='BASE TABLE'")
echo "   tables: $tables"

echo "== Loading fixtures"
if ! out=$(run "$DB" < database/tests/fixtures.sql); then echo "$out"; echo "FIXTURES FAILED"; exit 1; fi

# Seeds after fixtures: the fixtures use fixed ids (state 1, district 1); seeds upsert around them.
echo "== Loading seeds"
for f in database/seeds/*.sql; do
  if ! out=$(run "$DB" < "$f"); then echo "$out"; echo "SEED $f FAILED"; exit 1; fi
done

balance=$($CLIENT -N "$DB" -e "SELECT balance FROM v_fee_account_balances WHERE student_fee_account_id = 1")
if [ "$balance" = "12000.00" ]; then echo "   ok  fee balance = 12000.00"; PASS=$((PASS+1)); else echo "   FAIL fee balance = $balance (expected 12000.00)"; FAIL=$((FAIL+1)); fi

reject() {  # name, sql — the database must refuse it
  if out=$($CLIENT "$DB" -e "START TRANSACTION; $2; ROLLBACK;" 2>&1); then
    echo "   FAIL accepted (should be refused): $1"; FAIL=$((FAIL+1))
  else
    echo "   ok  refused: $1"; PASS=$((PASS+1))
  fi
}
accept() {  # name, sql — the database must allow it
  if out=$($CLIENT "$DB" -e "START TRANSACTION; $2; ROLLBACK;" 2>&1); then
    echo "   ok  allowed: $1"; PASS=$((PASS+1))
  else
    echo "   FAIL refused (should be allowed): $1"; echo "        $out" | tail -1; FAIL=$((FAIL+1))
  fi
}

echo "== Tenant isolation"
reject "batch of org 2 pointing at an ITI of org 1" \
  "INSERT INTO academic_intakes(academic_session_id,training_pattern,admission_end_date,training_start_date,training_period_end_date,source_order_reference) VALUES(1,'BATCH_II','2027-02-15','2027-02-01','2027-07-31','o'); INSERT INTO batches(organization_id,institute_id,trade_unit_id,academic_intake_id,batch_code,seat_capacity) VALUES(2,1,1,LAST_INSERT_ID(),'X',20)"
reject "payment of ITI 2 against a fee account of ITI 1" \
  "INSERT INTO fee_payments(organization_id,institute_id,student_fee_account_id,payment_number,idempotency_key,amount,payment_method,reference_number,payment_date,collected_by) VALUES(2,2,1,'P9','k9',100,'UPI','U',NOW(),2)"
reject "staff of org 2 in an ITI of org 1" \
  "INSERT INTO staff_members(organization_id,institute_id,employee_code,full_name,mobile,staff_type,designation,employment_type,joining_date) VALUES(2,1,'E9','X','9','OFFICE','Clerk','REGULAR','2020-01-01')"

reject "institute whose district belongs to another state" \
  "INSERT INTO states(code,name) VALUES('ZZ','Test State'); INSERT INTO institutes(organization_id,official_name,mis_code,ownership,address_line,village_city,district_id,state_id,pin_code) VALUES(1,'ITI X','PR19999999','PRIVATE','Rd','X',1,LAST_INSERT_ID(),'800001')"

echo "== SaaS"
reject "second live subscription for one organization" \
  "INSERT INTO subscriptions(organization_id,plan_id,status,price,billing_cycle,current_period_start,current_period_end) VALUES(1,1,'ACTIVE',1,'YEARLY','2026-04-01','2027-03-31')"
I="INSERT INTO subscription_invoices(organization_id,subscription_id,invoice_number,period_start,period_end,subtotal,cgst,sgst,igst,total,status) VALUES(1,1"
accept "invoice with CGST and SGST" "$I,'I1','2026-04-01','2027-03-31',100,9,9,0,118,'ISSUED')"
reject "invoice total that is not the sum of its parts" "$I,'I1','2026-04-01','2027-03-31',100,9,9,0,120,'ISSUED')"
reject "invoice with both IGST and CGST/SGST" "$I,'I1','2026-04-01','2027-03-31',100,9,9,18,136,'ISSUED')"
reject "invoice cancelled without a reason" "$I,'I1','2026-04-01','2027-03-31',100,9,9,0,118,'VOID')"

echo "== Admission and SIDH"
reject "two live enrollments for one student" \
  "INSERT INTO admissions(organization_id,institute_id,student_id,batch_id,application_number,application_date,admission_mode,seat_category_id,created_by) VALUES(1,1,1,1,'APP2','2026-08-06','MERIT',1,1); INSERT INTO enrollments(organization_id,institute_id,admission_id,student_id,batch_id,enrolled_at,created_by) VALUES(1,1,LAST_INSERT_ID(),1,1,NOW(),1)"
reject "mobile number with +91" "UPDATE students SET mobile='+919999999999'"
reject "two trainees with one mobile number" \
  "INSERT INTO students(organization_id,home_institute_id,student_code,full_name,father_name,mother_name,date_of_birth,gender,reservation_category_id,sidh_highest_qualification,mobile,address_line,village_city,district_id,state_id,pin_code,created_by) VALUES(1,1,'STU2','A','B','C','2009-01-01','FEMALE',1,'10TH','9999999999','R','P',1,1,'800001',1)"
reject "name of 100 or more characters" "UPDATE students SET full_name=REPEAT('a',100)"
reject "PwD without a SIDH PwD category" "UPDATE students SET is_pwd=1"
reject "state registration number with special characters" "UPDATE admissions SET state_reg_number='BR/26-01'"
reject "ITICAT admission without counselling round" "UPDATE admissions SET admission_mode='ITICAT', iticat_roll_number='R1'"
reject "district seat without district" "UPDATE admissions SET seat_pool='DISTRICT', counselling_round='ONLINE', admission_mode='ITICAT', iticat_roll_number='R1'"
accept "district seat with district" "UPDATE admissions SET seat_pool='DISTRICT', seat_district_id=1, counselling_round='ONLINE', admission_mode='ITICAT', iticat_roll_number='R1'"
reject "same ITICAT roll number twice in one institute and year" \
  "UPDATE admissions SET seat_pool='OPEN', counselling_round='ONLINE', admission_mode='ITICAT', iticat_roll_number='R1' WHERE id=1; INSERT INTO admissions(organization_id,institute_id,student_id,batch_id,application_number,application_date,admission_mode,iticat_roll_number,seat_pool,counselling_round,seat_category_id,created_by) SELECT organization_id,institute_id,student_id,batch_id,'APP3',application_date,'ITICAT','R1','OPEN','ONLINE',seat_category_id,created_by FROM admissions WHERE id=1"
accept "ITICAT roll number of a cancelled admission used again" \
  "UPDATE admissions SET status='CANCELLED', seat_pool='OPEN', counselling_round='ONLINE', admission_mode='ITICAT', iticat_roll_number='R1' WHERE id=1; INSERT INTO admissions(organization_id,institute_id,student_id,batch_id,application_number,application_date,admission_mode,iticat_roll_number,seat_pool,counselling_round,seat_category_id,created_by) SELECT organization_id,institute_id,student_id,batch_id,'APP3',application_date,'ITICAT','R1','OPEN','ONLINE',seat_category_id,created_by FROM admissions WHERE id=1"
reject "Non-Aadhaar verification without Nodal ITI" \
  "INSERT INTO trainee_verifications(organization_id,institute_id,enrollment_id,attempt_no,method,status,initiated_by,initiated_at) VALUES(1,1,1,2,'NON_AADHAAR','PENDING',1,NOW())"
reject "verification marked VERIFIED without PRN" \
  "INSERT INTO trainee_verifications(organization_id,institute_id,enrollment_id,attempt_no,method,status,consent_collected_at,initiated_by,initiated_at,completed_at) VALUES(1,1,1,3,'AADHAAR','VERIFIED',NOW(),1,NOW(),NOW())"
reject "Aadhaar verification without consent" \
  "INSERT INTO trainee_verifications(organization_id,institute_id,enrollment_id,attempt_no,method,status,prn_issued,initiated_by,initiated_at,completed_at) VALUES(1,1,1,5,'AADHAAR','VERIFIED','PRN1',1,NOW(),NOW())"

echo "== Affiliation, ITSU, DST, instructors"
reject "third-shift unit in REGULAR mode" \
  "INSERT INTO trade_units(organization_id,institute_id,cts_trade_id,shift_id,sidh_shift_no,unit_no,affiliation_body,sanctioned_seats) VALUES(1,1,1,1,3,2,'NCVT',20)"
accept "third-shift unit in DST mode" \
  "INSERT INTO trade_units(organization_id,institute_id,cts_trade_id,shift_id,sidh_shift_no,unit_no,affiliation_body,training_mode,sanctioned_seats) VALUES(1,1,1,1,3,2,'NCVT','DST',20)"
reject "unit number 41" \
  "INSERT INTO trade_units(organization_id,institute_id,cts_trade_id,shift_id,sidh_shift_no,unit_no,affiliation_body,sanctioned_seats) VALUES(1,1,1,1,1,41,'NCVT',20)"
reject "SIDH shift number 4" \
  "INSERT INTO trade_units(organization_id,institute_id,cts_trade_id,shift_id,sidh_shift_no,unit_no,affiliation_body,sanctioned_seats) VALUES(1,1,1,1,4,3,'NCVT',20)"
reject "engineering DST MoU shorter than 3 years" \
  "INSERT INTO dst_mous(organization_id,institute_id,trade_unit_id,industry_name,industry_address,industry_state_id,trade_type,mou_start_date,mou_end_date,conversion_type,created_by) VALUES(1,1,1,'X','Y',1,'ENGINEERING','2026-06-01','2028-05-31','NEW_UNIT',1)"
accept "non-engineering DST MoU of 2 years" \
  "INSERT INTO dst_mous(organization_id,institute_id,trade_unit_id,industry_name,industry_address,industry_state_id,trade_type,mou_start_date,mou_end_date,conversion_type,created_by) VALUES(1,1,1,'X','Y',1,'NON_ENGINEERING','2026-06-01','2028-05-31','NEW_UNIT',1)"
reject "DST MoU submitted without OJT plan and industry figures" "UPDATE dst_mous SET status='SUBMITTED' WHERE id=1"
reject "DST MoU approved without DGT order" "UPDATE dst_mous SET status='APPROVED' WHERE id=1"
reject "affiliation event approved without order" "UPDATE institute_affiliation_events SET status='APPROVED'"
reject "merger without target ITI" "INSERT INTO institute_affiliation_events(organization_id,institute_id,event_type,created_by) VALUES(1,1,'MERGER',1)"
reject "instructor approved on NIMS without IPRN" "UPDATE staff_members SET nims_status='APPROVED'"
reject "relieved staff without relieving date" "UPDATE staff_members SET status='RELIEVED'"

reject "trade unit with 0 sanctioned seats" "UPDATE trade_units SET sanctioned_seats = 0 WHERE id = 1"
reject "trade unit affiliated_to before affiliated_from" "UPDATE trade_units SET affiliated_from = '2026-08-01', affiliated_to = '2025-08-01' WHERE id = 1"
reject "staff relieved before joining" "UPDATE staff_members SET status = 'RELIEVED', relieving_date = '2019-01-01'"
reject "two percentages for one category, state and year" \
  "INSERT INTO state_reservation_rules(state_id,admission_year,reservation_category_id,percentage,source_reference) SELECT state_id, admission_year, reservation_category_id, 1, 'dup' FROM state_reservation_rules WHERE reservation_category_id IS NOT NULL LIMIT 1"
accept "deactivated enrollment (no PRN by cut-off) with end details" \
  "UPDATE enrollments SET status = 'DEACTIVATED', ended_at = NOW(), ended_by = 1, ended_reason = 'No PRN by cut-off' WHERE id = 1"
reject "deactivated enrollment without end details" "UPDATE enrollments SET status = 'DEACTIVATED' WHERE id = 1"

echo "== Admission rules of the States"
accept "counselling round of another State" "UPDATE admissions SET admission_mode='COUNSELLING', counselling_round='ROUND_4', seat_pool='OTHER_STATE' WHERE id=1"
reject "counselling admission without a round" "UPDATE admissions SET admission_mode='COUNSELLING', counselling_round='NOT_APPLICABLE', seat_pool='STATE' WHERE id=1"
reject "ITICAT admission outside the district and open seats" \
  "UPDATE admissions SET admission_mode='ITICAT', iticat_roll_number='R1', counselling_round='ONLINE', seat_pool='STATE' WHERE id=1"
reject "second policy row for one State" \
  "INSERT INTO state_admission_policies(state_id,source_reference) SELECT state_id,'x' FROM state_admission_policies LIMIT 1"
reject "same LGD code for two districts" \
  "UPDATE districts SET lgd_code=64000 WHERE id=1; INSERT INTO districts(state_id,name,lgd_code) SELECT state_id,'Another',64000 FROM districts WHERE id=1"

echo "== Attendance, formative assessment, eligibility"
reject "attendance on a non-working day" \
  "INSERT INTO trainee_attendance(organization_id,institute_id,enrollment_id,batch_course_year_id,attendance_date,status,marked_by) VALUES(1,1,1,1,'2026-08-10','PRESENT',1)"
reject "attendance marked twice for one day" \
  "INSERT INTO trainee_attendance(organization_id,institute_id,enrollment_id,batch_course_year_id,attendance_date,status,marked_by) VALUES(1,1,1,1,'2026-08-03','ABSENT',1)"
reject "monthly present days above working days" \
  "INSERT INTO trainee_attendance_monthly(organization_id,institute_id,enrollment_id,batch_course_year_id,month_start,working_days,present_days,entered_by) VALUES(1,1,1,1,'2026-08-01',24,26,1)"
reject "formative marks above maximum" \
  "INSERT INTO formative_assessment_marks(organization_id,institute_id,enrollment_id,batch_course_year_id,assessment_component,max_marks,marks_obtained,entered_by) VALUES(1,1,1,1,'X',120,130,1)"
accept "DST industry-partner formative marks" \
  "INSERT INTO formative_assessment_marks(organization_id,institute_id,enrollment_id,batch_course_year_id,assessment_component,assessed_by_party,max_marks,marks_obtained,entered_by) VALUES(1,1,1,1,'FA total','INDUSTRY',60,40,1)"
reject "eligible-with-makeup without Principal's declaration" "UPDATE exam_eligibility SET computed_status='ELIGIBLE_WITH_MAKEUP', makeup_days=5"
reject "not eligible without reasons" "UPDATE exam_eligibility SET computed_status='NOT_ELIGIBLE'"
reject "NIMI bulk exam-fee deposit without proof" \
  "INSERT INTO exam_fee_payments(organization_id,institute_id,exam_cycle_id,fee_type,payment_channel,sidh_transaction_ref,total_amount,paid_on,paid_by) VALUES(1,1,1,'CBT','NIMI_BULK_DEPOSIT','B1',2130,'2027-06-10',1)"

reject "attendance percentage above 100" "UPDATE exam_eligibility SET attendance_pct = 120"
reject "present days above working days in eligibility" "UPDATE exam_eligibility SET present_days = 250"

echo "== Examination"
reject "fifth exam attempt" \
  "INSERT INTO exam_attempts(organization_id,institute_id,enrollment_id,course_year,attempt_no,attempt_type,exam_cycle_id,academic_session_id,entered_by) VALUES(1,1,1,1,5,'SUPPLEMENTARY',1,1,1)"
reject "first attempt recorded as supplementary" \
  "INSERT INTO exam_attempts(organization_id,institute_id,enrollment_id,course_year,attempt_no,attempt_type,exam_cycle_id,academic_session_id,entered_by) VALUES(1,1,1,1,1,'SUPPLEMENTARY',1,1,1)"
accept "first attempt recorded as main" \
  "INSERT INTO exam_attempts(organization_id,institute_id,enrollment_id,course_year,attempt_no,attempt_type,exam_cycle_id,academic_session_id,entered_by) VALUES(1,1,1,1,1,'MAIN',1,1,1)"

Q="INSERT INTO student_certificates(organization_id,institute_id,enrollment_id,certificate_type,certificate_number,issuing_authority_id,issue_date,status,created_by) VALUES(1,1,1"
accept "NTC of another number" "$Q,'NTC','N2',1,'2027-10-01','RECEIVED',1)"
reject "same NTC number twice" "$Q,'NTC','N1',1,'2027-10-01','RECEIVED',1)"
accept "duplicate copy after the first is cancelled" "UPDATE student_certificates SET status='CANCELLED'; $Q,'NTC','N1',1,'2027-10-01','RECEIVED',1)"
reject "certificate handed over to nobody" "UPDATE student_certificates SET status='HANDED_OVER' WHERE status='RECEIVED'"

echo "== Fee"
reject "UPI payment without reference" \
  "INSERT INTO fee_payments(organization_id,institute_id,student_fee_account_id,payment_number,idempotency_key,amount,payment_method,payment_date,collected_by) VALUES(1,1,1,'PAY2','k2',100,'UPI',NOW(),2)"
reject "cash payment without cash drawer" \
  "INSERT INTO fee_payments(organization_id,institute_id,student_fee_account_id,payment_number,idempotency_key,amount,payment_method,payment_date,collected_by) VALUES(1,1,1,'PAY3','k3',100,'CASH',NOW(),2)"
reject "same idempotency key twice" \
  "INSERT INTO fee_payments(organization_id,institute_id,student_fee_account_id,payment_number,idempotency_key,amount,payment_method,reference_number,payment_date,collected_by) VALUES(1,1,1,'PAY4','k1',100,'UPI','U1',NOW(),2)"
reject "same fee-structure item charged twice" \
  "INSERT INTO student_fee_charges(organization_id,institute_id,student_fee_account_id,fee_head_id,source_structure_item_id,course_year,amount,charged_at,created_by) VALUES(1,1,1,1,1,1,15000,NOW(),1)"
reject "receipt voided without who voided it" "UPDATE fee_receipts SET status='VOID', voided_at=NOW(), void_reason='x'"
reject "two open cash drawers for one collector" \
  "INSERT INTO cash_drawer_sessions(organization_id,institute_id,opened_by,opened_at,opening_balance) VALUES(1,1,2,NOW(),0)"
reject "ledger entry with both debit and credit" \
  "INSERT INTO student_fee_ledger_entries(organization_id,institute_id,student_fee_account_id,entry_type,source_type,source_id,debit_amount,credit_amount,posted_at,posted_by) VALUES(1,1,1,'ADJUSTMENT','ADJUSTMENT',9,10,10,NOW(),1)"
accept "category-wise fee structure (e.g. SC)" \
  "INSERT INTO fee_structures(organization_id,institute_id,cts_trade_id,reservation_category_id,structure_code,structure_name,version_no,effective_from,created_by) VALUES(1,1,1,1,'ELEC-SC','Electrician SC',1,'2026-04-01',1)"

echo "== Reference data"
n=$($CLIENT -N "$DB" -e "SELECT COUNT(*) FROM normative_fee_caps WHERE base_annual_fee IN (26000.00, 21200.00)")
if [ "$n" = "2" ]; then echo "   ok  DGT normative fee 2022 loaded"; PASS=$((PASS+1)); else echo "   FAIL normative fee rows: $n"; FAIL=$((FAIL+1)); fi

echo
echo "Result: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
