/* Partenaires : défilement horizontal automatique (carrousel continu)
   quand les logos ne tiennent plus sur une seule ligne. */
(function () {
  'use strict';

  function setup(container) {
    if (!container || container.dataset.marquee === 'ready') return;
    var items = Array.prototype.slice.call(container.children);
    if (!items.length) return;
    container.dataset.marquee = 'ready';

    var track = document.createElement('div');
    track.className = 'pm-track';
    items.forEach(function (el) { track.appendChild(el); });
    container.appendChild(track);
    container.classList.add('pm-wrap');

    var clones = [];
    var running = false;

    function enable() {
      if (running) return;
      running = true;
      items.forEach(function (el) {
        var c = el.cloneNode(true);
        c.setAttribute('aria-hidden', 'true');
        c.querySelectorAll('a').forEach(function (a) { a.tabIndex = -1; });
        if (c.tagName === 'A') c.tabIndex = -1;
        track.appendChild(c);
        clones.push(c);
      });
      container.classList.add('is-marquee');
      // vitesse constante (~45 px/s) quel que soit le nombre de logos
      var half = track.scrollWidth / 2;
      track.style.animationDuration = Math.max(15, Math.round(half / 45)) + 's';
    }

    function disable() {
      if (!running) return;
      running = false;
      clones.forEach(function (c) { c.remove(); });
      clones = [];
      container.classList.remove('is-marquee');
      track.style.animationDuration = '';
    }

    function check() {
      disable();
      // les logos ne tiennent pas sur la largeur disponible → carrousel
      if (track.scrollWidth > container.clientWidth + 1) enable();
    }

    var imgs = track.querySelectorAll('img');
    var pending = 0;
    imgs.forEach(function (img) {
      if (!img.complete) {
        pending++;
        img.loading = 'eager';
        var done = function () { if (--pending === 0) check(); };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
    check();

    var lastW = container.clientWidth;
    var t;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        if (container.clientWidth !== lastW) { lastW = container.clientWidth; check(); }
      }, 200);
    });
  }

  window.PrimeoPartnersMarquee = setup;
})();
