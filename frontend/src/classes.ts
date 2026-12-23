import { computed, ref } from 'vue';
import { api } from './api';
import type { AttendanceCourseYear } from './api/types';
import { indianToday } from './format';
import { t } from './i18n';
import { useAuthStore } from './stores/auth';

/** The batch years of the active institute, for choosing a class; starts at the one in training. */
export function useClasses() {
  const auth = useAuthStore();
  const courseYears = ref<AttendanceCourseYear[]>([]);
  const courseYearId = ref<number | null>(null);
  const courseYearOptions = computed(() => courseYears.value.map((y) => ({ value: y.id, label: `${y.batch_code} · ${y.trade_name} · ${t('Year {n}', { n: y.course_year })} · ${y.session_label}` })));

  async function loadClasses(): Promise<void> {
    courseYears.value = [];
    courseYearId.value = null;
    const [orgId, instId] = [auth.activeOrgId, auth.activeInstituteId];
    if (!orgId || instId === null) return;
    const result = await api.listAttendanceCourseYears(orgId, instId);
    // The institute may have been changed in the header meanwhile.
    if (orgId !== auth.activeOrgId || instId !== auth.activeInstituteId) return;
    const today = indianToday();
    courseYears.value = result.courseYears;
    courseYearId.value = (result.courseYears.find((y) => y.training_start_date <= today && y.expected_end_date >= today) ?? result.courseYears[0])?.id ?? null;
  }
  return { courseYears, courseYearId, courseYearOptions, loadClasses };
}
