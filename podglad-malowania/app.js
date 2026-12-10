"use strict";

const form = document.querySelector("#settings");
const canvas = document.querySelector("#surface");
const context = canvas.getContext("2d");
const paletteStyle = getComputedStyle(document.documentElement);
const palette = Object.fromEntries(
  ["slate", "cararra", "carbon", "milano", "chalk", "planner-edge"].map(name => [name, paletteStyle.getPropertyValue("--" + name).trim()])
);
const background = document.createElement("canvas");
const backgroundContext = background.getContext("2d");
const hatch = document.createElement("canvas");
hatch.width = hatch.height = 8;
const hatchContext = hatch.getContext("2d");
hatchContext.fillStyle = palette.chalk;
hatchContext.fillRect(0, 0, 8, 8);
hatchContext.strokeStyle = palette["planner-edge"];
hatchContext.beginPath();
hatchContext.moveTo(0, 8);
hatchContext.lineTo(8, 0);
hatchContext.stroke();
const exclusionPattern = backgroundContext.createPattern(hatch, "repeat");
const summary = document.querySelector("#summary");
const message = document.querySelector("#message");
const obstacleList = document.querySelector("#obstacle-list");
const play = document.querySelector("#play");
const download = document.querySelector("#download");
const number = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });
const plurals = new Intl.PluralRules("pl-PL");
const laneNames = { one: "pas", few: "pasy", many: "pasów", other: "pasów" };
const fields = ["widthMm", "heightMm", "edgeMm", "toolWidthMm", "overlapPercent", "angleDeg"];

let plan = null;
let view = null;
let distance = 0;
let previousFrame = null;
let animation = null;

function addObstacle(values) {
  const row = document.createElement("div");
  row.className = "obstacle-row";
  for (const [field, caption] of [["xMm", "X"], ["yMm", "Y"], ["widthMm", "Szer."], ["heightMm", "Wys."]]) {
    const label = document.createElement("label");
    label.textContent = caption;
    const input = document.createElement("input");
    input.type = "number";
    input.step = "any";
    input.min = field === "xMm" || field === "yMm" ? "0" : "1";
    input.required = true;
    input.dataset.dimension = field;
    input.value = String(values[field]);
    label.append(input);
    row.append(label);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove";
  remove.textContent = "×";
  remove.setAttribute("aria-label", "Usuń obszar do ominięcia");
  remove.addEventListener("click", () => {
    row.remove();
    invalidate();
  });
  row.append(remove);
  obstacleList.append(row);
  return row;
}

function readSettings() {
  const settings = Object.fromEntries(fields.map((name) => [name, form.elements[name].valueAsNumber]));
  settings.sweep = form.elements.sweep.value;
  settings.obstacles = Array.from(obstacleList.children, (row) => Object.fromEntries(
    Array.from(row.querySelectorAll("input"), (input) => [input.dataset.dimension, input.valueAsNumber]),
  ));
  return settings;
}

function showMessage(text) {
  message.textContent = text;
  message.hidden = !text;
}

function invalidate() {
  if (!plan) return;
  stopPlayback();
  play.disabled = true;
  download.disabled = true;
  showMessage("Ustawienia zmienione. Wyznacz pasy ponownie.");
}

function recalculate() {
  stopPlayback();
  distance = 0;
  try {
    plan = globalThis.BoguPaintPlanner.createPlan(readSettings());
    play.disabled = !plan.segments.length;
    download.disabled = !plan.segments.length;
    const lanes = `${plan.laneCount} ${laneNames[plurals.select(plan.laneCount)]}`;
    summary.textContent = `${lanes} · ${number.format(plan.workLengthMm / 1000)} m pracy · kąt ${number.format(plan.input.angleDeg)}°`;
    showMessage(plan.segments.length ? "" : "Brak wolnego miejsca na pas roboczy przy tych ustawieniach.");
  } catch (error) {
    plan = null;
    play.disabled = true;
    download.disabled = true;
    summary.textContent = "";
    showMessage(error.message);
  }
  redrawBackground();
}

function pathLayer(segments, kind, stroke, width, dash = [], cap = "round") {
  if (width <= 0) return;
  backgroundContext.save();
  backgroundContext.strokeStyle = stroke;
  backgroundContext.lineWidth = width;
  backgroundContext.lineCap = cap;
  backgroundContext.setLineDash(dash);
  backgroundContext.beginPath();
  for (const segment of segments) {
    if (segment.kind !== kind) continue;
    backgroundContext.moveTo(view.x(segment.from.x), view.y(segment.from.y));
    backgroundContext.lineTo(view.x(segment.to.x), view.y(segment.to.y));
  }
  backgroundContext.stroke();
  backgroundContext.restore();
}

function redrawBackground() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = background.width = Math.round(width * pixelRatio);
  canvas.height = background.height = Math.round(height * pixelRatio);
  backgroundContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  backgroundContext.fillStyle = palette.slate;
  backgroundContext.fillRect(0, 0, width, height);
  view = null;

  if (plan) drawSurface(width, height);
  drawFrame();
}

