export const stops=[0,1,1.55,2.38,3.06,3.68,4.25,4.95];
export const end=stops.at(-1);
const returnPoint=4.56;
// Snap the view independently from the cumulative scroll position.
export function nextStop(x,dir){
  // Return a neighbour on the same continuous scroll track as the input.
  // The two ends of a drag can straddle the shelter in either direction.
  if(x<-.025 || (dir<0 && x<.025))return nextStop(x+end,dir)-end;
  if(x>end+.025 || (dir>0 && x>end-.025))return nextStop(x-end,dir)+end;
  const ordered=dir>0?stops:[...stops].reverse();
  return ordered.find(d=>dir*(d-x)>.025)??(dir>0?end:0);
}
// A chapter can already be visible before its stop is reached.
function advanceLabel(to,state){
  if(to===end)return 'Back to snow ↑';
  if(to===stops[1])return state==='tern'?'Center tern ↓':'To the ice ↓';
  if(to===stops[2])return state==='astrolabe'?'Center astrolabe ↓':'Next specimen ↓';
  if(state==='astrolabe')return 'Enter the rings ↓';
  if(state==='drift')return 'View the forms ↓';
  return 'Through the ice ↓';
}
export function snap(x,direction=1,fromNote=false,fromSnow=false){
  if(x<0)return snap(x+end,direction,false,true)-end;
  if(x>end)return snap(x-end,direction)+end;
  // The uphill track can stop on the flank, with the crown just opening.
  if(fromSnow && x>=4.35)return x;
  // A paused forward gesture must finish on one side of the optical return.
  if(x>=4.35)return x>=returnPoint?end:4.25;
  if(x<.45)return x<.115&&direction<0?0:x;
  if(x<.785)return x;
  // The departing and incoming panes both leave the sightline near
  // the seam. Rest on a visible edge without quantising a live gesture.
  if(x>1.12 && x<1.40){
    const incoming=Math.abs(x-1.275)<1e-6 ? direction>0 : x>1.275;
    return incoming?1.40:1.12;
  }
  const nearest=stops.reduce((best,s)=>Math.abs(s-x)<Math.abs(best-x)?s:best);
  // Leave the view between stops when a detent is partway through
  // a transition. Wider landing zones let readers pause after a note.
  const radius=fromNote&&nearest===1.55&&x>1.55?.23:nearest===4.25?.20:.088;
  return Math.abs(nearest-x)<radius?nearest:x;
}
export function chapter(x){
  if(x<.88||x>4.72)return 'shelter';
  if(x<1.275)return 'tern';
  if(x<1.87)return 'astrolabe';
  if(x<3.95)return 'passage';
  return 'drift';
}
const plates=[
  {id:'tern',name:'Arctic tern',line:'Across the white sea',lat:'78° 13′ N',lon:'015° 38′ E',
   text:[
    'At the edge of the floe a black cap breaks the white. The bird holds still for a moment, facing into the wind. Below it, the shadow of a fish runs along a seam of open water.',
    'I drew the bird from that pause. The tips of the wings are already turning. The tail opens into two long strokes and the head tilts down. Only a sliver of red at the bill gives away the direction of the dive.',
    'I cast the shape in a tilted pane of ice. From the side the wing disappears into a fracture. From the front it seems to pass straight through the glass. Move across the surface and follow the edge until it breaks free.'
   ],links:[['Bird guide','https://www.audubon.org/field-guide/bird/arctic-tern'],['Migration','https://www.nps.gov/articles/aps-17-1-1.htm']]},
  {id:'astrolabe',name:'Astrolabe',line:'A sky small enough to carry',lat:'66° 34′ N',lon:'025° 51′ E',
   text:[
    'A brass ring came up with the net, bright along one edge where the current had rubbed it against stone. When the ice melted out of the hinge, the inner wheel turned again.',
    'This second study begins with that imagined find. Each narrow band describes a different plane of the sky. Their crossings make a small map in the air. A glint moves along a graduation before the mark itself comes into view.',
    'The rings are warm against the blue of the ice. Near the rim, frost catches the light and the circles split into short, disconnected lines. Turn the piece slowly to see them come back into register.'
   ],links:[['Mariner’s astrolabe','https://www.rmg.co.uk/collections/objects/rmgc-object-243883'],['History of science','https://www.hsm.ox.ac.uk/astrolabes-and-diaspora']]}
];
const species=['Arctic tern','Seal','Sailboat'];
const links=['https://www.audubon.org/field-guide/bird/arctic-tern','https://www.fisheries.noaa.gov/species/ringed-seal','https://www.rmg.co.uk/collections/objects/rmgc-object-67291'];
export function makeRoute(stage){
  const hud=document.createElement('div');
  hud.className='instruments';
  hud.innerHTML=`<section class="plate" hidden>
    <svg viewBox="0 0 500 480" fill="none" stroke="currentColor" aria-hidden="true">
      <path class="traces"/><path class="filaments" opacity=".55" stroke-width=".55"/>
    </svg>
    <div class="tag"><small></small><strong></strong></div><div class="coords"></div><div class="bearing" aria-hidden="true"></div>
    <button class="explore">Open field note ↗</button></section>
    <section class="drift" hidden><button aria-label="Previous form">⟵</button><button aria-label="Next form">⟶</button>
    <div class="forms"><button></button><a rel="noopener noreferrer" target="_blank"></a><button></button></div></section>
    <button class="advance" hidden></button>
    <button class="home" aria-label="Return to shelter" hidden></button>
    <section class="folio" hidden role="dialog" aria-modal="true" aria-label="Field note">
      <button class="close">Close</button><div class="reading" tabindex="0"><article></article></div>
    </section>`;
  stage.append(hud);
  const el=name=>hud.querySelector(name);
  const plate=el('.plate'), drift=el('.drift'), advance=el('.advance'),home=el('.home'),folio=el('.folio');
  const traces=el('.traces'),filaments=el('.filaments'),bearing=el('.bearing');
  const cross=(x,y)=>`M${x-2} ${y}h4m-2 -2v4`;
  let controls, selected=-1,form=0,position=0,previousFocus,started=false;
  const destinations=['Audubon bird guide','NOAA species profile','RRS Discovery at Royal Museums Greenwich'];
  function showForm(){
    el('.forms a').textContent=species[form]+' ↗';
    el('.forms a').href=links[form];
    el('.forms a').title=destinations[form];
    el('.forms a').setAttribute('aria-label',species[form]+' · '+destinations[form]);
    el('.forms button:first-child').textContent=species[(form+2)%3];
    el('.forms button:last-child').textContent=species[(form+1)%3];
  }
  function turn(dir){
    if(chapter(position)!=='drift'||position>=4.43)return false;
    form=(form+dir+3)%3;showForm();return true;
  }
  showForm();
  for(const [j,b] of [...drift.querySelectorAll('button')].entries())b.onclick=()=>turn(j%2?1:-1);
  function next(dir,x,go){
    go(nextStop(x,dir));
  }
  advance.onclick=()=>next(1,position,controls.distance);
  home.onclick=()=>controls.reset();
  function show(i){
    const a=plates[i];
    if(!a)return;
    if(folio.hidden)previousFocus=document.activeElement;
    folio.inert=false;
    folio.hidden=false;
    stage.dataset.reading='true';
    el('article').innerHTML=`<small>FIELD NOTE　/　0${i+1}</small><h2>${a.name}</h2><h3>${a.line}</h3>${a.text.map(t=>'<p>'+t+'</p>').join('')}<h3>Further reading</h3>${a.links.map(([title,url])=>'<a target="_blank" rel="noopener noreferrer" href="'+url+'">'+title+' ↗</a>').join('')}<button class="other">Next note　/　${plates[1-i].name} →</button>`;
    el('.reading').scrollTop=0;
    el('.other').onclick=()=>open(1-i);
    controls.seek(stops[i+1]);
    el('.close').focus({preventScroll:true});
  }
  function open(i){
    if(i<0)return;
    const hash='#/notes/'+plates[i].id;
    if(folio.hidden)history.pushState({fromGallery:true},'',hash);
    else history.replaceState(history.state,'',hash);
    show(i);
  }
  function close(){
    if(folio.hidden)return;
    folio.inert=true;
    folio.hidden=true;delete stage.dataset.reading;
    const opener=previousFocus?.isConnected&&previousFocus.closest('button,a')?previousFocus:el('.offline-notes a')||el('.explore');
    opener.focus({preventScroll:true});
  }
  function exit(){
    if(history.state?.fromGallery)history.back();
    else {history.replaceState(null,'',location.href.split('#')[0]);close();}
  }
  function restore(){
    if(!started)return;
    const i=plates.findIndex(a=>location.hash==='#/notes/'+a.id);
    if(i>=0)show(i);else close();
  }
  window.addEventListener('hashchange',restore);
  el('.close').onclick=exit;
  el('.explore').onclick=()=>open(selected);
  document.addEventListener('keydown',e=>{
    if(folio.hidden)return;
    if(e.key==='Escape'){e.preventDefault();exit();}
    if(e.key==='Tab'){
      const nodes=[...folio.querySelectorAll('button,a,[tabindex="0"]')];
      if((e.shiftKey&&document.activeElement===nodes[0])||(!e.shiftKey&&document.activeElement===nodes.at(-1))){
        e.preventDefault();nodes[e.shiftKey?nodes.length-1:0].focus();
      }
    }
  });
  return {end,snap,turn,nextStop,
    journal(){
      if(el('.offline-notes'))return;
      selected=-1;
      advance.hidden=home.hidden=plate.hidden=drift.hidden=true;
      delete stage.dataset.zone;
      const list=document.createElement('nav');
      list.className='offline-notes';
      list.setAttribute('aria-label','Field notes');
      list.innerHTML='<small>POLAR FIELD JOURNAL</small>'+plates.map((a,i)=>
         '<a href="#/notes/'+a.id+'">0'+(i+1)+'　'+a.name+' ↗</a>').join('')+
         '<button>Retry 3D</button>';
      list.querySelectorAll('a').forEach((a,i)=>a.onclick=e=>{e.preventDefault();open(i);});
      list.querySelector('button').onclick=()=>location.reload();
      hud.prepend(list);
      controls={seek(){}};
      started=true;
      if(folio.hidden)restore();
      if(folio.hidden)list.querySelector('a').focus({preventScroll:true});
      else previousFocus=[...list.querySelectorAll('a')].find(a=>a.hash===location.hash);
    },
    track(chamber,camera,t){
      if(!drift.hidden && folio.hidden){
        // Track the lamp's axis, leaving the captions on the glass fixed.
        const at=chamber.projectStand(camera);
        const shift=innerWidth>760 ? Math.round(at.x*.5*innerWidth)+'px '+Math.round(-at.y*.5*innerHeight)+'px' : '0px 0px';
        if(drift.style.getPropertyValue('--axis')!==shift)drift.style.setProperty('--axis',shift);
      }
      if(selected<0||!folio.hidden)return;
      const size=Math.min(.70*innerHeight,.95*innerWidth);
      const marks=chamber.projectPlate(selected,camera);
      // Tether the labels inside the frame. Reproject the leader lines
      // against this same offset so their tips stay on the moving ice.
      const margin=.5*innerHeight-.48*size;
      const topReach=Math.max(0,margin-(innerWidth<=760?94:56));
      const offset=Math.round(Math.min(topReach,Math.max(56-margin,marks[6].y*innerHeight*.5)));
      const transform='translate(-50%,calc(-50% - '+offset+'px))';
      if(plate.style.transform!==transform){
        plate.style.transform=transform;
        plate.style.setProperty('--rise',offset+'px');
      }
      const pts=marks.slice(0,6).map(p=>[
        Math.round(250+p.x*250*innerWidth/size),
        Math.round(240+(offset-p.y*innerHeight*.5)*500/size)]);
      const [wing,rim,tail,foot,top,base]=pts;
      const path=`M24 56H142L${wing} M455 379H318L${foot}`;
      if(traces.getAttribute('d')!==path) traces.setAttribute('d',path);
      const left=[tail[0]-65,tail[1]+20],right=[rim[0]+33,rim[1]+18];
      const net=`M${top}l-17 -40 7 31L${wing}M${rim}L${right}l-31 -37M${tail}L${left}l60 -30L${base}l-1 26m-18 -9l43 -7`+
        [...pts,left,right].map(p=>cross(...p)).join('');
      if(filaments.getAttribute('d')!==net) filaments.setAttribute('d',net);
      const angle=(Math.atan2(rim[1]-wing[1],rim[0]-wing[0])*180/Math.PI).toFixed(1);
      if(bearing.textContent!==angle+'°')bearing.textContent=angle+'°';
    },
    get index(){return form;},get locked(){return !folio.hidden;},
    bind(c){controls=c;},
    key(key,x,go){
      if(key==='End'){go(4.25);return true;}
      if(['PageDown','PageUp','ArrowDown','ArrowUp'].includes(key)){
        next(key.endsWith('Down')?1:-1,x,go);return true;
      }
      if(key==='ArrowRight'||key==='ArrowLeft')return turn(key==='ArrowRight'?1:-1);
      if(key==='Enter'&&selected>=0&&!document.activeElement.closest('button,a')){open(selected);return true;}
      return false;
    },
    click(e,chamber,camera){
      if(!folio.hidden)return;
      const x=e.clientX/innerWidth,y=e.clientY/innerHeight;
      if(selected>=0 && chamber.hitPlate(selected,camera,x*2-1,1-y*2))open(selected);
      else if(Math.abs(x-.5)>.14)turn(x>.5?1:-1);
    },
    update(d,ready){
      if(!started&&ready){started=true;restore();}
      position=d;
      const state=chapter(d);
      const crossing=String(d>.55&&d<.96);
      if(stage.dataset.crossing!==crossing)stage.dataset.crossing=crossing;
      if(stage.dataset.zone!==state)stage.dataset.zone=state;
      const i=d>.91&&Math.abs(d-1)<.19?0:Math.abs(d-1.55)<.19?1:-1;
      if(i!==selected){
        selected=i;plate.hidden=i<0;
        if(i>=0){
          const a=plates[i];
          el('.tag small').textContent='SPECIMEN　/　0'+(i+1);
          el('.tag strong').textContent=a.name;
          el('.coords').innerHTML=a.lat+'<br>'+a.lon;
        }
      }
      const tail=state==='drift'&&d<4.43;
      if(drift.hidden===tail)drift.hidden=!tail;
      const deep=d>.55&&d<4.43;
      if(advance.hidden===deep)advance.hidden=!deep;
      const canReturn=d>.54 && d<4.43;
      if(home.hidden===canReturn)home.hidden=!canReturn;
      if(deep){
        const label=advanceLabel(nextStop(d,1),state);
        if(advance.textContent!==label)advance.textContent=label;
        // Accumulated wheel travel survives a detent settling back onto
        // the dais. Let the reader see how close the crossing is.
        const roll=controls.returnDistance;
        const progress=roll>4.25&&d>4.225?Math.min(1,(roll-4.25)/(returnPoint-4.25)):0;
        const fill=Math.round(progress*100)+'% 1px';
        if(advance.style.backgroundSize!==fill)advance.style.backgroundSize=fill;
      }
    }
  };
}
