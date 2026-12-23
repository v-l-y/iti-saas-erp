import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { indianDate } from '../dates.js';
import { AppError } from '../errors.js';
import { applyAdvance, centsToMoney, chargeBalances, moneyToCents, postLedger } from '../services/fees.js';
import { docPrefix, nextDocumentNumber } from '../services/sequences.js';
import { accountCreditCents } from './fee-approvals.js';
import { addDueUpdate, getInstitute, loadFeeAccount } from './fees-shared.js';
import { id } from './params.js';

export const settlementBody = z.object({
  refund_method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']),
  reason: z.string().trim().min(2).max(1000).optional(),
});

const settlementParams = z.object({ orgId: id, instId: id, accountId: id });

type BlockedCode = 'TRAINING_NOT_ENDED' | 'OPEN_REFUND_EXISTS' | 'NOTHING_TO_SETTLE';
const blockedErrors: Record<BlockedCode, () => AppError> = {
  TRAINING_NOT_ENDED: () => new AppError(422, 'TRAINING_NOT_ENDED', 'Settle the fee account after the trainee has left or the training period is over'),
  OPEN_REFUND_EXISTS: () => new AppError(422, 'OPEN_REFUND_EXISTS', 'Pay or cancel the open refund of this fee account first'),
  NOTHING_TO_SETTLE: () => new AppError(422, 'NOTHING_TO_SETTLE', 'There is nothing to refund on this fee account'),
};

/**
 * Refund rule:
 * - FULL: the enrollment ended before Year 1 training started, so every charge is cancelled and all
 *   the money paid goes back.
 * - REFUNDABLE_HEADS: training had started, so only refundable fee heads (caution money) are given
 *   back, less any unpaid dues.
 * - NOT_REFUNDABLE: a government ITI of a State that returns caution money only after completion of
 *   the training (Delhi), and the trainee left earlier. Only money above the dues goes back.
 * Waived amounts were never paid, so they are never refunded. Money above the dues always goes back.
 */
async function settlementPlan(db: Database | Tx, instId: number, accountId: number, lock = false) {
  // Dates are compared as Indian dates; timestamps are stored in UTC.
  const training = await db
    .selectFrom('student_fee_accounts as a')
    .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
    .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'e.batch_id').onRef('b.institute_id', '=', 'e.institute_id'))
    .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
    .innerJoin('institutes as inst', 'inst.id', 'a.institute_id')
    .leftJoin('state_admission_policies as pol', 'pol.state_id', 'inst.state_id')
    .leftJoin('batch_course_years as y1', (j) => j.onRef('y1.batch_id', '=', 'b.id').onRef('y1.institute_id', '=', 'b.institute_id').on('y1.course_year', '=', 1))
    .leftJoin('batch_course_years as y2', (j) => j.onRef('y2.batch_id', '=', 'b.id').onRef('y2.institute_id', '=', 'b.institute_id').on('y2.course_year', '=', 2))
    .select([
      'e.status', 'inst.ownership', 'pol.caution_money_rule', 'y2.id as year2_id', 'y2.expected_end_date as year2_end', 'y1.expected_end_date as year1_end',
      'i.training_period_end_date as intake_end',
      sql<string>`DATE_FORMAT(COALESCE(y1.training_start_date, i.training_start_date), '%Y-%m-%d')`.as('start_date'),
      sql<string | null>`DATE_FORMAT(DATE_ADD(e.ended_at, INTERVAL 330 MINUTE), '%Y-%m-%d')`.as('ended_on'),
      sql<string>`DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE), '%Y-%m-%d')`.as('today'),
    ])
    .where('a.institute_id', '=', instId)
    .where('a.id', '=', accountId)
    .executeTakeFirstOrThrow();

  // A 2-year batch has no end date until its Year 2 is confirmed.
  const trainingEnd = training.year2_id !== null ? training.year2_end : (training.year1_end ?? training.intake_end);
  const live = ['PROVISIONAL', 'ACTIVE'].includes(training.status);
  const ended = live ? training.status === 'ACTIVE' && trainingEnd !== null && trainingEnd < training.today : true;
  const onlyAfterCompletion = training.ownership === 'GOVT' && training.caution_money_rule === 'AFTER_COMPLETION' && !live && training.status !== 'COMPLETED';
  const rule = training.ended_on !== null && training.ended_on < training.start_date ? 'FULL' as const
    : onlyAfterCompletion ? 'NOT_REFUNDABLE' as const : 'REFUNDABLE_HEADS' as const;

  const balances = await chargeBalances(db, instId, accountId, lock);
  const charges = await db
    .selectFrom('student_fee_charges as c')
    .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
    .select(['c.id', 'c.course_year', 'c.description', 'fh.head_code', 'fh.head_name', 'fh.is_refundable'])
    .where('c.institute_id', '=', instId)
    .where('c.student_fee_account_id', '=', accountId)
    .execute();
  const byId = new Map(charges.map((c) => [Number(c.id), c]));
  const lines = balances
    .filter((b) => b.netCents > 0 && (rule === 'FULL' || (rule === 'REFUNDABLE_HEADS' && Boolean(byId.get(b.chargeId)!.is_refundable))))
    .map((b) => ({ chargeId: b.chargeId, creditCents: b.netCents, charge: byId.get(b.chargeId)! }));

  const openRefund = await db
    .selectFrom('fee_refunds')
    .select(['id', 'refund_number', 'amount', 'status'])
    .where('institute_id', '=', instId)
    .where('student_fee_account_id', '=', accountId)
    .where('status', 'in', ['PENDING', 'APPROVED'])
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();

  const balanceCents = -(await accountCreditCents(db, instId, accountId));
  const afterCents = balanceCents - lines.reduce((sum, l) => sum + l.creditCents, 0);
  let blocked: BlockedCode | null = null;
  if (!ended) blocked = 'TRAINING_NOT_ENDED';
  else if (openRefund) blocked = 'OPEN_REFUND_EXISTS';
  else if (lines.length === 0 && afterCents >= 0) blocked = 'NOTHING_TO_SETTLE';
  return {
    rule, blocked, lines, openRefund: openRefund ?? null, balanceCents,
    refundCents: Math.max(0, -afterCents), dueCents: Math.max(0, afterCents),
    trainingStartDate: training.start_date, endedOn: training.ended_on,
  };
}

