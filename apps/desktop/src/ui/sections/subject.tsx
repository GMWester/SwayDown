// The panel's first section: a video, a whole playlist, or why there is neither.

import type { ProblemKind } from '../../../../../packages/core/src/problems.ts';
import type { AppState, Subject } from '../../shared/contract.ts';
import { sway } from '../sway.ts';
import { PlaylistSection } from './playlist.tsx';
import { VideoSection } from './video.tsx';

const HEADLINES: Record<ProblemKind, string> = {
  'needs-account': 'This video needs an account',
  'robot-check': 'YouTube is holding this back',
  upcoming: 'Not yet',
  unavailable: 'Not available',
  'copy-protected': 'This one is protected',
  offline: 'No connection',
  'disk-full': 'The disk is full',
  folder: 'That folder is locked',
  outdated: 'YouTube changed something',
  unknown: "That didn't work",
};

export function isAboutPlaylist({ subject, onScreen }: AppState): boolean {
  if (subject.state === 'none') return onScreen === 'playlist';
  return subject.state === 'playlist' || ('at' in subject && subject.at === 'playlist');
}

export function SubjectSection({ state }: { state: AppState }) {
  const { subject, places } = state;
  if (subject.state === 'video') return <VideoSection key={subject.options.id} subject={subject} folder={places.downloads} />;
  if (subject.state === 'playlist') return <PlaylistSection key={subject.id} subject={subject} state={state} />;
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-download">
      <div class="tell">
        {subject.state === 'looking' && (
          <>
            <h1>Looking at this {subject.at}</h1>
            <div class="sway moving" style="--at: 100%; width: 120px" />
          </>
        )}
        {subject.state === 'none' && (
          <>
            <h1>Open a video to download it</h1>
            <p>Then pick a picture quality, languages and subtitles here. They all go into one file. A playlist can be saved in one go.</p>
          </>
        )}
        {subject.state === 'problem' && <Trouble subject={subject} />}
      </div>
    </div>
  );
}

function Trouble({ subject: { at, problem } }: { subject: Extract<Subject, { state: 'problem' }> }) {
  const { kind, message } = problem;
  const list = at === 'playlist';
  return (
    <>
      <h1>{list && kind === 'needs-account' ? 'This playlist needs an account' : HEADLINES[kind]}</h1>
      <p>{message}</p>
      {(kind === 'needs-account' || kind === 'robot-check') && (
        <>
          <button class="main" onClick={() => sway.lookWithAccount()}>
            {list ? 'Open it with my account' : 'Use my account for this download'}
          </button>
          <p>
            {list
              ? 'Your account is used to read the list. The videos themselves are fetched without it.'
              : 'SwayDown never uses your account for a download unless you say so.'}
          </p>
        </>
      )}
      {['offline', 'outdated', 'unknown', 'robot-check'].includes(kind) && (
        <button class="plain" onClick={() => sway.lookAgain()}>
          Try again
        </button>
      )}
    </>
  );
}
