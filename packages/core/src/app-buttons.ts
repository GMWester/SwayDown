// YouTube's data brings buttons along that lead into its own app. Their words change with the language,
// but what they do is always written the same way.

const APP = 'nativeAppDeeplinkEndpoint';
const PACKAGE = 'package=com.google.android.youtube';

type Part = Record<string, unknown>;
const isPart = (value: unknown): value is Part => typeof value === 'object' && value !== null;

/** Whether a text says anything of the app, which is much quicker to know than where. */
export const mentionsApp = (text: string): boolean => text.includes(APP) || text.includes(PACKAGE);

/** Whether this is a button or an entry whose own purpose is to open YouTube's app. */
function opensApp(item: unknown): boolean {
  if (!isPart(item)) return false;
  // Whatever YouTube shows is wrapped in the name of its kind.
  const [what, ...more] = Object.values(item);
  if (more.length || !isPart(what)) return false;
  const onTap = isPart(what['onTap']) ? what['onTap']['innertubeCommand'] : undefined;
  return [onTap, what['navigationEndpoint'], what['serviceEndpoint'], what['command'], what['endpoint']].some((does) => isPart(does) && APP in does);
}

/** Whether this opens a dialog that sends people to the app. Nobody has asked for it: it comes with an answer. */
const sendsToApp = (action: unknown): boolean => isPart(action) && 'showDialogCommand' in action && mentionsApp(JSON.stringify(action));

function take(list: unknown[], unwanted: (item: unknown) => boolean): void {
  for (let at = list.length - 1; at >= 0; at -= 1) if (unwanted(list[at])) list.splice(at, 1);
}

/**
 * Takes these buttons out of every list in an answer, and dialogs that open by themselves for nothing else.
 * What is needed to draw the rest stays.
 */
export function withoutAppButtons(answer: unknown): void {
  if (!isPart(answer)) return;
  if (Array.isArray(answer)) take(answer, opensApp);
  const byItself = answer['onResponseReceivedActions'];
  if (Array.isArray(byItself)) take(byItself, sendsToApp);
  for (const part of Object.values(answer)) withoutAppButtons(part);
}
