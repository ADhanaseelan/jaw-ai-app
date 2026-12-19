import { useEffect, useRef, useState } from 'preact/hooks';
import { LocateFixed, MapPin, Plus, Minus, Maximize2, Crosshair, ChevronDown } from 'lucide-preact';
import { DEFAULT_MAP_CENTER, MAX_ZOOM, MIN_ZOOM, TILE_SIZE, parseCoordinates,
  readPlantLocations, writePlantLocation, mappedPlants, screenPoint, visibleTiles, offsetCenter, fitMapPoints } from './adminPlantMap.js';
import './admin-plant-map.css';

const stopEvent=e=>e.stopPropagation();
const displayNumber=value=>String(Math.round(value*1e6)/1e6);
const storage=()=>window.localStorage;
const initialLocations=plants=>{try{return readPlantLocations(storage(),plants);}catch{return {};}};
const tileUrl=tile=>'https://tile.openstreetmap.org/'+tile.z+'/'+tile.x+'/'+tile.y+'.png';

export default function AdminPlantMap({plants,allPlants,openPlant}) {
  const [locations,setLocations]=useState(()=>initialLocations(allPlants));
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
  const [notice,setNotice]=useState('');
  const [tileErrors,setTileErrors]=useState({});
  const [retry,setRetry]=useState(0);
  const viewport=useRef(null);
  const follow=useRef(false);
  const hasFix=useRef(false);
  const drag=useRef(null);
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
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,center};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const dragMap=e=>{
    if(drag.current?.id!==e.pointerId) return;
    setCenter(offsetCenter(drag.current.center,zoom,drag.current.x-e.clientX,drag.current.y-e.clientY));
  };
  const endDrag=e=>{
    if(drag.current?.id===e.pointerId)drag.current=null;
  };
  const onKey=e=>{
    const directions={ArrowLeft:[-80,0],ArrowRight:[80,0],ArrowUp:[0,-80],ArrowDown:[0,80]};
    if(directions[e.key]){e.preventDefault();move(...directions[e.key]);}
    else if(e.key==='+'||e.key==='='){e.preventDefault();zoomBy(1);}
    else if(e.key==='-'){e.preventDefault();zoomBy(-1);}
  };

  const selectLocation=id=>{
    setPlantId(id);setNotice('');
    const saved=locations[id];
    setLatitude(saved?displayNumber(saved.latitude):'');setLongitude(saved?displayNumber(saved.longitude):'');
    setSource(saved?.source||'manual');
  };
  const toggleEditor=()=>{
    if(!editing && !plantId) selectLocation(plants[0]?.id || allPlants[0]?.id || '');
    setEditing(open=>!open);
  };
  const usePhone=()=>{
    if(!phone) return;
    setLatitude(displayNumber(phone.latitude));setLongitude(displayNumber(phone.longitude));setSource('phone');
    setNotice('Save only if you are physically at this plant.');
  };
  const save=e=>{
    e.preventDefault();
    try{
      const next=writePlantLocation(storage(),allPlants,plantId,{latitude,longitude},source);
      setLocations(next);setNotice(plants.some(plant=>plant.id===plantId)
        ?'Plant location saved on this device.':'Plant location saved. Change the plant filters to view its pin.');
      setEditing(false);
    }catch(error){setNotice(error.message||'Could not save plant location.');}
  };
  const remove=()=>{
    try{
      const next=writePlantLocation(storage(),allPlants,plantId,null);
      setLocations(next);setLatitude('');setLongitude('');setSource('manual');
      setNotice('Plant location removed.');setEditing(false);
    }catch(error){setNotice(error.message||'Could not remove plant location.');}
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
  return <div id="plant-map-info" class="dash-live-map">
    <div class="dash-live-map-toolbar">
      <h3>GPS map</h3>
      <button type="button" class={'dash-map-action'+(tracking?' dash-map-active':'')} onClick={toggleTracking} aria-pressed={tracking}>
        <LocateFixed size={16}/>{tracking?'Stop GPS':'My GPS'}
      </button>
      <button type="button" class="dash-map-action dash-map-fit" onClick={fit} title="Fit displayed plant locations" aria-label="Fit displayed plant locations"><Maximize2 size={16}/></button>
    </div>
    <div class="dash-map-viewport" ref={viewport} tabIndex={0} role="region" aria-label="Interactive plant map. Drag or use arrow keys to pan, plus and minus to zoom."
      onPointerDown={startDrag} onPointerMove={dragMap} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} onKeyDown={onKey}>
      {tiles.map(tile=><img class="dash-map-tile" key={retry+':'+tile.key} src={tileUrl(tile)} alt="" draggable={false}
        onLoad={()=>setTileError(tile.key,false)} onError={()=>setTileError(tile.key,true)}
        style={{width:TILE_SIZE,height:TILE_SIZE,left:tile.left,top:tile.top}}/>)}
      {pins.map(point=>{
        const p=plantPosition(point);
        return inFrame(p)&&<button type="button" key={point.plant.id} class="dash-map-pin" style={{left:p.x,top:p.y}}
          aria-label={'Open '+point.plant.name+' — '+point.plant.client} title={point.plant.client+' · '+point.plant.name}
          onPointerDown={stopEvent} onClick={()=>openPlant(point.plant.id)}>
          <MapPin size={22} fill="#ffcc26"/><span>{point.plant.name}</span>
        </button>;
      })}
      {phonePixel&&inFrame(phonePixel)&&<span class="dash-map-phone-marker" style={{left:phonePixel.x,top:phonePixel.y}} role="img" aria-label="Current phone GPS position" title="Your phone GPS"/>}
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
    <div class="dash-map-register">
      <button type="button" class="dash-map-action dash-map-edit" aria-expanded={editing} onClick={toggleEditor}>
        <MapPin size={16}/> Save / edit plant location <ChevronDown size={14}/>
      </button>
      {editing&&<form class="dash-map-form" onSubmit={save}>
        <label>Plant<select aria-label="Plant to register" value={plantId} onChange={e=>selectLocation(e.currentTarget.value)}>
          {allPlants.map(plant=><option key={plant.id} value={plant.id}>{plant.name} — {plant.client}{locations[plant.id]?' · saved':''}</option>)}
        </select></label>
        <div class="dash-map-coordinate-fields">
          <label>Latitude<input value={latitude} inputMode="decimal" placeholder="Latitude" required onInput={e=>{setLatitude(e.currentTarget.value);setSource('manual');}}/></label>
          <label>Longitude<input value={longitude} inputMode="decimal" placeholder="Longitude" required onInput={e=>{setLongitude(e.currentTarget.value);setSource('manual');}}/></label>
        </div>
        <div class="dash-map-form-actions">
          <button type="button" class="dash-map-action" disabled={!phone} onClick={usePhone}><LocateFixed size={15}/> Use phone GPS</button>
          <button type="submit" class="dash-map-action dash-map-active">Save plant</button>
          {locations[plantId]&&<button type="button" class="dash-map-action" onClick={remove}>Remove pin</button>}
        </div>
      </form>}
      {notice&&<p class="dash-map-status" role="status">{notice}</p>}
    </div>
    <p class="dash-map-status">Plant pins stay on this device. Map tiles need internet and the map provider receives the viewed map area. Phone GPS runs only while this panel is open.</p>
  </div>;
}
