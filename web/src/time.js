// Every date and time in the app is shown in the crew time zone (Settings › General), so a routine's
// "next run", a checkpoint and a message all agree. App sets it once prefs load.
let crewTz;
export const setCrewTz = (tz) => {
  crewTz = tz || undefined;
};
const fmt = (ms, o) => {
  try {
    return new Date(ms).toLocaleString([], { ...o, timeZone: crewTz });
  } catch {
    return new Date(ms).toLocaleString([], o);
  }
};
// "Nov 29, 2:53 PM"
export const when = (ms) => fmt(ms, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// "Sat, Nov 29, 2:53 PM"
export const whenDay = (ms) => fmt(ms, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// "2:53 PM"
export const clock = (ms) => fmt(ms, { hour: 'numeric', minute: '2-digit' });
// "Nov 29, 2026"
export const day = (ms) => fmt(ms, { year: 'numeric', month: 'short', day: 'numeric' });
// "Saturday, November 29" for day dividers in a chat.
export const dayLong = (ms) => fmt(ms, { weekday: 'long', month: 'long', day: 'numeric' });
// "08:00" from a routine becomes "8:00 AM" (or the locale's 24-hour form).
export const hhmm = (s) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(s || ''));
  if (!m) return s;
  return new Date(Date.UTC(2000, 0, 1, +m[1], +m[2])).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
};
