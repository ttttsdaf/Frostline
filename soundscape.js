const OPENING_CUES = [0.093, 0.264, 0.421, 0.678];
const OVERVIEW_WIND_SHELF_HZ = 155;
const OVERVIEW_WIND_BASS_DB = 15;
const OVERVIEW_WIND_TRIM_DB = 3;

function makeWindBuffer(context) {
  const length = Math.round(context.sampleRate * 4.4);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const samples = buffer.getChannelData(0);
  const fade = Math.round(context.sampleRate * .022);
  let seed = 0x46a93bd7;
  let body = 0;
  let air = 0;

  for (let i = 0; i < length; i++) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    body += (white - body) * .04;
    air += (white - air) * .21;
    const edge = Math.min(1, i / fade, (length - 1 - i) / fade);
    samples[i] = (.7 * body + .3 * air) * edge;
  }
  return buffer;
}

function createGraph(context) {
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(context.destination);

  const wind = context.createBufferSource();
  wind.buffer = makeWindBuffer(context);
  wind.loop = true;

  const highpass = context.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 52;
  highpass.Q.value = .63;
  const lowpass = context.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 385;
  lowpass.Q.value = .74;
  const windShelf = context.createBiquadFilter();
  windShelf.type = 'lowshelf';
  windShelf.frequency.value = OVERVIEW_WIND_SHELF_HZ;
  windShelf.gain.value = 0;
  const windLevel = context.createGain();
  windLevel.gain.value = .1;
  const windTrim = context.createGain();
  windTrim.gain.value = 1;

  wind.connect(highpass).connect(lowpass).connect(windShelf).connect(windLevel).connect(windTrim).connect(master);
  const gust = context.createOscillator();
  gust.frequency.value = .19;
  const gustDepth = context.createGain();
  gustDepth.gain.value = .014;
  gust.connect(gustDepth).connect(windLevel.gain);

  wind.start();
  gust.start();
  return { context, master, wind, lowpass, windLevel, windShelf, windTrim, pendingPassageTones: new Map() };
}

const MUTE_DECAY_SECONDS = .34;

function moveMaster(graph, value) {
  const gain = graph.master.gain;
  const time = graph.context.currentTime;
  if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(time);
  else gain.cancelScheduledValues(time);
  gain.setTargetAtTime(value, time, value ? .065 : MUTE_DECAY_SECONDS);
  if(!value)gain.setValueAtTime(0,time+MUTE_DECAY_SECONDS*8.7);
}

function connectVoice(graph, source, envelope, pan, scheduledTones) {
  const stereo = graph.context.createStereoPanner?.();
  source.connect(envelope);
  if (stereo) {
    stereo.pan.value = pan;
    envelope.connect(stereo).connect(graph.master);
  } else {
    envelope.connect(graph.master);
  }
  source.onended = () => {
    source.disconnect();
    envelope.disconnect();
    stereo?.disconnect();
    scheduledTones?.delete(source);
  };
}

function playTone(graph, frequency, endFrequency, start, duration, level, pan = 0, scheduledTones) {
  const { context } = graph;
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  const end = start + duration;

  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, end);
  envelope.gain.setValueAtTime(.0001, start);
  envelope.gain.exponentialRampToValueAtTime(level, start + Math.min(.021, duration / 4));
  envelope.gain.exponentialRampToValueAtTime(.0001, end);
  connectVoice(graph, oscillator, envelope, pan, scheduledTones);
  scheduledTones?.set(oscillator, start);
  oscillator.start(start);
  oscillator.stop(end + .018);
}

function openingCue(graph, index, time) {
  switch (index) {
    case 0:
      playTone(graph, 238, 316, time, .22, .019, -.22);
      playTone(graph, 519, 610, time + .046, .13, .009, .18);
      break;
    case 1:
      playTone(graph, 395, 337, time, .28, .015, .18);
      playTone(graph, 781, 669, time + .052, .18, .011, -.14);
      break;
    case 2:
      playTone(graph, 122, 73, time, .48, .056);
      playTone(graph, 562, 434, time + .043, .42, .021, -.17);
      playTone(graph, 1121, 865, time + .086, .28, .009, .22);
      break;
    case 3:
      playTone(graph, 298, 231, time, .32, .022, .13);
      playTone(graph, 653, 537, time + .064, .43, .011, -.18);
      break;
  }
}

