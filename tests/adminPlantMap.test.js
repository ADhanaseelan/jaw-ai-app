import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { temporaryDashboardData } from '../src/adminTemporaryData.js';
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
