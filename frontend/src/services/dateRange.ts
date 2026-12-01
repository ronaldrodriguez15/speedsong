export type DateRange = { start_date?: string; end_date?: string };
const ranges = new Map<string, DateRange>();
export const getDateRange = (modulePath: string): DateRange => ({ ...ranges.get(modulePath) });
export const setDateRange = (modulePath: string, range: DateRange) => { ranges.set(modulePath, { ...range }); };
export const clearDateRanges = () => ranges.clear();
