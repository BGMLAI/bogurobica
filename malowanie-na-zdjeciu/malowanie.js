'use strict';

const element = id => document.getElementById(id);
const stage = element('stage');
const width = 1000;
const svgNS = 'http://www.w3.org/2000/svg';
const samplePhoto = { source: 'sciana.jpg', label: 'Zdjęcie przykładowe', height: width * 853 / 1280, isSample: true };
const sampleField = [[.60,.40],[.78,.32],[.78,.62],[.60,.58]].map(([x,y]) => ({ x: x * width, y: y * samplePhoto.height }));
let height = 700;
let points = [];
let segments = [];
let closed = false;
let ready = false;
let sampleActive = true;
let currentObjectURL = '';
let loadTicket = 0;
let cursor = { x: 500, y: 350 };
let animation = 0;
let mode;
let tracePhoto = null;
let traceDrawing = freshTrace();
let markerDirection = 'horizontal';

function freshTrace(photoHeight = 700) {
  return { points: [], closed: false, cursor: { x: width / 2, y: photoHeight / 2 },
    direction: 'horizontal', message: 'Dotknij kolejno narożników wybranego pola na zdjęciu.' };
}

const pair = point => point.x + ',' + point.y;
const linePath = (a, b) => 'M' + pair(a) + 'L' + pair(b);
const announce = message => { element('state').textContent = message; };

function stopAnimation(clear = true) {
  cancelAnimationFrame(animation);
  animation = 0;
  element('play').textContent = 'Odtwórz ruch';
  element('head').setAttribute('r', 0);
  if (clear) element('progress').setAttribute('d', '');
}

function updateButtons() {
  element('undo').disabled = !points.length;
  element('reset').disabled = !points.length;
  element('close').disabled = closed || points.length < 3;
  element('play').disabled = !closed || !segments.length;
  element('example').disabled = !ready || !sampleActive;
  element('example').hidden = !sampleActive;
  element('sample').hidden = sampleActive && ready;
}

function screenUnit() {
  const matrix = stage.getScreenCTM();
  return matrix && matrix.a > 0 ? 1 / matrix.a : 1;
}

function render() {
  const ordered = closed ? [...points, points[0]] : points;
  const outline = ordered.map(pair).join(' ');
  element('outline').setAttribute('points', outline);
  element('fill').setAttribute('points', closed ? outline : '');
  element('clip-polygon').setAttribute('points', closed ? outline : '');
  element('lanes').setAttribute('d', segments.map(s => linePath(s.a, s.b)).join(''));
  element('vertices').replaceChildren(...(mode === 'markers' ? [] : points).map((point, index) => {
    const dot = document.createElementNS(svgNS, 'circle');
    dot.setAttribute('cx', point.x);
    dot.setAttribute('cy', point.y);
    dot.setAttribute('r', (index === 0 && !closed ? 5 : 3.2) * screenUnit());
    return dot;
  }));
  updateButtons();
}

function showMarkers() {
  // From each field corner, extend its two adjacent edges out onto the bare wall.
  const marks = sampleField.map((corner, index) => {
    const side = index === 1 || index === 2 ? 19 : 15;
    const outward = other => {
      const length = Math.hypot(corner.x - other.x, corner.y - other.y);
      return [(corner.x - other.x) * side / length, (corner.y - other.y) * side / length];
    };
    const xAxis = outward(sampleField[(index + 1) % sampleField.length]);
    const yAxis = outward(sampleField[(index + sampleField.length - 1) % sampleField.length]);
    const mark = document.createElementNS(svgNS, 'use');
    mark.setAttribute('href', '#wall-marker');
    mark.setAttribute('transform', 'matrix(' + [...xAxis, ...yAxis, corner.x, corner.y].join(' ') + ')');
    return mark;
  });
  element('markers').replaceChildren(...marks);
}

function showPhoto(photo, viewBox) {
  height = photo.height;
  ready = true;
  sampleActive = photo.isSample;
  stage.setAttribute('viewBox', viewBox || '0 0 ' + width + ' ' + height);
  element('photo').setAttribute('height', height);
  element('photo').setAttribute('href', photo.source);
  element('photo-name').textContent = photo.label;
  element('photo-credit').hidden = !photo.isSample;
}

