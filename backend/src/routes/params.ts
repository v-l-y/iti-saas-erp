import { z } from 'zod';

export const id = z.coerce.number().int().positive();
export const orgParams = z.object({ orgId: id });
export const instParams = z.object({ orgId: id, instId: id });
export const courseYearParams = z.object({ orgId: id, instId: id, courseYearId: id });

export const pin = z.string().regex(/^[0-9]{6}$/, 'PIN code must be 6 digits');
export const mobile = z.string().regex(/^[1-9][0-9]{9}$/, 'Mobile must be 10 digits without +91 or 0');
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'Not a real calendar date');

/** Strip undefined keys so partial updates only touch the fields that were sent. */
export function defined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}