function drawSurface(width, height) {
  const surface = plan.input;
  const scale = Math.min((width - 46) / surface.widthMm, (height - 58) / surface.heightMm);
  const areaWidth = surface.widthMm * scale;
  const areaHeight = surface.heightMm * scale;
  const left = (width - areaWidth) / 2;
  const top = (height - areaHeight) / 2 - 7;
  view = { x: (x) => left + x * scale, y: (y) => top + y * scale, scale };

  const ctx = backgroundContext;
  ctx.fillStyle = palette.cararra;
  ctx.strokeStyle = palette["planner-edge"];
  ctx.lineWidth = 1;
  ctx.fillRect(left, top, areaWidth, areaHeight);
  ctx.strokeRect(left, top, areaWidth, areaHeight);

  const zone = plan.workBounds;
  ctx.strokeStyle = palette["planner-edge"];
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(view.x(zone.left), view.y(zone.top), (zone.right - zone.left) * scale, (zone.bottom - zone.top) * scale);
  ctx.setLineDash([]);

  pathLayer(plan.segments, "work", palette.slate, surface.toolWidthMm * scale);
  pathLayer(plan.segments, "work", palette.milano, 1.7);
  for (const obstacle of surface.obstacles) {
    const x = view.x(obstacle.xMm);
    const y = view.y(obstacle.yMm);
    const w = obstacle.widthMm * scale;
    const h = obstacle.heightMm * scale;
    ctx.fillStyle = exclusionPattern;
    ctx.strokeStyle = palette.carbon;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
  }
  pathLayer(plan.segments, "travel", palette["planner-edge"], 1.4, [5, 4], "butt");
  ctx.fillStyle = palette.carbon;
  ctx.textAlign = "center";
  ctx.font = "400 13px " + paletteStyle.getPropertyValue("--font-ui").trim();
  ctx.fillText(`${number.format(surface.widthMm)} × ${number.format(surface.heightMm)} mm`, width / 2, top + areaHeight + 23);
}

function drawFrame() {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(background, 0, 0);
  if (!plan?.segments.length || !view) return;

  const path = plan.segments;
  let remainder = distance;
  let segment = path[0];
  for (const step of path) {
    segment = step;
    if (remainder <= step.lengthMm) break;
    remainder -= step.lengthMm;
  }
  const fraction = segment.lengthMm ? Math.min(1, remainder / segment.lengthMm) : 0;
  const point = {
    x: segment.from.x + (segment.to.x - segment.from.x) * fraction,
    y: segment.from.y + (segment.to.y - segment.from.y) * fraction,
  };
  const pixelRatio = window.devicePixelRatio || 1;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.beginPath();
  context.arc(view.x(point.x), view.y(point.y), 5, 0, Math.PI * 2);
  context.fillStyle = palette.milano;
  context.fill();
  context.strokeStyle = palette.carbon;
  context.lineWidth = 1.5;
  context.stroke();
}

function stopPlayback() {
  if (animation !== null) cancelAnimationFrame(animation);
  animation = null;
  previousFrame = null;
  play.textContent = "Odtwórz przejazd";
  play.setAttribute("aria-pressed", "false");
}

function frame(timestamp) {
  const total = plan.workLengthMm + plan.travelLengthMm;
  if (previousFrame !== null) {
    distance = Math.min(total, distance + Math.min(0.06, (timestamp - previousFrame) / 1000) * total / 11);
  }
  previousFrame = timestamp;
  drawFrame();
  if (distance >= total) stopPlayback();
  else animation = requestAnimationFrame(frame);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  recalculate();
});
form.addEventListener("input", invalidate);
play.addEventListener("click", () => {
  if (!plan?.segments.length) return;
  if (animation !== null) {
    stopPlayback();
    return;
  }
  if (distance >= plan.workLengthMm + plan.travelLengthMm) distance = 0;
  play.textContent = "Wstrzymaj przejazd";
  play.setAttribute("aria-pressed", "true");
  animation = requestAnimationFrame(frame);
});
download.addEventListener("click", () => {
  if (!plan?.segments.length) return;
  const documentData = { format: "bogu-robica.paint-preview.v1", simulationOnly: true, units: "mm", ...plan };
  const url = URL.createObjectURL(new Blob([JSON.stringify(documentData, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "bogurobica-plan-malowania.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.querySelector("#add-obstacle").addEventListener("click", () => {
  const w = Math.max(4, form.elements.widthMm.valueAsNumber || 1200);
  const h = Math.max(4, form.elements.heightMm.valueAsNumber || 800);
  const row = addObstacle({ xMm: Math.floor(w / 2), yMm: Math.floor(h / 2), widthMm: Math.min(120, Math.floor(w / 4)), heightMm: Math.min(90, Math.floor(h / 4)) });
  invalidate();
  row.querySelector("input").focus();
});

addObstacle({ xMm: 880, yMm: 500, widthMm: 145, heightMm: 94 });
recalculate();
new ResizeObserver(redrawBackground).observe(canvas.parentElement);
document.fonts.ready.then(redrawBackground);
