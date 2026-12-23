import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/context.js';
import { indianDate } from '../dates.js';
import { centsToMoney, normativeLimitCents } from '../services/fees.js';
import { id } from './params.js';

const stateQuery = z.object({ state_id: id.optional() });
const sessionQuery = z.object({ session_id: id.optional() });
const tradeQuery = z.object({ trade_id: id.optional() });

/** Global masters maintained by the platform. Read-only for every signed-in user. */
export function masterRoutes(app: FastifyInstance) {
  app.get('/masters/states', async (request) => {
    requireUser(request);
    return { states: await app.db.selectFrom('states').select(['id', 'code', 'name']).orderBy('name').execute() };
  });

  app.get('/masters/districts', async (request) => {
    requireUser(request);
    const { state_id } = stateQuery.parse(request.query);
    let q = app.db.selectFrom('districts').select(['id', 'state_id', 'name', 'lgd_code']).orderBy('name');
    if (state_id) q = q.where('state_id', '=', state_id);
    return { districts: await q.execute() };
  });

  app.get('/masters/trades', async (request) => {
    requireUser(request);
    const trades = await app.db
      .selectFrom('cts_trades')
      .select(['id', 'dgt_trade_code', 'name', 'name_hi', 'sector', 'trade_type', 'duration_months', 'course_years', 'min_qualification', 'tenth_subject_rule', 'min_age_years', 'seats_per_unit', 'curriculum_version', 'nsqf_level'])
      .where('status', '=', 'ACTIVE')
      .orderBy('name')
      .execute();
    return { trades: trades.map((t) => ({ ...t, nsqf_level: t.nsqf_level === null ? null : Number(t.nsqf_level) })) };
  });

  app.get('/masters/trade-subjects', async (request) => {
    requireUser(request);
    const { trade_id } = tradeQuery.parse(request.query);
    let q = app.db
      .selectFrom('trade_subjects as s')
      .innerJoin('cts_trades as t', 't.id', 's.cts_trade_id')
      .select([
        's.id', 's.cts_trade_id', 't.name as trade_name', 's.course_year', 's.subject_code', 's.name',
        's.assessment_type', 's.max_marks', 's.pass_marks', 's.status',
      ])
      .orderBy('t.name')
      .orderBy('s.course_year')
      .orderBy('s.subject_code');
    if (trade_id) q = q.where('s.cts_trade_id', '=', trade_id);
    return { subjects: await q.execute() };
  });

  app.get('/masters/exam-cycles', async (request) => {
    requireUser(request);
    const cycles = await app.db
      .selectFrom('exam_cycles')
      .select([
        'id', 'code', 'name', 'cycle_type', 'training_pattern', 'eligibility_entry_start', 'eligibility_entry_end',
        'exam_start_date', 'exam_end_date', 'min_attendance_pct', 'min_makeup_attendance_pct', 'min_fa_pct', 'fa_max_marks',
        'cbt_fee_required', 'cbt_fee_per_trainee', 'practical_fee_required', 'source_order_reference',
      ])
      .orderBy('eligibility_entry_start', 'desc')
      .execute();
    return { examCycles: cycles };
  });

  app.get('/masters/academic-sessions', async (request) => {
    requireUser(request);
    return { sessions: await app.db.selectFrom('academic_sessions').selectAll().orderBy('session_year', 'desc').execute() };
  });

  app.get('/masters/intakes', async (request) => {
    requireUser(request);
    const { session_id } = sessionQuery.parse(request.query);
    let q = app.db
      .selectFrom('academic_intakes as i')
      .innerJoin('academic_sessions as s', 's.id', 'i.academic_session_id')
      .select(['i.id', 'i.academic_session_id', 's.label as session_label', 'i.training_pattern', 'i.admission_start_date', 'i.admission_end_date', 'i.training_start_date', 'i.training_period_end_date', 'i.age_cutoff_date', 'i.prn_cutoff_date', 'i.no_transfer_from', 'i.status', 'i.source_order_reference'])
      .orderBy('s.session_year', 'desc');
    if (session_id) q = q.where('i.academic_session_id', '=', session_id);
    return { intakes: await q.execute() };
  });

  app.get('/masters/reservation-categories', async (request) => {
    requireUser(request);
    const { state_id } = stateQuery.parse(request.query);
    let q = app.db.selectFrom('reservation_categories').select(['id', 'state_id', 'code', 'name', 'sidh_category']).orderBy('code');
    if (state_id) q = q.where((eb) => eb.or([eb('state_id', 'is', null), eb('state_id', '=', state_id)]));
    return { categories: await q.execute() };
  });

  app.get('/masters/normative-fees', async (request) => {
    requireUser(request);
    const { state_id } = stateQuery.parse(request.query);
    let q = app.db.selectFrom('normative_fee_caps').selectAll().orderBy('effective_from', 'desc');
    if (state_id) q = q.where((eb) => eb.or([eb('state_id', 'is', null), eb('state_id', '=', state_id)]));
    const caps = await q.execute();
    const yearly = await app.db.selectFrom('normative_fee_yearly').selectAll().orderBy('fee_year').execute();
    const thisYear = Number(indianDate().slice(0, 4));
    return {
      normativeFees: caps.map((cap) => {
        const own = yearly.filter((y) => y.normative_fee_cap_id === cap.id);
        const limits = [thisYear, thisYear + 1].map((fee_year) => ({ fee_year, annual_fee: centsToMoney(normativeLimitCents(cap, own.find((y) => Number(y.fee_year) === fee_year)?.annual_fee, fee_year)) }));
        return { ...cap, yearly: own, limits };
      }),
    };
  });
}
