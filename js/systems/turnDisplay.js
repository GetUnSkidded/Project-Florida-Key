/* js/systems/turnDisplay.js — turn/through display (65,
   resync 73, left-first reclass 80). One PRIMARY head per
   approach carries THREE stacked arrow lenses (red TOP,
   yellow MIDDLE, green BOTTOM), only the active section
   lit. Head classes match the user's Rev 29 screenshot
   circles: RED-circled = TURN (far-left poleMount head +
   leftmost overhead arrow head), BLUE-circled = THROUGH/
   right (overhead through head + far-right mast pole
   head). The far-right pole head was a turn repeater
   (yellow in the shot while through was green) — that
   misclassification is fixed here. Protected-left-first
   model: turn heads green first while through heads stay
   red; turn yellow/red; only then through heads green
   with turn heads red. Mapping: mastLong head 0 inner
   arm (over left-turn lane) = primary arrow, head 1
   (through lane) = through, head 2 far-right pole =
   through; mastShort arm = through, pole = primary arrow
   (T-stem exception: its only supplemental, no far-left
   poleMount at 3-ways, so it must carry the arrow);
   poleMount far-left = turn repeater (round lenses,
   movements.left). 63 primary arrow heads, 111 turn-class
   heads, 121 through heads (232 total). Pure helpers +
   canvas arrow texture; rendering in trafficFurniture.js.
   Depends on: global THREE (injectable, texture only). */

/* Arrow sections top->bottom, matching round-head order. */
export var ARROW_LENS_ORDER = ['red', 'yellow', 'green'];
export function arrowLensIndex(phase) {
  var i = ARROW_LENS_ORDER.indexOf(phase);
  return i < 0 ? 0 : i;
}

export function headMovement(kind, headIndex) {
  /* mastLong: 0 arrow (turn), 1 arm + 2 far-right pole through */
  if (kind === 'mastLong') return headIndex === 0 ? 'turn' : 'through';
  if (kind === 'mastShort') return headIndex === 1 ? 'turn' : 'through';
  return 'turn';   /* poleMount far-left supplemental = turn repeater */
}

/* Only the primary head per approach carries arrow lenses;
   far-left turn repeaters keep round lenses on movements.left. */
export function isArrowHead(kind, headIndex) {
  if (kind === 'mastLong') return headIndex === 0;
  if (kind === 'mastShort') return headIndex === 1;
  return false;
}

/* Displayed phase for a head from getState(): turn head
   obeys movements.left, through head movements.through —
   never the shared display phase. Stub states without
   movements fall back to display phase. */
export function displayPhaseForHead(movement, st) {
  if (!st) return 'red';
  if (!st.movements) return st.phase || 'red';
  var mv = movement === 'turn' ? st.movements.left : st.movements.through;
  return mv ? mv.phase : 'red';
}

/* Left-arrow lens texture: white arrow on near-black disc,
   instance colour tints it red/yellow/green. Drawn pointing
   left in texture space; plane faces the approach, so the
   driver reads a left-turn arrow. */
export function arrowTexture(THREE) {
  if (typeof document === 'undefined') return null;
  var cv = document.createElement('canvas'); cv.width = cv.height = 128;
  var ctx = cv.getContext('2d');
  ctx.fillStyle = '#0a0a0c'; ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 17; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(102, 64); ctx.lineTo(46, 64); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(24, 64); ctx.lineTo(58, 34);
  ctx.lineTo(58, 94); ctx.closePath(); ctx.fill();
  var tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
