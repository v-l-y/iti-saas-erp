-- Valid sample data: one society, two ITIs, one trainee from admission to fee receipt and exam eligibility.
-- Every insert here must succeed.
USE iti_erp;
INSERT INTO states(code,name) VALUES('BR','Bihar');
INSERT INTO districts(state_id,name) VALUES(1,'Patna');
INSERT INTO plans(code,name,billing_cycle,price,max_institutes) VALUES('BASIC','Basic','YEARLY',12000,3);
INSERT INTO organizations(code,legal_name,display_name,org_type) VALUES('sa','Shiksha Society','Shiksha','SOCIETY'),('xy','Other Trust','Other','TRUST');
INSERT INTO subscriptions(organization_id,plan_id,status,price,billing_cycle,current_period_start,current_period_end) VALUES(1,1,'ACTIVE',12000,'YEARLY','2026-04-01','2027-03-31');
INSERT INTO users(name,email,password_hash) VALUES('Admin','a@x.in','h'),('Clerk','c@x.in','h');
INSERT INTO institutes(organization_id,official_name,mis_code,ownership,address_line,village_city,district_id,state_id,pin_code) VALUES
 (1,'ITI A','PR10000001','PRIVATE','Rd','Patna',1,1,'800001'),(2,'ITI Other','PR10000002','PRIVATE','Rd','Patna',1,1,'800002');
INSERT INTO cts_trades(dgt_trade_code,name,trade_type,duration_months,min_qualification,seats_per_unit) VALUES('ELEC','Electrician','ENGINEERING',24,'10TH',20);
INSERT INTO reservation_categories(code,name,sidh_category) VALUES('GEN','General','GENERAL');
INSERT INTO academic_sessions(session_year,session_code,label) VALUES(2026,'S2026','2026-28');
INSERT INTO academic_intakes(academic_session_id,training_pattern,admission_end_date,training_start_date,training_period_end_date,source_order_reference) VALUES(1,'REGULAR','2026-10-15','2026-08-01','2027-07-31','DGT order');
INSERT INTO shifts(organization_id,institute_id,code,name,start_time,end_time) VALUES(1,1,'S1','Shift 1','08:00','13:00');
INSERT INTO trade_units(organization_id,institute_id,cts_trade_id,shift_id,sidh_shift_no,unit_no,affiliation_body,sanctioned_seats) VALUES(1,1,1,1,1,1,'NCVT',20);
INSERT INTO batches(organization_id,institute_id,trade_unit_id,academic_intake_id,batch_code,seat_capacity) VALUES(1,1,1,1,'ELEC-26-U1',20);
INSERT INTO batch_course_years(organization_id,institute_id,batch_id,course_year,academic_intake_id,training_start_date,expected_end_date,planning_status) VALUES(1,1,1,1,1,'2026-08-01','2027-07-31','CONFIRMED');
INSERT INTO students(organization_id,home_institute_id,student_code,full_name,father_name,mother_name,date_of_birth,gender,reservation_category_id,sidh_highest_qualification,mobile,address_line,village_city,district_id,state_id,pin_code,created_by)
 VALUES(1,1,'STU0001','Ravi','Ram','Sita','2009-05-01','MALE',1,'10TH','9999999999','Rd','Patna',1,1,'800001',1);
INSERT INTO admissions(organization_id,institute_id,student_id,batch_id,application_number,application_date,admission_date,admission_mode,seat_category_id,status,reviewed_by,created_by)
 VALUES(1,1,1,1,'APP1','2026-08-05','2026-08-10','MERIT',1,'APPROVED',1,1);
INSERT INTO enrollments(organization_id,institute_id,admission_id,student_id,batch_id,enrolled_at,created_by) VALUES(1,1,1,1,1,NOW(),1);
INSERT INTO fee_heads(organization_id,head_code,head_name) VALUES(1,'TUI','Tuition'),(1,'CAU','Caution');
INSERT INTO fee_structures(organization_id,institute_id,cts_trade_id,structure_code,structure_name,version_no,effective_from,status,created_by,activated_by,activated_at)
 VALUES(1,1,1,'ELEC','Electrician fee',1,'2026-04-01','ACTIVE',1,1,NOW());
INSERT INTO fee_structure_items(organization_id,fee_structure_id,fee_head_id,course_year,amount) VALUES(1,1,1,1,15000),(1,1,2,1,2000),(1,1,1,2,15000);
INSERT INTO student_fee_accounts(organization_id,institute_id,enrollment_id,fee_structure_id,batch_id,academic_session_id,created_by) VALUES(1,1,1,1,1,1,1);
INSERT INTO student_fee_charges(organization_id,institute_id,student_fee_account_id,fee_head_id,source_structure_item_id,batch_course_year_id,course_year,amount,charged_at,created_by)
 VALUES(1,1,1,1,1,1,1,15000,NOW(),1),(1,1,1,2,2,1,1,2000,NOW(),1);
