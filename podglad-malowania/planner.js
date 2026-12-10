(function (root) {
  'use strict';

  const MAX_DIMENSION_MM = 100000;
  const MAX_OBSTACLES = 100;
  const MAX_LANES = 2000;
  const MAX_SEGMENTS = 20000;
  const CLEARANCE_MM = 0.000001;

  function inRange(value, min, max, label) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${label} musi mieścić się od ${min} do ${max}.`);
    }
    return value;
  }

  function normalize(input) {
    if (!input || typeof input !== 'object') {
      throw new Error('Wprowadź dane pola.');
    }

    const widthMm = inRange(input.widthMm, 1, MAX_DIMENSION_MM, 'Szerokość pola');
    const heightMm = inRange(input.heightMm, 1, MAX_DIMENSION_MM, 'Wysokość pola');
    const edgeMm = inRange(input.edgeMm, 0, MAX_DIMENSION_MM, 'Margines');
    const toolWidthMm = inRange(input.toolWidthMm, 1, MAX_DIMENSION_MM, 'Szerokość śladu');
    const overlapPercent = inRange(input.overlapPercent, 0, 99, 'Zakład procentowy');
    const angleDeg = inRange(input.angleDeg, -90, 90, 'Kąt aplikatora');
    const sweep = input.sweep;
    const obstacles = input.obstacles === undefined ? [] : input.obstacles;

    if (sweep !== 'horizontal' && sweep !== 'vertical') {
      throw new Error('Wybierz poziomy albo pionowy kierunek pasów.');
    }
    if (!Array.isArray(obstacles) || obstacles.length > MAX_OBSTACLES) {
      throw new Error(`Podaj listę zawierającą do ${MAX_OBSTACLES} przeszkód.`);
    }

    return {
      widthMm, heightMm, edgeMm, toolWidthMm, overlapPercent, angleDeg, sweep,
      obstacles: Array.from(obstacles, (obstacle, index) => {
        const { xMm, yMm, widthMm: width, heightMm: height } = obstacle || {};
        if (![xMm, yMm, width, height].every(Number.isFinite)
            || xMm < 0 || yMm < 0 || width <= 0 || height <= 0
            || xMm + width > widthMm || yMm + height > heightMm) {
          throw new Error(`Przeszkoda ${index + 1} musi mieć dodatnie wymiary i mieścić się w polu.`);
        }
        return { xMm, yMm, widthMm: width, heightMm: height };
      }),
    };
  }

  function freeIntervals(start, end, across, blocked) {
    const result = [];
    let cursor = start;

    for (const box of blocked) {
      if (box.alongStart >= end) break;
      if (across < box.acrossStart || across > box.acrossEnd || box.alongEnd <= cursor) continue;
      if (box.alongStart - cursor > CLEARANCE_MM) result.push([cursor, box.alongStart]);

      cursor = box.alongEnd;
      if (cursor >= end) return result;
    }
    if (end - cursor > CLEARANCE_MM) result.push([cursor, end]);
    return result;
  }

  function createPlan(rawInput) {
    const input = normalize(rawInput);
    const { widthMm, heightMm, edgeMm, toolWidthMm, overlapPercent } = input;
    const workBounds = {
      left: edgeMm, top: edgeMm, right: widthMm - edgeMm, bottom: heightMm - edgeMm,
    };
    const horizontal = input.sweep === 'horizontal';
    const radius = toolWidthMm / 2;
    const alongStart = (horizontal ? workBounds.left : workBounds.top) + radius;
    const alongEnd = (horizontal ? workBounds.right : workBounds.bottom) - radius;
    const acrossStart = (horizontal ? workBounds.top : workBounds.left) + radius;
    const acrossEnd = (horizontal ? workBounds.bottom : workBounds.right) - radius;

    if (alongEnd - alongStart <= CLEARANCE_MM || acrossEnd < acrossStart - CLEARANCE_MM) {
      throw new Error('Za mało miejsca na ślad aplikatora z tym marginesem.');
    }

    const acrossLength = Math.max(0, acrossEnd - acrossStart);
    const maxSpacing = toolWidthMm * (1 - overlapPercent / 100);
    const gaps = Math.ceil(acrossLength / maxSpacing);
    if (gaps + 1 > MAX_LANES) {
      throw new Error('Za dużo pasów. Zmniejsz zakład albo zwiększ szerokość śladu.');
    }

    // Dodatkowy odstęp od rozszerzonego prostokąta eliminuje styczność śladu z przeszkodą.
    const clearance = radius + CLEARANCE_MM;
    const blocked = input.obstacles.map(({ xMm, yMm, widthMm, heightMm }) => ({
      alongStart: (horizontal ? xMm : yMm) - clearance,
      alongEnd: (horizontal ? xMm + widthMm : yMm + heightMm) + clearance,
      acrossStart: (horizontal ? yMm : xMm) - clearance,
      acrossEnd: (horizontal ? yMm + heightMm : xMm + widthMm) + clearance,
    })).sort((a, b) => a.alongStart - b.alongStart);

    const segments = [];
    let previousEnd;
    let workLengthMm = 0;
    let travelLengthMm = 0;
    let laneCount = 0;
    const point = (along, across) => horizontal ? { x: along, y: across } : { x: across, y: along };

    function addSegment(kind, from, to) {
      if (segments.length >= MAX_SEGMENTS) {
        throw new Error('Za dużo odcinków. Zmniejsz liczbę przeszkód albo powiększ odstęp pasów.');
      }
      const lengthMm = Math.hypot(to.x - from.x, to.y - from.y);
      segments.push({ kind, from, to, lengthMm });
      if (kind === 'work') workLengthMm += lengthMm;
      else travelLengthMm += lengthMm;
    }

    for (let index = 0; index <= gaps; index += 1) {
      const across = gaps ? acrossStart + acrossLength * (index / gaps) : (acrossStart + acrossEnd) / 2;
      const intervals = freeIntervals(alongStart, alongEnd, across, blocked);
      if (!intervals.length) continue;

      const reverse = laneCount % 2 === 1;
      if (reverse) intervals.reverse();
      laneCount += 1;
      for (const [start, end] of intervals) {
        const from = point(reverse ? end : start, across);
        const to = point(reverse ? start : end, across);
        if (previousEnd && (previousEnd.x !== from.x || previousEnd.y !== from.y)) {
          // Przejazd jest punktem odniesienia podglądu poza powierzchnią pracy.
          addSegment('travel', previousEnd, from);
        }
        addSegment('work', from, to);
        previousEnd = to;
      }
    }

    return { input, workBounds, segments, workLengthMm, travelLengthMm, laneCount };
  }

  const planner = { createPlan };
  root.BoguPaintPlanner = planner;
  if (typeof module === 'object' && module.exports) module.exports = planner;
})(globalThis);
