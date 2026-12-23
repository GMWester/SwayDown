// A whole playlist: one set of choices for all its videos, and which of them to save.

import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { safeFileName } from '../../../../../packages/core/src/file-names.ts';
import { duration } from '../../../../../packages/core/src/format.ts';
import { LANGUAGES } from '../../../../../packages/core/src/languages.ts';
import type { Preferences } from '../../../../../packages/core/src/settings.ts';
import { languageName } from '../../../../../packages/core/src/video-options.ts';
import { parseYouTubeUrl } from '../../../../../packages/core/src/youtube-url.ts';
import type { AppState, Subject } from '../../shared/contract.ts';
import { Pick, SaveBar } from '../parts.tsx';
import { sway } from '../sway.ts';

type OnShow = Extract<Subject, { state: 'playlist' }>;

const PICTURES: [Preferences['maxHeight'], string][] = [
  [4320, 'Best there is'],
  [2160, '2160p'],
  [1440, '1440p'],
  [1080, '1080p'],
  [720, '720p'],
  [480, '480p'],
  [360, '360p'],
  ['audio', 'Sound only'],
];
const ORIGINAL = 'original';

export function PlaylistSection({ subject, state }: { subject: OnShow; state: AppState }) {
  const { playlist, usesAccount } = subject;
  const { entries, title } = playlist;
  const saved = new Set(
    state.downloads.flatMap((item) => {
      const target = item.state === 'done' ? parseYouTubeUrl(item.url) : null;
      return target?.kind === 'video' ? [target.videoId] : [];
    }),
  );
  const [wishes, setWishes] = useState(subject.wishes);
  const [chosen, setChosen] = useState(
    () => new Set(entries.flatMap(({ id, available }, index) => (available && !saved.has(id) ? [index + 1] : []))),
  );
  const can = entries.filter(({ available }) => available).length;
  const gone = entries.length - can;
  const wish = (change: Partial<Preferences>) => setWishes({ ...wishes, ...change });
  const sounds = wishes.audioLanguages.length ? wishes.audioLanguages : [ORIGINAL];

  return (
    <>
      <div class="section" role="tabpanel" aria-labelledby="tab-download">
        <h1>{title}</h1>
        <p style="margin-top: 5px">{can === 1 ? '1 video' : `${can} videos`}</p>
        {gone > 0 && <p>{gone === 1 ? '1 video is private or gone and will be skipped' : `${gone} videos are private or gone and will be skipped`}</p>}
        {usesAccount && <p>Your account was used to read this list. The videos are fetched without it.</p>}
        <div style="margin-top: 14px">
          <Pick
            name="Picture"
            about="Each video gets the closest it has."
            value={PICTURES.find(([height]) => height === wishes.maxHeight || (height !== 'audio' && wishes.maxHeight !== 'audio' && height <= wishes.maxHeight))![0]}
            options={PICTURES}
            change={(maxHeight) => wish({ maxHeight })}
          />
        </div>
        <Languages
          title="Sound"
          first={{ code: ORIGINAL, name: 'Original language' }}
          chosen={sounds}
          change={(audioLanguages) => wish({ audioLanguages })}
          least={1}
        />
        <Languages title="Subtitles" chosen={wishes.subtitleLanguages} change={(subtitleLanguages) => wish({ subtitleLanguages })}>
          {wishes.subtitleLanguages.length > 0 && (
            <label class="choice">
              <input type="checkbox" checked={wishes.automaticSubtitles} onChange={(event) => wish({ automaticSubtitles: event.currentTarget.checked })} />
              <span class="what">Automatic ones where there are no others</span>
            </label>
          )}
        </Languages>
        <Videos entries={entries} chosen={chosen} saved={saved} change={setChosen} />
      </div>
      <SaveBar
        folder={state.settings.downloads.playlistFolders ? `${state.places.downloads}${state.platform === 'win32' ? '\\' : '/'}${safeFileName(title, 'Playlist')}` : state.places.downloads}
        disabled={!chosen.size}
        save={() => sway.downloadPlaylist([...chosen], wishes)}
      >
        {!chosen.size ? 'Pick some videos' : chosen.size === 1 ? 'Download 1 video' : `Download ${chosen.size} videos`}
      </SaveBar>
    </>
  );
}

interface Language {
  code: string;
  name: string;
}

/** Chosen languages as ticks, the rest in a list to add from. */
function Languages({ title, first, chosen, change, least = 0, children }: {
  title: string;
  first?: Language;
  chosen: string[];
  change: (codes: string[]) => void;
  least?: number;
  children?: ComponentChildren;
}) {
  const [shown, setShown] = useState([...new Set([...(first ? [first.code] : []), ...chosen])]);
  const nameOf = (code: string) => (code === first?.code ? first.name : languageName(code));
  const add = (code: string) => {
    setShown([...new Set([...shown, code])]);
    change([...new Set([...chosen, code])]);
  };
  return (
    <fieldset>
      <legend>{title}</legend>
      {shown.map((code) => {
        const on = chosen.includes(code);
        return (
          <label class="choice" key={code}>
            <input
              type="checkbox"
              checked={on}
              // Something has to be left to listen to.
              disabled={on && chosen.length <= least}
              onChange={(event) => change(event.currentTarget.checked ? [...chosen, code] : chosen.filter((one) => one !== code))}
            />
            <span class="what">{nameOf(code)}</span>
          </label>
        );
      })}
      {children}
      <select class="more" aria-label={`Add a language: ${title}`} value="" onChange={(event) => event.currentTarget.value && add(event.currentTarget.value)}>
        <option value="">Add a language</option>
        {LANGUAGES.filter(({ code }) => !shown.includes(code)).map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </fieldset>
  );
}

function Videos({ entries, chosen, saved, change }: { entries: OnShow['playlist']['entries']; chosen: Set<number>; saved: Set<string>; change: (places: Set<number>) => void }) {
  const all = entries.flatMap(({ available }, index) => (available ? [index + 1] : []));
  const set = (place: number, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(place);
    else next.delete(place);
    change(next);
  };
  const everything = chosen.size === all.length;
  return (
    <fieldset class="videos quiet">
      <legend>Videos</legend>
      <button class="word" onClick={() => change(new Set(everything ? [] : all))}>
        {everything ? 'Pick none' : 'Pick all'}
      </button>
      {entries.map(({ id, title, seconds, available }, index) =>
        available ? (
          <label class="choice" key={index}>
            <input type="checkbox" checked={chosen.has(index + 1)} onChange={(event) => set(index + 1, event.currentTarget.checked)} />
            <span class="what">{title}</span>
            <span class="size">{saved.has(id) ? 'Saved' : seconds !== null && duration(seconds)}</span>
          </label>
        ) : null,
      )}
    </fieldset>
  );
}