// A short crack branches into smaller facets. Synthesize the whole cluster
// in a single voice, with a different spacing and grain for each contact.
function crystalCue(graph, time, cluster, lift, pan) {
  const { context } = graph;
  let seed = Math.floor(time * 1000);
  for (const id of cluster) seed = Math.imul(31, seed) + id.charCodeAt(0);
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rate = 24000;
  const buffer = context.createBuffer(1, .30 * rate, rate);
  const pcm = buffer.getChannelData(0);
  const pitch = .83 + .28 * rand();
  let offset = 0;
  for (let i = 0; i < 8; i++) {
    const size = i === 0 ? 1 : (.4 + rand() * .6) * (1 - i * .07);
    const phase = 2 * Math.PI / rate * pitch * ((i % 3 ? 755 : 236) + rand() * 550);
    const loss = .994 + rand() * .0034;
    let tail = size, previous = 0, a = 0;
    for (let n = 0; n < 2160; n++) {
      const noise = rand() - .5;
      a += phase + .168 * noise;
      const ring = .16 * Math.sin(a) + .11 * Math.sin(a * 2.71) + .085 * Math.sin(a * 4.89);
      pcm[offset + n] += Math.min(1, n / 12, (2159 - n) / 64) * tail * (ring + .53 * (noise - previous * .55));
      previous = noise;
      tail *= loss;
    }
    offset += Math.floor(90 + rand() * 555);
  }

  const source = context.createBufferSource(), level = context.createGain();
  source.buffer = buffer;
  level.gain.value = .14 + saturate(lift) * .084;
  connectVoice(graph, source, level, pan * .7);
  source.start(time);
}

function passageCue(graph, time) {
  const pending = graph.pendingPassageTones;
  playTone(graph, 94, 58, time, .76, .037, 0, pending);
  playTone(graph, 331, 249, time + .078, .61, .013, -.25, pending);
  playTone(graph, 501, 402, time + .154, .49, .009, .25, pending);
}

// Share the procedural wind buffer. Only build these branches once we leave
// the valley with sound enabled. Each ends at the original fade/mute control.
function buildInterior({context, wind, master}) {
  const layer = (type, hz, resonance) => {
    const filter = context.createBiquadFilter(), level = context.createGain();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = resonance;
    level.gain.value = 0;
    wind.connect(filter).connect(level).connect(master);
    return {level: level.gain, cutoff: filter.frequency};
  };
  return {
    room: layer('lowpass', 315, 1.2),
    grit: layer('highpass', 3100, 0),
    cavity: layer('bandpass', 108, 1.35),
    next: 0, lastStrike: -1, flash: 0, dust: 0, turbulence: 0,
  };
}

const inside = d => d > .33 && d < 4.91;
const saturate = x => Math.max(0, Math.min(1, x));
const ramp = (x, a, b) => saturate((x - a) / (b - a));
// Bind cues to the same lens path as the three ice arches.
import {flightStation, ringPose} from './passage-track.js';
const portals = [0,1,2].map(i => {
  let lo=2, hi=4;
  for(let n=0;n<18;n++){
    const d=(lo+hi)/2;
    if(ringPose(i,flightStation(d),1).depth>0) lo=d;
    else hi=d;
  }
  return (lo+hi)/2;
});

