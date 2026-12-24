// Plays a saved video in the window, with every sound and subtitle that was saved with it.

import { useEffect, useRef, useState } from 'preact/hooks';
import { duration } from '../../../../packages/core/src/format.ts';
import { neighbours } from '../../../../packages/downloads/src/shelves.ts';
import { Glyph } from '../../../../packages/window/src/glyphs.tsx';
import './player.css';
import type { Item } from '../../../../packages/window/src/saved.tsx';
import { sway, useOrders } from './sway.ts';

/** The engine can switch between sounds, but its types do not say so. */
type Video = HTMLVideoElement & { audioTracks?: ArrayLike<{ enabled: boolean; label: string }> };

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
/** The controls leave this long after the mouse stops, in milliseconds. */
const REST = 2600;
/** How often the place is written down while playing, in seconds. */
const NOTE_EVERY = 5;

/** What somebody chose stays for the next video. */
const kept = {
  get: (name: string) => localStorage.getItem(`player.${name}`),
  set: (name: string, value: string) => localStorage.setItem(`player.${name}`, value),
};

export function Player({ item, downloads, home }: { item: Item; downloads: Item[]; home: string }) {
  const { id, title, channel, subtitles } = item;
  const box = useRef<HTMLElement>(null);
  const element = useRef<Video>(null);
  const [time, setTime] = useState(item.position);
  const [length, setLength] = useState(item.seconds ?? 0);
  const [paused, setPaused] = useState(true);
  const [volume, setVolume] = useState(Number(kept.get('volume') ?? 1));
  const [speed, setSpeed] = useState(1);
  const [sounds, setSounds] = useState<string[]>([]);
  const [sound, setSound] = useState(0);
  const [words, setWords] = useState(-1);
  const [trouble, setTrouble] = useState<'silent' | 'broken' | null>(null);
  const [resting, setResting] = useState(false);
  const { before, after } = neighbours(item, downloads);

  // ---- the place in the video

  const latest = useRef(item.position);
  const noted = useRef(item.position);
  const note = (seconds: number) => {
    // Watched to the end means from the start next time.
    const place = length && seconds > length - Math.min(10, length * 0.05) ? 0 : seconds;
    noted.current = seconds;
    void sway.rememberPosition(id, place);
  };
  const jump = (to: number) => {
    const video = element.current!;
    video.currentTime = latest.current = Math.min(Math.max(0, to), length || Infinity);
    setTime(latest.current);
  };
  // Leaving is the last chance to write the place down, and by then the video is already gone.
  useEffect(() => () => note(latest.current), []);

  // ---- when it is ready

  const ready = () => {
    const video = element.current!;
    setLength(video.duration);
    video.volume = volume;
    if (item.position > 2 && item.position < video.duration - 2) video.currentTime = item.position;
    const tracks = Array.from(video.audioTracks ?? []);
    const playable = item.sounds.filter((one) => one.playable);
    setSounds(tracks.map(({ label }, index) => playable[index]?.label || label || `Sound ${index + 1}`));
    if (item.sounds.length && !tracks.length) return setTrouble('silent');
    pickSound(Math.max(0, playable.findIndex(({ language }) => language === kept.get('sound'))));
    pickWords(subtitles.findIndex(({ language }) => language === kept.get('subtitles')));
    void video.play();
  };
  const pickSound = (index: number) => {
    Array.from(element.current!.audioTracks ?? []).forEach((track, at) => (track.enabled = at === index));
    setSound(index);
  };
  const pickWords = (index: number) => {
    Array.from(element.current!.textTracks).forEach((track, at) => (track.mode = at === index ? 'showing' : 'disabled'));
    setWords(index);
  };

  // ---- controls

  const toggle = () => (element.current!.paused ? void element.current!.play() : element.current!.pause());
  const loud = (to: number) => {
    const next = Math.min(1, Math.max(0, to));
    element.current!.volume = next;
    setVolume(next);
    if (next) kept.set('volume', String(next));
  };
  const mute = () => loud(volume ? 0 : Number(kept.get('volume') ?? 1));
  const whole = () => (document.fullscreenElement ? void document.exitFullscreen() : void box.current!.requestFullscreen());
  const hasten = (to: number) => {
    element.current!.playbackRate = to;
    setSpeed(to);
  };

  // From the icon by the clock.
  useOrders((order) => (order === 'pause' ? element.current?.pause() : element.current && toggle()));
  useEffect(() => {
    void sway.tellPlaying(!paused && volume > 0);
  }, [paused, volume > 0]);
  useEffect(() => () => void sway.tellPlaying(false), []);

  const rest = useRef(0);
  const wake = () => {
    setResting(false);
    clearTimeout(rest.current);
    rest.current = window.setTimeout(() => setResting(true), REST);
  };
  useEffect(() => {
    // Or the space bar would press the button that was pressed last.
    box.current!.focus();
    wake();
    return () => clearTimeout(rest.current);
  }, []);

  // The same keys as on YouTube.
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLSelectElement) return;
      const now = element.current!.currentTime;
      const acts: Record<string, () => void> = {
        ' ': toggle, k: toggle, j: () => jump(now - 10), l: () => jump(now + 10),
        ArrowLeft: () => jump(now - 5), ArrowRight: () => jump(now + 5), ArrowUp: () => loud(volume + 0.05), ArrowDown: () => loud(volume - 0.05),
        m: mute, f: whole, c: () => pickWords(words < 0 ? 0 : -1),
        '>': () => hasten(SPEEDS[SPEEDS.indexOf(speed) + 1] ?? speed), '<': () => hasten(SPEEDS[SPEEDS.indexOf(speed) - 1] ?? speed),
      };
      const act = acts[event.key] ?? (/^\d$/.test(event.key) ? () => jump((length * Number(event.key)) / 10) : null);
      // A button somebody moved to with the keyboard keeps its space bar.
      if (!act || (event.key === ' ' && event.target instanceof HTMLButtonElement)) return;
      event.preventDefault();
      act();
      wake();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  });

  // Media keys, headphone buttons and the system's own controls.
  useEffect(() => {
    const { mediaSession } = navigator;
    mediaSession.metadata = new MediaMetadata({ title, artist: channel ?? '' });
    const handlers: [MediaSessionAction, (() => void) | null][] = [
      ['seekbackward', () => jump(element.current!.currentTime - 10)],
      ['seekforward', () => jump(element.current!.currentTime + 10)],
      ['previoustrack', before && (() => void sway.watchDownload(before.id))],
      ['nexttrack', after && (() => void sway.watchDownload(after.id))],
    ];
    for (const [action, handler] of handlers) mediaSession.setActionHandler(action, handler);
  }, [before?.id, after?.id, length]);
  useEffect(() => () => void (navigator.mediaSession.metadata = null), []);

  const at = length ? (time / length) * 100 : 0;
  return (
    <main ref={box} tabIndex={-1} class={`player ${resting && !paused ? 'resting' : ''}`} onPointerMove={wake} onPointerDown={wake} onFocusIn={wake}>
      <video
        ref={element}
        src={`media/${id}/video`}
        onLoadedMetadata={ready}
        onError={() => setTrouble('broken')}
        onPlay={() => setPaused(false)}
        // A video that was just taken off the page still sends a few of these, with nothing true in them.
        onPause={() => {
          if (!element.current) return;
          setPaused(true);
          note(latest.current);
        }}
        onTimeUpdate={() => {
          if (!element.current) return;
          const now = (latest.current = element.current.currentTime);
          setTime(now);
          if (Math.abs(now - noted.current) >= NOTE_EVERY) note(now);
        }}
        onEnded={() => (after ? void sway.watchDownload(after.id) : undefined)}
        onClick={toggle}
        onDblClick={whole}
      >
        {subtitles.map(({ language, label }, index) => (
          <track key={index} kind="subtitles" src={`media/${id}/subtitle/${index}`} srclang={language} label={label} />
        ))}
      </video>

      <div class="over top">
        <button class="round" aria-label={`Back to ${home}`} title={`Back to ${home}`} onClick={() => sway.closePlayer()}>
          <Glyph name="back" />
        </button>
        <div>
          <h1>{title}</h1>
          {channel && <p>{channel}</p>}
        </div>
      </div>

      {trouble && (
        <div class="sorry">
          <p>
            {trouble === 'silent'
              ? "This video was saved with Dolby sound, which SwayDown's own player can't play."
              : "SwayDown's own player can't play this file."}
          </p>
          <button onClick={() => sway.openDownload(id)}>Open in your own player</button>
          {trouble === 'silent' && (
            <button
              class="plain"
              onClick={() => {
                setTrouble(null);
                void element.current!.play();
              }}
            >
              Watch without sound
            </button>
          )}
        </div>
      )}

      <div class="over foot">
        <div class="scrub">
          <div class={`sway ${paused ? '' : 'moving'}`} style={`--at: ${at}%`} />
          <i style={`left: ${at}%`} />
          <input
            type="range"
            aria-label="Position"
            aria-valuetext={`${duration(time)} of ${duration(length)}`}
            min={0}
            max={length || 1}
            step={0.1}
            value={time}
            onInput={(event) => jump(event.currentTarget.valueAsNumber)}
          />
        </div>
        <div class="row">
          {(before || after) && (
            <button class="round" aria-label="Previous" title={before?.title ?? 'Previous'} disabled={!before} onClick={() => before && sway.watchDownload(before.id)}>
              <Glyph name="previous" />
            </button>
          )}
          <button class="round big" aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play' : 'Pause'} onClick={toggle}>
            <Glyph name={paused ? 'play' : 'pause'} />
          </button>
          {(before || after) && (
            <button class="round" aria-label="Next" title={after?.title ?? 'Next'} disabled={!after} onClick={() => after && sway.watchDownload(after.id)}>
              <Glyph name="next" />
            </button>
          )}
          <span class="clock">
            {duration(time)} of {duration(length)}
          </span>
          <span class="grow" />
          {sounds.length > 1 && (
            <Choose name="Sound" value={sound} options={sounds} change={(index) => {
              pickSound(index);
              kept.set('sound', item.sounds.filter(({ playable }) => playable)[index]?.language ?? '');
            }} />
          )}
          {subtitles.length > 0 && (
            <Choose name="Subtitles" value={words + 1} options={['Off', ...subtitles.map(({ label }) => label)]} change={(index) => {
              pickWords(index - 1);
              kept.set('subtitles', subtitles[index - 1]?.language ?? '');
            }} />
          )}
          <Choose name="Speed" value={SPEEDS.indexOf(speed)} options={SPEEDS.map((one) => `${one}×`)} change={(index) => hasten(SPEEDS[index]!)} />
          <button class="round" aria-label={volume ? 'Mute' : 'Unmute'} title={volume ? 'Mute' : 'Unmute'} onClick={mute}>
            <Glyph name={volume ? 'sound' : 'silent'} />
          </button>
          <input class="volume" type="range" aria-label="Volume" min={0} max={1} step={0.01} value={volume} style={`--at: ${volume * 100}%`} onInput={(event) => loud(event.currentTarget.valueAsNumber)} />
          <button class="round" aria-label="Full screen" title="Full screen" onClick={whole}>
            <Glyph name="whole" />
          </button>
        </div>
      </div>
    </main>
  );
}

function Choose({ name, value, options, change }: { name: string; value: number; options: string[]; change: (index: number) => void }) {
  // After a click the keys belong to the video again. Somebody using the keyboard stays where they are.
  const clicked = useRef(false);
  return (
    <label class="choose">
      <span>{name}</span>
      <select
        value={value}
        onPointerDown={() => (clicked.current = true)}
        onKeyDown={() => (clicked.current = false)}
        onChange={(event) => {
          change(event.currentTarget.selectedIndex);
          if (clicked.current) event.currentTarget.blur();
        }}
      >
        {options.map((label, index) => (
          <option key={index} value={index}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
