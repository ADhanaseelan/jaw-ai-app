import { parseCoordinates } from './adminPlantMap.js';

export const DEFAULT_ADDRESS_PROVIDER = 'https://nominatim.openstreetmap.org/search';
export const ADDRESS_PROVIDER_KEY = 'jawai-admin-demo-address-provider-v1';

const NUM = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const pair = new RegExp('^\\s*('+NUM+')\\s*,\\s*('+NUM+')\\s*$');
const taggedPair = new RegExp('!3d('+NUM+')!4d('+NUM+')');
const mapCenter = new RegExp('@('+NUM+'),('+NUM+')(?:[,/]|$)');
const shortHosts = new Set(['maps.app.goo.gl','goo.gl']);
const googleHosts = new Set(['google.com','www.google.com','maps.google.com','google.co.in','www.google.co.in','maps.google.co.in']);
const osmHosts = new Set(['openstreetmap.org','www.openstreetmap.org']);

function pointFromMatch(match) {
  if(!match) return null;
  const point=parseCoordinates(match[1],match[2]);
  if(!point) throw new Error('The location coordinates are outside the valid range.');
  return point;
}
const pointInput=(point,label)=>({kind:'point',point,label});
function queryInput(query) {
  const matched=pointFromMatch(String(query).match(pair));
  return matched?pointInput(matched,'Shared location'):({kind:'address',query:String(query).trim()});
}
function decode(value) {
  try{return decodeURIComponent(value.replace(/\+/g,' '));}catch{return value;}
}

// Parse data, not arbitrary web pages. Only known map services can be imported;
// a link without a real pin/coordinate remains an address search or an error.
export function parseLocationInput(value) {
  const text=String(value??'').trim();
  if(!text) throw new Error('Enter a plant address or shared map link.');
  if(text.length>4000) throw new Error('Location text is too long.');
  const raw=pointFromMatch(text.match(pair));
  if(raw) return pointInput(raw,'Coordinates from shared location');
  if(/^geo:/i.test(text)) {
    const geo=text.slice(4).split('?');
    const qs=new URLSearchParams(geo[1]||'').get('q');
    if(qs){
      const explicit=pointFromMatch(qs.replace(/\s*\([^)]*\)\s*$/,'').match(pair));
      if(explicit) return pointInput(explicit,'Shared location');
    }
    const coords=pointFromMatch(geo[0].split(';')[0].match(pair));
    if(coords && !(coords.latitude===0&&coords.longitude===0&&qs))return pointInput(coords,'Shared location');
    if(qs) return queryInput(qs);
    throw new Error('This location URI does not contain a usable pin.');
  }
  const link=text.match(/https?:\/\/[^\s<>"']+/i)?.[0];
  if(!link) return {kind:'address',query:text};
  let url;
  try{url=new URL(link.replace(/[),.;]+$/,''));}catch{throw new Error('Invalid map link.');}
  if(url.username||url.password||url.port) throw new Error('Unsupported map link.');
  const host=url.hostname.toLowerCase();
  if(shortHosts.has(host)&&(host==='maps.app.goo.gl'||url.pathname.startsWith('/maps/'))) {
    if(url.protocol!=='https:') throw new Error('Use a secure HTTPS map link.');
    return {kind:'short',url:url.href};
  }
  if(osmHosts.has(host)){
    const lat=url.searchParams.get('mlat'),lng=url.searchParams.get('mlon');
    if(lat!==null&&lng!==null){
      const point=parseCoordinates(lat,lng);
      if(!point)throw new Error('Invalid map pin coordinates.');
      return pointInput(point,'Shared OpenStreetMap pin');
    }
    const hash=url.hash.match(new RegExp('map=\\d+/('+NUM+')/('+NUM+')'));
    if(hash)return pointInput(pointFromMatch(hash),'Shared map center — check pin');
    throw new Error('OpenStreetMap link does not contain a pin.');
  }
  if(!googleHosts.has(host)||(!host.startsWith('maps.')&&!url.pathname.startsWith('/maps'))) {
    throw new Error('Paste a Google Maps or OpenStreetMap location link, not a chat or website link.');
  }
  if(url.pathname.includes('/maps/dir')||url.searchParams.has('destination')) {
    throw new Error('Paste a place or dropped-pin link instead of a directions link.');
  }
  const path=decode(url.pathname+url.search+url.hash);
  const precise=path.match(taggedPair);
  if(precise)return pointInput(pointFromMatch(precise),'Shared Google Maps pin');
  for(const key of ['query','q']) {
    const query=url.searchParams.get(key);
    if(query&&query.trim()) return queryInput(query);
  }
  // Search/place names are preferred over a viewport center, which may not
  // actually be the facility's pin.
  const place=url.pathname.match(/\/maps\/(?:place|search)\/([^/@]+)/);
  if(place&&place[1]) return {kind:'address',query:decode(place[1])};
  const ll=url.searchParams.get('ll');
  if(ll&&ll.match(pair)) return pointInput(pointFromMatch(ll.match(pair)),'Shared map center — check pin');
  const center=path.match(mapCenter);
  if(center)return pointInput(pointFromMatch(center),'Shared map center — check pin');
  throw new Error('No coordinates or address in this link. Open Maps and copy a full place or pin link.');
}