function playInterior(graph, now, d, detail, index, pointer, before) {
  const fx = graph.interior ??= buildInterior(graph);
  const {room, grit, cavity} = fx;
  const elapsed = Math.max(.008, now - before.time);
  const step = d - before.d;
  const nearby = Math.abs(step) < .75 && elapsed < .35;
  const speed = nearby ? saturate(Math.abs(step) / elapsed) : 0;
  const x = pointer?.active ? pointer.x : 0;
  const onStage = d > 3.86 && d < 4.68;
  const entered = !before.detail && detail;
  const switched = onStage && index !== before.index;
  const sweep = onStage && pointer?.active && before.active && nearby
    ? saturate(Math.hypot(x - before.x, pointer.y - before.y) / elapsed * .34) : 0;
  fx.dust = Math.max(fx.dust * Math.exp(-elapsed * 3.3), sweep, onStage && pointer?.active && !before.active ? .68 : 0);
  fx.turbulence = Math.max(fx.turbulence * Math.exp(-elapsed * 4.5), speed);

  if (inside(d) && detail !== before.detail) {
    // The asymmetric attack opens into a long, quiet cavity.
    fx.flash = now + (entered ? .75 : .25);
    playTone(graph, entered ? 206 : 165, entered ? 63 : 247, now, .66, entered ? .21 : .042);
    playTone(graph, entered ? 1132 : 462, entered ? 775 : 594, now + .029, .42, .027, -.28);
    playTone(graph, 1833, 1510, now + .075, .28, .013, .33);
  } else if (switched) {
    fx.flash = now + .94;
    const note = [294, 220, 330][index] ?? 294;
    playTone(graph, note * 1.5, note, now, .51, .032, .2);
    playTone(graph, note * 3, note * 2.98, now + .061, .35, .009, -.2);
  } else if (nearby && d > 1.1 && d < 1.48 && (before.d < 1.275) !== (d < 1.275)) {
    fx.flash = now + .29;
    playTone(graph, 887, 892, now, .64, .019, Math.sign(step) * .36);
  }
  if (nearby && now - fx.lastStrike > .24 && d > 2 && d < 3.94) {
    const k = portals.findIndex(gate => (before.d < gate) !== (d < gate));
    if (k >= 0) {
      fx.lastStrike = now;
      const note = [82.4, 110, 73.4][k];
      playTone(graph, note * 1.69, note * .80, now, .97, .14);
      playTone(graph, note * 2.48, note * 1.5, now + .098, .71, .061, k % 2 ? -.31 : .31);
    }
  }

  if (now < fx.next && !switched && detail === before.detail && sweep < .6 && inside(d)) return;
  fx.next = now + .05;
  const fade = ramp(d, .33, .87) * ramp(d, 4.91, 4.50);
  const tunnel = ramp(d, 1.9, 2.42) * ramp(d, 3.99, 3.61);
  const air = .93 + .11 * Math.sin(now * .87) + .06 * Math.sin(now * 1.63);
  let pressure = 0;
  for (const gate of portals) pressure = Math.max(pressure, 1 - Math.abs(d - gate) / .135);
  const force = tunnel * (.32 + pressure * .68) * (.12 + .88 * fx.turbulence);
  const powder = (onStage ? .0095 : .0013) + fx.dust * .052 + saturate((fx.flash-now)*3.5) * .023;
  room.level.setTargetAtTime(fade * air * (onStage ? .40 : detail ? .45 : .48), now, .19);
  room.cutoff.setTargetAtTime((detail ? 257 : onStage ? 319 : 458) - 180 * tunnel, now, .18);
  cavity.level.setTargetAtTime(fade * (.21 + 2.32 * force), now, .105);
  cavity.cutoff.setTargetAtTime(103 + Math.sin(d * 5.4) * 22, now, .15);
  grit.level.setTargetAtTime(fade * powder * 3.6, now, .052);
}

async function resume(context) {
  let timeout;
  try {
    await Promise.race([
      context.resume(),
      new Promise((resolve) => { timeout = setTimeout(resolve, 1800); }),
    ]);
    return context.state === 'running';
  } finally {
    clearTimeout(timeout);
  }
}

