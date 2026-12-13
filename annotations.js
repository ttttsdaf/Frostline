const COMPACT_LABEL_LIMIT = 3;
const DESKTOP_LABEL_LIMIT = 5;
const LABEL_WIDTH = 16;
const LABEL_HEIGHT = 12;
const EDGE_GAP = 16;
const LINK_LIMIT = 5;
const LINK_DISTANCE_SQUARED = 2.0 ** 2;

function overlaps(a, b) {
  return a.left < b.right + 7 && a.right > b.left - 7
    && a.top < b.bottom + 7 && a.bottom > b.top - 7;
}

function findLabel(marker, previous, width, height, occupied, anchors) {
  const side = marker.x > width * 0.62 ? -1 : 1;
  const rise = marker.y < EDGE_GAP + LABEL_HEIGHT + 6 ? 1 : -1;
  const choices = [[side, rise], [side, -rise], [-side, rise], [-side, -rise]];
  if (previous) choices.unshift(previous);

  for (const [horizontal, vertical] of choices) {
    const tipX = marker.x + horizontal * 5;
    const tipY = marker.y + vertical * 4;
    const left = horizontal > 0 ? tipX + 3 : tipX - LABEL_WIDTH - 3;
    const top = tipY + vertical * 3 - LABEL_HEIGHT / 2;
    const rect = { left, top, right: left + LABEL_WIDTH, bottom: top + LABEL_HEIGHT };
    if (rect.left < EDGE_GAP || rect.right > width - EDGE_GAP
      || rect.top < EDGE_GAP || rect.bottom > height - EDGE_GAP) continue;
    if (occupied.some((other) => overlaps(rect, other))) continue;
    if (anchors.some((anchor) => anchor.x > rect.left - 5 && anchor.x < rect.right + 5
      && anchor.y > rect.top - 5 && anchor.y < rect.bottom + 5)) continue;
    return { tipX, tipY, rect, direction: [horizontal, vertical] };
  }
  return null;
}

function drawAnchor(context, marker, scale) {
  // Align both bars with the backing pixels, including at fractional DPR.
  const pixel = 1 / scale;
  const x = Math.round(marker.x * scale - 0.5) * pixel;
  const y = Math.round(marker.y * scale - 0.5) * pixel;
  const arm = Math.round((2.2 + marker.strength * 1.35) * scale) * pixel;
  const opacity = marker.selected ? Math.min(1, 0.22 + marker.strength * 0.78) : marker.strength ** 2;
  context.globalAlpha = opacity * 0.94;
  context.fillStyle = '#f8fbff';
  context.beginPath();
  context.rect(x - arm, y, 2 * arm + pixel, pixel);
  context.rect(x, y - arm, pixel, 2 * arm + pixel);
  context.fill();
}

function drawLabel(context, marker, placement, strength, scale, glyphs) {
  const { tipX, tipY, rect, direction } = placement;
  const [horizontal, vertical] = direction;

  context.globalAlpha = strength * 0.68;
  context.strokeStyle = '#eef6ff';
  context.lineWidth = 0.85;
  context.beginPath();
  context.moveTo(marker.x + horizontal * 3.2, marker.y + vertical * 2.8);
  context.lineTo(tipX, tipY);
  context.stroke();

  context.globalAlpha = Math.min(1, strength * 1.02);
  context.fillStyle = '#f8fbff';
  context.font = 'bold 11px ui-monospace, Consolas, monospace';
  context.textAlign = horizontal > 0 ? 'left' : 'right';
  context.textBaseline = 'alphabetic';
  const rawCode = marker.code ?? Math.round(marker.displacement * 100);
  const text = typeof rawCode === 'number' && Number.isFinite(rawCode)
    ? String(Math.min(99, Math.max(0, Math.round(rawCode)))).padStart(2, '0')
    : String(rawCode);
  const textX = Math.round((horizontal > 0 ? rect.left : rect.right) * scale) / scale;
  const textY = Math.round((rect.bottom - 3) * scale) / scale;
  if (glyphs && /^\d\d$/.test(text)) {
    const w = glyphs.width/10, h = glyphs.height/10;
    context.drawImage(glyphs, Number(text[1])*w, Number(text[0])*h, w,h,
      textX-(horizontal>0 ? 4:4+context.measureText(text).width),textY-14,w/scale,h/scale);
  } else context.fillText(text,textX,textY);
}

