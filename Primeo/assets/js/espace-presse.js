!function(){"use strict";function epHideBlog(){var g=document.getElementById("ep-blog-grid");if(!g)return;var sec=g.closest("section");if(sec)sec.hidden=!0;else g.hidden=!0}var e=(document.querySelector('meta[name="api-url"]')||{}).content||"https://api.primeo.ci",r=[{slug:"tendances-immobilier-abidjan-2025",title:"Tendances du marché immobilier à Abidjan en 2025",excerpt:"Prix, quartiers en hausse, attentes des locataires : notre analyse des 12 derniers mois sur les grandes tendances du marché immobilier abidjanais.",category:"Marché",publishedAt:"2025-04-12",cover:null},{slug:"guide-investir-immobilier-cote-ivoire",title:"Guide : comment investir dans l'immobilier en Côte d'Ivoire",excerpt:"Étapes clés, documents requis, fiscalité et erreurs à éviter — tout ce que vous devez savoir avant d'acheter un bien en Côte d'Ivoire.",category:"Guide",publishedAt:"2025-03-25",cover:null},{slug:"visite-virtuelle-3d-revolution-immobilier",title:"La visite 3D révolutionne la façon de chercher un logement",excerpt:"En réduisant de 60 % les visites inutiles, la technologie 3D de Primeo transforme l'expérience des acquéreurs et des bailleurs.",category:"Technologie",publishedAt:"2025-02-18",cover:null}];function t(e){return String(e).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function i(e){var i=document.getElementById("ep-blog-grid");i&&(i.innerHTML="",(e&&e.length?e.slice(0,3):r).forEach(function(e){i.appendChild(function(e){var r,i=document.createElement("a");i.className="ep-blog-card",i.href="/blog/article.html?slug="+encodeURIComponent(e.slug),r=e.cover||e.coverUrl?'<img class="ep-blog-card__cover" src="'+(e.cover||e.coverUrl)+'" alt="" loading="lazy">':'<div class="ep-blog-card__cover-placeholder" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21,15 16,10 5,21"/></svg></div>';var l,n=e.category||e.categoryName||"",o=e.excerpt||e.summary||"";return i.innerHTML=r+'<div class="ep-blog-card__body">'+(n?'<div class="ep-blog-card__cat">'+t(n)+"</div>":"")+'<div class="ep-blog-card__title">'+t(e.title)+"</div>"+(o?'<div class="ep-blog-card__excerpt">'+t(o)+"</div>":"")+'<div class="ep-blog-card__date">'+((l=e.publishedAt||e.createdAt)?new Date(l).toLocaleDateString("fr-FR",{day:"2-digit",month:"long",year:"numeric"}):"")+"</div></div>",i}(e))}))}document.getElementById("ep-blog-grid")&&fetch(e+"/api/website/blog/posts?limit=3&status=published").then(function(e){if(!e.ok)throw new Error("API error "+e.status);return e.json()}).then(function(e){var t=Array.isArray(e)?e:Array.isArray(e.posts)?e.posts:e&&e.data&&Array.isArray(e.data.posts)?e.data.posts:e&&Array.isArray(e.data)?e.data:null;t&&t.length?i(t):epHideBlog()}).catch(function(){epHideBlog()})}();
/* Communiqués de presse : articles publiés depuis l'administration (du plus récent au plus ancien).
   Le communiqué écrit dans la page ne reste affiché que si l'API ne répond pas. */
(function () {
  'use strict';
  var box = document.getElementById('ep-releases');
  if (!box) return;
  var api = (document.querySelector('meta[name="api-url"]') || {}).content || 'https://api.primeo.ci';
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var staticFoot = box.querySelector('.ep-pr__foot');
  var footHtml = staticFoot ? staticFoot.outerHTML : '';
  var chevron = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6,9 12,15 18,9"/></svg>';

  function setCount(n) {
    var num = document.querySelector('[data-press-count]');
    var label = document.querySelector('[data-press-count-label]');
    if (num) num.textContent = String(n);
    if (label) label.textContent = n > 1 ? 'Communiqués publiés' : 'Communiqué publié';
  }

  function card(a) {
    var d = a.publishedAt ? new Date(a.publishedAt) : null;
    var dateTxt = d ? 'Abidjan, ' + d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    var el = document.createElement('article');
    el.className = 'ep-pr';
    el.id = 'cp-' + a.slug;
    el.setAttribute('itemscope', '');
    el.setAttribute('itemtype', 'https://schema.org/NewsArticle');
    el.innerHTML =
      (a.coverImageUrl ? '<img class="ep-pr__cover" src="' + esc(a.coverImageUrl) + '" alt="" loading="lazy" itemprop="image">' : '') +
      '<details class="ep-pr__details"><summary class="ep-pr__head">' +
        '<div class="ep-pr__meta">' +
          (a.category ? '<span class="ep-release__cat ep-release__cat--expansion">' + esc(a.category) + '</span>' : '') +
          (d ? '<time class="ep-release__date" datetime="' + esc(d.toISOString().slice(0, 10)) + '" itemprop="datePublished">' + esc(dateTxt) + '</time>' : '') +
        '</div>' +
        '<h3 class="ep-pr__title" itemprop="headline">' + esc(a.title) + '</h3>' +
        (a.excerpt ? '<p class="ep-pr__lead" itemprop="description">' + esc(a.excerpt) + '</p>' : '') +
        '<span class="ep-pr__more" aria-hidden="true"><span class="ep-pr__more-closed">Lire le communiqué complet</span><span class="ep-pr__more-open">Réduire</span>' + chevron + '</span>' +
      '</summary>' +
      // Contenu déjà nettoyé côté serveur (balises de structure uniquement, sans attributs ni scripts)
      '<div class="ep-pr__body" itemprop="articleBody">' + (a.contentHtml || '') + '</div>' +
      footHtml +
      '</details>';
    el.querySelectorAll('.ep-pr__body ul').forEach(function (ul) { ul.classList.add('ep-pr__list'); });
    return el;
  }

  fetch(api + '/api/website/press/articles?limit=20')
    .then(function (r) { if (!r.ok) throw new Error('API ' + r.status); return r.json(); })
    .then(function (data) {
      var list = data && Array.isArray(data.articles) ? data.articles : null;
      if (!list) return;
      box.innerHTML = '';
      setCount(list.length);
      if (!list.length) {
        box.innerHTML = '<p class="ep-releases__empty">Aucun communiqué publié pour le moment. Pour toute demande, contactez notre équipe presse.</p>';
        return;
      }
      list.forEach(function (a) { box.appendChild(card(a)); });
      // Lien direct vers un communiqué : /espace-presse/#cp-<slug>
      var target = location.hash && document.getElementById(location.hash.slice(1));
      if (target && target.classList.contains('ep-pr')) {
        var det = target.querySelector('details');
        if (det) det.open = true;
        target.scrollIntoView({ block: 'start' });
      }
    })
    .catch(function () { /* API injoignable : le communiqué de la page reste affiché */ });
})();