export function createSoundscape() {
  let graph;
  let enabled = false;
  let wantsSound = false;
  let revision = 0;
  let muteTimer;
  let lastOpening = 0;
  let lastCluster = '';
  let lastJourney = 0;
  let passageArmed = true;
  let nextCrystal = 0;
  let nextWind = 0;
  let overviewWind = 0;
  let lastSite;

  function site(d, detail, index, pointer) {
    if (!enabled || graph.context.state !== 'running') {
      lastSite = undefined;
      return;
    }
    if (!inside(d) && !lastSite) return;
    const now = graph.context.currentTime;
    const active = Boolean(pointer?.active);
    const x = active ? pointer.x : 0;
    const y = active ? pointer.y : 0;
    const current = {time: now, d, detail, index, active, x, y};
    playInterior(graph, now, d, detail, index, pointer, lastSite ?? current);
    lastSite = inside(d) ? current : undefined;
  }
  function dispose() {
    ++revision;
    lastSite = undefined;
    clearTimeout(muteTimer);
    enabled = wantsSound = false;
    graph?.context.close().catch(() => {});
    graph = null;
  }

  async function setEnabled(requested) {
    const current = ++revision;
    wantsSound = requested;
    clearTimeout(muteTimer);
    if (!requested) {
      lastSite = undefined;
      if (graph?.interior) {
        for (const branch of ['room','grit','cavity']) {
          graph.interior[branch].level.setTargetAtTime(0, graph.context.currentTime, .12);
        }
      }
      enabled = false;
      if (graph?.context.state === 'running') {
        moveMaster(graph, 0);
        muteTimer = setTimeout(() => {
          if (current === revision) graph.context.suspend().catch(() => {});
        }, MUTE_DECAY_SECONDS * 9 * 1000);
      }
      return false;
    }

    try {
      const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AudioContext) return false;
      if (!graph || graph.context.state === 'closed') {
        const context = new AudioContext();
        try {
          graph = createGraph(context);
          nextWind = 0;
          overviewWind = 0;
        } catch (error) {
          context.close().catch(() => {});
          throw error;
        }
      }
      const audio = graph;
      const audible = audio.context.state === 'running' || await resume(audio.context);
      if (current !== revision) {
        if (!wantsSound && audible) audio.context.suspend().catch(() => {});
        return enabled;
      }
      enabled = audible;
      if (enabled) {
        const { context } = audio;
        const start = context.currentTime;
        moveMaster(audio, .55);
        // Chrome can report 'running' hundreds of ms before its first render.
        // Wait for the audio clock, without sampling the user's output stream.
        if (typeof requestAnimationFrame === 'function') {
          const until = performance.now() + 2000;
          while (current === revision && context.currentTime <= start && performance.now() < until) {
            await new Promise(resolve => setTimeout(resolve, 12));
          }
          if (current === revision && context.currentTime <= start) {
            enabled = false;
            context.close().catch(() => {});
            graph = null;
          }
        }
      }
      return enabled;
    } catch {
      if (current === revision) enabled = false;
      return enabled;
    }
  }

  function resetOpening() {
    if (graph && graph.context.state !== 'closed') {
      const time = graph.context.currentTime;
      for (const [oscillator, start] of graph.pendingPassageTones) {
        if (start > time) oscillator.stop(time);
      }
      graph.pendingPassageTones.clear();
    }
    if (lastSite) site(0, false, 0);
    lastOpening = 0;
    lastCluster = '';
    lastJourney = 0;
    passageArmed = true;
    nextCrystal = 0;
  }

  function update({
    opening = 0, distance = 0, lift = 0, cluster = '', pan = 0, journeyProgress = 0, chamberReveal = 0,
    hoverEnabled = opening >= .999, suppressCue = false,
  }) {
    const previousOpening = lastOpening;
    const previousJourney = lastJourney;
    lastOpening = opening;
    lastJourney = journeyProgress;
    if (journeyProgress < .48) passageArmed = true;
    if (!enabled || graph.context.state !== 'running') return;

    const time = graph.context.currentTime;
    if (time >= nextWind) {
      const exposure = .36 + .64 * Math.min(1, opening / .8);
      const crossing = Math.max(0, 1 - Math.abs(journeyProgress - .76) / .24);
      graph.windLevel.gain.setTargetAtTime((.16 - .085 * distance + .055 * crossing) * exposure * (1 - .81 * chamberReveal), time, .35);
      graph.lowpass.frequency.setTargetAtTime(440 - 215 * distance + 135 * crossing - 125 * chamberReveal, time, .38);
      const settled = Math.min(1, Math.max(0, (opening - .94) / .06));
      const outdoors = Math.max(0, 1 - journeyProgress / .24) * (1 - chamberReveal);
      const windWeight = settled * outdoors;
      if (windWeight !== overviewWind) {
        graph.windShelf.gain.setTargetAtTime(OVERVIEW_WIND_BASS_DB * windWeight, time, .17);
        graph.windTrim.gain.setTargetAtTime(10 ** (OVERVIEW_WIND_TRIM_DB * windWeight / 20), time, .17);
        overviewWind = windWeight;
      }
      nextWind = time + .10;
    }

    if (suppressCue) return;
    if (passageArmed && previousJourney < .865 && journeyProgress >= .865 && journeyProgress < 2) {
      passageCue(graph, time + .012);
      passageArmed = false;
    }
    if (opening > previousOpening && opening - previousOpening < .15) {
      OPENING_CUES.forEach((progress, index) => {
        if (previousOpening < progress && opening >= progress) openingCue(graph, index, time + .008);
      });
    }

    if (!hoverEnabled || !cluster || lift < .08) lastCluster = '';
    if (hoverEnabled && cluster && lift > .28 && cluster !== lastCluster && time >= nextCrystal) {
      crystalCue(graph, time + .008, cluster, lift, pan);
      lastCluster = cluster;
      nextCrystal = time + .29;
    }
  }

  return { dispose, setEnabled, update, resetOpening, site };
}