INSERT INTO student_fee_ledger_entries(organization_id,institute_id,student_fee_account_id,entry_type,source_type,source_id,debit_amount,posted_at,posted_by) VALUES(1,1,1,'CHARGE','CHARGE',1,15000,NOW(),1),(1,1,1,'CHARGE','CHARGE',2,2000,NOW(),1);
INSERT INTO cash_drawer_sessions(organization_id,institute_id,opened_by,opened_at,opening_balance) VALUES(1,1,2,NOW(),0);
INSERT INTO fee_payments(organization_id,institute_id,student_fee_account_id,payment_number,idempotency_key,amount,payment_method,payment_date,collected_by,cash_drawer_session_id) VALUES(1,1,1,'PAY1','k1',5000,'CASH',NOW(),2,1);
INSERT INTO fee_payment_allocations(organization_id,institute_id,fee_payment_id,student_fee_charge_id,allocated_amount) VALUES(1,1,1,1,5000);
INSERT INTO student_fee_ledger_entries(organization_id,institute_id,student_fee_account_id,entry_type,source_type,source_id,credit_amount,posted_at,posted_by) VALUES(1,1,1,'PAYMENT','PAYMENT',1,5000,NOW(),2);
INSERT INTO fee_receipts(organization_id,institute_id,fee_payment_id,receipt_number,received_amount,payment_method,student_name_snapshot,trade_snapshot,head_breakup_snapshot,issued_at,issued_by) VALUES(1,1,1,'RCT/1',5000,'CASH','Ravi','Electrician','[{"head":"TUI","amount":5000}]',NOW(),2);
INSERT INTO exam_cycles(code,name,cycle_type,eligibility_entry_start,eligibility_entry_end,min_makeup_attendance_pct,source_order_reference) VALUES('AITT-2027-07','AITT July 2027 Mains','MAINS','2027-06-01','2027-06-15',50,'DGT circular');
INSERT INTO batch_working_days(organization_id,institute_id,batch_course_year_id,work_date) VALUES(1,1,1,'2026-08-03'),(1,1,1,'2026-08-04');
INSERT INTO trainee_attendance(organization_id,institute_id,enrollment_id,batch_course_year_id,attendance_date,status,marked_by) VALUES(1,1,1,1,'2026-08-03','PRESENT',1);
INSERT INTO trainee_verifications(organization_id,institute_id,enrollment_id,attempt_no,method,status,initiated_by,initiated_at) VALUES(1,1,1,1,'AADHAAR','PENDING',1,NOW());
INSERT INTO staff_members(organization_id,institute_id,employee_code,full_name,mobile,staff_type,designation,employment_type,joining_date) VALUES(1,1,'E1','Instructor','9888888888','TRADE_INSTRUCTOR','Instructor','REGULAR','2020-01-01');
INSERT INTO instructor_assignments(organization_id,institute_id,staff_member_id,trade_unit_id,subject_role,assigned_from,assigned_by) VALUES(1,1,1,1,'TRADE','2026-08-01',1);
INSERT INTO formative_assessment_marks(organization_id,institute_id,enrollment_id,batch_course_year_id,assessment_component,max_marks,marks_obtained,entered_by) VALUES(1,1,1,1,'FA total',120,80,1);
INSERT INTO exam_fee_payments(organization_id,institute_id,exam_cycle_id,fee_type,sidh_transaction_ref,total_amount,paid_on,paid_by) VALUES(1,1,1,'CBT','TXN1',500,'2027-06-10',1);
INSERT INTO exam_fee_payment_items(institute_id,exam_fee_payment_id,enrollment_id,amount) VALUES(1,1,1,500);
INSERT INTO exam_eligibility(organization_id,institute_id,enrollment_id,exam_cycle_id,course_year,working_days,present_days,attendance_pct,fa_marks,fa_max_marks,fa_pct,cbt_fee_paid,practical_fee_paid,computed_status) VALUES(1,1,1,1,1,200,170,85,80,120,66.67,1,1,'ELIGIBLE');
INSERT INTO dst_mous(organization_id,institute_id,trade_unit_id,industry_name,industry_address,industry_state_id,trade_type,mou_start_date,mou_end_date,conversion_type,created_by) VALUES(1,1,1,'ABC Ltd','Patna',1,'ENGINEERING','2026-06-01','2029-05-31','CONVERSION_OF_EXISTING_UNIT',1);
INSERT INTO institute_affiliation_events(organization_id,institute_id,event_type,old_value,new_value,status,created_by) VALUES(1,1,'NAME_CHANGE','{"name":"ITI A"}','{"name":"ITI A New"}','APPLIED',1);

INSERT INTO certificate_issuing_authorities(id,code,name,authority_type) VALUES(1,'DGT','DGT','NCVT');
INSERT INTO student_certificates(organization_id,institute_id,enrollment_id,certificate_type,certificate_number,issuing_authority_id,issue_date,status,created_by)
  VALUES(1,1,1,'NTC','N1',1,'2027-10-01','RECEIVED',1);
