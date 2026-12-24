// SwayDown's panel: this video's choices, the downloads, blocking and settings.

import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { AppState, Section } from '../shared/contract.ts';
import '../../../../packages/window/src/theme.css';
import '../../../../packages/window/src/panel.css';
import { Glyph } from '../../../../packages/window/src/glyphs.tsx';
import { BlockingSection } from './sections/blocking.tsx';
import { DownloadsSection } from '../../../../packages/window/src/sections/downloads.tsx';
import { SettingsSection } from './sections/settings.tsx';
import { isAboutPlaylist, SubjectSection } from '../../../../packages/window/src/sections/subject.tsx';
import { sway, useAppState } from './sway.ts';

const SECTIONS: { id: Section; name: string; show: (props: { state: AppState }) => preact.JSX.Element }[] = [
  { id: 'download', name: 'This video', show: SubjectSection },
  { id: 'downloads', name: 'Downloads', show: DownloadsSection },
  { id: 'blocking', name: 'Blocking', show: BlockingSection },
  { id: 'settings', name: 'Settings', show: SettingsSection },
];

function Panel() {
  const state = useAppState();
  // While the panel slides away it keeps showing what it showed.
  const last = useRef<Section>('download');
  if (state?.panel) last.current = state.panel;

  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void sway.closePanel();
    };
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, []);

  if (!state) return null;
  const current = SECTIONS.find(({ id }) => id === last.current)!;

  const step = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    const next = SECTIONS[(SECTIONS.indexOf(current) + by + SECTIONS.length) % SECTIONS.length]!;
    void sway.openPanel(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  };

  return (
    <div class={`panel ${state.panel ? 'open' : ''}`}>
      <nav>
        <div role="tablist" aria-label="SwayDown" onKeyDown={step} style="display: contents">
          {SECTIONS.map(({ id, name }) => (
            <button key={id} id={`tab-${id}`} role="tab" aria-selected={id === current.id} tabIndex={id === current.id ? 0 : -1} onClick={() => sway.openPanel(id)}>
              {id === 'download' && isAboutPlaylist(state) ? 'This playlist' : name}
            </button>
          ))}
        </div>
        <button class="round" aria-label="Close panel" title="Close panel" onClick={() => sway.closePanel()}>
          <Glyph name="close" />
        </button>
      </nav>
      <current.show state={state} />
    </div>
  );
}

render(<Panel />, document.body);
