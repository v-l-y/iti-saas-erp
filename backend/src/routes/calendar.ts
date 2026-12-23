import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { requirePlatformAdmin, requireUser } from '../auth/context.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { id, isoDate } from './params.js';

const eventFields = {
  academic_intake_id: id,
  course_year: z.union([z.literal(1), z.literal(2)]).nullable().default(null),
  event_type: z.enum(['EXAM_FORM', 'CBT_EXAM', 'PRACTICAL_EXAM', 'RESULT', 'HOLIDAY', 'OTHER']),
  title: z.string().trim().min(2).max(150),
  start_date: isoDate,
  end_date: isoDate.nullable().default(null),
  source_order_reference: z.string().trim().min(3).max(255),
};
export const calendarEventBody = z.object(eventFields).strict();

const eventParams = z.object({ eventId: id });
const calendarQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });

type CalendarKind =
  | 'ADMISSION_START' | 'ADMISSION_END' | 'TRAINING_START' | 'TRAINING_END' | 'VERIFICATION_START' | 'PRN_CUTOFF'
  | 'ELIGIBILITY_ENTRY' | 'AITT_EXAM' | z.infer<typeof calendarEventBody>['event_type'];

interface CalendarDate {
  kind: CalendarKind;
  /** Session, exam cycle or the title of the event. */
  title: string;
  training_pattern: string;
  course_year: number | null;
  start_date: string;
  end_date: string | null;
  source_order_reference: string | null;
}

const INTAKE_DATES = {
  admission_start_date: 'ADMISSION_START', admission_end_date: 'ADMISSION_END', training_start_date: 'TRAINING_START',
  training_period_end_date: 'TRAINING_END', verification_start_date: 'VERIFICATION_START', prn_cutoff_date: 'PRN_CUTOFF',
} as const satisfies Record<string, CalendarKind>;

export function registerCalendarRoutes(app: FastifyInstance): void {
  /** Dates that matter to every ITI: from the intakes, the exam cycles and the events entered for an intake. */
  app.get('/masters/calendar', async (request) => {
    requireUser(request);
    const query = calendarQuery.parse(request.query);
    const from = query.from ?? indianDate();
    const to = query.to ?? new Date(Date.parse(`${from}T00:00:00Z`) + 120 * 86_400_000).toISOString().slice(0, 10);
    if (from > to) throw new AppError(422, 'INVALID_DATE_RANGE', 'The end date is before the start date');
    const [intakes, cycles, events] = await Promise.all([
      app.db.selectFrom('academic_intakes as n').innerJoin('academic_sessions as y', 'y.id', 'n.academic_session_id')
        .select(['y.label', 'n.training_pattern', 'n.source_order_reference', 'n.admission_start_date', 'n.admission_end_date', 'n.training_start_date', 'n.training_period_end_date', 'n.verification_start_date', 'n.prn_cutoff_date'])
        .execute(),
      app.db.selectFrom('exam_cycles').select(['name', 'training_pattern', 'eligibility_entry_start', 'eligibility_entry_end', 'exam_start_date', 'exam_end_date', 'source_order_reference']).execute(),
      app.db.selectFrom('academic_calendar_events as v').innerJoin('academic_intakes as n', 'n.id', 'v.academic_intake_id').select(['v.event_type', 'v.title', 'v.course_year', 'v.start_date', 'v.end_date', 'v.source_order_reference', 'n.training_pattern']).execute(),
    ]);
    const dates: CalendarDate[] = [];
    for (const n of intakes) {
      const base = { title: n.label, training_pattern: n.training_pattern, course_year: null, end_date: null, source_order_reference: n.source_order_reference };
      for (const [column, kind] of Object.entries(INTAKE_DATES) as [keyof typeof INTAKE_DATES, CalendarKind][]) {
        const date = n[column];
        if (date) dates.push({ ...base, kind, start_date: date });
      }
    }
    for (const c of cycles) {
      const base = { title: c.name, training_pattern: c.training_pattern, course_year: null, source_order_reference: c.source_order_reference };
      dates.push({ ...base, kind: 'ELIGIBILITY_ENTRY', start_date: c.eligibility_entry_start, end_date: c.eligibility_entry_end });
      if (c.exam_start_date) dates.push({ ...base, kind: 'AITT_EXAM', start_date: c.exam_start_date, end_date: c.exam_end_date });
    }
    for (const { event_type, ...e } of events) dates.push({ ...e, kind: event_type });
    return {
      from, to,
      dates: dates.filter((d) => d.start_date <= to && (d.end_date ?? d.start_date) >= from)
        .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.title.localeCompare(b.title)),
    };
  });

  app.get('/platform/calendar-events', async (request) => {
    requirePlatformAdmin(request);
    const events = await app.db.selectFrom('academic_calendar_events as v')
      .innerJoin('academic_intakes as n', 'n.id', 'v.academic_intake_id').innerJoin('academic_sessions as y', 'y.id', 'n.academic_session_id')
      .selectAll('v').select(['y.label as session_label', 'n.training_pattern']).orderBy('v.start_date', 'desc').orderBy('v.id', 'desc').execute();
    return { events };
  });

  const assertEvent = async (body: z.infer<typeof calendarEventBody>) => {
    if (body.end_date && body.end_date < body.start_date) throw new AppError(422, 'INVALID_DATE_RANGE', 'The end date is before the start date');
    const intake = await app.db.selectFrom('academic_intakes').select('id').where('id', '=', body.academic_intake_id).executeTakeFirst();
    if (!intake) throw notFound('Academic intake');
  };

  app.post('/platform/calendar-events', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = calendarEventBody.parse(request.body);
    await assertEvent(body);
    const eventId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('academic_calendar_events').values(body).executeTakeFirstOrThrow());
      await audit(tx, request, { action: 'CALENDAR_EVENT_CREATED', entityType: 'academic_calendar_event', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ eventId });
  });

  app.put('/platform/calendar-events/:eventId', async (request) => {
    requirePlatformAdmin(request);
    const { eventId } = eventParams.parse(request.params);
    const body = calendarEventBody.parse(request.body);
    await assertEvent(body);
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('academic_calendar_events').selectAll().where('id', '=', eventId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Calendar event');
      await tx.updateTable('academic_calendar_events').set(body).where('id', '=', eventId).execute();
      await audit(tx, request, { action: 'CALENDAR_EVENT_UPDATED', entityType: 'academic_calendar_event', entityId: eventId, oldData: before, newData: body });
    });
    return { ok: true };
  });

  app.delete('/platform/calendar-events/:eventId', async (request) => {
    requirePlatformAdmin(request);
    const { eventId } = eventParams.parse(request.params);
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('academic_calendar_events').selectAll().where('id', '=', eventId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Calendar event');
      await tx.deleteFrom('academic_calendar_events').where('id', '=', eventId).execute();
      await audit(tx, request, { action: 'CALENDAR_EVENT_DELETED', entityType: 'academic_calendar_event', entityId: eventId, oldData: before });
    });
    return { ok: true };
  });
}
