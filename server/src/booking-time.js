const SLOT_INTERVAL_MINUTES = 15;
const SLOT_INTERVAL_MS = SLOT_INTERVAL_MINUTES * 60 * 1000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

function dateParts(date) {
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  if (
    value.getUTCFullYear() !== year ||
    value.getUTCMonth() !== month - 1 ||
    value.getUTCDate() !== day
  ) return null;
  return { year, month, day };
}

function timeParts(time) {
  if (typeof time !== 'string') return null;
  const match = TIME_PATTERN.exec(time);
  return match ? {
    hour: Number(match[1]),
    minute: Number(match[2]),
    second: Number(match[3] || 0),
  } : null;
}

function formatter(timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

export function isValidTimeZone(value) {
  if (typeof value !== 'string' || value.length > 80) return false;
  try {
    formatter(value).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isValidBookingDate(value) {
  return dateParts(value) !== null;
}

export function bookingConfigurationError({
  bookingConstraints,
  durationValue,
  durationUnit,
  availability,
  pricingType,
  price,
}) {
  if (bookingConstraints?.bookingEnabled !== true) return null;
  const bufferMinutes = Number(bookingConstraints.bufferMinutes ?? 0);
  const bookingWindowDays = Number(bookingConstraints.bookingWindowDays ?? 60);
  if (!isValidTimeZone(bookingConstraints.timeZone)) {
    return 'Enter a valid IANA provider time zone to enable booking.';
  }
  if (!Number.isInteger(bufferMinutes) || bufferMinutes < 0 || bufferMinutes > 240) {
    return 'Booking buffer must be a whole number from 0 to 240 minutes.';
  }
  if (!Number.isInteger(bookingWindowDays) || bookingWindowDays < 1 || bookingWindowDays > 365) {
    return 'Booking window must be a whole number from 1 to 365 days.';
  }
  if (!Number.isFinite(Number(durationValue)) || Number(durationValue) <= 0 ||
      !['minutes', 'hours', 'days'].includes(durationUnit)) {
    return 'A positive fixed service duration is required for direct bookings.';
  }
  if (!availability?.some((slot) => !slot.isUnavailable)) {
    return 'Add at least one weekly availability window before enabling bookings.';
  }
  if (!['fixed', 'per_visit', 'hourly'].includes(pricingType) ||
      price === null || price === undefined || !Number.isFinite(Number(price))) {
    return 'Use a fixed, per-visit, or hourly price for direct bookings. Quote-only services should use enquiries.';
  }
  return null;
}

export function localPartsAt(instant, timeZone) {
  const parts = formatter(timeZone).formatToParts(instant);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function matchesLocalParts(instant, expected, timeZone) {
  const actual = localPartsAt(instant, timeZone);
  return Object.keys(expected).every((key) => actual[key] === expected[key]);
}

export function localDateTimeToUtc(date, time, timeZone) {
  const dateValues = dateParts(date);
  const timeValues = timeParts(time);
  if (!dateValues || !timeValues || !isValidTimeZone(timeZone)) return null;

  const expected = { ...dateValues, ...timeValues };
  const nominal = Date.UTC(
    expected.year,
    expected.month - 1,
    expected.day,
    expected.hour,
    expected.minute,
    expected.second
  );
  const offsets = new Set();
  for (let hours = -36; hours <= 36; hours += 6) {
    const sample = new Date(Math.floor((nominal + hours * 60 * 60 * 1000) / 1000) * 1000);
    const local = localPartsAt(sample, timeZone);
    offsets.add(Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second
    ) - sample.getTime());
  }
  const matches = [...offsets]
    .map((offset) => new Date(nominal - offset))
    .filter((candidate) => matchesLocalParts(candidate, expected, timeZone))
    .sort((left, right) => left.getTime() - right.getTime());

  if (matches.length !== 1) return null;
  return matches[0];
}

export function utcToLocalDateTime(instant, timeZone) {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime()) || !isValidTimeZone(timeZone)) return null;
  const local = localPartsAt(date, timeZone);
  return {
    date: [
      String(local.year).padStart(4, '0'),
      String(local.month).padStart(2, '0'),
      String(local.day).padStart(2, '0'),
    ].join('-'),
    time: `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`,
  };
}

export function utcSqlDateTime(date) {
  return date.toISOString().replace('T', ' ').replace('Z', '').slice(0, 23);
}

export function readUtcDateTime(value) {
  if (value instanceof Date) return value;
  if (typeof value !== 'string') return null;
  const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function slotClaimStarts(start, busyUntil) {
  const startMs = start.getTime();
  const endMs = busyUntil.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const first = Math.floor(startMs / SLOT_INTERVAL_MS) * SLOT_INTERVAL_MS;
  const end = Math.ceil(endMs / SLOT_INTERVAL_MS) * SLOT_INTERVAL_MS;
  const claims = [];
  for (let value = first; value < end; value += SLOT_INTERVAL_MS) {
    claims.push(new Date(value));
  }
  return claims;
}

export function bookingSlotIntervalMinutes() {
  return SLOT_INTERVAL_MINUTES;
}
