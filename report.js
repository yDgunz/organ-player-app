// The chart in a tuning report: a bar for each pipe, up when sharp, down when flat.

import { noteName } from './keyboard.js';

const SVG = 'http://www.w3.org/2000/svg';
const W = 1000;
const H = 300;
const LEFT = 74;
const TOP = 12;
const BOTTOM = 34;
export const OUT = 5; // cents: beyond this a pipe is called out of tune

const draw = (tag, attributes, text) => {
  const e = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, value);
  if (text !== undefined) e.textContent = text;
  return e;
};

export const wordsFor = (cents) => (cents === null ? 'not heard'
  : Math.abs(cents) <= OUT ? 'in tune'
    : `${Math.abs(cents).toFixed(0)} cents ${cents < 0 ? 'flat' : 'sharp'}`);

export function drawReport(box, { cents, low }) {
  const most = Math.max(0, ...cents.map((c) => Math.abs(c ?? 0)));
  const range = [20, 40, 60, 100, 140].find((r) => r >= most) || 140;
  const middle = TOP + (H - TOP - BOTTOM) / 2;
  const y = (c) => middle - (c / range) * ((H - TOP - BOTTOM) / 2);
  const wide = (W - LEFT) / cents.length;
  const svg = draw('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'How far each pipe is from being in tune. The list below has the same figures.' });
  svg.append(draw('rect', { x: LEFT, y: y(OUT), width: W - LEFT, height: y(-OUT) - y(OUT), class: 'band' }));
  for (const c of [range, range / 2, 0, -range / 2, -range]) {
    svg.append(
      draw('line', { x1: LEFT, x2: W, y1: y(c), y2: y(c), class: c ? 'grid' : 'zero' }),
      draw('text', { x: LEFT - 8, y: y(c) + 5, 'text-anchor': 'end' }, c ? `${Math.abs(c)} ${c > 0 ? 'sharp' : 'flat'}` : 'in tune'),
    );
  }
  const tip = document.createElement('p');
  tip.className = 'tip';
  tip.hidden = true;
  cents.forEach((c, i) => {
    const x = LEFT + i * wide;
    const g = draw('g', { class: 'pipeBar' });
    if (c === null) {
      g.append(draw('path', { d: `M${x + wide / 2 - 4} ${middle - 4}l8 8m0 -8l-8 8`, class: 'missed' }));
    } else if (c !== undefined) { // undefined: still to be checked
      const [a, b] = [Math.min(y(c), middle), Math.max(y(c), middle)];
      g.append(draw('rect', {
        x: x + 2.5, y: a, width: wide - 5, height: Math.max(1.5, b - a), rx: Math.min(3, (b - a) / 2),
        class: Math.abs(c) <= OUT ? 'fine' : c > 0 ? 'sharp' : 'flat',
      }));
    }
    g.append(draw('rect', { x, y: TOP, width: wide, height: H - TOP - BOTTOM, class: 'hit' }));
    g.onpointerenter = () => {
      tip.textContent = `Pipe ${i + 1}, ${noteName(low + i)}: ${c === undefined ? 'not checked yet' : wordsFor(c)}`;
      tip.hidden = false;
      tip.style.left = `${Math.min(86, Math.max(14, ((x + wide / 2) / W) * 100))}%`;
    };
    g.onpointerleave = () => { tip.hidden = true; };
    svg.append(g);
    if ((low + i) % 12 === 0) svg.append(draw('text', { x: x + wide / 2, y: H - 10, 'text-anchor': 'middle' }, noteName(low + i)));
  });
  box.replaceChildren(svg, tip);
}
