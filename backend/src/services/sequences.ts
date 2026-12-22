import type { Tx } from '../db/index.js';

export type DocType = 'APPLICATION' | 'STUDENT' | 'PAYMENT' | 'RECEIPT' | 'WAIVER' | 'ADJUSTMENT' | 'REFUND' | 'REVERSAL' | 'CERTIFICATE';

/** Indian financial year key for a YYYY-MM-DD date, e.g. 2026-04-05 -> 2026-27. */
export function financialYear(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function docPrefix(docCode: string, misCode: string, date: string): string {
  return `${docCode}/${misCode}/${financialYear(date)}/`;
}

/**
 * Reserve the next gap-free number for an institute, document type and financial year.
 * The sequence row is locked with SELECT ... FOR UPDATE inside the posting transaction, so two
 * concurrent posts cannot receive the same number. Leave the row locked until commit.
 */
export async function nextDocumentNumber(
  tx: Tx,
  input: { orgId: number; instId: number; docType: DocType; prefix: string; date: string; padLength?: number },
): Promise<string> {
  const period = financialYear(input.date);
  const padLength = input.padLength ?? 6;
  await tx
    .insertInto('document_sequences')
    .ignore()
    .values({
      organization_id: input.orgId,
      institute_id: input.instId,
      doc_type: input.docType,
      period_key: period,
      prefix: input.prefix,
      last_number: 0,
      pad_length: padLength,
    })
    .execute();
  const row = await tx
    .selectFrom('document_sequences')
    .select(['prefix', 'last_number', 'pad_length'])
    .where('institute_id', '=', input.instId)
    .where('doc_type', '=', input.docType)
    .where('period_key', '=', period)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const next = Number(row.last_number) + 1;
  await tx
    .updateTable('document_sequences')
    .set({ last_number: next })
    .where('institute_id', '=', input.instId)
    .where('doc_type', '=', input.docType)
    .where('period_key', '=', period)
    .execute();
  return `${row.prefix}${String(next).padStart(row.pad_length, '0')}`;
}
