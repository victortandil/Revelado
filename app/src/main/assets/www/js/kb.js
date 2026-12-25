// Teclado en pantalla: cuando se abre, se esconde lo que no hace falta y el campo que se está escribiendo queda a la vista.
const editable = e => e && (e.matches('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]),textarea,[contenteditable=""],[contenteditable=true]'));
let base = innerHeight, t = 0;
const vv = window.visualViewport;
function check() {
  const a = document.activeElement, hNow = vv ? vv.height : innerHeight; if (!editable(a)) base = Math.max(base, hNow, innerHeight);
  const open = editable(a) && hNow < base * .8; document.documentElement.classList.toggle('kb', open);
  // si la ventana no se achica sola (algunos teléfonos), se achica a mano con el alto visible
  document.documentElement.style.setProperty('--kbh', open && vv && innerHeight - vv.height > 80 ? (innerHeight - vv.height) + 'px' : '0px');
  if (open) { clearTimeout(t); t = setTimeout(() => { try { a.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { } }, 120); }
}
addEventListener('resize', check); vv && vv.addEventListener('resize', check);
document.addEventListener('focusin', () => { check(); setTimeout(check, 350); setTimeout(check, 800); }); document.addEventListener('focusout', () => setTimeout(check, 150));
addEventListener('orientationchange', () => { base = 0; setTimeout(check, 400); });
