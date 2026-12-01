export type DateRange = { start_date?: string; end_date?: string };
const ranges = new Map<string, DateRange>();
export const todayRange = (): DateRange => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return { start_date: today, end_date: today };
};
export const getDateRange = (modulePath: string): DateRange => ({ ...(ranges.get(modulePath) ?? todayRange()) });
export const setDateRange = (modulePath: string, range: DateRange) => { ranges.set(modulePath, { ...range }); };
export const clearDateRanges = () => ranges.clear();
