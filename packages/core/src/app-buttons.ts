// YouTube's data brings buttons along that lead into its own app. Their words change with the language,
// but what they do is always written the same way.

const APP = 'nativeAppDeeplinkEndpoint';

type Part = Record<string, unknown>;
const isPart = (value: unknown): value is Part => typeof value === 'object' && value !== null;

/** Whether this is a button or an entry whose own purpose is to open YouTube's app. */
function opensApp(item: unknown): boolean {
  if (!isPart(item)) return false;
  // Whatever YouTube shows is wrapped in the name of its kind.
  const [what, ...more] = Object.values(item);
  if (more.length || !isPart(what)) return false;
  const onTap = isPart(what['onTap']) ? what['onTap']['innertubeCommand'] : undefined;
  return [onTap, what['navigationEndpoint'], what['serviceEndpoint'], what['command'], what['endpoint']].some((does) => isPart(does) && APP in does);
}

/** Takes these buttons out of every list in an answer. What is needed to draw the rest stays. */
export function withoutAppButtons(answer: unknown): void {
  if (!isPart(answer)) return;
  if (Array.isArray(answer)) {
    for (let at = answer.length - 1; at >= 0; at -= 1) if (opensApp(answer[at])) answer.splice(at, 1);
  }
  for (const part of Object.values(answer)) withoutAppButtons(part);
}

/** Whether a text can have any of them at all, which is much quicker to say. */
export const mentionsApp = (text: string): boolean => text.includes(APP);