function selectLinks(anchors) {
  const ordered = anchors.filter((anchor) => anchor.rest).sort((a, b) => a.id - b.id);
  const candidates = [];
  for (let index = 0; index < ordered.length; index++) {
    const a = ordered[index];
    for (let next = index + 1; next < ordered.length; next++) {
      const b = ordered[next];
      const distance = (a.rest.x - b.rest.x) ** 2 + (a.rest.y - b.rest.y) ** 2 + (a.rest.z - b.rest.z) ** 2;
      if (distance <= LINK_DISTANCE_SQUARED) candidates.push({ from: a.id, to: b.id, distance });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const root = anchors.find((anchor) => candidates.some(({ from, to }) => anchor.id === from || anchor.id === to));
  if (!root) return [];

  // Grow a shortest-edge tree from the strongest anchor that has local neighbors.
  const connected = new Set([root.id]);
  const selected = [];
  while (selected.length < LINK_LIMIT) {
    const edge = candidates.find(({ from, to }) => connected.has(from) !== connected.has(to));
    if (!edge) break;
    connected.add(edge.from);
    connected.add(edge.to);
    selected.push(edge);
  }
  return selected;
}

function linkRoot(parents, node) {
  while (parents.has(node)) node = parents.get(node);
  return node;
}

function drawLinks(context, links, selected, byId, elapsed, screenSpan) {
  const current = new Set();
  for (const edge of selected) {
    const key = `${edge.from}:${edge.to}`;
    current.add(key);
    if (!links.has(key)) links.set(key, { ...edge, opacity: 0 });
  }

  const visible = [];
  for (const [key, link] of links) {
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (!from || !to) {
      links.delete(key);
      continue;
    }
    const active = current.has(key);
    link.opacity += (Number(active) - link.opacity) * (1 - Math.exp(-elapsed * (active ? 12 : 16)));
    if (!active && link.opacity < 0.025) {
      links.delete(key);
      continue;
    }

    const screenLength = Math.hypot(from.x - to.x, from.y - to.y);
    const range = Math.max(0, Math.min(1, (screenSpan - screenLength) / 38));
    const opacity = link.opacity * Math.min(from.strength, to.strength) * range * 0.78;
    if (screenLength >= 13 && opacity > 0.018) visible.push({ from, to, opacity, active });
  }

  // A fading edge may briefly close a loop as the active tree moves to other bricks.
  visible.sort((a, b) => Number(b.active) - Number(a.active) || b.opacity - a.opacity);
  const parents = new Map();
  let loopDrawn = false;
  let count = 0;
  context.strokeStyle = '#eef6ff';
  context.lineWidth = 1.0;
  for (const { from, to, opacity } of visible) {
    const rootFrom = linkRoot(parents, from.id);
    const rootTo = linkRoot(parents, to.id);
    if (rootFrom === rootTo) {
      if (loopDrawn) continue;
      loopDrawn = true;
    } else {
      parents.set(rootFrom, rootTo);
    }
    context.globalAlpha = opacity;
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    if (++count === LINK_LIMIT) break;
  }
  return count;
}

export function createAnnotations(viewport) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.pointerEvents = 'none';
  viewport.appendChild(canvas);
  const context = canvas.getContext('2d');
  const glyphs = document.createElement('canvas');
  const labels = new Map();
  const links = new Map();
  let width = 0;
  let height = 0;
  let scale = 1;
  let lastFrame = 0;
  let hadMarkers = false;
  let damage = null;

  function resize(nextWidth, nextHeight, pixelRatio) {
    width = nextWidth;
    height = nextHeight;
    scale = pixelRatio;
    canvas.width = Math.max(1, Math.round(width * pixelRatio));
    canvas.height = Math.max(1, Math.round(height * pixelRatio));
    context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const w=Math.ceil(25*scale), h=Math.ceil(20*scale);
    if(glyphs.width!==10*w || glyphs.height!==10*h) {
      glyphs.width=w*10;
      glyphs.height=h*10;
      const ink=glyphs.getContext('2d',{willReadFrequently:true});
      ink.scale(scale,scale);
      ink.fillStyle='#f8fbff';
      ink.font='bold 11px ui-monospace, Consolas, monospace';
      ink.shadowColor='rgba(14,24,38,.54)';
      ink.shadowBlur=2.4;
      ink.shadowOffsetY=.5;
      for(let n=0;n<100;n++)ink.fillText(String(n).padStart(2,'0'),4+(n%10)*w/scale,14+Math.floor(n/10)*h/scale);
    }
  }

  function draw(markers) {
    if (!context || !width || !height) return 0;
    const now = performance.now();
    const elapsed = lastFrame ? Math.min((now - lastFrame) / 1000, 0.075) : 1 / 60;
    lastFrame = now;
    if (!markers.length && !hadMarkers) return 0;
    hadMarkers = markers.length > 0;
    if (damage) context.clearRect(...damage);
    damage=null;
    if (markers.length) {
      const xs=markers.map(p=>p.x), ys=markers.map(p=>p.y);
      const x=Math.floor(Math.min(...xs))-45,y=Math.floor(Math.min(...ys))-40;
      damage=[x,y,Math.ceil(Math.max(...xs))-x+45,Math.ceil(Math.max(...ys))-y+40];
    }
    const labelLimit = width >= 1024 && height >= 600 ? DESKTOP_LABEL_LIMIT : COMPACT_LABEL_LIMIT;

    // Closely spaced bricks share one visible marker at the current camera distance.
    const anchors = [];
    for (const marker of [...markers].sort((a, b) => b.strength - a.strength)) {
      if (marker.strength < 0.025 || marker.x < 6 || marker.y < 6
        || marker.x > width - 6 || marker.y > height - 6) continue;
      if (anchors.some((other) => Math.hypot(marker.x - other.x, marker.y - other.y) < 13)) continue;
      anchors.push(marker);
    }

    const selected = anchors.filter((marker) => marker.selected);
    const ranked = selected.filter((marker) => marker.strength > 0.12 && marker.displacement >= 0.005)
      .sort((a, b) => (b.strength + (labels.has(b.id) ? 0.12 : 0))
        - (a.strength + (labels.has(a.id) ? 0.12 : 0)))
      .slice(0, labelLimit);
    const preferred = new Set(ranked.map((marker) => marker.id));
    const byId = new Map(markers.map((marker) => [marker.id, marker]));
    const linkCount = drawLinks(context, links, selectLinks(selected), byId, elapsed, Math.min(width, height) * 0.32 + 54);

    for (const [id, label] of labels) {
      const marker = byId.get(id);
      if (!marker) {
        labels.delete(id);
        continue;
      }
      label.marker = marker;
      const target = preferred.has(id) ? 1 : 0;
      label.opacity += (target - label.opacity) * (1 - Math.exp(-elapsed * (target ? 13 : 18)));
      if (!target && label.opacity < 0.025) labels.delete(id);
    }

    for (const marker of ranked) {
      if (!labels.has(marker.id)) labels.set(marker.id, { marker, opacity: 0.02, direction: null });
    }

    // Draw current labels first so a fading cluster cannot delay the next one.
    const drawOrder = [...labels.values()].sort((a, b) =>
      Number(preferred.has(b.marker.id)) - Number(preferred.has(a.marker.id)));
    const occupied = [];
    for (const label of drawOrder) {
      if (occupied.length === labelLimit) break;
      const strength = label.opacity * Math.sqrt(label.marker.strength);
      if (strength < 0.025) continue;
      const placement = findLabel(label.marker, label.direction, width, height, occupied, anchors);
      if (!placement) continue;
      label.direction = placement.direction;
      occupied.push(placement.rect);
      drawLabel(context, label.marker, placement, strength, scale, glyphs);
    }

    for (const anchor of anchors) drawAnchor(context, anchor, scale);
    context.globalAlpha = 1;
    return linkCount;
  }

  // Warm the text, shadow and path raster pipelines during scene assembly.
  async function prepare() {
    if (!context) return;
    const p = {x:30,y:25, displacement:.2,code:24,strength:.9};
    context.save();
    drawAnchor(context,{...p,strength:.02},scale);
    drawLabel(context,p,{tipX:35,tipY:19,rect:{left:40,bottom:24},direction:[1,-1]},.01,scale,glyphs);
    context.restore();
    await new Promise(resolve => requestAnimationFrame(resolve));
    context.clearRect(0,0,width,height);
  }
  return { resize, draw, prepare };
}
