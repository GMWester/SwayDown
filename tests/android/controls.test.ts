import assert from 'node:assert/strict';
import { adb } from './phone.ts';
import { PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { onlySound, playing, press, progress, site, watch } from './player.ts';

const NEXT = 32;

/** What Android knows of SwayDown's player, for the lock screen, headphones and cars. */
async function controls(): Promise<{ state: number; actions: number; shows: string } | undefined> {
  const sessions = (await shell('dumpsys media_session')).split(/\n(?=\s*\S+ \S+\/\S+ \(userId=\d+\))/);
  const mine = sessions.find((one) => one.includes(`package=${PACKAGE}`));
  if (!mine) return undefined;
  const [, state = 0, actions = 0] = /state=PlaybackState \{state=(?:[A-Z_]+\()?(\d+).*?actions=(\d+)/.exec(mine) ?? [];
  return { state: Number(state), actions: Number(actions), shows: /description=(.*)/.exec(mine)?.[1] ?? '' };
}

const [PAUSED, PLAYING] = [2, 3];
const shows = (state: number) => until(async () => (await controls())?.state === state, state === PLAYING ? 'the lock screen to say it plays' : 'the lock screen to say it is paused');
const paused = async (phone: Phone) => (await playing(phone)).paused;

phoneTest('the lock screen shows what plays, and pauses and plays it', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('SLEEP');
  await shows(PLAYING);
  assert.match((await controls())!.shows, /^Video first, A channel/);
  // Android asks before an app may show messages, but not for these controls.
  assert.match(await shell('dumpsys notification --noredact'), new RegExp(`NotificationRecord\\(.*pkg=${PACKAGE}`));

  await press(phone, 'Pause');
  await until(() => paused(phone), 'the video to stop');
  await shows(PAUSED);
  await press(phone, 'Play');
  await until(async () => !(await paused(phone)), 'the video to go on');
  await shows(PLAYING);
  assert.ok((await progress(phone)) >= 3);
  assert.deepEqual((await playing(phone)).seen, []);
}, { site });

phoneTest('the lock screen knows of every video, however quickly it starts', async (phone) => {
  // Engine 162 overlooks about every second one that starts before its length is known.
  for (const video of ['one', 'two', 'three', 'four']) {
    await phone.restart();
    await watch(phone, `/watch?v=${video}&loop`);
    await until(async () => (await controls())?.shows.startsWith(`Video ${video}`), 'the lock screen to know the video', 5000);
    await shows(PLAYING);
  }
}, { site, minutes: 2 });

phoneTest('next is there when YouTube has a next video, and only then', async (phone) => {
  await watch(phone, '/watch?v=first&next=second&loop');
  await phone.key('SLEEP');
  await shows(PLAYING);
  assert.ok((await controls())!.actions & NEXT);
  await press(phone, 'Next');
  await until(async () => (await playing(phone)).video === 'second', 'the second video');
  await until(async () => (await controls())!.actions & NEXT, 'the button to be there again');
  await press(phone, 'Next');
  await until(async () => (await playing(phone)).video === 'last', 'the last video');
  await until(async () => !((await controls())!.actions & NEXT), 'the button to go');
  assert.match((await controls())!.shows, /^Video last/);
}, { site });

phoneTest('the phone stays awake for the sound and no longer', async (phone) => {
  const awake = async () => (await shell('dumpsys power')).includes("'SwayDown:playing'");
  await watch(phone, '/watch?v=first&loop');
  await phone.key('SLEEP');
  await until(awake, 'the phone to stay awake');
  await press(phone, 'Pause');
  await until(() => paused(phone), 'the video to stop');
  await pause(33_000);
  assert.equal(await awake(), false);
}, { site });

phoneTest('pulling out the headphones pauses', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await shows(PLAYING);
  await shell('am broadcast -a android.media.AUDIO_BECOMING_NOISY');
  await until(() => paused(phone), 'the video to stop');
  await shows(PAUSED);
}, { site });

phoneTest('a phone call pauses, and the video goes on after it', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await shows(PLAYING);
  await adb('emu', 'gsm', 'call', '5551234');
  try {
    await until(async () => (await progress(phone)) < 0.5, 'the video to stop', 25_000);
  } finally {
    await adb('emu', 'gsm', 'cancel', '5551234');
  }
  await until(async () => (await progress(phone)) > 3, 'the video to go on', 25_000);
}, { site });

phoneTest('swiping the app away ends it', async (phone) => {
  // While it floats, it is not among the other apps.
  await onlySound(phone);
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await shows(PLAYING);
  const task = /taskId=(\d+): io\.github\.gmwester\.swaydown/.exec(await shell('am stack list'))?.[1];
  await shell(`am stack remove $(am stack list | grep -B3 'taskId=${task}:' | grep -oE '(RootTask|Stack) id=[0-9]+' | tail -1 | grep -oE '[0-9]+')`);
  await until(async () => !(await controls()), 'the controls to go');
  assert.doesNotMatch(await shell(`dumpsys activity services ${PACKAGE}`), /PlaybackService/);
}, { site });

phoneTest('when Android ends the app to save memory, nothing of it comes back by itself', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await shows(PLAYING);
  await shell(`kill -9 $(pidof ${PACKAGE})`);
  // Android starts what asks for it again after a second or a few.
  await pause(12_000);
  assert.doesNotMatch(await shell(`dumpsys activity services ${PACKAGE}`), /ServiceRecord.*PlaybackService/);
  assert.equal(await controls(), undefined);
}, { site });
