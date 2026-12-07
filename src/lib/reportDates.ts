export const REPORT_START_DATE = "2026-09-01";

export function clampReportStart(date: string): string {
  return date < REPORT_START_DATE ? REPORT_START_DATE : date;
}