function showTrace() {
  if (tracePhoto) {
    showPhoto(tracePhoto);
  } else {
    ready = false;
    sampleActive = true;
    element('photo').removeAttribute('href');
    element('photo-name').textContent = '';
  }
  points = traceDrawing.points;
  closed = traceDrawing.closed;
  cursor = traceDrawing.cursor;
  element('direction').value = traceDrawing.direction;
  segments = closed ? makeLanes() : [];
  render();
  announce(tracePhoto ? traceDrawing.message : 'Wczytywanie zdjęcia…');
}

function setMode(next) {
  if (mode === next) return;
  if (mode === 'trace') {
    traceDrawing = { points, closed, cursor, direction: element('direction').value,
      message: closed ? 'Pole zamknięte. Możesz odtworzyć pasy malowania.' : traceStatus() };
  } else if (mode === 'markers') {
    markerDirection = element('direction').value;
  }
  stopAnimation();
  mode = next;
  const markers = mode === 'markers';
  document.querySelector('input[name="mode"][value="' + next + '"]').checked = true;
  document.body.classList.toggle('marker-view', markers);
  document.querySelectorAll('.trace-control').forEach(control => { control.hidden = markers; });
  document.querySelector('.marker-explanation').hidden = !markers;
  element('cursor').setAttribute('visibility', 'hidden');
  element('method-heading').textContent = markers ? 'Cztery narożniki' : 'Obrys palcem';
  stage.setAttribute('tabindex', markers ? '-1' : '0');
  stage.setAttribute('role', markers ? 'img' : 'group');
  stage.setAttribute('aria-label', markers ? 'Cztery markery na ścianie wyznaczają pole z pasami malowania' : 'Pole rysowania na zdjęciu ściany');
  stage.setAttribute('aria-describedby', markers ? 'image-note' : 'keyboard-hint');
  element('image-note').textContent = markers
    ? 'Ilustracja na przykładowej ścianie. Rozpoznawanie fizycznych markerów przez kamerę robota jest w projekcie.'
    : 'Podgląd na zdjęciu pokazuje kształt i kolejność pasów. Rzeczywista skala ściany i ustawienie maszyny wymagają kalibracji.';
  if (markers) {
    showPhoto(samplePhoto, '475 165 415 277');
    element('photo-name').textContent = 'Przykład z markerami';
    points = sampleField;
    closed = true;
    element('direction').value = markerDirection;
    segments = makeLanes();
    showMarkers();
    render();
    announce('Pasy wypełniają pole między czterema markerami. Odtwórz ruch, by prześledzić ich kolejność.');
  } else {
    element('markers').replaceChildren();
    showTrace();
  }
}

function resetDrawing(message) {
  stopAnimation();
  points = [];
  segments = [];
  closed = false;
  render();
  if (message) announce(message);
}

function traceStatus() {
  if (!points.length) return 'Dotknij pierwszego narożnika na zdjęciu.';
  if (points.length < 3) return 'Liczba punktów: ' + points.length + '. Zaznacz kolejny narożnik.';
  return 'Liczba punktów: ' + points.length + '. Dodaj narożnik lub zamknij obrys.';
}

const turn = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function within(a, b, p) {
  const tolerance = 0.00001;
  return Math.abs(turn(a, b, p)) < tolerance &&
    p.x >= Math.min(a.x, b.x) - tolerance && p.x <= Math.max(a.x, b.x) + tolerance &&
    p.y >= Math.min(a.y, b.y) - tolerance && p.y <= Math.max(a.y, b.y) + tolerance;
}

function intersects(a, b, c, d) {
  if (within(a, b, c) || within(a, b, d) || within(c, d, a) || within(c, d, b)) return true;
  return (turn(a, b, c) > 0) !== (turn(a, b, d) > 0) &&
    (turn(c, d, a) > 0) !== (turn(c, d, b) > 0);
}

function addPoint(point, allowTapClose = false) {
  if (!ready || closed) return;
  if (allowTapClose && points.length >= 3 &&
      Math.hypot(point.x - points[0].x, point.y - points[0].y) < 9 * screenUnit()) {
    closeRegion();
    return;
  }
  if (points.length >= 100) { announce('Obrys ma już 100 narożników. Zamknij go lub cofnij punkt.'); return; }
  if (points.some(p => Math.hypot(p.x - point.x, p.y - point.y) < .1)) {
    announce('Ten punkt jest już w obrysie. Wskaż inne miejsce.');
    return;
  }
  const last = points.at(-1);
  if (points.length >= 2 && within(points.at(-2), last, point)) {
    announce('Ten odcinek pokrywa się z poprzednim. Wskaż inny narożnik.');
    return;
  }
  for (let i = 0; i < points.length - 2; i++) {
    if (intersects(last, point, points[i], points[i + 1])) {
      announce('Ten odcinek przeciąłby obrys. Wskaż narożnik po tej samej stronie krawędzi.');
      return;
    }
  }
  points.push({ x: point.x, y: point.y });
  render();
  announce(traceStatus());
}

