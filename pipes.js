// The front of the organ: one pipe for each note, lit while it sounds. The
// tallest stand in the middle and neighbours in pitch stand on opposite sides,
// as in many organs.

const SVG = 'http://www.w3.org/2000/svg';
const HEIGHT = 170; // of the drawing; each pipe has a space 22 wide
const SPACE = 22;

const draw = (tag, attributes, ...children) => {
  const e = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, value);
  e.append(...children);
  return e;
};

const gradient = (id, upright, stops) => draw('linearGradient', { id, x2: upright ? 0 : 1, y2: upright ? 1 : 0 },
  ...stops.map(([offset, color, opacity = 1]) => draw('stop', { offset, 'stop-color': color, 'stop-opacity': opacity })));

function drawPipe(x, height, foot) {
  const top = HEIGHT - height;
  const mouth = HEIGHT - foot;
  const [l, r, c] = [x + 1.2, x + SPACE - 1.2, x + SPACE / 2];
  const body = `M${l} ${top}V${mouth}L${c - 3} ${HEIGHT}H${c + 3}L${r} ${mouth}V${top}Z`;
  const lips = `M${l + 3} ${mouth - 1.5}V${mouth - 9}L${c} ${mouth - 25}L${r - 3} ${mouth - 9}V${mouth - 1.5}Z`;
  return draw('g', { class: 'pipe' },
    draw('path', { d: body, fill: 'url(#tin)' }),
    draw('path', { class: 'lit', d: body, fill: 'url(#gold)' }),
    draw('ellipse', { cx: c, cy: top, rx: r - c, ry: 2.6, fill: '#1c1410', stroke: '#c9c3b6', 'stroke-width': 0.8 }),
    draw('path', { d: `M${l} ${mouth}L${c - 3} ${HEIGHT}H${c + 3}L${r} ${mouth}Z`, fill: 'url(#foot)' }),
    draw('path', { d: lips, fill: 'url(#lip)', stroke: 'rgb(30 20 12 / .5)', 'stroke-width': 0.8 }),
    draw('rect', { x: l + 3, y: mouth - 4.5, width: r - l - 6, height: 4.5, fill: '#120b07' }),
    draw('rect', { class: 'lit', x: l + 3, y: mouth - 4.5, width: r - l - 6, height: 4.5, fill: '#fff3c4' }));
}

export class Pipes {
  constructor(element) {
    this.element = element;
    this.lit = new Set();
  }

  build(low, count) {
    this.low = low;
    this.lit.clear();
    const middle = count >> 1;
    const width = count * SPACE;
    this.pipes = Array.from({ length: count }, (_, i) => {
      const away = (i + 1) >> 1; // from the middle
      const x = (middle + (i % 2 ? -away : away)) * SPACE;
      const size = 1 - (away / middle) ** 0.85;
      return drawPipe(x, 76 + 80 * size, 26 + 16 * size);
    });
    // Woodwork above the pipes, following the line of their tops
    const edge = `M0 88C${width * 0.2} 84 ${width * 0.33} 50 ${width * 0.41} 26C${width * 0.45} 13 ${width * 0.47} 7 ${width / 2} 7`
      + `C${width * 0.53} 7 ${width * 0.55} 13 ${width * 0.59} 26C${width * 0.67} 50 ${width * 0.8} 84 ${width} 88`;
    this.element.replaceChildren(draw('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, preserveAspectRatio: 'none' },
      draw('defs', {},
        gradient('tin', false, [[0, '#45413d'], [0.1, '#8b8680'], [0.27, '#f4f1ea'], [0.4, '#c5c0b7'], [0.68, '#87827b'], [0.88, '#4f4a45'], [1, '#2f2b28']]),
        gradient('gold', false, [[0, '#7a4a0c'], [0.12, '#d79a35'], [0.3, '#fffbe2'], [0.45, '#ffdf86'], [0.7, '#dc9c34'], [1, '#6d3f0a']]),
        gradient('foot', true, [[0, '#000', 0.05], [1, '#000', 0.55]]),
        gradient('lip', true, [[0, '#fff', 0.5], [0.5, '#fff', 0.05], [1, '#000', 0.4]]),
        draw('pattern', { id: 'grain', width: 640, height: 320, patternUnits: 'userSpaceOnUse' },
          draw('image', { href: 'textures/walnut.webp', width: 640, height: 320, preserveAspectRatio: 'none' }))),
      ...this.pipes,
      draw('path', { d: `${edge}V0H0Z`, fill: 'url(#grain)' }),
      draw('path', { d: edge, fill: 'none', stroke: 'rgb(0 0 0 / .45)', 'stroke-width': 9, transform: 'translate(0 5)' }),
      draw('path', { d: edge, fill: 'none', stroke: '#6b4a1c', 'stroke-width': 4.5 }),
      draw('path', { d: edge, fill: 'none', stroke: '#e8c877', 'stroke-width': 1.8, transform: 'translate(0 -.8)' })));
  }

  show(notes) {
    const now = new Set(notes.map((n) => this.pipes[n - this.low]).filter(Boolean));
    for (const pipe of this.lit) if (!now.has(pipe)) pipe.classList.remove('sounding');
    for (const pipe of now) if (!this.lit.has(pipe)) pipe.classList.add('sounding');
    this.lit = now;
  }
}
