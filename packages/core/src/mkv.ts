// Instructions for writing the finished .mkv.

export interface MkvInput {
  path: string;
  /** "both" when picture and sound came in one piece. */
  kind: 'video' | 'audio' | 'both' | 'subtitle';
  language?: string | null;
  /** What a player shows in its list of languages or subtitles. */
  label?: string;
  codec?: string;
}

export interface MkvAbout {
  title: string;
  channel: string | null;
  /** As YouTube gives it: 20141110. */
  date: string | null;
  url: string;
}

/** What to tell the media tool. Everything is copied as it is, so nothing gets worse. */
export function mkvArguments(inputs: readonly MkvInput[], about: MkvAbout, chapters: string | null, output: string): string[] {
  const maps: string[] = [];
  const streams: string[] = [];
  const counted = { v: 0, a: 0, s: 0 };

  const add = (index: number, type: 'v' | 'a' | 's', { language, label }: MkvInput) => {
    const place = `${type}:${counted[type]}`;
    maps.push('-map', `${index}:${type}:0`);
    const code = language && threeLetterLanguage(language);
    if (type !== 'v' && code) streams.push(`-metadata:s:${place}`, `language=${code}`);
    if (type !== 'v' && label) streams.push(`-metadata:s:${place}`, `title=${label}`);
    // Players start with the first language and leave subtitles off until somebody wants them.
    streams.push(`-disposition:${place}`, type !== 's' && counted[type] === 0 ? 'default' : '0');
    counted[type] += 1;
  };
  inputs.forEach((input, index) => {
    if (input.kind === 'video' || input.kind === 'both') add(index, 'v', input);
    if (input.kind === 'audio' || input.kind === 'both') add(index, 'a', input);
    if (input.kind === 'subtitle') add(index, 's', input);
  });

  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(about.date ?? '');
  const facts = {
    title: about.title,
    artist: about.channel,
    date: date && `${date[1]}-${date[2]}-${date[3]}`,
    comment: about.url,
  };
  return [
    '-hide_banner', '-nostdin', '-loglevel', 'error', '-y',
    ...[...inputs.map(({ path }) => path), ...(chapters ? [chapters] : [])].flatMap((path) => ['-i', path]),
    ...maps,
    // Leaves out what YouTube noted about the file and its streams. Without the :g and :s this
    // would take the names of the chapters with it.
    '-map_metadata:g', '-1', '-map_metadata:s', '-1',
    ...(chapters ? ['-map_chapters', String(inputs.length)] : []),
    '-c', 'copy', '-c:s', 'srt',
    ...Object.entries(facts).flatMap(([name, value]) => (value ? ['-metadata', `${name}=${value}`] : [])),
    ...streams,
    '-f', 'matroska', output,
  ];
}

/** Chapters in the form the media tool reads. */
export function chaptersText(chapters: readonly { start: number; end: number; title: string }[]): string {
  const safe = (title: string) => title.replace(/\s+/g, ' ').replace(/[=;#\\]/g, '\\$&');
  return [
    ';FFMETADATA1',
    ...chapters.flatMap(({ start, end, title }) => [
      '[CHAPTER]',
      'TIMEBASE=1/1000',
      `START=${Math.round(start * 1000)}`,
      `END=${Math.round(end * 1000)}`,
      `title=${safe(title)}`,
    ]),
    '',
  ].join('\n');
}

/** Video files name languages with three letters. Null when there is no such name. */
export function threeLetterLanguage(code: string): string | null {
  const base = code.toLowerCase().split('-')[0] ?? '';
  return base.length === 3 ? base : (THREE_LETTERS.get(base) ?? null);
}

const THREE_LETTERS = new Map(
  `
  aa:aar ab:abk ae:ave af:afr ak:aka am:amh an:arg ar:ara as:asm av:ava ay:aym az:aze ba:bak be:bel
  bg:bul bh:bih bi:bis bm:bam bn:ben bo:bod br:bre bs:bos ca:cat ce:che ch:cha co:cos cr:cre cs:ces
  cu:chu cv:chv cy:cym da:dan de:deu dv:div dz:dzo ee:ewe el:ell en:eng eo:epo es:spa et:est eu:eus
  fa:fas ff:ful fi:fin fj:fij fo:fao fr:fra fy:fry ga:gle gd:gla gl:glg gn:grn gu:guj gv:glv ha:hau
  he:heb hi:hin ho:hmo hr:hrv ht:hat hu:hun hy:hye hz:her ia:ina id:ind ie:ile ig:ibo ii:iii ik:ipk
  in:ind io:ido is:isl it:ita iu:iku iw:heb ja:jpn ji:yid jv:jav ka:kat kg:kon ki:kik kj:kua kk:kaz
  kl:kal km:khm kn:kan ko:kor kr:kau ks:kas ku:kur kv:kom kw:cor ky:kir la:lat lb:ltz lg:lug li:lim
  ln:lin lo:lao lt:lit lu:lub lv:lav mg:mlg mh:mah mi:mri mk:mkd ml:mal mn:mon mr:mar ms:msa mt:mlt
  my:mya na:nau nb:nob nd:nde ne:nep ng:ndo nl:nld nn:nno no:nor nr:nbl nv:nav ny:nya oc:oci oj:oji
  om:orm or:ori os:oss pa:pan pe:per pi:pli pl:pol ps:pus pt:por qu:que rm:roh rn:run ro:ron ru:rus
  rw:kin sa:san sc:srd sd:snd se:sme sg:sag si:sin sk:slk sl:slv sm:smo sn:sna so:som sq:sqi sr:srp
  ss:ssw st:sot su:sun sv:swe sw:swa ta:tam te:tel tg:tgk th:tha ti:tir tk:tuk tl:tgl tn:tsn to:ton
  tr:tur ts:tso tt:tat tw:twi ty:tah ug:uig uk:ukr ur:urd uz:uzb ve:ven vi:vie vo:vol wa:wln wo:wol
  xh:xho yi:yid yo:yor za:zha zh:zho zu:zul
`
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(':') as [string, string]),
);
