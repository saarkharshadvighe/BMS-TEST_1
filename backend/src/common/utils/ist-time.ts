/**
 * Canonical Indian Standard Time (Asia/Kolkata, UTC+05:30) helpers.
 * Never depends on server OS timezone.
 */

const IST_OFFSET_MS = 330 * 60 * 1000;

export function toIstShiftedDate(utcDate: Date | number): Date {
  const ms = typeof utcDate === 'number' ? utcDate : utcDate.getTime();
  return new Date(ms + IST_OFFSET_MS);
}

/**
 * Returns IST minute bucket key "YYYY-MM-DD HH:MM" for a UTC timestamp.
 */
export function getIstMinuteBucket(utcDate: Date | number): string {
  const d = toIstShiftedDate(utcDate);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

/**
 * Returns the UTC Date representing 00:00:00.000 IST of the calendar day
 * `daysAgo` (0 = today 00:00 IST, 1 = yesterday 00:00 IST).
 */
export function getIstDayStartUtc(nowUtc: Date | number, daysAgo = 0): Date {
  const shifted = toIstShiftedDate(nowUtc);
  const istMidnightMs = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() - daysAgo,
    0,
    0,
    0,
    0,
  );
  return new Date(istMidnightMs - IST_OFFSET_MS);
}

/**
 * Formats a UTC timestamp in IST 12-hour format: "hh:mm:ss a" (e.g. "12:00:00 AM", "03:45:20 PM").
 */
export function formatIstTime12h(utcDate: Date | number): string {
  const d = toIstShiftedDate(utcDate);
  const h24 = d.getUTCHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${String(h12).padStart(2, '0')}:${mm}:${ss} ${ampm}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a UTC timestamp in IST: "dd MMM yyyy, hh:mm:ss a" (e.g. "22 Dec 2026, 03:45:20 PM").
 */
export function formatIstDateTime12h(utcDate: Date | number): string {
  const d = toIstShiftedDate(utcDate);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd} ${mon} ${yyyy}, ${formatIstTime12h(utcDate)}`;
}