// Native short-link requests never follow arbitrary redirects. A caller
// supplies a GET implementation with automatic redirects disabled.
export async function resolveLocationLink(input, readRedirect) {
  let result=parseLocationInput(input);
  for(let hop=0;result.kind==='short'&&hop<4;hop++){
    const next=await readRedirect(result.url);
    if(!next) throw new Error('Could not expand this short link. Open it in Maps and copy the full place or pin link.');
    let resolved;
    try{resolved=new URL(next,result.url);}catch{throw new Error('Invalid map link redirect.');}
    if(resolved.protocol!=='https:')throw new Error('Unsupported map link redirect.');
    result=parseLocationInput(resolved.href);
  }
  if(result.kind==='short')throw new Error('Could not expand this short link. Copy a full Maps link instead.');
  return result;
}

export function normalizeAddressProvider(value) {
  const url=new URL(String(value||DEFAULT_ADDRESS_PROVIDER).trim());
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)
    throw new Error('Use an HTTPS address-search endpoint without credentials or query parameters.');
  return url.href;
}
export function readAddressProvider(storage) {
  try{return normalizeAddressProvider(storage.getItem(ADDRESS_PROVIDER_KEY)||DEFAULT_ADDRESS_PROVIDER);}
  catch{return DEFAULT_ADDRESS_PROVIDER;}
}
export function addressSearchUrl(query,provider=DEFAULT_ADDRESS_PROVIDER) {
  const text=String(query??'').trim();
  if(text.length<3||text.length>250)throw new Error('Enter a business address between 3 and 250 characters.');
  const url=new URL(normalizeAddressProvider(provider));
  url.searchParams.set('q',text);
  url.searchParams.set('format','jsonv2');
  url.searchParams.set('limit','5');
  return url.href;
}

export function normalizeAddressResults(data) {
  if(!Array.isArray(data))throw new Error('The address search provider returned an invalid response.');
  return data.flatMap(item=>{
    const point=parseCoordinates(item?.lat,item?.lon);
    const label=typeof item?.display_name==='string'?item.display_name.trim().slice(0,350):'';
    return point&&label?[{...point,label}]:[];
  }).slice(0,5);
}

// User-triggered search only. Cache repeated searches in memory and reserve
// at least 1.1 seconds between network starts. For production use a configured
// proxy/provider, not the public demo's shared service.
export function createAddressSearcher(request, clock=()=>Date.now(), wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
  const cache=new Map();
  let nextAt=0;
  return async (query,provider=DEFAULT_ADDRESS_PROVIDER)=>{
    const url=addressSearchUrl(query,provider);
    const key=url;
    if(cache.has(key))return cache.get(key);
    const now=clock(), delay=Math.max(0,nextAt-now);
    nextAt=now+delay+1100;
    if(delay)await wait(delay);
    const data=normalizeAddressResults(await request(url));
    if(cache.size>=50)cache.delete(cache.keys().next().value);
    cache.set(key,data);
    return data;
  };
}
