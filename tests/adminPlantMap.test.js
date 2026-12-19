import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { temporaryDashboardData } from './fixtures/adminTemporaryData.js';
import { filterAdminPlants } from '../src/adminPlantNavigation.js';
import {
  parseCoordinates, readPlantLocations, writePlantLocation, mappedPlants, PLANT_LOCATION_KEY,
  worldPoint, coordinatesAt, offsetCenter, screenPoint, visibleTiles, fitMapPoints, TILE_SIZE,
} from '../src/adminPlantMap.js';

const plants=temporaryDashboardData.plants;
test('GPS component import is unambiguous on case-insensitive Windows filesystems',()=>{
  const src=new URL('../src/',import.meta.url);
  const dashboard=readFileSync(new URL('AdminDashboard.jsx',src),'utf8');
  const component=dashboard.match(/import AdminPlantMap from ['"]\.\/(.*?)['"]/)[1];
  assert.equal(component,'AdminPlantMap.jsx');
  assert.deepEqual(readdirSync(src).filter(file=>file.toLowerCase()===component.toLowerCase()),['AdminPlantMap.jsx']);
});
const storage=()=>{
  const data=new Map();
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
};

test('accepts finite latitude/longitude, rejects empty, invalid or out-of-range input',()=>{
  assert.deepEqual(parseCoordinates('12.3456','78.1234'),{latitude:12.3456,longitude:78.1234});
  assert.deepEqual(parseCoordinates(0,0),{latitude:0,longitude:0});
  for(const coords of [['',1],[null,1],[NaN,1],[91,12],[0,181],['not gps',2],[false,22],[12,Infinity]]) {
    assert.equal(parseCoordinates(...coords),null);
  }
});

test('blank registrations never create fake pins; local registrations survive reload and stay scoped to plant ID',()=>{
  const db=storage();
  assert.deepEqual(readPlantLocations(db,plants),{});
  assert.equal(mappedPlants(plants,readPlantLocations(db,plants)).length,0);
  writePlantLocation(db,plants,'plant-001',{latitude:11.1,longitude:78.1},'phone',100);
  const next=writePlantLocation(db,plants,'plant-002',{latitude:11.2,longitude:78.2},'manual',200);
  assert.equal(next['plant-001'].source,'phone');
  assert.equal(next['plant-002'].source,'manual');
  assert.deepEqual(readPlantLocations(db,plants),next);
  assert.deepEqual(mappedPlants(plants,next).map(p=>p.plant.id),['plant-001','plant-002']);
  assert.deepEqual(mappedPlants(filterAdminPlants(plants,{district:'Coimbatore'}),next).map(p=>p.plant.id),['plant-002']);
  assert.throws(()=>writePlantLocation(db,plants,'unknown',{latitude:0,longitude:0}));
  assert.throws(()=>writePlantLocation(db,plants,'plant-001',{latitude:'',longitude:0}));
  assert.deepEqual(readPlantLocations(db,plants),next);
  assert.deepEqual(Object.keys(writePlantLocation(db,plants,'plant-001',null)),['plant-002']);
});

test('corrupt storage and unknown or invalid records cannot create markers',()=>{
  const db=storage();
  db.setItem(PLANT_LOCATION_KEY,'{invalid');
  assert.deepEqual(readPlantLocations(db,plants),{});
  db.setItem(PLANT_LOCATION_KEY,JSON.stringify({'plant-001':{latitude:500,longitude:1},'fake-id':{latitude:0,longitude:0}}));
  assert.deepEqual(readPlantLocations(db,plants),{});
});

test('map projection round-trips and screen centers correctly',()=>{
  const point={latitude:12.12,longitude:78.12},zoom=14;
  const p=worldPoint(point,zoom);
  const restored=coordinatesAt(p.x,p.y,zoom);
  assert.ok(Math.abs(restored.latitude-point.latitude)<1e-8);
  assert.ok(Math.abs(restored.longitude-point.longitude)<1e-8);
  assert.deepEqual(screenPoint(point,point,zoom,320,240),{x:160,y:120});
  const moved=offsetCenter(point,zoom,90,0);
  assert.ok(moved.longitude>point.longitude);
  assert.ok(Math.abs(screenPoint(point,moved,zoom,320,240).x-70)<1e-6);
});

test('only viewport tiles are requested and antimeridian wrapping is valid',()=>{
  const tiles=visibleTiles({latitude:0,longitude:179.999},7,320,240);
  assert.ok(tiles.length>=2&&tiles.length<=9);
  for(const tile of tiles){
    assert.ok(tile.x>=0&&tile.x<128&&tile.y>=0&&tile.y<128);
    assert.ok(tile.left<320&&tile.left+TILE_SIZE>0);
    assert.ok(tile.top<240&&tile.top+TILE_SIZE>0);
  }
  assert.deepEqual(visibleTiles({latitude:0,longitude:0},7,0,240),[]);
});

test('fit map includes every filtered location, including nearby antimeridian pins',()=>{
  for(const points of [
      [{latitude:11,longitude:78},{latitude:12,longitude:80},{latitude:10.5,longitude:77}],
      [{latitude:12,longitude:179.98},{latitude:12.02,longitude:-179.98}],
    ]){
    const {center,zoom}=fitMapPoints(points,320,240);
    for(const point of points){
      const pixel=screenPoint(point,center,zoom,320,240);
      assert.ok(pixel.x>=0&&pixel.x<=320&&pixel.y>=0&&pixel.y<=240,JSON.stringify(pixel));
    }
  }
});

// Address and shared-location lookup must never invent a facility position.
import {parseLocationInput, resolveLocationLink, addressSearchUrl, normalizeAddressResults,
  createAddressSearcher, DEFAULT_ADDRESS_PROVIDER, normalizeAddressProvider} from '../src/plantLocationSearch.js';

test('shared map coordinate links import the exact destination pin instead of the map viewport',()=>{
  assert.deepEqual(parseLocationInput('https://maps.google.com/maps?q=12.25,78.5').point,{latitude:12.25,longitude:78.5});
  assert.deepEqual(parseLocationInput('Location: https://www.google.com/maps/place/Factory/@11.1,77.1,15z/data=!3d12.2!4d78.3').point,{latitude:12.2,longitude:78.3});
  assert.deepEqual(parseLocationInput('https://www.google.com/maps/search/?api=1&query=-12.25%2C78.5').point,{latitude:-12.25,longitude:78.5});
  assert.deepEqual(parseLocationInput('geo:0,0?q=12.25,78.5(Plant)').point,{latitude:12.25,longitude:78.5});
  assert.deepEqual(parseLocationInput('https://www.openstreetmap.org/?mlat=12.25&mlon=78.5').point,{latitude:12.25,longitude:78.5});
  assert.match(parseLocationInput('https://www.google.com/maps/@12.25,78.5,15z').label,/check pin/);
});

test('addresses and place-only URLs need an explicit result selection; unknown/directions URLs are rejected',()=>{
  assert.deepEqual(parseLocationInput('Factory road, Salem'),{kind:'address',query:'Factory road, Salem'});
  assert.deepEqual(parseLocationInput('https://www.google.com/maps/search/?api=1&query=Factory+Road'),{kind:'address',query:'Factory Road'});
  assert.deepEqual(parseLocationInput('https://www.google.com/maps/place/Factory+Road/@11,78,15z'),{kind:'address',query:'Factory Road'});
  assert.throws(()=>parseLocationInput('https://evil.example/maps?q=12,78'));
  assert.throws(()=>parseLocationInput('https://www.google.com/maps/dir/Salem/Coimbatore'));
  assert.throws(()=>parseLocationInput('https://maps.google.com/maps?q=95,78'));
});

test('short map links expand only through allowlisted map redirects and never an arbitrary website',async()=>{
  const seen=[];
  const resolved=await resolveLocationLink('https://maps.app.goo.gl/test',async url=>{
    seen.push(url);
    return 'https://maps.google.com/maps?q=12.25,78.5';
  });
  assert.deepEqual(seen,['https://maps.app.goo.gl/test']);
  assert.deepEqual(resolved.point,{latitude:12.25,longitude:78.5});
  await assert.rejects(resolveLocationLink('https://maps.app.goo.gl/test',async()=> 'https://example.org/not-a-map'));
  await assert.rejects(resolveLocationLink('https://maps.app.goo.gl/test',async()=>null),/full place or pin/);
});

test('address search uses safe encoded parameters and a selectable HTTPS provider',()=>{
  const url=new URL(addressSearchUrl('Factory Road, Salem'));
  assert.equal(url.origin,new URL(DEFAULT_ADDRESS_PROVIDER).origin);
  assert.equal(url.searchParams.get('q'),'Factory Road, Salem');
  assert.equal(url.searchParams.get('format'),'jsonv2');
  assert.equal(url.searchParams.get('limit'),'5');
  assert.equal(normalizeAddressProvider('https://maps.example.org/search'),'https://maps.example.org/search');
  assert.throws(()=>normalizeAddressProvider('http://maps.example.org/search'));
  assert.throws(()=>normalizeAddressProvider('https://user:secret@maps.example.org/search'));
  assert.throws(()=>addressSearchUrl(''));
  assert.deepEqual(normalizeAddressResults([{lat:'12.2',lon:'78.3',display_name:'Factory Road'}, {lat:'200',lon:'78',display_name:'invalid'}]),[{latitude:12.2,longitude:78.3,label:'Factory Road'}]);
});

test('geocoding is user-triggered, caches repeated queries, and throttles network requests',async()=>{
  let now=10000;const calls=[],waits=[];
  const search=createAddressSearcher(async url=>{
    calls.push(url);return [{lat:'12.2',lon:'78.3',display_name:'Factory Road'}];
  },()=>now,async delay=>{waits.push(delay);now+=delay;});
  assert.equal(calls.length,0);
  const first=await search('Factory Road');
  assert.equal(first[0].label,'Factory Road');
  assert.deepEqual(await search('Factory Road'),first);
  assert.equal(calls.length,1);
  await search('Another factory');
  assert.deepEqual(waits,[1100]);
  assert.equal(calls.length,2);
});

test('confirmed business address label persists with the correct plant and source',()=>{
  const db=storage();
  const next=writePlantLocation(db,plants,'plant-003',{latitude:12.25,longitude:78.5,label:'Factory Road, Example Town'},'address',300);
  assert.equal(next['plant-003'].label,'Factory Road, Example Town');
  assert.equal(next['plant-003'].source,'address');
  assert.deepEqual(readPlantLocations(db,plants),next);
  assert.deepEqual(mappedPlants(plants,next).map(p=>p.plant.id),['plant-003']);
});
