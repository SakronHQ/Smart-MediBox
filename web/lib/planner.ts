export const sessions = ["Morning", "Noon", "Night", "Custom"] as const;
export const meals = ["Not specified", "Before food", "With food", "After food"] as const;
export type Session = typeof sessions[number];
export type Meal = typeof meals[number];
export type Slot = { id: string; time: string; session: Session; days: number[] };
export type Medicine = {
  id: string; name: string; dosage: string; meal: Meal; notes: string; enabled: boolean;
  start: string; end: string; slots: Slot[]; updated: string;
};
export type Status = "Scheduled" | "Taken" | "Missed" | "Ringing" | "Silenced";
export type Dose = { id: string; medicine: string; name: string; dosage: string; meal: Meal; session: Session; at: string; status: Status; recorded?: string };
export type Book = { medicines: Medicine[]; events: Dose[]; checked: number; lastSeen?: string | null; version?:number; appliedVersion?:number };
export const blankSlot = (): Slot => ({ id: crypto.randomUUID(), time: "08:00", session: "Morning", days: [0,1,2,3,4,5,6] });
export function dayKey(ms: number) { return new Date(ms + 6 * 3600000).toISOString().slice(0,10); }
export function shift(day: string, count: number) { return new Date(Date.parse(day + "T00:00:00Z") + count * 86400000).toISOString().slice(0,10); }
export function timeText(at: string) { return new Date(at).toLocaleTimeString("en-US",{timeZone:"Asia/Dhaka",hour:"numeric",minute:"2-digit"}); }
export function dateText(day: string, long = false) {
  return new Date(day + "T12:00:00Z").toLocaleDateString("en-GB",{timeZone:"Asia/Dhaka", weekday: long ? "long" : "short", day:"numeric", month: long ? "long" : "short"});
}
export function occurrences(m: Medicine, day: string): Dose[] {
  if (!m.enabled || day < m.start || (m.end && day > m.end)) return [];
  const weekday = new Date(day + "T12:00:00Z").getUTCDay();
  return m.slots.filter(s=>s.days.includes(weekday)).map(s=>{
    const at = new Date(day + "T" + s.time + ":00+06:00").toISOString();
    return {id:[m.id,s.id,at].join("/"), medicine:m.id, name:m.name, dosage:m.dosage, meal:m.meal, session:s.session, at, status:"Scheduled"};
  });
}
export function daily(book: Book, day: string, now: number) {
  const doses = book.medicines.flatMap(m=>occurrences(m,day)).filter(d=>Date.parse(d.at)>=now);
  return [...book.events.filter(d=>dayKey(Date.parse(d.at))===day), ...doses.filter(d=>!book.events.some(e=>e.id===d.id))].sort((a,b)=>a.at.localeCompare(b.at));
}
export function upcoming(book: Book, now: number) {
  const today = dayKey(now);
  let next: Dose | undefined;
  for (const m of book.medicines) {
    if (!m.enabled) continue;
    const first = m.start > today ? m.start : today;
    for (let i=0;i<=7;i++) {
      const day = shift(first,i);
      if (m.end && day>m.end) break;
      const found = occurrences(m,day).filter(d=>Date.parse(d.at)>now).sort((a,b)=>a.at.localeCompare(b.at))[0];
      if (found) { if (!next || found.at<next.at) next=found; break; }
    }
  }
  return next;
}
// Snapshot elapsed schedule entries before changing the plan, including after the browser was closed.
export function capture(book: Book, now: number) {
  if (now <= book.checked) return;
  const ids = new Set(book.events.map(d=>d.id));
  const today = dayKey(now);
  for (const m of book.medicines) {
    if (!m.enabled) continue;
    const first = dayKey(book.checked);
    const last = m.end && m.end < today ? m.end : today;
    for (let day = first > m.start ? first : m.start; day <= last; day=shift(day,1)) {
      for (const dose of occurrences(m,day)) {
        const due = Date.parse(dose.at);
        if (due > book.checked && due <= now && !ids.has(dose.id)) {book.events.push(dose); ids.add(dose.id);}
      }
    }
  }
  book.checked = now;
}
export function validate(m: Medicine) {
  if (!m.name.trim() || !m.dosage.trim()) throw Error("Enter a medicine name and dosage.");
  if (!m.start || (m.end && m.end<m.start)) throw Error("The end date must be on or after the start date.");
  if (!m.slots.length) throw Error("Add at least one reminder time.");
  const keys = new Set<string>();
  for (const slot of m.slots) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time) || !slot.days.length) throw Error("Choose a time and at least one day for each reminder.");
    for (const day of slot.days) {
      const key = day + "/" + slot.time;
      if (keys.has(key)) throw Error("Two reminders overlap on the same day and time.");
      keys.add(key);
    }
  }
}
export function deviceIssue(medicines: Medicine[]) {
  const enc = new TextEncoder();
  const slots = medicines.filter(m => m.enabled).flatMap(m => m.slots.map(() => m));
  return slots.length > 8 || slots.some(m => enc.encode(m.name).length > 40 || enc.encode(m.dosage).length > 24)
    ? "Device limit: 8 active times, 40-byte names and 24-byte dosages" : null;
}