/**
 * Money that paid a cancelled charge now pays the other dues. Only as much as those dues need is
 * moved, so head-wise collection keeps showing the rest where it was received.
 */
async function moveMoneyToDues(tx: Tx, input: { orgId: number; instId: number; accountId: number; cancelledChargeIds: number[] }): Promise<void> {
  const { instId, accountId, cancelledChargeIds } = input;
  if (cancelledChargeIds.length === 0) return;
  const allocations = await tx
    .selectFrom('fee_payments as p')
    .leftJoin('fee_payment_allocations as fpa', (j) => j.onRef('fpa.fee_payment_id', '=', 'p.id').onRef('fpa.institute_id', '=', 'p.institute_id'))
    .select(['p.id as payment_id', 'p.amount', 'fpa.id', 'fpa.student_fee_charge_id', 'fpa.allocated_amount'])
    .where('p.institute_id', '=', instId)
    .where('p.student_fee_account_id', '=', accountId)
    .where('p.status', '=', 'POSTED')
    .orderBy('fpa.id')
    .execute();
  const paid = [...new Map(allocations.map((a) => [Number(a.payment_id), moneyToCents(a.amount)])).values()].reduce((sum, c) => sum + c, 0);
  const allocated = allocations.reduce((sum, a) => sum + moneyToCents(a.allocated_amount ?? '0.00'), 0);
  const outstanding = (await chargeBalances(tx, instId, accountId, true)).reduce((sum, b) => sum + b.outstandingCents, 0);
  let needed = outstanding - (paid - allocated);
  for (const row of allocations) {
    if (needed <= 0) break;
    if (row.id === null || !cancelledChargeIds.includes(Number(row.student_fee_charge_id))) continue;
    const held = moneyToCents(row.allocated_amount!);
    const take = Math.min(held, needed);
    if (take === held) {
      await tx.deleteFrom('fee_payment_allocations').where('institute_id', '=', instId).where('id', '=', row.id).execute();
    } else {
      await tx.updateTable('fee_payment_allocations').set({ allocated_amount: centsToMoney(held - take) }).where('institute_id', '=', instId).where('id', '=', row.id).execute();
    }
    needed -= take;
  }
  await applyAdvance(tx, input);
}

