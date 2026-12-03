// Page HTML autonome (Leaflet) affichée dans une iframe (web) ou une WebView (natif).
// Modes :
//  - exact       : marqueur sur l'adresse exacte
//  - approximate : cercle de zone, sans marqueur (adresse communiquée après confirmation)
//  - picker      : marqueur déplaçable ; un appui sur la carte le déplace. Chaque
//                  déplacement est renvoyé à l'application : { type: 'primeo-map-pick', lat, lng }.
import { GEOAPIFY_TILE_URL } from '../../constants/maps';

export type MapMode = 'exact' | 'approximate' | 'picker';

export interface LeafletOptions {
  latitude: number;
  longitude: number;
  mode: MapMode;
  color?: string;
  radius?: number;
  zoom?: number;
  /** Aucun point encore placé (picker) : carte centrée sans marqueur. */
  empty?: boolean;
}

export const MAP_MESSAGE_TYPE = 'primeo-map-pick';

export function buildLeafletHtml(o: LeafletOptions): string {
  const color = /^#[0-9a-fA-F]{3,8}$/.test(o.color ?? '') ? o.color : '#1056E0';
  const cfg = JSON.stringify({
    lat: Number(o.latitude), lng: Number(o.longitude), mode: o.mode, color,
    radius: Math.max(100, Math.min(5000, Number(o.radius) || 900)),
    zoom: o.zoom ?? (o.mode === 'approximate' ? 14 : o.mode === 'picker' ? (o.empty ? 12 : 17) : 16),
    empty: !!o.empty, tiles: GEOAPIFY_TILE_URL, msg: MAP_MESSAGE_TYPE,
  }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#m{margin:0;padding:0;height:100%;width:100%;background:#E5E7EB;font-family:system-ui,sans-serif}
.hint{position:absolute;z-index:500;left:56px;right:8px;top:8px;background:rgba(17,24,39,.78);color:#fff;font-size:12px;padding:6px 10px;border-radius:8px;text-align:center;pointer-events:none}</style>
</head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function(){
  var c=${cfg};
  function post(lat,lng){
    var data=JSON.stringify({type:c.msg,lat:Math.round(lat*1e6)/1e6,lng:Math.round(lng*1e6)/1e6});
    if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(data);}
    else if(window.parent&&window.parent!==window){window.parent.postMessage(data,'*');}
  }
  if(!window.L){document.getElementById('m').innerHTML='<p style="padding:16px;color:#6B7280;text-align:center">Carte indisponible</p>';return;}
  var map=L.map('m',{scrollWheelZoom:false,tap:true}).setView([c.lat,c.lng],c.zoom);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  L.tileLayer(c.tiles,{maxZoom:20,attribution:'Powered by Geoapify | &copy; OpenStreetMap'}).addTo(map);
  var icon=L.divIcon({className:'',iconSize:[28,28],iconAnchor:[14,28],
    html:'<svg width="28" height="28" viewBox="0 0 24 24"><path fill="'+c.color+'" stroke="#fff" stroke-width="1.5" d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z"/><circle cx="12" cy="9" r="2.6" fill="#fff"/></svg>'});
  if(c.mode==='approximate'){
    L.circle([c.lat,c.lng],{radius:c.radius,color:c.color,weight:2,fillColor:c.color,fillOpacity:.18}).addTo(map);
  } else if(c.mode==='exact'){
    L.marker([c.lat,c.lng],{icon:icon,keyboard:false}).addTo(map);
  } else {
    var mk=null;
    function place(ll){ if(!mk){mk=L.marker(ll,{icon:icon,draggable:true}).addTo(map);mk.on('dragend',function(){var p=mk.getLatLng();post(p.lat,p.lng);});} else {mk.setLatLng(ll);} }
    if(!c.empty){place([c.lat,c.lng]);}
    map.on('click',function(e){place(e.latlng);post(e.latlng.lat,e.latlng.lng);});
    var h=document.createElement('div');h.className='hint';h.textContent='Touchez la carte ou faites glisser le rep\\u00e8re sur l\\u2019entr\\u00e9e du bien';document.body.appendChild(h);
  }
})();
</script></body></html>`;
}
