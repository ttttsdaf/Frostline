const bound = (value, low, high) => Math.min(high, Math.max(low, value));
const neutral = { distance: 0, inspection: 0, yaw: 0, pitch: 0, hoverYaw: 0, hoverPitch: 0, chamberYaw: 0, chamberPitch: 0 };
const poseKeys = Object.keys(neutral);

export function createViewControls(stage, viewport, approach, reducedMotion, approachProgress = .30, { onChamberClick = null, route = null, touchesShelter = null } = {}) {
  const limit = route?.end ?? 1;
  let settle = 0, direction = 1, raw = null, noteRest = false;
  const target = { ...neutral };
  const pose = { ...neutral };
  // Rebase the track only as the eye passes the shelter. This keeps pending
  // deltas, a captured finger and the rendered position in the same lap.
  function rebase(shift) {
    pose.distance += shift;
    target.distance += shift;
    if (raw !== null) raw += shift;
    refreshApproach();
    if (drag) {
      drag.origin += shift;
      if (drag.residual !== null) drag.residual += shift;
    }
  }
  const pointer = { x: 0, y: 0, active: false };
  const approachLabel = approach.querySelector('.approach-label');
  let drag = null;
  let touchBurstTimer = 0;
  let wheelTravel = false;
  let flickStop = false;
  let pull = 0, handRate = 0, lip = 0, crossing = false, landing = 0;
  const tunnel = x => route && !reducedMotion.matches && x>=1.87 && x<4.25;

  // Measure wheel impulses along one continuous path. The ascent above
  // the roof has a little more travel than its normalized camera range.
  const span = limit - 4.25, climb = 1.05;
  function advance(x,step) {
    const lap = Math.floor(x/limit);
    const local = x-lap*limit;
    const a = lap*(4.25+climb) + local + Math.max(0,local-4.25)*(climb/span-1) + step;
    const turn = Math.floor(a/(4.25+climb));
    const offset = a-turn*(4.25+climb);
    return turn*limit + offset + Math.max(0,offset-4.25)*(span/climb-1);
  }

  const active = () => stage.dataset.state === 'ready' && !stage.dataset.reconnecting && !route?.locked;
  const hovering = () => active() || (!stage.dataset.reconnecting && !route?.locked && stage.dataset.hoverEnabled === 'true');
  const inChamber = () => stage.dataset.chamber === 'true';

  function setPointerNDC(event) {
    const rect = viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    pointer.mouse = event.pointerType === 'mouse';
    pointer.contact = event.pointerType === 'touch';
    pointer.x = (event.clientX - rect.left) / rect.width * 2 - 1;
    pointer.y = 1 - (event.clientY - rect.top) / rect.height * 2;
    return Math.abs(pointer.x) <= 1 && Math.abs(pointer.y) <= 1;
  }

  function distance(value, inspection = 0) {
    wheelTravel = false;
    pull = handRate = lip = 0;
    crossing = flickStop = false;
    landing = 0;
    settle = 0;
    raw = null;
    noteRest = false;
    target.distance = route ? bound(value, pose.distance-limit, pose.distance+limit) : bound(value, 0, limit);
    target.inspection = inspection;
    refreshApproach();
  }
  function refreshApproach() {
    const label = (target.inspection > .5 || target.distance >= .55) ? 'Back to overview' : 'Approach shelter';
    if (approachLabel.textContent !== label) approachLabel.textContent = label;
  }

  function scroll(step) {
    const pending = target.distance - pose.distance;
    // After recovering from a reverse gesture the camera can be moving
    // forward although the last wheel event was negative.
    const brake = step<0 && crossing && pending>0 && tunnel(pose.distance);
    const reverse = brake || (route && raw !== null ? direction !== Math.sign(step) : pending * step < 0);
    const origin = reverse ? pose.distance : (raw ?? target.distance);
    let next = route ? advance(origin,step) : origin+step;
    next = route ? bound(next, pose.distance-limit, pose.distance+limit) : bound(next, 0, limit);
    // Limit the lead a sustained high-speed gesture can build up inside
    // the entrance. Never truncate an isolated wheel packet or a return.
    if (settle>0 && !reverse && step>0 && tunnel(next) && next<3.95 && origin>=1.55) {
      const excess = Math.max(0,next-Math.max(1.87,origin,pose.distance+.226));
      next-=.78*excess;
    }
    if (Math.abs(next)<1e-8) next=0;
    // Finish a small overshoot at the shelter. A continuous roll may
    // carry on once the eye gets there, or carry a bigger delta through.
    const arriving = route && step>0 && !pose.retreat && !pose.roof && next>4.25 && next<=limit && route.snap(next)===limit;
    const carrying = raw !== null && direction === Math.sign(step) && (target.distance-next)*step > 0;
    const hold = noteRest && !reverse;
    // Dissipate excess speed in proportion to opposing wheel travel.
    // Small forward corrections transfer the moving eye to the next arch.
    const rate=Math.min(3,handRate+3.6*Math.abs(step));
    const finish = crossing && step>0 && !reverse && pull>.085;
    const guided=tunnel(target.distance) && !reverse && step>0 && target.distance>origin;
    const aim=guided ? Math.max(next,target.distance+.60*(next-origin)) : next;
    const carryPull=reverse ? 0 : pull*Math.exp(-Math.abs(step)*(step<0?45:58*(1-bound(pull/.085,0,1))));
    distance(arriving ? limit : guided ? aim : carrying ? target.distance : next);
    if(tunnel(target.distance)){
      pull=carryPull; handRate=rate;
      if(finish && target.distance>=3.95){lip=2.24;crossing=true;}
    }
    noteRest = hold;
    raw = route ? next : null;
    wheelTravel = true;
    direction = Math.sign(step);
    settle = route ? .22 : 0;
    // Count the pause from the last wheel input, not from the end of
    // the animated landing. A new gesture should start on fresh snow.
    if (arriving || (carrying && target.distance===0 && step>0)) landing=.84;
  }

  function orbit(yaw, pitch) {
    target.yaw = bound(target.yaw + yaw, -1.12, 1.12);
    target.pitch = bound(target.pitch + pitch, -.33, .38);
  }

  let pendingMouse = null;
  function clearHover() {
    pendingMouse = null;
    touchBurstTimer = 0;
    pointer.active = false;
    target.hoverYaw = 0;
    target.hoverPitch = 0;
  }

  function trackHover(event) {
    if (event.pointerType !== 'mouse') return;
    touchBurstTimer = 0;
    if (!setPointerNDC(event)) {
      clearHover();
      return;
    }
    pointer.active = true;
    if (reducedMotion.matches) return;
    target.hoverYaw = pointer.x * .062;
    target.hoverPitch = pointer.y * .047;
  }

  function finishDrag(pointerId) {
    if (!drag || drag.id !== pointerId) return;
    drag = null;
    target.chamberYaw = target.chamberPitch = 0;
    delete viewport.dataset.dragging;
    if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
  }

  function cancelGesture() {
    if (drag) finishDrag(drag.id);
    clearHover();
  }

  function go(value,inspection=0) {
    if(drag) cancelGesture();
    distance(value,inspection);
  }

  function reset() {
    cancelGesture();
    Object.assign(target, neutral);
    Object.assign(pose, neutral);
    pose.retreat = pose.roof = false;
    distance(0);
  }

  viewport.addEventListener('pointerdown', (event) => {
    // Desktop mouse clicks NEVER orbit Snow Valley (Scene 1); only allow inspection drag inside Scene 2 Chamber.
    if (event.pointerType === 'mouse' && !inChamber()) return;
    if (!active() || drag || event.button !== 0) return;
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
      origin: target.distance, residual: raw, direction, time: event.timeStamp, travelled: false,
      touch: event.pointerType === 'touch', chamber: inChamber(), axis: null,
    };
    if (drag.touch && (!drag.chamber || route)) {
      if (setPointerNDC(event)) {
        drag.surface = !drag.chamber && touchesShelter?.(pointer);
        // Wait for intent before introducing a wake into the sculpture.
        drag.held = 0;
        pointer.active = !drag.chamber;
        touchBurstTimer = 0;
      }
    } else if (!drag.chamber) {
      clearHover();
    }
    viewport.dataset.dragging = 'true';
    viewport.setPointerCapture(event.pointerId);
  });

  // Integrate a drag in viewport heights. Keep sub-detent travel after
  // landing, but let a reversal start from what the reader can see.
  function swipe(event, release=false) {
    const pixels = drag.startY-event.clientY;
    const sign = Math.sign(pixels) || drag.direction;
    const height = bound(viewport.clientHeight || 844,480,1050);
    const base = drag.origin;
    const carry = drag.residual!==null && drag.direction===sign && (drag.residual-base)*sign>0;
    const start = carry ? drag.residual : base;
    const to = route.nextStop(base,sign);
    const uphill = (sign<0 && Math.abs(base)<.025) || (pose.retreat && base>4.25);
    // Let the hand stop on the way down, including at the refraction
    // above the roof. Unlike the wheel, this is a direct manipulation.
    const walking = !reducedMotion.matches && !pose.retreat && base>=4.25 && (sign>0 || pose.roof);
    const step = pixels/(height*(walking ? 3.09 : uphill || base>=4.25 ? 2.06 : base<1 ? 1.39 : 1.255));
    const value = bound(start+step,Math.min(base,to),Math.max(base,to));
    const elapsed = Math.max(1,event.timeStamp-drag.time);
    const speed = Math.abs(pixels)*1000/(height*elapsed);
    // Fast flicks from rest remain shortcuts. Do not steal the remainder
    // of a slow crossing or turn a short tap into an advance.
    const atStop = base===0 || base===limit || Math.abs(base-route.nextStop(base-sign*.04,sign))<(tunnel(base)?.015:.001);
    const large = Math.abs(pixels)>=height*.245;
    const jump = atStop && large && (speed>1.08 || (Math.abs(pixels)>.45*height && speed>.55));
    const landing = reducedMotion.matches ? (large ? to : base)
      : jump ? to : walking && value>4.35 ? (value>limit-.172 ? limit : value)
      : route.snap(value,sign,false,uphill);
    if (walking && (value>4.35 || pose.roof)) pose.roof=true;
    distance(release ? landing : value);
    if (release) {
      direction=sign;
      // A flick chooses the next stop but still releases into the field.
      if(tunnel(landing)){handRate=Math.min(3,speed);flickStop=jump;}
      if(!jump && !reducedMotion.matches) raw=value;
    }
    wheelTravel=true;
  }

  // Keep only the latest location while the camera lands. Enter also covers
  // a stationary pointer when the loading screen uncovers the viewport.
  function rememberMouse(event) {
    if (event.pointerType === 'mouse' && stage.dataset.state === 'intro' &&
        !stage.dataset.reconnecting && !route?.locked) {
      pendingMouse = {pointerType:'mouse', clientX:event.clientX, clientY:event.clientY};
    }
  }
  viewport.addEventListener('pointerenter', rememberMouse);
  viewport.addEventListener('pointermove', (event) => {
    if (!hovering()) {
      rememberMouse(event);
      return;
    }
    pendingMouse = null;
    if (!drag) {
      trackHover(event);
      return;
    }
    if (drag.id !== event.pointerId) return;

    if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>=6)drag.travelled=true;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.chamber && drag.touch && route && !drag.axis) {
      if (Math.hypot(dx,dy) < 5) return;
      drag.axis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
    }
    if (drag.touch && drag.chamber && route) {
      pointer.active = drag.axis==='horizontal' && setPointerNDC(event);
    }
    if (drag.chamber && drag.axis === 'vertical') {
      route?.nextStop ? swipe(event) : scroll(-dy / 390);
    } else if (drag.chamber) {
      target.chamberYaw = bound(target.chamberYaw - dx * .0058, -.55, .55);
      target.chamberPitch = bound(target.chamberPitch + dy * .0042, -.24, .24);
      trackHover(event);
    } else {
      if (drag.touch && !drag.axis) {
        if (Math.hypot(dx, dy) < 6) return;
        drag.axis = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
        if (!touchesShelter || (drag.axis === 'horizontal' && !drag.surface)) clearHover();
      }
      if (drag.axis === 'vertical') {
        if (route?.nextStop) {
          if(touchesShelter) pointer.active=!inChamber() && setPointerNDC(event);
          swipe(event);
        }
        else if(route) scroll(-dy / 390);
        else distance(target.distance - dy / 240);
      }
      else if(drag.surface) pointer.active=setPointerNDC(event);
      else orbit(-dx * .0054, drag.touch ? 0 : dy * .0043);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });

  viewport.addEventListener('pointerup', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if(!active()){cancelGesture();return;}
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    const wasChamberTap = drag.chamber && !drag.axis && !drag.travelled && moved < 6;
    if (drag.touch && drag.axis === 'vertical' && route?.nextStop) swipe(event,true);
    const crossingRoof = drag.axis==='vertical' && (pose.retreat || pose.roof || target.distance<0) &&
      (target.distance<0 ? target.distance+limit : target.distance)<limit-.25;
    const touchContact = drag.touch && !drag.chamber && !inChamber() && !crossingRoof &&
      ((!drag.axis && moved < 8) || (drag.axis === 'horizontal' && drag.surface) ||
       (drag.axis === 'vertical' && touchesShelter?.(pointer)));
    if (drag.chamber && drag.axis === 'horizontal' && Math.abs(event.clientX-drag.startX)>45) {
      route?.turn(Math.sign(drag.startX-event.clientX));
    }
    if (drag.touch && inChamber() && route) {
      if (drag.axis === 'vertical') clearHover();
      else if(setPointerNDC(event)) {
        pointer.active = true;
        touchBurstTimer=.52;
      }
    }
    finishDrag(event.pointerId);
    if (wasChamberTap && onChamberClick) onChamberClick(event);
    if (touchContact && setPointerNDC(event)) {
      pointer.active = true;
      touchBurstTimer = 1.25;
    } else if (drag === null && event.pointerType === 'touch' && !inChamber()) {
      clearHover();
    }
    if (active()) trackHover(event);
  });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(name, (event) => {
      if(drag?.id===event.pointerId && drag.touch){
        if(drag.axis==='vertical' && route?.nextStop) distance(drag.origin);
        clearHover();
      }
      finishDrag(event.pointerId);
    });
  }
  viewport.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch' && touchBurstTimer > 0) return;
    clearHover();
  });
  window.addEventListener('blur', () => {
    if (drag?.axis==='vertical' && route?.nextStop) distance(drag.origin);
    if (drag) finishDrag(drag.id);
    clearHover();
  });
  reducedMotion.addEventListener('change', clearHover);

  stage.addEventListener('wheel', (event) => {
    if (!active() || !event.deltaY || event.ctrlKey || event.metaKey) return;
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const step = event.deltaY * unit / (route ? 2400 : 2250);
    if (!Number.isFinite(step)) return;
    event.preventDefault();
    if(drag) cancelGesture();
    scroll(step);
  }, { passive: false });

  window.addEventListener('keydown', (event) => {
    if (!active() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable]')) return;
    if (route && route.key(event.key, target.distance, go)) {
      event.preventDefault();
      return;
    }
    switch (event.key) {
      case 'ArrowLeft': orbit(-.15, 0); break;
      case 'ArrowRight': orbit(.15, 0); break;
      case 'ArrowUp': distance(target.distance + .17); break;
      case 'ArrowDown': distance(target.distance - .17); break;
      case 'PageDown': distance(target.distance + .58); break;
      case 'PageUp': distance(target.distance - .58); break;
      case 'End': distance(1); break;
      case 'Home': orbit(-target.yaw, -target.pitch); go(pose.retreat || pose.roof ? limit : 0); break;
      default: return;
    }
    event.preventDefault();
  });

  approach.addEventListener('click', () => {
    if (!active()) return;
    cancelGesture();
    if (target.inspection > .5 || target.distance >= .55) {
      orbit(-target.yaw, -target.pitch);
      distance(pose.retreat || pose.roof ? limit : 0);
    } else {
      distance(approachProgress, 1);
    }
  });

  function sample(delta) {
    if (pendingMouse && hovering()) {
      if (!drag) trackHover(pendingMouse);
      pendingMouse = null;
    }
    if(drag?.touch && drag.chamber && route && !drag.axis && (drag.held+=delta)>.15) {
      pointer.active=true;
    }
    // If the lens has already reached the snow, use the remaining
    // forward roll to complete that same stride. A reversal, a fresh
    // input method or a pause releases the small residual.
    if (landing>0 && (landing=Math.max(0,landing-delta))===0) raw=null;
    if (settle && !drag && raw!==null && (settle=Math.max(0,settle-delta))===0) {
      const at = direction>0 && tunnel(target.distance) ? Math.max(raw,target.distance) : raw;
      const manual=raw;
      const arrived = target.distance===0 && at<0 && direction>0 && !pose.retreat;
      // Wheel distance through the rings is continuous. The keyboard and
      // touch stops must not pull two adjacent wheel detents to the same arch.
      const gliding=at>=2.08 && at<=4.15 && !reducedMotion.matches;
      const remaining=landing;
      const current=pull, seat=lip, entered=crossing, rate=handRate;
      distance(arrived ? 0 : gliding ? at : route.snap(at,direction,noteRest,pose.retreat||pose.roof));
      lip=seat; crossing=entered;
      pull=current; handRate=rate;
      raw=manual;
      landing=remaining;
      wheelTravel = true;
    }
    // Hand and current act at the same time. The spring to the manual
    // target gives a signed tail; the current keeps accelerating even
    // while that tail is still negative. No clock or wheel-idle trigger.
    // Backing up on the platform stays manual until the last arch.
    const flight=wheelTravel && !drag && active() && tunnel(target.distance)
      && (direction>0 || target.distance<3.3 || crossing);
    if(flight){
      let x=target.distance;
      if(!lip){
        crossing=x>=2 && x<3.95;
        lip=x<2 ? 2.19+.46*(x-1.87) : 2.24;
      }
      handRate*=Math.exp(-3.6*delta);
      if(direction>0 && x<lip){
        // Let the entrance centre a shallow approach. Sustained scrolling
        // already moves the eye, so it needs much less guidance.
        const guide=1/(1+(handRate/.0025)**2);
        x+=(lip-x)*(1-Math.exp(-delta*guide*5.25));
      }
      if(crossing && pose.distance>=2){
        // Integrate dv/dt = a(depth) + growth*v, including the low-speed
        // region where hand motion and forward travel nearly cancel.
        const depth=bound((pose.distance-2.32)/.70,0,1);
        const acceleration=.00275*(1+.65*depth);
        const growth=.94;
        const prev=pull;
        pull=Math.min(.68,(pull+acceleration/growth)*Math.exp(delta*growth)-acceleration/growth);
        const v=(prev+pull)*.5;
        // A discrete touch jump has a detent. The increasing current
        // overcomes its resistance without a timeout or another swipe.
        const free=flickStop ? v*v/(v+.12) : v;
        const speed=Math.min(free,Math.max(.06,2.5*(4.25-x)));
        x=Math.min(4.25,x+speed*delta);
      }
      if(x>target.distance){
        target.distance=x;
        // Once the current carries the camera, successive gestures
        // should start here instead of consuming stale manual travel.
        if(!crossing || raw===null || pull>.085 || x===4.25)raw=x;
      }
    }
    if(target.distance>=4.25)pull=0;
    if (touchBurstTimer > 0 && delta > 0) {
      touchBurstTimer -= delta;
      if (touchBurstTimer <= 0) clearHover();
    }
    if (!inChamber() && (target.chamberYaw || target.chamberPitch)) {
      target.chamberYaw = 0;
      target.chamberPitch = 0;
    }
    const ease = reducedMotion.matches ? 1 : 1 - Math.exp(-delta * 8.5);
    const hoverEase = reducedMotion.matches ? 1 : 1 - Math.exp(-delta * 4.4);
    for (const key of poseKeys) {
      const k = key==='distance' && flight && pose.distance>1.68 && (crossing || target.distance<3.95)
        ? 1-Math.exp(-delta*3.72)
        : (key === 'hoverYaw' || key === 'hoverPitch') ? hoverEase : ease;
      const movement = (target[key] - pose[key]) * k;
      // Keep the full wheel delta even if the browser coalesces events.
      // Limit camera speed instead so a large fling still passes through the frost.
      const returning=route && (pose.retreat || target.distance<0 || (pose.distance>4.30 && movement>0));
      if (key === 'distance' && (wheelTravel||returning) && !reducedMotion.matches) {
        const maxTravel = (returning ? (target.distance===limit && !pose.retreat && !pose.roof ? 1.04 : .58) : 1.6) * delta;
        pose[key] += bound(movement, -maxTravel, maxTravel);
      } else {
        pose[key] += movement;
      }
    }
    if (route) {
      if (pose.distance<0) {
        rebase(limit);
        pose.retreat=true;
      }
      if (pose.distance>=limit || (target.distance===limit && pose.distance>limit-.011)) {
        if (target.distance===limit) pose.distance=limit;
        rebase(-limit);
        if (!drag && target.distance===0) {
          if (!landing || raw>=-.001 || direction<0) raw=null;
          settle=0;
        }
        if (!pose.retreat) target.yaw=target.pitch=0;
      }
      if (pose.distance<=4.35) {
        pose.retreat=false;
        if(target.distance<=4.35)pose.roof=false;
      }
    }
    return pose;
  }

  function seek(value) {
    if(drag) cancelGesture();
    pose.retreat=pose.roof=false;
    distance(bound(value,0,limit));
    noteRest = value === 1.55;
    pose.distance = target.distance;
    pose.inspection = target.inspection;
  }

  return { reset, sample, seek, distance:go, cancelGesture, pointer,
    get returnDistance() { return wheelTravel && direction>0 ? raw : null; },
    get atOverview() { return !drag && target.distance === 0; } };
}