export function registerFeeSettlementRoutes(app: FastifyInstance): void {
  app.get('/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement', async (request) => {
    const { orgId, instId, accountId } = settlementParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    await loadFeeAccount(app.db, orgId, instId, accountId);
    const plan = await settlementPlan(app.db, instId, accountId);
    return {
      settlement: {
        rule: plan.rule,
        blocked_code: plan.blocked,
        training_start_date: plan.trainingStartDate,
        ended_on: plan.endedOn,
        balance: centsToMoney(plan.balanceCents),
        refund_amount: centsToMoney(plan.refundCents),
        due_amount: centsToMoney(plan.dueCents),
        open_refund: plan.openRefund,
        lines: plan.lines.map((l) => ({
          charge_id: l.chargeId, course_year: l.charge.course_year, description: l.charge.description,
          head_code: l.charge.head_code, head_name: l.charge.head_name, credit_amount: centsToMoney(l.creditCents),
        })),
      },
    };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement', async (request, reply) => {
    const { orgId, instId, accountId } = settlementParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = settlementBody.parse(request.body);
    const result = await inTransaction(app.db, async (tx) => {
      const account = await loadFeeAccount(tx, orgId, instId, accountId, true);
      const plan = await settlementPlan(tx, instId, accountId, true);
      if (plan.blocked) throw blockedErrors[plan.blocked]();

      const inst = await getInstitute(tx, orgId, instId);
      const date = indianDate();
      const ruleText = plan.rule === 'FULL' ? 'left before training started' : plan.rule === 'NOT_REFUNDABLE' ? 'money above the dues' : 'refundable fee head';
      for (const line of plan.lines) {
        const amount = centsToMoney(line.creditCents);
        const adjustmentNumber = await nextDocumentNumber(tx, {
          orgId, instId, docType: 'ADJUSTMENT', prefix: docPrefix('ADJ', inst.mis_code, date), date,
        });
        const adjustmentId = insertedId(
          await tx
            .insertInto('student_fee_charge_adjustments')
            .values({
              organization_id: orgId,
              institute_id: instId,
              student_fee_charge_id: line.chargeId,
              adjustment_number: adjustmentNumber,
              adjustment_type: 'CREDIT',
              amount,
              reason: `Settlement: ${ruleText}`,
              status: 'APPROVED',
              requested_by: user.id,
              decided_by: user.id,
              decided_at: sql<Date>`UTC_TIMESTAMP()`,
              decision_reason: body.reason ?? null,
            })
            .executeTakeFirstOrThrow(),
        );
        await postLedger(tx, {
          orgId, instId, accountId, entryType: 'ADJUSTMENT', sourceType: 'ADJUSTMENT', sourceId: adjustmentId,
          credit: amount, narration: `Settlement ${adjustmentNumber} (${line.charge.head_code})`, postedBy: user.id,
        });
      }
      await moveMoneyToDues(tx, { orgId, instId, accountId, cancelledChargeIds: plan.lines.map((l) => l.chargeId) });

      let refundId: number | null = null;
      if (plan.refundCents > 0) {
        const refundNumber = await nextDocumentNumber(tx, {
          orgId, instId, docType: 'REFUND', prefix: docPrefix('RFD', inst.mis_code, date), date,
        });
        refundId = insertedId(
          await tx
            .insertInto('fee_refunds')
            .values({
              organization_id: orgId,
              institute_id: instId,
              student_fee_account_id: accountId,
              refund_number: refundNumber,
              amount: centsToMoney(plan.refundCents),
              refund_method: body.refund_method,
              reference_number: null,
              reason: body.reason ?? `Settlement: ${ruleText}`,
              status: 'APPROVED',
              requested_by: user.id,
              decided_by: user.id,
              decided_at: sql<Date>`UTC_TIMESTAMP()`,
            })
            .executeTakeFirstOrThrow(),
        );
      }
      await addDueUpdate(tx, {
        orgId, instId, accountId, previousDueDate: account.next_due_date, nextDueDate: account.next_due_date,
        changeSource: 'SETTLEMENT', reason: 'Fee account settled', updatedBy: user.id,
      });
      const amounts = { refund_amount: centsToMoney(plan.refundCents), due_amount: centsToMoney(plan.dueCents) };
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_ACCOUNT_SETTLED', entityType: 'student_fee_account', entityId: accountId,
        oldData: { balance: centsToMoney(plan.balanceCents) },
        newData: {
          rule: plan.rule, ...amounts, fee_refund_id: refundId, reason: body.reason ?? null,
          credits: plan.lines.map((l) => ({ charge_id: l.chargeId, amount: centsToMoney(l.creditCents) })),
        },
      });
      return { feeRefundId: refundId, ...amounts };
    });
    return reply.status(201).send(result);
  });
}
