export function shiftDate(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekDates(selectedDate, today) {
  const endDate = selectedDate === today ? shiftDate(today, -1) : selectedDate;
  return Array.from({ length: 7 }, (_, index) => shiftDate(endDate, index - 6));
}
