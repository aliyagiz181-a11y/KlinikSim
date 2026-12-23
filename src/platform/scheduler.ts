// src/platform/scheduler.ts

const MIN_SPACING_MS = 60 * 60 * 1000; // 60 dakika
const LEAD_BUFFER_MS = 5 * 60 * 1000; // Şu andan en az 5 dk sonrası

interface ParsedHHMM {
  hours: number;
  minutes: number;
}

export function parseHHMM(value: string, fallback: ParsedHHMM): ParsedHHMM {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return fallback;
  }
  return { hours, minutes };
}

function makeDayTimestamp(base: Date, dayOffset: number, time: ParsedHHMM): number {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, time.hours, time.minutes, 0, 0);
  return d.getTime();
}

/**
 * [windowStart, windowEnd] aralığında birbirine en az `minSpacingMs` mesafeli `count` adet
 * rastgele zaman damgası üretir (artan sırada).
 */
function sampleSpacedTimestamps(
  windowStart: number,
  windowEnd: number,
  count: number,
  minSpacingMs: number,
): number[] {
  if (count <= 0 || windowEnd <= windowStart) return [];

  const requiredSpan = (count - 1) * minSpacingMs;
  const slack = windowEnd - windowStart - requiredSpan;
  if (slack < 0) return [];

  const offsets: number[] = [];
  for (let i = 0; i < count; i++) {
    offsets.push(Math.floor(Math.random() * (slack + 1)));
  }
  offsets.sort((a, b) => a - b);

  return offsets.map((offset, idx) => windowStart + offset + idx * minSpacingMs);
}

/**
 * Aktif saat aralığında birbirine en az 60 dk mesafeli rastgele bildirim zaman damgaları üretir.
 * Bugün kalan süre tüm hedefe yetmiyorsa sığan kısmı bugüne, kalanı yarına sarkıtır.
 */
export function generateRandomSchedule(
  startHHMM: string,
  endHHMM: string,
  dailyCount: number,
  now: number = Date.now(),
): number[] {
  const count = Math.min(5, Math.max(1, Math.round(dailyCount)));
  const start = parseHHMM(startHHMM, { hours: 9, minutes: 0 });
  const end = parseHHMM(endHHMM, { hours: 22, minutes: 0 });

  const baseDate = new Date(now);
  const todayStart = makeDayTimestamp(baseDate, 0, start);
  let todayEnd = makeDayTimestamp(baseDate, 0, end);
  if (todayEnd <= todayStart) {
    // Bitiş başlangıçtan küçük/eşitse güvenli varsayılan olarak +4 saat uygula.
    todayEnd = todayStart + 4 * 60 * 60 * 1000;
  }

  const effectiveTodayStart = Math.max(todayStart, now + LEAD_BUFFER_MS);
  const todayRemaining = todayEnd - effectiveTodayStart;

  const maxTodaySlots =
    todayRemaining > 0 ? Math.min(count, Math.floor(todayRemaining / MIN_SPACING_MS) + 1) : 0;

  const results: number[] = [];
  if (maxTodaySlots > 0) {
    results.push(
      ...sampleSpacedTimestamps(effectiveTodayStart, todayEnd, maxTodaySlots, MIN_SPACING_MS),
    );
  }

  const remainingForTomorrow = count - results.length;
  if (remainingForTomorrow > 0) {
    const tomorrowStart = makeDayTimestamp(baseDate, 1, start);
    let tomorrowEnd = makeDayTimestamp(baseDate, 1, end);
    if (tomorrowEnd <= tomorrowStart) {
      tomorrowEnd = tomorrowStart + 4 * 60 * 60 * 1000;
    }

    const tomorrowSpan = tomorrowEnd - tomorrowStart;
    const maxTomorrowSlots =
      tomorrowSpan > 0
        ? Math.min(remainingForTomorrow, Math.floor(tomorrowSpan / MIN_SPACING_MS) + 1)
        : 0;

    if (maxTomorrowSlots > 0) {
      results.push(
        ...sampleSpacedTimestamps(tomorrowStart, tomorrowEnd, maxTomorrowSlots, MIN_SPACING_MS),
      );
    } else if (tomorrowEnd > tomorrowStart) {
      results.push(tomorrowStart + Math.floor((tomorrowEnd - tomorrowStart) / 2));
    }
  }

  return results.sort((a, b) => a - b);
}

export function formatScheduleTime(timestamp: number, now: number = Date.now()): string {
  const target = new Date(timestamp);
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);

  const isSameDay = (a: Date, b: Date): boolean =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  const timePart = target.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (isSameDay(target, today)) return `Bugün ${timePart}`;
  if (isSameDay(target, tomorrow)) return `Yarın ${timePart}`;
  return target.toLocaleString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
