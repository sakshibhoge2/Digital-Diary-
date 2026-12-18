import { useId } from 'react';
import type { Mood, Weather } from './memory.types';

const moodPaint: Record<Mood, [string, string]> = {
  happy: ['#e6b54d', '#b4752f'], content: ['#df9a88', '#a85f55'], okay: ['#c8aa73', '#8b7246'],
  'a-bit-down': ['#91a8af', '#617d89'], sad: ['#9195ba', '#64698b'],
};
// Original ink-and-wash stamps. The grain is clipped to the painted shapes.
export function StampArtwork({ mood, weather, className = '' }: { mood?: Mood; weather?: Weather; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const wash = 'url(#' + id + '-wash)', grain = 'url(#' + id + '-grain)';
  const paint = mood ? moodPaint[mood] : ['#d8aa64', '#9d713b'];
  const ink = '#62452f';
  const cloud = <path d="M19 46C9 42 13 31 24 30c1-13 14-19 25-12 9-9 23-4 26 8 12-1 20 9 16 18-3 6-9 8-17 8H28c-4 0-7-2-9-6Z" />;
  return <svg xmlns="http://www.w3.org/2000/svg" className={'memory-illustration ' + className} viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <radialGradient id={id + '-wash'} cx="35%" cy="28%" r="80%">
        <stop stopColor="#fff0ca" /><stop offset=".42" stopColor={paint[0]} /><stop offset="1" stopColor={paint[1]} />
      </radialGradient>
      <filter id={id + '-grain'} x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency=".12" numOctaves="3" seed="8" result="noise" />
        <feColorMatrix in="noise" type="saturate" values="0" />
        <feComponentTransfer><feFuncA type="linear" slope=".20" /></feComponentTransfer>
        <feComposite in2="SourceAlpha" operator="in" result="texture" />
        <feBlend in="SourceGraphic" in2="texture" mode="multiply" />
      </filter>
    </defs>
    {mood && <>
      <g filter={grain} fill={wash} stroke={ink} strokeWidth="1.3" strokeLinejoin="round">
        <path d="M50 12c19-2 36 13 38 34 3 21-10 39-31 42-22 4-43-9-45-31-3-22 12-42 38-45Z" />
        <path d="M24 27c9-10 19-14 34-13" fill="none" stroke="#fff3d5" opacity=".7" />
      </g>
      <g fill="none" stroke={ink} strokeLinecap="round" strokeWidth="2.6">
        {mood === 'happy' || mood === 'content' ? <>
          <path d="M28 45q6-8 12-1M60 44q7-8 13 0" />
        </> : <><path d="M29 43l9 1M62 44l9-1" /><path d="M34 44v5m32-5v5" /></>}
        {mood === 'happy' ? <path d="M33 58q17 22 35-1" /> :
          mood === 'content' ? <path d="M36 60q14 13 29-1" /> :
          mood === 'okay' ? <path d="M38 62q12 3 24 0" /> :
          mood === 'a-bit-down' ? <path d="M36 66q14-8 28-2" /> : <path d="M34 68q16-16 32 0" />}
      </g>
      {(mood === 'happy' || mood === 'content') && <g fill="#c96957" opacity=".46" filter={grain}>
        <ellipse cx="26" cy="55" rx="8" ry="4" /><ellipse cx="74" cy="55" rx="8" ry="4" />
      </g>}
    </>}
    {weather && <>
      {(weather === 'sunny' || weather === 'clear-night') && <g filter={grain} stroke={ink} strokeWidth="1.6" strokeLinecap="round">
        {weather === 'sunny' ? <>
          <path fill={wash} d="M50 26c15-1 25 10 25 24S63 75 49 75 25 64 25 50s10-24 25-24Z" />
          <path fill="none" d="M50 9v11m0 60v11M9 50h11m60 0h11M20 20l9 10m42 42 9 9M20 80l9-10m42-42 9-9" />
        </> : <>
          <path fill={wash} d="M62 15c-23 5-34 32-22 50 9 15 24 20 40 13-8 10-20 14-33 12C24 86 11 69 14 48 17 28 34 13 52 12Z" />
          <path fill="#d8b674" d="m76 15 3 8 8 3-8 3-3 8-3-8-8-3 8-3Zm8 30 2 5 6 2-6 2-2 5-2-5-5-2 5-2Z" />
        </>}
      </g>}
      {['cloudy', 'rainy', 'stormy', 'snowy'].includes(weather) && <>
        <g fill="#a4b2b0" stroke={ink} strokeWidth="1.5" filter={grain} transform={weather === 'cloudy' ? 'translate(0 14)' : 'translate(0 0)'}>{cloud}</g>
        <path d="M24 42q10 5 20 1m15 1q10 3 20-1" fill="none" stroke={ink} opacity=".5" strokeWidth="1.3" />
        {weather === 'rainy' && <g stroke="#66899b" strokeWidth="3" strokeLinecap="round"><path d="m30 60-5 11m21-9-5 14m22-16-5 11m21-9-5 12" /></g>}
        {weather === 'stormy' && <path d="m54 49-14 23 12-2-6 21 23-31-15 2 8-13Z" fill="#d5a343" stroke={ink} strokeWidth="1.5" filter={grain} />}
        {weather === 'snowy' && <g stroke="#66899b" strokeWidth="1.8" strokeLinecap="round">
          {[29, 51, 73].map((x) => <path key={x} d={'M' + x + ' 61v17m-7-13 14 9m-14 0 14-9'} />)}
        </g>}
      </>}
      {weather === 'windy' && <g fill="none" stroke="#778d83" strokeWidth="3" strokeLinecap="round" filter={grain}>
        <path d="M12 35h49c19 0 17-22 3-22-9 0-12 7-10 12M8 49h69c21 0 20-22 7-23-8-1-12 5-11 11M18 64h39c18 0 19 22 5 24-9 1-13-6-12-12" />
        <path d="M22 42h22m-5 33h-17" stroke={ink} strokeWidth="1.2" />
      </g>}
    </>}
  </svg>;
}
