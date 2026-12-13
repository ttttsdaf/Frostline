const hudGlyphs = '+/·:=';
const scrambleChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const stepsPerSecond = 24;
const soundButtonAt = 6;
const soundIconAt = 6.10;
const soundCompleteAt = 6.73;
const soundDecodeSteps = Math.ceil((soundCompleteAt - soundIconAt) * stepsPerSecond);
const changeDurationMs = 11 * 1000 / 60;
const changeStepsPerSecond = 60;

export function decodeHudCopy(copy, step, resolved) {
  return Array.from(copy, (letter, index) =>
    index < resolved || letter === ' ' ? letter : hudGlyphs[(index * 7 + step * 3) % hudGlyphs.length]
  ).join('');
}

export function scrambleHudCopy(copy, step, resolved) {
  return Array.from(copy, (letter, index) => {
    if (index < resolved || letter === ' ' || letter === '\n' || letter === '.' || letter === ',' || letter === ':') return letter;
    const lower = letter >= 'a' && letter <= 'z';
    const base = lower ? 26 : 0;
    const span = lower ? 26 : scrambleChars.length;
    const hash = (index * 7 + step * 11 + index * index * 3 + step * 5) % span;
    return scrambleChars[base + hash];
  }).join('');
}

export function createSoundLabelVisual(button, label) {
  let cycle = 0;
  let changedAt = null;

  function setPreview(value) {
    if (value === null) {
      if ('preview' in label.dataset) delete label.dataset.preview;
    } else if (label.dataset.preview !== value) {
      label.dataset.preview = value;
    }
  }

  function setIconPending(pending) {
    if (pending) {
      if (!('iconPending' in button.dataset)) button.dataset.iconPending = '';
    } else if ('iconPending' in button.dataset) {
      delete button.dataset.iconPending;
    }
  }

  function presentChange(now, canDecode) {
    const elapsed = Math.max(0, now - changedAt);
    if (!canDecode || elapsed >= changeDurationMs) {
      setPreview(null);
      return;
    }
    const copy = label.textContent;
    const step = Math.floor(elapsed * changeStepsPerSecond / 1000);
    setPreview(decodeHudCopy(copy, step, Math.floor(copy.length * elapsed / changeDurationMs)));
  }

  return {
    get cycle() { return cycle; },
    update(seconds, now, canDecode) {
      const beforeIcon = canDecode && changedAt === null && seconds >= soundButtonAt && seconds < soundIconAt;
      setIconPending(beforeIcon);
      if (changedAt !== null) {
        presentChange(now, canDecode);
      } else if (beforeIcon) {
        setPreview('');
      } else if (canDecode && seconds >= soundIconAt && seconds < soundCompleteAt) {
        const copy = label.textContent;
        const step = Math.floor((seconds - soundIconAt) * stepsPerSecond);
        setPreview(decodeHudCopy(copy, step, Math.floor(copy.length * step / soundDecodeSteps)));
      } else {
        setPreview(null);
      }
    },
    commit(requestCycle, now, canDecode) {
      if (requestCycle !== cycle) return;
      changedAt = now;
      setIconPending(false);
      presentChange(now, canDecode);
    },
    reset() {
      cycle++;
      changedAt = null;
      setIconPending(false);
      setPreview(null);
    },
  };
}
