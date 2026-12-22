// Reading the downloader's progress.

/** Makes the downloader report in a form that is easy to read back. */
export const PROGRESS_TEMPLATE =
  'download:SWAY|%(info.format_id)s|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';

export interface Progress {
  formatId: string;
  done: number;
  total: number | null;
  /** Bytes a second. */
  speed: number | null;
  /** Seconds left. */
  eta: number | null;
  finished: boolean;
}

export function parseProgress(line: string): Progress | null {
  const [start, formatId, status, done, total, estimate, speed, eta] = line.split('|');
  if (start !== 'SWAY' || eta === undefined || !formatId || formatId === 'NA') return null;
  const number = (text: string | undefined) => (text && /^\d/.test(text) ? Number(text) : null);
  const all = number(total) ?? number(estimate);
  return {
    formatId,
    done: number(done) ?? 0,
    total: all === null ? null : Math.round(all),
    speed: number(speed),
    eta: number(eta),
    finished: status === 'finished',
  };
}
