/** Penny fork: the Music screen. Music Assistant's speakers, one stream at a time, and a few playlists to start with one tap. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, ListMusic, LoaderCircle, Music, Pause, Play, SkipBack, SkipForward, Speaker, Tv, Volume2, Warehouse } from 'lucide-react';
import { PENNY_DEFAULTS } from './config';
import { playDelight } from './delight';
import { Slider } from './RoomSheet';
import { countdown, moods, official, songPosition, type Mood, type Playlist } from './screens';
import type { Hass } from './useParentHass';
import './room-sheet.css';
import './notes.css';
import './screens.css';

const PLAYERS = PENNY_DEFAULTS.music_players;
const CACHE = 'penny-playlists';
const WEEK = 7 * 86400000;
const readCache = (): Record<string, Playlist> => {
  try { const c = JSON.parse(localStorage.getItem(CACHE) || ''); return Date.now() - c.at < WEEK ? c.lists : {}; } catch { return {}; }
};

export function MusicScreen({ hass }: { hass: Hass | null }) {
  const [now, setNow] = useState(() => Date.now());
  const [chosen, setChosen] = useState(PLAYERS[0].entity);
  const [lists, setLists] = useState<Record<string, Playlist>>(readCache);
  const [starting, setStarting] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  useEffect(() => { if (!note) return undefined; const id = window.setTimeout(() => setNote(''), 5000); return () => window.clearTimeout(id); }, [note]);

  const states = PLAYERS.map((p) => ({ ...p, s: hass?.states[p.entity] })).filter((p) => p.s && p.s.state !== 'unavailable');
  const live = states.find((p) => p.s!.state === 'playing') || states.find((p) => p.s!.state === 'paused' && p.s!.attributes.media_title);
  const target = live?.entity || (states.some((p) => p.entity === chosen) ? chosen : states[0]?.entity);
  const playing = live?.s?.state === 'playing';
  const a = live?.s?.attributes || {};
  const pos = songPosition(a, playing, now);
  const tiles = moods(new Date(now));

  const hassRef = useRef(hass);
  hassRef.current = hass;
  const entry = useRef('');
  const find = useCallback(async (m: Mood): Promise<Playlist | undefined> => {
    const h = hassRef.current;
    if (!h) return undefined;
    const ws = <T,>(msg: Record<string, unknown>) => h.callWS<T>(msg);
    if (!entry.current) entry.current = (await ws<{ entry_id: string }[]>({ type: 'config_entries/get', domain: 'music_assistant' }))[0]?.entry_id || '';
    const call = (service: string, data: object) => ws<{ response: any }>({
      type: 'call_service', domain: 'music_assistant', service, service_data: { config_entry_id: entry.current, ...data }, return_response: true,
    });
    if (m.key === 'liked') {
      const r = await call('get_library', { media_type: 'playlist', limit: 100 });
      return (r.response.items as Playlist[]).find((p) => /^liked songs/i.test(p.name));
    }
    const r = await call('search', { name: m.query, media_type: ['playlist'], limit: 6 });
    return official(r.response.playlists);
  }, []);
  // The covers come in one by one behind the page; a tap doesn't have to wait for them.
  const ready = hass !== null;
  useEffect(() => {
    if (!ready) return undefined;
    let gone = false;
    (async () => {
      const got = { ...readCache() };
      for (const m of moods(new Date())) {
        if (gone) return;
        if (got[m.key]) continue;
        const p = await find(m).catch(() => undefined);
        if (!p || gone) continue;
        got[m.key] = { name: p.name, uri: p.uri, image: p.image };
        setLists({ ...got });
        try { localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), lists: got })); } catch { /* private window */ }
      }
    })();
    return () => { gone = true; };
  }, [ready, find]);

  const media = (service: string, entity = target, data = {}) => entity && hass?.callService('media_player', service, data, { entity_id: entity })
    .catch(() => setNote('That speaker didn’t answer.'));
  const play = async (m: Mood) => {
    if (!hass || !target || starting) return;
    setStarting(m.key);
    try {
      const p = lists[m.key] || await find(m);
      if (!p) throw new Error('not found');
      await hass.callService('music_assistant', 'play_media', { media_id: p.uri, media_type: 'playlist', enqueue: 'replace' }, { entity_id: target });
    } catch { setNote(`${m.label} couldn’t be started.`); }
    setStarting('');
  };
  const move = (entity: string, name: string) => {
    setChosen(entity);
    if (!live || live.entity === entity) return;
    hass?.callService('music_assistant', 'transfer_queue', { source_player: live.entity, auto_play: playing }, { entity_id: entity })
      .catch(() => setNote(`The music couldn’t move to ${name}.`));
  };

  return (
    <div className="nt-view sc-view">
      <header className="nt-head">
        <div className="nt-title"><h1>Music</h1><span>Say “Hey Penny, play some jazz in the kitchen”</span></div>
      </header>
      <div className="nt-scroll sc-music">
        <section className="sc-card sc-now">
          <div className="cover" style={a.entity_picture ? { backgroundImage: `url('${a.entity_picture}')` } : undefined}
            onClick={() => { if (playing) playDelight('dance'); }}>{!a.entity_picture && <Music size={90} />}</div>
          <div className="info">
            <b>{live ? a.media_title || 'Playing' : 'Nothing playing'}</b>
            <span>{live ? [a.media_artist, a.media_album_name].filter(Boolean).join(' · ') : 'Pick something below, or ask Penny.'}</span>
            {pos !== null && (
              <div className="prog"><div className="bar"><i style={{ transform: `scaleX(${pos / a.media_duration})` }} /></div>
                <div className="tm"><span>{countdown(Math.floor(pos))}</span><span>{countdown(Math.round(a.media_duration))}</span></div></div>
            )}
            <div className="ctl">
              <button type="button" disabled={!live} onClick={() => media('media_previous_track')} aria-label="Previous"><SkipBack size={36} /></button>
              <button type="button" className="pp" disabled={!live} onClick={() => media('media_play_pause')} aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause size={46} /> : <Play size={46} />}
              </button>
              <button type="button" disabled={!live} onClick={() => media('media_next_track')} aria-label="Next"><SkipForward size={36} /></button>
            </div>
          </div>
        </section>

        <h3>{live ? 'Playing on' : 'Play on'}</h3>
        <div className="sc-speakers">
          {states.map((p) => {
            const on = p.entity === target;
            const vol = p.s!.attributes.volume_level;
            const Icon = p.kind === 'tv' ? Tv : p.kind === 'all' ? Warehouse : Speaker;
            return (
              <div key={p.entity} className={`sc-spk ${on ? 'on' : ''} ${on && playing ? 'live' : ''}`}>
                <button type="button" className="who" aria-pressed={on} onClick={() => move(p.entity, p.name)}>
                  <Icon size={30} /><span>{p.name}</span>
                  {on && playing ? <span className="eq" aria-hidden="true"><i /><i /><i /></span> : <em>{on ? 'Chosen' : live ? 'Move here' : 'Choose'}</em>}
                </button>
                {vol != null && <div className="vol"><Volume2 size={24} />
                  <Slider value={Math.round(vol * 100)} label={`${p.name} volume`}
                    onCommit={(v) => media('volume_set', p.entity, { volume_level: v / 100 })} /></div>}
              </div>
            );
          })}
          {!states.length && <div className="nt-empty"><b>No speakers right now</b>They come back by themselves.</div>}
        </div>

        <h3>Play something</h3>
        <div className="sc-lists">
          {tiles.map((m) => {
            const img = m.key === 'liked' ? null : lists[m.key]?.image;
            return (
              <button key={m.key} type="button" onClick={() => void play(m)} disabled={!target}>
                <div className="art" style={{ background: `linear-gradient(150deg, ${m.from}, ${m.to})` }}>
                  {m.key === 'liked' ? <Heart size={74} fill="currentColor" /> : <ListMusic size={64} />}
                  {img && <img src={img} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                  {starting === m.key && <div className="wait"><LoaderCircle size={56} /></div>}
                </div>
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      {note && <div className="nt-toast" role="status">{note}</div>}
    </div>
  );
}
