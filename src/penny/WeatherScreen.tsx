/** Penny fork: the Weather screen. Now, the next twelve hours as a curve with the rain under it, and the days ahead. */
import { Droplet, Droplets, Sunrise, Sunset, Thermometer, Wind } from 'lucide-react';
import { PENNY_DEFAULTS } from './config';
import { PennyWhale } from './DelightLayer';
import { outfit } from './delight';
import { useForecasts, WxIcon, WX_TEXT } from './PennyHome';
import { clock, feelsLike, inches, weatherLine, type Hour } from './screens';
import type { Hass } from './useParentHass';
import './notes.css';
import './screens.css';

const W = 980;
const H = 330;

function Curve({ hours }: { hours: Hour[] }) {
  if (hours.length < 2) return null;
  const temps = hours.map((h) => h.temperature);
  const lo = Math.min(...temps);
  const span = Math.max(6, Math.max(...temps) - lo);
  const step = W / hours.length;
  const x = (i: number) => step * (i + 0.5);
  const y = (t: number) => 130 - ((t - lo) / span) * 80;
  const pts = hours.map((h, i) => [x(i), y(h.temperature)] as const);
  // Smooth through every point, level at each one, so the line never dips below what is forecast.
  const line = pts.map(([px, py], i) => (i ? `C${(pts[i - 1][0] + px) / 2} ${pts[i - 1][1]} ${(pts[i - 1][0] + px) / 2} ${py} ${px} ${py}` : `M${px} ${py}`)).join(' ');
  const most = Math.max(0.12, ...hours.map((h) => h.precipitation || 0));
  return (
    <svg className="sc-curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Temperature and rain for the next hours">
      <defs><linearGradient id="scFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#60a5fa" stopOpacity=".32" /><stop offset="1" stopColor="#60a5fa" stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${pts[pts.length - 1][0]} 190 L${pts[0][0]} 190 Z`} fill="url(#scFill)" />
      <path d={line} fill="none" stroke="#93c5fd" strokeWidth="4" strokeLinecap="round" />
      {hours.map((h, i) => {
        const rain = h.precipitation || 0;
        const bar = rain >= 0.01 ? Math.max(6, (rain / most) * 74) : 0;
        return (
          <g key={h.datetime}>
            <circle cx={x(i)} cy={y(h.temperature)} r="6.5" fill="#fff" />
            <text x={x(i)} y={y(h.temperature) - 18} className="t">{Math.round(h.temperature)}°</text>
            {bar > 0 && <><rect x={x(i) - 19} y={286 - bar} width="38" height={bar} rx="7" fill="#3b82f6" /><text x={x(i)} y={278 - bar} className="r">{inches(rain)}</text></>}
            <text x={x(i)} y="318" className="h">{i ? new Date(h.datetime).toLocaleTimeString('en-US', { hour: 'numeric' }) : 'Now'}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function WeatherScreen({ hass }: { hass: Hass }) {
  const { hourly, daily } = useForecasts(hass, PENNY_DEFAULTS.weather);
  const w = hass.states[PENNY_DEFAULTS.weather];
  if (!w) return <div className="nt-view"><div className="nt-empty"><b>No weather right now</b></div></div>;
  const a = w.attributes;
  const now = new Date();
  const hours = (hourly as Hour[]).filter((h) => new Date(h.datetime).getTime() > now.getTime() - 3600000).slice(0, 24);
  const feels = feelsLike(a.temperature, a.wind_speed, a.humidity);
  const today = daily[0];
  const days = daily.slice(1);
  const lo = Math.min(...days.map((d) => d.templow ?? d.temperature));
  const hi = Math.max(...days.map((d) => d.temperature));
  const at = (t: number) => ((t - lo) / Math.max(1, hi - lo)) * 100;
  const sun = hass.states['sun.sun']?.attributes || {};
  const setsNext = sun.next_setting && sun.next_rising && new Date(sun.next_setting) < new Date(sun.next_rising);
  // On this screen she dresses for the weather, holidays or not.
  const cold = a.temperature <= 40 ? 'is-chilly' : '';
  const mood = outfit(new Date(2026, 5, 1, 12), { state: w.state === 'clear-night' ? 'cloudy' : w.state, temperature: a.temperature }) || cold;
  const wet = hours.slice(0, 12).some((h) => (h.precipitation || 0) >= 0.01);
  return (
    <div className="nt-view sc-view">
      <header className="nt-head"><div className="nt-title"><h1>Weather</h1><span>Say “Hey Penny, do I need a coat on Saturday?”</span></div></header>
      <div className="nt-scroll sc-weather">
        <section className="sc-card sc-hero">
          <div className="deg">{Math.round(a.temperature)}°</div>
          <div className="wh"><b>{WX_TEXT[w.state] || w.state}</b>
            {today && <span>High {Math.round(today.temperature)}°{today.templow != null && ` · Low ${Math.round(today.templow)}°`}</span>}</div>
          <PennyWhale mood={mood} className="awake" />
          <p>{weatherLine(hours, feels, a.wind_speed)}</p>
        </section>

        <h3>The next hours {wet && <em>bars: inches of rain</em>}</h3>
        <section className="sc-card"><Curve hours={hours.slice(0, 12)} /></section>

        <h3>The next days</h3>
        <section className="sc-card sc-days">
          {days.map((d) => {
            const low = d.templow ?? d.temperature;
            const rain = inches((d as unknown as Hour).precipitation);
            return (
              <div key={d.datetime} className="d">
                <b>{new Date(d.datetime).toLocaleDateString('en-US', { weekday: 'long' })}</b>
                <WxIcon cond={d.condition} size={48} />
                <span className="rain">{rain && <><Droplet size={20} />{rain} in</>}</span>
                <span className="lo">{Math.round(low)}°</span>
                <div className="rg"><i style={{ clipPath: `inset(0 ${Math.max(0, 97 - at(d.temperature))}% 0 ${Math.max(0, at(low) - 3)}% round 6px)` }} /></div>
                <span className="hi">{Math.round(d.temperature)}°</span>
              </div>
            );
          })}
        </section>

        <div className="sc-facts">
          <div className="sc-card"><Thermometer size={38} /><span>Feels like</span><b>{feels}°</b></div>
          <div className="sc-card"><Wind size={38} /><span>Wind</span><b>{Math.round(a.wind_speed ?? 0)} <small>{a.wind_speed_unit || 'mph'}</small></b></div>
          <div className="sc-card"><Droplets size={38} /><span>Humidity</span><b>{a.humidity ?? '–'}<small>%</small></b></div>
          {sun.next_setting && <div className="sc-card">{setsNext ? <Sunset size={38} /> : <Sunrise size={38} />}<span>{setsNext ? 'Sunset' : 'Sunrise'}</span>
            <b>{clock(new Date(setsNext ? sun.next_setting : sun.next_rising)).replace(/ [AP]M/, '')} <small>{setsNext ? 'PM' : 'AM'}</small></b></div>}
        </div>
      </div>
    </div>
  );
}