// Each scan line can contain several disjoint intervals in a concave region.
// The half-open crossing rule counts a vertex only once.
function makeLanes() {
  const vertical = element('direction').value === 'vertical';
  const across = p => vertical ? p.x : p.y;
  const along = p => vertical ? p.y : p.x;
  const point = (a, c) => vertical ? { x: c, y: a } : { x: a, y: c };
  const low = Math.min(...points.map(across));
  const high = Math.max(...points.map(across));
  const count = Math.min(32, Math.max(3, Math.round((high - low) / (Math.min(width, height) / 30))));
  const result = [];
  for (let row = 0; row < count; row++) {
    const c = low + (row + .5) * (high - low) / count;
    const crossings = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const aCross = across(a), bCross = across(b);
      if ((aCross <= c && c < bCross) || (bCross <= c && c < aCross)) {
        crossings.push(along(a) + (c - aCross) * (along(b) - along(a)) / (bCross - aCross));
      }
    }
    crossings.sort((a, b) => a - b);
    if (row % 2) crossings.reverse();
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const length = Math.abs(crossings[i + 1] - crossings[i]);
      if (length > .001) result.push({ a: point(crossings[i], c), b: point(crossings[i + 1], c), length });
    }
  }
  return result;
}

function closeRegion() {
  if (closed || points.length < 3) return;
  const last = points.at(-1), first = points[0];
  for (let i = 1; i < points.length - 2; i++) {
    if (intersects(last, first, points[i], points[i + 1])) {
      announce('Zamknięcie przecięłoby obrys. Cofnij ostatni punkt lub dodaj kolejny narożnik.');
      return;
    }
  }
  const twiceArea = points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  if (Math.abs(twiceArea) < .00004 * width * height ||
      within(first, points[1], last) || within(points.at(-2), last, first)) {
    announce('Obrys jest za wąski albo jego krawędzie nachodzą na siebie. Przesuń granicę, cofając punkt.');
    return;
  }
  closed = true;
  segments = makeLanes();
  render();
  announce('Pole zamknięte. Odcinki malowania: ' + segments.length + '. Możesz odtworzyć ruch.');
}

function undo() {
  if (mode !== 'trace' || !points.length) return;
  stopAnimation();
  closed = false;
  segments = [];
  points.pop();
  render();
  announce(traceStatus());
}

function play() {
  if (animation) {
    stopAnimation(false);
    announce('Ruch zatrzymany. Możesz odtworzyć go od początku.');
    return;
  }
  if (!closed || !segments.length) return;
  const total = segments.reduce((sum, segment) => sum + segment.length, 0);
  const duration = Math.max(2500, Math.min(10000, segments.length * 480));
  const start = performance.now();
  const head = element('head');
  element('play').textContent = 'Zatrzymaj ruch';
  announce('Odtwarzanie pasów w zaznaczonym polu.');
  function draw(now) {
    const fraction = Math.min(1, (now - start) / duration);
    let remaining = total * fraction;
    let path = '';
    for (const segment of segments) {
      const part = Math.min(1, Math.max(0, remaining / segment.length));
      const end = { x: segment.a.x + (segment.b.x - segment.a.x) * part,
        y: segment.a.y + (segment.b.y - segment.a.y) * part };
      path += linePath(segment.a, end);
      head.setAttribute('cx', end.x);
      head.setAttribute('cy', end.y);
      head.setAttribute('r', 4.5 * screenUnit());
      remaining -= segment.length;
      if (remaining <= 0) break;
    }
    element('progress').setAttribute('d', path);
    if (fraction < 1) animation = requestAnimationFrame(draw);
    else {
      stopAnimation(false);
      announce('Podgląd zakończony. Możesz ponownie odtworzyć ruch lub zmienić kierunek pasów.');
    }
  }
  animation = requestAnimationFrame(draw);
}

