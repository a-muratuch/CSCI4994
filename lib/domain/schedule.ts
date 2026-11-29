import type { Day, Availability, Job } from "./types";
export const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
export function availabilityErrors(
  rows: Availability[],
): Partial<Record<Day, string>> {
  const errors: Partial<Record<Day, string>> = {};
  for (const day of days) {
    const matches = rows.filter((row) => row.day === day);
    const row = matches[0];
    if (matches.length !== 1) errors[day] = "Provide one entry for this day.";
    else if (
      row.available &&
      (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.start) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.end) ||
        row.end <= row.start)
    )
      errors[day] =
        "Enter valid times with end later than start. Overnight availability is not supported in this version.";
  }
  return errors;
}
export function validDate(date: string) {
  const parsed = new Date(date + "T12:00:00Z");
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}
export function validTime(time: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}
export function intervalError(
  date: string,
  start: string,
  end: string,
): string | undefined {
  if (!validDate(date) || !validTime(start) || !validTime(end))
    return "Enter a valid date and both times in Central Time.";
  if (end <= start)
    return "End must be later than start on the same day. Overnight intervals are unavailable.";
}
export function overlaps(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
) {
  return aStart < bEnd && bStart < aEnd;
}
/** The weekday of a civil date (YYYY-MM-DD). */
function dayOf(date: string): Day {
  return days[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7];
}
/**
 * Whether a job falls outside saved weekly availability on any day it
 * occupies, using the same rule as the database's slot check: available
 * every day of the span, from the start time on day one, and to the end time
 * on the delivery day when the crew does not drive back.
 */
export function outsideAvailability(
  job: Pick<Job, "date" | "start" | "end" | "endDate" | "returnDate">,
  availability: Availability[],
): boolean {
  const endDate = job.endDate ?? job.date;
  const lastDay = job.returnDate ?? endDate;
  for (
    let d = new Date(`${job.date}T12:00:00Z`);
    d.toISOString().slice(0, 10) <= lastDay;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const date = d.toISOString().slice(0, 10);
    const row = availability.find((item) => item.day === dayOf(date));
    if (!row?.available) return true;
    if (date === job.date && job.start < row.start) return true;
    if (!job.returnDate && date === endDate && job.end > row.end) return true;
  }
  return false;
}
