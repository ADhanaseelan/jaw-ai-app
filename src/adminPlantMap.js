// Local-only plant registrations. The phone fix is never saved unless the
// operator explicitly registers it as a plant location.
export const PLANT_LOCATION_KEY = 'jawai-admin-demo-plant-locations-v1';
export const TILE_SIZE = 256;
export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;
const MERCATOR_LIMIT = 85.05112878;
const clamp = (n, min, max) => Math.max(min, Math.min(max,n));
const wrap = (n, size) => ((n % size) + size) % size;
const locationSource = source => ['phone','address','link','map'].includes(source)?source:'manual';
const locationLabel = label => typeof label==='string'&&label.trim()?{label:label.trim().slice(0,350)}:{};

function number(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseCoordinates(latitude, longitude) {
  const lat = number(latitude), lng = number(longitude);
  return lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180
    ? null : {latitude:lat, longitude:lng};
}

export function readPlantLocations(storage, plants) {
  try {
    const data = JSON.parse(storage.getItem(PLANT_LOCATION_KEY) || '{}');
    return Object.fromEntries(plants.flatMap(plant => {
      const record = data?.[plant.id];
      const point = parseCoordinates(record?.latitude,record?.longitude);
      if (!point) return [];
      return [[plant.id, {
        ...point,
        source:locationSource(record.source),
        ...locationLabel(record.label),
        updatedAt:typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : 0,
      }]];
    }));
  } catch { return {}; }
}

export function writePlantLocation(storage, plants, plantId, coordinates, source='manual', now=Date.now()) {
  if (!plants.some(plant=>plant.id===plantId)) throw new Error('Choose a valid plant.');
  const point = parseCoordinates(coordinates?.latitude, coordinates?.longitude);
  if (coordinates !== null && !point) throw new Error('Enter a valid latitude (−90 to 90) and longitude (−180 to 180).');
  const next = readPlantLocations(storage, plants);
  if (point) next[plantId] = {...point,source:locationSource(source),...locationLabel(coordinates.label),updatedAt:now};
  else delete next[plantId];
  storage.setItem(PLANT_LOCATION_KEY, JSON.stringify(next));
  return next;
}

export function mappedPlants(plants, locations) {
  return plants.flatMap(plant => {
    const point = parseCoordinates(locations[plant.id]?.latitude, locations[plant.id]?.longitude);
    return point ? [{plant, ...point}] : [];
  });
}

export function worldPoint(point, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const lat = clamp(point.latitude,-MERCATOR_LIMIT,MERCATOR_LIMIT) * Math.PI / 180;
  return {x:(point.longitude+180)/360*size,y:(1-Math.log(Math.tan(lat)+1/Math.cos(lat))/Math.PI)/2*size};
}
export function coordinatesAt(x,y,zoom) {
  const size=TILE_SIZE*2**zoom;
  return {latitude:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,size)/size)))*180/Math.PI,
    longitude:wrap(x,size)/size*360-180};
}
export function offsetCenter(center, zoom, dx, dy) {
  const {x,y}=worldPoint(center,zoom);
  return coordinatesAt(x+dx,y+dy,zoom);
}
export function screenPoint(point,center,zoom,width,height) {
  const p=worldPoint(point,zoom), c=worldPoint(center,zoom), size=TILE_SIZE*2**zoom;
  return {x:width/2+wrap(p.x-c.x+size/2,size)-size/2,y:height/2+p.y-c.y};
}

export function visibleTiles(center,zoom,width,height) {
  if (!width || !height) return [];
  const c=worldPoint(center,zoom), count=2**zoom;
  const left=c.x-width/2,top=c.y-height/2;
  const tiles=[];
  for(let y=Math.max(0,Math.floor(top/TILE_SIZE));y<=Math.min(count-1,Math.ceil((top+height)/TILE_SIZE)-1);y++) {
    for(let x=Math.floor(left/TILE_SIZE);x<=Math.ceil((left+width)/TILE_SIZE)-1;x++) {
      tiles.push({key:zoom+'/'+x+'/'+y,z:zoom,x:wrap(x,count),y,left:x*TILE_SIZE-left,top:y*TILE_SIZE-top});
    }
  }
  return tiles;
}

export const DEFAULT_MAP_CENTER = {latitude:11.0,longitude:78.5};
export function fitMapPoints(points,width,height) {
  if (!points.length) return {center:DEFAULT_MAP_CENTER,zoom:7};
  if (points.length===1) return {center:points[0],zoom:15};
  const first=worldPoint(points[0],0), size=TILE_SIZE;
  const pixels=points.map(point=>{
    const p=worldPoint(point,0);
    return {x:first.x+wrap(p.x-first.x+size/2,size)-size/2,y:p.y};
  });
  const xs=pixels.map(p=>p.x), ys=pixels.map(p=>p.y);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const scale=Math.min(Math.max(1,width-64)/Math.max(x1-x0,0.00001),
    Math.max(1,height-64)/Math.max(y1-y0,0.00001));
  return {center:coordinatesAt((x0+x1)/2,(y0+y1)/2,0),
    zoom:clamp(Math.floor(Math.log2(scale)),MIN_ZOOM,15)};
}
