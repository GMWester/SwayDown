// Numbers for people.

const UNITS = ['KB', 'MB', 'GB', 'TB'] as const;

export function bytes(count: number): string {
  let amount = count / 1024;
  let unit = 0;
  while (Math.round(amount) >= 1000 && unit < UNITS.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  const rounded = unit > 0 && amount < 9.95 ? Math.round(amount * 10) / 10 : Math.round(amount);
  return `${count > 0 ? Math.max(rounded, 1) : 0} ${UNITS[unit]}`;
}

export function duration(seconds: number): string {
  const all = Math.round(seconds);
  const parts = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  if (!parts[0]) parts.shift();
  return parts.map((part, index) => (index ? String(part).padStart(2, '0') : String(part))).join(':');
}

export function ago(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000);
  const [count, unit] =
    minutes < 60 ? [minutes, 'minute'] : minutes < 60 * 24 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 60 / 24), 'day'];
  return count < 1 ? 'just now' : `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}