stage.addEventListener('click', event => {
  if (!ready || closed || (event.detail === 0 && event.clientX === 0 && event.clientY === 0)) return;
  const matrix = stage.getScreenCTM();
  if (!matrix) return;
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) return;
  cursor = { x: p.x, y: p.y };
  element('cursor').setAttribute('visibility', 'hidden');
  addPoint(cursor, true);
});
stage.addEventListener('keydown', event => {
  if (!ready || mode !== 'trace') return;
  const step = (event.shiftKey ? 1 : 7) * screenUnit();
  const directions = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (event.key === 'Backspace') { event.preventDefault(); undo(); return; }
  if (closed) return;
  if (event.key === 'Enter') { event.preventDefault(); addPoint({ ...cursor }); return; }
  if (!Object.hasOwn(directions, event.key)) return;
  event.preventDefault();
  const [dx, dy] = directions[event.key];
  cursor.x = Math.min(width, Math.max(0, cursor.x + dx));
  cursor.y = Math.min(height, Math.max(0, cursor.y + dy));
  showCursor();
});
function showCursor() {
  if (!ready || closed) return;
  element('cursor').setAttribute('visibility', 'visible');
  element('cursor').setAttribute('transform', 'translate(' + cursor.x + ' ' + cursor.y + ') scale(' + screenUnit() + ')');
}
stage.addEventListener('focus', showCursor);
stage.addEventListener('blur', () => element('cursor').setAttribute('visibility', 'hidden'));
element('undo').addEventListener('click', undo);
element('reset').addEventListener('click', () => resetDrawing('Pole wyczyszczone. Zaznacz pierwszy narożnik.'));
element('close').addEventListener('click', closeRegion);
element('play').addEventListener('click', play);
element('direction').addEventListener('change', () => {
  if (!closed) return;
  stopAnimation();
  segments = makeLanes();
  render();
  announce('Kierunek zmieniony. Odcinki malowania: ' + segments.length + '.');
});
element('example').addEventListener('click', () => {
  if (!sampleActive || !ready) return;
  resetDrawing();
  points = [...sampleField];
  closeRegion();
});

function displayImage(source, label, isSample, ticket) {
  const image = new Image();
  image.onload = () => {
    if (ticket !== loadTicket) { if (!isSample) URL.revokeObjectURL(source); return; }
    if (currentObjectURL) URL.revokeObjectURL(currentObjectURL);
    currentObjectURL = isSample ? '' : source;
    tracePhoto = { source, label, isSample, height: width * image.naturalHeight / image.naturalWidth };
    traceDrawing = freshTrace(tracePhoto.height);
    if (mode === 'trace') { stopAnimation(); showTrace(); }
  };
  image.onerror = () => {
    if (!isSample) URL.revokeObjectURL(source);
    if (ticket !== loadTicket) return;
    reportPhotoError('Nie udało się otworzyć tego zdjęcia. Wybierz inny plik JPG, PNG lub WebP.');
    updateButtons();
  };
  image.src = source;
}

function reportPhotoError(message) {
  traceDrawing.message = message;
  if (mode === 'trace') announce(message);
}

function loadSample() { displayImage('sciana.jpg', 'Zdjęcie przykładowe', true, ++loadTicket); }
element('sample').addEventListener('click', loadSample);
element('upload').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const ticket = ++loadTicket;
  try {
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (ticket !== loadTicket) return;
    const header = String.fromCharCode(...bytes);
    const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const isPng = header.startsWith('\x89PNG\r\n\x1a\n');
    const isWebp = header.startsWith('RIFF') && header.slice(8) === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) {
      reportPhotoError('Nieobsługiwany format. Wybierz zdjęcie JPG, PNG lub WebP.');
      return;
    }
    displayImage(URL.createObjectURL(file), file.name, false, ticket);
  } catch {
    if (ticket === loadTicket) reportPhotoError('Nie udało się odczytać pliku. Wybierz zdjęcie ponownie.');
  }
});
new ResizeObserver(() => render()).observe(stage);
const modeFromHash = () => setMode(location.hash === '#markery' ? 'markers' : 'trace');
document.querySelectorAll('input[name="mode"]').forEach(radio => {
  radio.addEventListener('change', () => {
    setMode(radio.value);
    location.hash = radio.value === 'markers' ? 'markery' : 'obrys';
  });
});
window.addEventListener('hashchange', modeFromHash);
modeFromHash();
loadSample();
