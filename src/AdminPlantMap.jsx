import { useEffect, useRef, useState } from 'preact/hooks';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { LocateFixed, MapPin, Plus, Minus, Maximize2, Crosshair, ChevronDown, Search } from 'lucide-preact';
import { DEFAULT_MAP_CENTER, MAX_ZOOM, MIN_ZOOM, TILE_SIZE, parseCoordinates,
  mappedPlants, screenPoint, visibleTiles, offsetCenter, fitMapPoints } from './adminPlantMap.js';
import './admin-plant-map.css';
import {savePlantLocation} from './liveApi.js';
import { ADDRESS_PROVIDER_KEY, DEFAULT_ADDRESS_PROVIDER, normalizeAddressProvider, readAddressProvider,
  resolveLocationLink, createAddressSearcher } from './plantLocationSearch.js';

const stopEvent=e=>e.stopPropagation();
const displayNumber=value=>String(Math.round(value*1e6)/1e6);
const storage=()=>window.localStorage;
const serverLocations=plants=>Object.fromEntries(plants.filter(p=>parseCoordinates(p.location?.latitude,p.location?.longitude)).map(p=>[p.id,p.location]));
const tileUrl=tile=>'https://tile.openstreetmap.org/'+tile.z+'/'+tile.x+'/'+tile.y+'.png';
const initialProvider=()=>{try{return readAddressProvider(storage());}catch{return DEFAULT_ADDRESS_PROVIDER;}};
const searchAddresses=createAddressSearcher(async url=>{
  if(Capacitor.isNativePlatform()){
    const result=await CapacitorHttp.get({url,headers:{Accept:'application/json','User-Agent':'JawAILive/1.0 (+https://github.com/ADhanaseelan/jaw-ai-app)'},
      responseType:'json',disableRedirects:true,connectTimeout:12000,readTimeout:12000});
    if(result.status<200||result.status>=300)throw new Error('Address provider unavailable ('+result.status+'). Try again later or select a pin on the map.');
    return typeof result.data==='string'?JSON.parse(result.data):result.data;
  }
  const response=await fetch(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error('Address provider unavailable ('+response.status+'). Select a pin or try again later.');
  return response.json();
});
const readShortRedirect=async url=>{
  if(!Capacitor.isNativePlatform())throw new Error('Open the short link in Maps and paste the full place or pin link.');
  const response=await CapacitorHttp.get({url,disableRedirects:true,responseType:'text',connectTimeout:10000,readTimeout:10000});
  if(response.status<300||response.status>=400)return null;
  return Object.entries(response.headers||{}).find(([key])=>key.toLowerCase()==='location')?.[1];
};

export default function AdminPlantMap({plants,allPlants,openPlant,canManage}) {
  const [locations,setLocations]=useState(()=>serverLocations(allPlants));
  const [saving,setSaving]=useState(false);
  const locationKey=JSON.stringify(serverLocations(allPlants));
  useEffect(()=>setLocations(JSON.parse(locationKey)),[locationKey]);
  const [center,setCenter]=useState(DEFAULT_MAP_CENTER);
  const [zoom,setZoom]=useState(7);
  const [size,setSize]=useState({width:0,height:0});
  const [tracking,setTracking]=useState(false);
  const [phone,setPhone]=useState(null);
  const [gpsState,setGpsState]=useState('');
  const [editing,setEditing]=useState(false);
  const [plantId,setPlantId]=useState('');
  const [latitude,setLatitude]=useState('');
  const [longitude,setLongitude]=useState('');
  const [source,setSource]=useState('manual');
  const [draftLabel,setDraftLabel]=useState('');
  const [locationText,setLocationText]=useState('');
  const [searching,setSearching]=useState(false);
  const [results,setResults]=useState([]);
  const [picking,setPicking]=useState(false);
  const [provider,setProvider]=useState(initialProvider);
  const [providerInput,setProviderInput]=useState(initialProvider);
  const [notice,setNotice]=useState('');
  const [tileErrors,setTileErrors]=useState({});
  const [retry,setRetry]=useState(0);
  const viewport=useRef(null);
  const follow=useRef(false);
  const hasFix=useRef(false);
  const drag=useRef(null);
  const requestId=useRef(0);
  const pins=mappedPlants(plants,locations);
  const pinKey=pins.map(p=>p.plant.id+':'+p.latitude+','+p.longitude).join('|');

  useEffect(()=>{
    const element=viewport.current;
    if (!element) return;
    const resize=()=>setSize({width:element.clientWidth,height:element.clientHeight});
    resize();
    if (typeof ResizeObserver==='undefined') {
      window.addEventListener('resize',resize);
      return ()=>window.removeEventListener('resize',resize);
    }
    const observer=new ResizeObserver(resize);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);

  useEffect(()=>()=>{requestId.current+=1;},[]);

  // Only recenter on a changed set of filtered pins, not every GPS update.
  useEffect(()=>{
    if (!size.width || !size.height || !pins.length) return;
    const next=fitMapPoints(pins,size.width,size.height);
    follow.current=false;
    setCenter(next.center);
    setZoom(next.zoom);
  },[pinKey,size.width,size.height]);

  useEffect(()=>{
    if (!tracking) return;
    const geo=navigator.geolocation;
    if (!geo) { setGpsState('GPS is not available on this device.'); setTracking(false); return; }
    let active=true,watch;
    const onFix=position=>{
      if (!active) return;
      const point=parseCoordinates(position.coords.latitude,position.coords.longitude);
      if (!point) return;
      setPhone({...point,accuracy:Number.isFinite(position.coords.accuracy)?position.coords.accuracy:null});
      setGpsState('');
      if (follow.current || !hasFix.current) setCenter(point);
      if (!hasFix.current) setZoom(16);
      hasFix.current=true;
    };
    const onError=error=>{
      if (!active) return;
      setPhone(null);
      setGpsState(error.code===1?'Location permission denied. Enable location access in device settings.'
        :error.code===3?'Waiting for GPS signal. Check that Location is turned on.'
        :'GPS unavailable. Check device location services.');
      if(error.code===1) setTracking(false);
    };
    try {
      watch=geo.watchPosition(onFix,onError,{enableHighAccuracy:true,maximumAge:0,timeout:20000});
    } catch {
      setGpsState('Could not start GPS. Check device location permissions.');
      setTracking(false);
    }
    return ()=>{active=false;if(watch!==undefined)geo.clearWatch(watch);};
  },[tracking]);

  // The phone's GPS is a foreground-only feature; closing the panel also
  // unmounts this component and releases the watch.
  useEffect(()=>{
    const stopWhenHidden=()=>{
      if(document.hidden){setTracking(false);setPhone(null);setGpsState('');follow.current=false;}
    };
    document.addEventListener('visibilitychange',stopWhenHidden);
    return ()=>document.removeEventListener('visibilitychange',stopWhenHidden);
  },[]);

  const toggleTracking=()=>{
    if(tracking){setTracking(false);setPhone(null);setGpsState('');follow.current=false;}
    else {hasFix.current=false;follow.current=true;setPhone(null);setGpsState('Getting phone GPS…');setTracking(true);}
  };
  const fit=()=>{
    const points=pins.length?pins:phone?[phone]:[];
    const next=fitMapPoints(points,size.width,size.height);
    follow.current=false;
    setCenter(next.center);setZoom(next.zoom);
  };
  const zoomBy=delta=>setZoom(z=>Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,z+delta)));
  const move=(dx,dy)=>{follow.current=false;setCenter(current=>offsetCenter(current,zoom,dx,dy));};
  const startDrag=e=>{
    if(e.button!==0 || drag.current) return;
    follow.current=false;
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,center,moved:false};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const dragMap=e=>{
    if(drag.current?.id!==e.pointerId) return;
    if(Math.hypot(drag.current.x-e.clientX,drag.current.y-e.clientY)>6)drag.current.moved=true;
    if(!drag.current.moved)return;
    setCenter(offsetCenter(drag.current.center,zoom,drag.current.x-e.clientX,drag.current.y-e.clientY));
  };
  const endDrag=e=>{
    if(drag.current?.id!==e.pointerId)return;
    const operation=drag.current;
    drag.current=null;
    if(e.type==='pointerup'&&picking&&!operation.moved&&Math.hypot(operation.x-e.clientX,operation.y-e.clientY)<=6){
      const rect=viewport.current.getBoundingClientRect();
      chooseDraft(offsetCenter(center,zoom,e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2),'map','Selected map pin',false);
    }
  };
  const onKey=e=>{
    const directions={ArrowLeft:[-80,0],ArrowRight:[80,0],ArrowUp:[0,-80],ArrowDown:[0,80]};
    if(directions[e.key]){e.preventDefault();move(...directions[e.key]);}
    else if(e.key==='+'||e.key==='='){e.preventDefault();zoomBy(1);}
    else if(e.key==='-'){e.preventDefault();zoomBy(-1);}
    else if(e.key==='Enter'&&picking){e.preventDefault();chooseDraft(center,'map','Selected map center',false);}
  };

  const cancelSearch=()=>{requestId.current+=1;setSearching(false);setResults([]);};
  const chooseDraft=(point,kind,label,recenter=true)=>{
    const coords=parseCoordinates(point?.latitude,point?.longitude);
    if(!coords)return;
    follow.current=false;
    setLatitude(displayNumber(coords.latitude));setLongitude(displayNumber(coords.longitude));
    setSource(kind);setDraftLabel(label||'');setPicking(false);setResults([]);setNotice('');
    if(recenter){setCenter(coords);setZoom(16);}
  };
  const searchLocation=async()=>{
    if(searching)return;
    const id=++requestId.current;
    setSearching(true);setResults([]);setNotice('');setPicking(false);
    try{
      const found=await resolveLocationLink(locationText,readShortRedirect);
      if(id!==requestId.current)return;
      if(found.kind==='point')chooseDraft(found.point,'link',found.label);
      else{
        const matches=await searchAddresses(found.query,provider);
        if(id!==requestId.current)return;
        setResults(matches);
        if(!matches.length)setNotice('No matching addresses. Try a nearby town or landmark, or select a pin on the map.');
      }
    }catch(error){if(id===requestId.current)setNotice(error.message||'Location search failed. Check internet or select a map pin.');}
    finally{if(id===requestId.current)setSearching(false);}
  };
  const saveProvider=()=>{
    try{
      const url=normalizeAddressProvider(providerInput);
      storage().setItem(ADDRESS_PROVIDER_KEY,url);setProvider(url);setProviderInput(url);cancelSearch();setNotice('Address search provider saved.');
    }catch(error){setNotice(error.message||'Invalid provider endpoint.');}
  };

  const selectLocation=id=>{
    cancelSearch();setPlantId(id);setNotice('');setPicking(false);setLocationText('');
    const saved=locations[id];
    setLatitude(saved?displayNumber(saved.latitude):'');setLongitude(saved?displayNumber(saved.longitude):'');
    setSource(saved?.source||'manual');setDraftLabel(saved?.label||'');
    if(saved){follow.current=false;setCenter(saved);setZoom(16);}
  };
  const toggleEditor=()=>{
    if(!editing && !plantId) selectLocation(plants[0]?.id || allPlants[0]?.id || '');
    if(editing){cancelSearch();setPicking(false);}
    setEditing(open=>!open);
  };
  const usePhone=()=>{
    if(!phone) return;
    cancelSearch();chooseDraft(phone,'phone','Phone GPS position');
    setNotice('Save only if you are physically at this plant.');
  };
  const save=async e=>{
    e.preventDefault();
    if(!canManage||searching||saving)return;
    const point=parseCoordinates(latitude,longitude);
    if(!point||!allPlants.some(p=>p.id===plantId)){setNotice('Choose a valid plant and coordinates.');return;}
    setSaving(true);
    try{
      const next={...point,label:draftLabel,source};
      await savePlantLocation(plantId,next);
      setLocations(previous=>({...previous,[plantId]:next}));setNotice('Plant location saved to the server.');
      cancelSearch();setPicking(false);setEditing(false);
    }catch(error){setNotice(error.message||'Could not save plant location.');}
    finally{setSaving(false);}
  };
  const remove=async()=>{
    if(!canManage||saving)return;
    setSaving(true);
    try{
      await savePlantLocation(plantId,null);
      setLocations(previous=>{const next={...previous};delete next[plantId];return next;});
      setLatitude('');setLongitude('');setSource('manual');setDraftLabel('');cancelSearch();setPicking(false);
      setNotice('Plant location removed from the server.');setEditing(false);
    }catch(error){setNotice(error.message||'Could not remove plant location.');}
    finally{setSaving(false);}
  };

  const tiles=visibleTiles(center,zoom,size.width,size.height);
  const errors=tiles.some(tile=>tileErrors[tile.key]);
  const setTileError=(key,error)=>setTileErrors(prev=>{
    if(Boolean(prev[key])===error) return prev;
    const next={...prev};
    if(error)next[key]=true;else delete next[key];
    return next;
  });
  const plantPosition=point=>screenPoint(point,center,zoom,size.width,size.height);
  const inFrame=p=>p.x>=-24&&p.x<=size.width+24&&p.y>=-24&&p.y<=size.height+24;
  const phonePixel=phone&&plantPosition(phone);
  const draft=editing&&parseCoordinates(latitude,longitude);
  const draftPixel=draft&&plantPosition(draft);
  return <div id="plant-map-info" class="dash-live-map">
    <div class="dash-live-map-toolbar">
      <h3>GPS map</h3>
      <button type="button" class={'dash-map-action'+(tracking?' dash-map-active':'')} onClick={toggleTracking} aria-pressed={tracking}>
        <LocateFixed size={16}/>{tracking?'Stop GPS':'My GPS'}
      </button>
      <button type="button" class="dash-map-action dash-map-fit" onClick={fit} title="Fit displayed plant locations" aria-label="Fit displayed plant locations"><Maximize2 size={16}/></button>
    </div>
    {picking&&<p class="dash-map-pick-instruction" role="status">Tap the plant's actual location, or move/zoom the map first.</p>}
    <div class={'dash-map-viewport'+(picking?' dash-map-picking':'')} ref={viewport} tabIndex={0} role="region" aria-label={picking?'Select a plant location. Tap a point, or press Enter to choose the map center.':'Interactive plant map. Drag or use arrow keys to pan, plus and minus to zoom.'}
      onPointerDown={startDrag} onPointerMove={dragMap} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} onKeyDown={onKey}>
      {tiles.map(tile=><img class="dash-map-tile" key={retry+':'+tile.key} src={tileUrl(tile)} alt="" draggable={false}
        onLoad={()=>setTileError(tile.key,false)} onError={()=>setTileError(tile.key,true)}
        style={{width:TILE_SIZE,height:TILE_SIZE,left:tile.left,top:tile.top}}/>)}
      {pins.map(point=>{
        const p=plantPosition(point);
        return inFrame(p)&&<button type="button" key={point.plant.id} class="dash-map-pin" style={{left:p.x,top:p.y}}
          aria-label={'Open '+point.plant.name+' — '+point.plant.client} title={point.plant.client+' · '+point.plant.name}
          onPointerDown={stopEvent} onClick={()=>picking?chooseDraft(point,'map','Selected map pin',false):openPlant(point.plant.id)}>
          <MapPin size={22} fill="#ffcc26"/><span>{point.plant.name}</span>
        </button>;
      })}
      {phonePixel&&inFrame(phonePixel)&&<span class="dash-map-phone-marker" style={{left:phonePixel.x,top:phonePixel.y}} role="img" aria-label="Current phone GPS position" title="Your phone GPS"/>}
      {draftPixel&&inFrame(draftPixel)&&<span class="dash-map-draft-marker" style={{left:draftPixel.x,top:draftPixel.y}} role="img" aria-label="Selected location, not saved yet"><MapPin size={26} fill="#e35c39"/><span>Selected</span></span>}
      {errors&&<div class="dash-map-load-error" role="status">Some map tiles are unavailable. <button type="button" onPointerDown={stopEvent} onClick={()=>{setTileErrors({});setRetry(n=>n+1);}}>Retry</button></div>}
      <div class="dash-map-zoom" onPointerDown={stopEvent} onKeyDown={stopEvent}>
        <button type="button" aria-label="Zoom in" disabled={zoom===MAX_ZOOM} onClick={()=>zoomBy(1)}><Plus size={18}/></button>
        <button type="button" aria-label="Zoom out" disabled={zoom===MIN_ZOOM} onClick={()=>zoomBy(-1)}><Minus size={18}/></button>
        {phone&&<button type="button" aria-label="Center on phone GPS" onClick={()=>{follow.current=true;setCenter(phone);setZoom(16);}}><Crosshair size={18}/></button>}
      </div>
      <a class="dash-map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" onPointerDown={stopEvent}>© OpenStreetMap contributors</a>
    </div>
    <div class="dash-map-legend"><span><i class="dash-map-legend-plant"/> {pins.length}/{plants.length} plant locations</span>
      <span><i class="dash-map-legend-phone"/> {phone?'Phone GPS live':tracking?'GPS connecting':'Phone GPS off'}</span></div>
    {gpsState&&<p class="dash-map-status" role="status">{gpsState}</p>}
    {phone&&phone.accuracy!==null&&<p class="dash-map-status">Phone accuracy: ±{Math.round(phone.accuracy)} m</p>}
    {canManage&&<div class="dash-map-register">
      <button type="button" class="dash-map-action dash-map-edit" aria-expanded={editing} onClick={toggleEditor} disabled={saving||!allPlants.length}>
        <MapPin size={16}/> Save / edit plant location <ChevronDown size={14}/>
      </button>
      {editing&&<form class="dash-map-form" onSubmit={save}>
        <label>Plant<select aria-label="Plant to register" value={plantId} onChange={e=>selectLocation(e.currentTarget.value)}>
          {allPlants.map(plant=><option key={plant.id} value={plant.id}>{plant.name} — {plant.client}{locations[plant.id]?' · saved':''}</option>)}
        </select></label>
        <div class="dash-map-search-field"><label for="plant-location-search">Address or shared location link</label>
          <div class="dash-map-search-row">
            <input id="plant-location-search" value={locationText} placeholder="Plant address or Maps link" aria-label="Address or shared location link" onInput={e=>{setLocationText(e.currentTarget.value);cancelSearch();setNotice('');}}
              onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();searchLocation();}}}/>
            <button type="button" class="dash-map-action dash-map-active" onClick={searchLocation} disabled={searching||!locationText.trim()}><Search size={15}/>{searching?'Searching…':'Find'}</button>
          </div>
        </div>
        {results.length>0&&<div class="dash-map-results" aria-label="Address search results">
          {results.map((result,index)=><button type="button" key={result.latitude+','+result.longitude+':'+index} onClick={()=>chooseDraft(result,'address',result.label)}><MapPin size={16}/><span>{result.label}</span></button>)}
        </div>}
        <div class="dash-map-form-actions">
          <button type="button" class={'dash-map-action'+(picking?' dash-map-active':'')} aria-pressed={picking} onClick={()=>{
            cancelSearch();setPicking(!picking);if(!picking){follow.current=false;viewport.current?.scrollIntoView({block:'nearest',behavior:'smooth'});}
          }}><Crosshair size={15}/>{picking?'Cancel map selection':'Pick on map'}</button>
          <button type="button" class="dash-map-action" disabled={!phone} onClick={usePhone}><LocateFixed size={15}/> Use phone GPS</button>
        </div>
        {draft&&<div class="dash-map-selected" role="status"><MapPin size={17}/><div><strong>Selected location</strong><span>{draftLabel||'Entered coordinates'}</span><small>{latitude}, {longitude} · Check the pin before saving</small></div></div>}
        <details class="dash-map-advanced">
          <summary>Manual coordinates</summary>
          <div class="dash-map-coordinate-fields">
            <label>Latitude<input value={latitude} inputMode="decimal" placeholder="Latitude" onInput={e=>{cancelSearch();setLatitude(e.currentTarget.value);setSource('manual');setDraftLabel('');}}/></label>
            <label>Longitude<input value={longitude} inputMode="decimal" placeholder="Longitude" onInput={e=>{cancelSearch();setLongitude(e.currentTarget.value);setSource('manual');setDraftLabel('');}}/></label>
          </div>
        </details>
        <div class="dash-map-form-actions">
          <button type="submit" class="dash-map-action dash-map-active" disabled={!draft||searching||picking||saving}>{saving?"Saving…":"Save plant"}</button>
          {locations[plantId]&&<button type="button" class="dash-map-action" onClick={remove} disabled={saving}>Remove pin</button>}
        </div>
        <details class="dash-map-advanced">
          <summary>Address search provider</summary>
          <label>Search endpoint<input value={providerInput} inputMode="url" onInput={e=>setProviderInput(e.currentTarget.value)}/></label>
          <div class="dash-map-form-actions"><button type="button" class="dash-map-action" onClick={saveProvider}>Save provider</button><button type="button" class="dash-map-action" onClick={()=>setProviderInput(DEFAULT_ADDRESS_PROVIDER)}>Restore default</button></div>
        </details>
        <p class="dash-map-status">Search sends the entered business address or map link to the selected map service. Do not enter private addresses. Shared links save a fixed pin, not WhatsApp live tracking.</p>
      </form>}
      {notice&&<p class="dash-map-status" role="status">{notice}</p>}
    </div>}
    <p class="dash-map-status">Registered plant pins are saved on the server. Map tiles need internet and the map provider receives the viewed map area. Phone GPS runs only while this panel is open.</p>
  </div>;
}
