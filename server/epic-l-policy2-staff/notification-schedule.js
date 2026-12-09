'use strict';

const { evaluateBusinessHours } = require('../../scripts/lib/epic-l-policy2/support-safety');
const { schedule } = require('../../data/epic-l-policy2-b10d-notification-decisions.json');
const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: schedule.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dateParts = (instant) => Object.fromEntries(localDate.formatToParts(instant).map(({ type, value }) => [type, value]));
const key = ({ year, month, day }) => [year, month, day].join('-');

function businessOpen(instant, holidays = schedule.holidayCalendar) {
  return evaluateBusinessHours(instant, schedule).withinSchedule && !holidays.includes(key(dateParts(instant)));
}

function staffEligibleAt(instant, urgent, holidays = schedule.holidayCalendar) {
  const at = new Date(instant);
  if (!Number.isFinite(at.getTime())) throw new TypeError('Invalid notification timestamp');
  if (urgent || businessOpen(at, holidays)) return Math.floor(at.getTime() / 1000);
  const { year, month, day } = dateParts(at);
  const localDay = new Date(Date.UTC(+year, +month - 1, +day));
  for (let i = 0; i <= 366; i++) {
    const calendar = new Date(localDay.getTime() + i * 86400000);
    if ([0, 6].includes(calendar.getUTCDay()) || holidays.includes(calendar.toISOString().slice(0, 10))) continue;
    // Chicago's only relevant offsets at 09:00 are UTC−05 and UTC−06.
    for (const hour of [14, 15]) {
      const opening = new Date(calendar.getTime() + hour * 3600000);
      if (opening > at && evaluateBusinessHours(opening, schedule).localTime === schedule.start) return opening.getTime() / 1000;
    }
  }
  throw new Error('No business opening in the configured calendar');
}

module.exports = { businessOpen, staffEligibleAt };
