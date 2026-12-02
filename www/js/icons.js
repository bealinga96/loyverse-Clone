'use strict';
/* Upload / Download button icons (vector, so they stay sharp on any screen; colour follows the button text) */
const ICONS = (function () {
  const ring = '<circle r="44.4" fill="none" stroke="currentColor" stroke-width="3.8"/>';
  const tray = '<path d="M-24.4 12.4H-19.9V20.6H19.9V12.4H24.4V25H-24.4Z"/>';
  const arrow = '<path d="M0-29.3L19.7-6.4H7.6V6.9H-7.6V-6.4H-19.7Z"/><rect x="-7.6" y="9.1" width="15.2" height="4.1"/>';
  const wrap = body => '<svg class="ico" viewBox="-48 -48 96 96" fill="currentColor" aria-hidden="true" focusable="false">' + body + '</svg>';
  return { up: wrap(ring + tray + arrow), dl: wrap(ring + tray + '<g transform="translate(0 -16.1) scale(1 -1)">' + arrow + '</g>') };
})();
