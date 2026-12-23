// What a video can be saved as.

import { useEffect, useState } from 'preact/hooks';
import { estimateBytes } from '../../../../../packages/core/src/choices.ts';
import { bytes, duration } from '../../../../../packages/core/src/format.ts';
import type { AudioTrack, Choice, SubtitleTrack, VideoOptions, VideoQuality } from '../../../../../packages/core/src/video-options.ts';
import { playlistUrl } from '../../../../../packages/core/src/youtube-url.ts';
import type { Subject } from '../../shared/contract.ts';
import { SaveBar } from '../parts.tsx';
import { sway } from '../sway.ts';

type Video = Extract<Subject, { state: 'video' }>;

export function VideoSection({ subject, folder }: { subject: Video; folder: string }) {
  const { options, usesAccount, playlistId } = subject;
  const [choice, setChoice] = useState<Choice>(subject.choice);
  useEffect(() => setChoice(subject.choice), [subject.usesAccount]);
  const size = estimateBytes(options, choice);
  const nothing = !choice.video && !choice.audio.length;
  return (
    <>
      <div class="section" role="tabpanel" aria-labelledby="tab-download">
        <div class="about">
          {options.picture && <img src={thumbnail(options.id)} alt="" />}
          <div>
            <h1>{options.title}</h1>
            <p>
              {options.channel}
              {options.seconds !== null && `, ${duration(options.seconds)}`}
            </p>
            {playlistId && (
              <button class="word" onClick={() => sway.look(playlistUrl(playlistId))}>
                Get the whole playlist
              </button>
            )}
          </div>
        </div>
        {usesAccount && <p style="margin-top: 14px">This download uses your account.</p>}
        <Picture options={options} choice={choice} change={(video) => setChoice({ ...choice, video })} />
        <Sound options={options} choice={choice} change={(audio) => setChoice({ ...choice, audio })} />
        <Subtitles tracks={options.subtitles} chosen={choice.subtitles} change={(subtitles) => setChoice({ ...choice, subtitles })} />
      </div>
      <SaveBar folder={folder} disabled={nothing} save={() => sway.download(choice)}>
        {nothing ? 'Pick a picture or a sound' : 'Download'} {size !== null && !nothing && <span>{bytes(size)}</span>}
      </SaveBar>
    </>
  );
}

const FIRST = 5;

function Picture({ options, choice, change }: { options: VideoOptions; choice: Choice; change: (video: string | null) => void }) {
  const { qualities, audio } = options;
  const [all, setAll] = useState(qualities.findIndex(({ formatId }) => formatId === choice.video) >= FIRST);
  const shown = all ? qualities : qualities.slice(0, FIRST);
  const row = (id: string | null, name: string, size: number | null) => (
    <label class="choice" key={id}>
      <input type="radio" name="picture" checked={choice.video === id} onChange={() => change(id)} />
      <span class="what">{name}</span>
      {size !== null && <span class="size">{bytes(size)}</span>}
    </label>
  );
  return (
    <fieldset>
      <legend>Picture</legend>
      {shown.map((quality: VideoQuality) => row(quality.formatId, quality.label, quality.bytes))}
      {audio.length > 0 && row(null, 'Sound only', null)}
      {!all && qualities.length > FIRST && (
        <button class="word more" onClick={() => setAll(true)}>
          Show {qualities.length - FIRST} smaller
        </button>
      )}
    </fieldset>
  );
}

function Sound({ options, choice, change }: { options: VideoOptions; choice: Choice; change: (audio: string[]) => void }) {
  const { audio } = options;
  const [all, setAll] = useState(false);
  if (!audio.length) {
    return (
      <fieldset>
        <legend>Sound</legend>
        <p>Comes with the picture.</p>
      </fieldset>
    );
  }
  const picked = (track: AudioTrack) => track.qualities.find(({ formatId }) => choice.audio.includes(formatId));
  const shown = audio.filter((track, index) => all || index < FIRST || picked(track));
  const replace = (track: AudioTrack, id: string | null) => {
    const own = track.qualities.map(({ formatId }) => formatId);
    const position = choice.audio.findIndex((one) => own.includes(one));
    const others = choice.audio.filter((one) => !own.includes(one));
    // Changing a language's quality keeps its place; the first language is the one players start with.
    if (id && position >= 0) others.splice(position, 0, id);
    else if (id) others.push(id);
    change(others);
  };
  return (
    <fieldset>
      <legend>Sound</legend>
      {shown.map((track) => {
        const quality = picked(track);
        return (
          <div key={track.label} class={quality && track.qualities.length > 1 ? 'picked' : ''}>
            <label class="choice">
              <input type="checkbox" checked={Boolean(quality)} onChange={(event) => replace(track, event.currentTarget.checked ? track.qualities[0]!.formatId : null)} />
              <span class="what">{track.label}</span>
              {!quality && track.qualities[0]!.bytes !== null && <span class="size">{bytes(track.qualities[0]!.bytes)}</span>}
            </label>
            {quality && track.qualities.length > 1 && (
              <div class="under">
                <select aria-label={`Quality of ${track.label}`} value={quality.formatId} onChange={(event) => replace(track, event.currentTarget.value)}>
                  {track.qualities.map((one) => (
                    <option key={one.formatId} value={one.formatId}>
                      {one.label}
                      {one.bytes !== null && ` (${bytes(one.bytes)})`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        );
      })}
      {audio.length > shown.length && (
        <button class="word more" onClick={() => setAll(true)}>
          Show {audio.length - shown.length} more languages
        </button>
      )}
    </fieldset>
  );
}

function Subtitles({ tracks, chosen, change }: { tracks: SubtitleTrack[]; chosen: string[]; change: (keys: string[]) => void }) {
  const shown = tracks.filter(({ translated, key }) => !translated || chosen.includes(key));
  const translations = tracks.filter(({ translated, key }) => translated && !chosen.includes(key)).sort((a, b) => a.label.localeCompare(b.label, 'en'));
  return (
    <fieldset>
      <legend>Subtitles</legend>
      {!tracks.length && <p>This video has none.</p>}
      {shown.map(({ key, label }) => (
        <label class="choice" key={key}>
          <input type="checkbox" checked={chosen.includes(key)} onChange={(event) => change(event.currentTarget.checked ? [...chosen, key] : chosen.filter((one) => one !== key))} />
          <span class="what">{label}</span>
        </label>
      ))}
      {translations.length > 0 && (
        <select class="more" aria-label="Add a translation" value="" onChange={(event) => event.currentTarget.value && change([...chosen, event.currentTarget.value])}>
          <option value="">Add an automatic translation</option>
          {translations.map(({ key, label }) => (
            <option key={key} value={key}>
              {label.replace(' (automatic translation)', '')}
            </option>
          ))}
        </select>
      )}
    </fieldset>
  );
}

/** Always the same small size, whatever YouTube names as the best picture. */
function thumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}
