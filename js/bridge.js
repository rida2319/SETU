/* ============================================================
   SETU — Suspension bridge (programmatic SVG)
   Reused by: intro animation, login header, home hero.
   ============================================================ */

function cableY(x){
  // parabolic main-span approximation: top at towers (y=110), dip mid (y=224)
  if(x < 320) { const tx=(x-80)/240; return 300 - (300-110)*tx*tx*(3-2*tx); }      // left side span
  if(x > 680) { const tx=(920-x)/240; return 300 - (300-110)*tx*tx*(3-2*tx); }     // right side span
  const n=(x-500)/180; return 110 + 114*(1 - n*n);                                 // main span dip
}

function bridgeSVG(idPrefix){
  const p = idPrefix || "br";
  const deckY = 324;
  // vertical hanger cables across the span
  let hangers = "";
  for(let x=96; x<=904; x+=24){
    const y = cableY(x);
    if(y >= deckY-4) continue;
    hangers += `<line class="${p}-hanger" x1="${x}" y1="${y.toFixed(1)}" x2="${x}" y2="${deckY}" />`;
  }
  // structural particle dots along the deck + cable
  let dots = "";
  for(let x=90; x<=910; x+=16){
    dots += `<circle class="${p}-dot" cx="${x}" cy="${deckY+3}" r="1.6"/>`;
    const y=cableY(x); if(y<deckY-6) dots += `<circle class="${p}-dot" cx="${x}" cy="${y.toFixed(1)}" r="1.4"/>`;
  }

  return `
  <svg class="bridge-svg" id="${p}-svg" viewBox="0 0 1000 440" preserveAspectRatio="xMidYMid meet" aria-label="Suspension bridge illustration">
    <defs>
      <linearGradient id="${p}-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="var(--green)"/>
        <stop offset="1" stop-color="var(--coffee)"/>
      </linearGradient>
    </defs>

    <!-- water / base guide line -->
    <line class="${p}-base" x1="40" y1="372" x2="960" y2="372"/>

    <!-- deck -->
    <g class="${p}-deck">
      <line class="${p}-deckline" x1="70" y1="${deckY}" x2="930" y2="${deckY}"/>
      <line class="${p}-deckline2" x1="70" y1="${deckY+10}" x2="930" y2="${deckY+10}"/>
    </g>

    <!-- towers -->
    <g class="${p}-tower">
      <line class="${p}-leg" x1="314" y1="96"  x2="314" y2="366"/>
      <line class="${p}-leg" x1="332" y1="96"  x2="332" y2="366"/>
      <line class="${p}-brace" x1="314" y1="150" x2="332" y2="150"/>
      <line class="${p}-brace" x1="314" y1="230" x2="332" y2="230"/>
      <line class="${p}-brace" x1="314" y1="300" x2="332" y2="300"/>
    </g>
    <g class="${p}-tower">
      <line class="${p}-leg" x1="668" y1="96"  x2="668" y2="366"/>
      <line class="${p}-leg" x1="686" y1="96"  x2="686" y2="366"/>
      <line class="${p}-brace" x1="668" y1="150" x2="686" y2="150"/>
      <line class="${p}-brace" x1="668" y1="230" x2="686" y2="230"/>
      <line class="${p}-brace" x1="668" y1="300" x2="686" y2="300"/>
    </g>

    <!-- hangers -->
    <g class="${p}-hangers">${hangers}</g>

    <!-- main suspension cable -->
    <path class="${p}-cable" d="M 80,300 C 180,232 250,120 323,110 C 440,110 452,224 500,224 C 548,224 560,110 677,110 C 750,120 820,232 920,300" />

    <!-- particle dots -->
    <g class="${p}-dots">${dots}</g>
  </svg>`;
}

/* styling helper injected once */
function injectBridgeStyles(p){
  if(document.getElementById("bridge-style-"+p)) return;
  const s=document.createElement("style"); s.id="bridge-style-"+p;
  s.textContent = `
    #${p}-svg .${p}-cable{fill:none;stroke:var(--coffee);stroke-width:2.4;}
    #${p}-svg .${p}-leg{stroke:var(--coffee);stroke-width:3;stroke-linecap:round;}
    #${p}-svg .${p}-brace{stroke:var(--green);stroke-width:2;}
    #${p}-svg .${p}-deckline{stroke:var(--coffee);stroke-width:3;stroke-linecap:round;}
    #${p}-svg .${p}-deckline2{stroke:var(--green);stroke-width:1.6;opacity:.7;}
    #${p}-svg .${p}-hanger{stroke:var(--green);stroke-width:1;opacity:.75;}
    #${p}-svg .${p}-dot{fill:var(--coffee);opacity:.55;}
    #${p}-svg .${p}-base{stroke:var(--line);stroke-width:1;stroke-dasharray:4 6;opacity:.6;}
  `;
  document.head.appendChild(s);
}
window.bridgeSVG = bridgeSVG; window.injectBridgeStyles = injectBridgeStyles; window.cableY = cableY;
