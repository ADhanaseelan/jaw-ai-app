import test from 'node:test';
import assert from 'node:assert/strict';
import { temporaryDashboardData } from '../src/adminTemporaryData.js';
import {
  emptyPlantSelection, resolvePlantSelection, selectPlant, selectMachine,
  openSelectedCamera, backFromPlantSelection, filterAdminPlants,
} from '../src/adminPlantNavigation.js';

const plants = temporaryDashboardData.plants;
const ids = list => list.map(plant => plant.id);

test('company plant -> machine -> camera -> details -> machine list -> plant directory', () => {
  for (const expectedPlant of plants) {
    for (const expectedMachine of expectedPlant.machines) {
      let route = selectPlant(plants, expectedPlant.id);
      assert.equal(resolvePlantSelection(plants, route).plant, expectedPlant);
      assert.equal(resolvePlantSelection(plants, route).machine, undefined);
      route = selectMachine(plants, expectedPlant.id, expectedMachine.id);
      assert.equal(resolvePlantSelection(plants, route).machine, expectedMachine);
      assert.equal(route.cameraVisible, false);

      route = openSelectedCamera(plants, route);
      const camera = resolvePlantSelection(plants, route);
      assert.equal(camera.plant.client, expectedPlant.client);
      assert.equal(camera.machine.cameraId, expectedMachine.cameraId);
      assert.equal(camera.cameraVisible, true);

      route = backFromPlantSelection(route);
      assert.equal(resolvePlantSelection(plants, route).machine, expectedMachine);
      assert.equal(route.cameraVisible, false);
      route = backFromPlantSelection(route);
      assert.equal(resolvePlantSelection(plants, route).plant, expectedPlant);
      assert.equal(route.machineId, null);
      assert.deepEqual(backFromPlantSelection(route), emptyPlantSelection());
    }
  }
});

test('rejects a machine belonging to another plant and does not open any fallback camera', () => {
  const route = selectMachine(plants, plants[0].id, plants[1].machines[0].id);
  assert.equal(route.plantId, plants[0].id);
  assert.equal(route.machineId, null);
  assert.equal(openSelectedCamera(plants, route).cameraVisible, false);
  assert.equal(resolvePlantSelection(plants, route).machine, undefined);
  assert.deepEqual(selectMachine(plants, 'unknown-plant', 'unknown-machine'), emptyPlantSelection());
});

test('switching machines or plants clears the previous camera, even in one company', () => {
  let route = openSelectedCamera(plants, selectMachine(plants, plants[0].id, plants[0].machines[0].id));
  const oldCameraId = resolvePlantSelection(plants, route).machine.cameraId;
  route = selectMachine(plants, plants[0].id, plants[0].machines[1].id);
  assert.equal(route.cameraVisible, false);
  route = openSelectedCamera(plants, route);
  assert.notEqual(resolvePlantSelection(plants, route).machine.cameraId, oldCameraId);
  route = selectPlant(plants, plants[1].id);
  assert.equal(route.cameraVisible, false);
  assert.equal(route.machineId, null);
});

test('all demo camera IDs are unique and match one plant and one machine', () => {
  const cameras = plants.flatMap(plant => plant.machines.map(machine => machine.cameraId));
  assert.ok(cameras.every(Boolean));
  assert.equal(new Set(cameras).size, cameras.length);
});

test('district, machine type, and search combine, including case and whitespace', () => {
  assert.deepEqual(ids(filterAdminPlants(plants)), ids(plants));
  assert.deepEqual(ids(filterAdminPlants(plants,{district:'Salem'})), ['plant-001']);
  assert.deepEqual(ids(filterAdminPlants(plants,{machineType:'Material transport'})), ['plant-003','plant-004']);
  assert.deepEqual(ids(filterAdminPlants(plants,{
    district:'Erode', machineType:'Material transport', search:'  BELT CONVEYOR ',
  })), ['plant-003']);
  assert.deepEqual(ids(filterAdminPlants(plants,{search:'kannan blue metals'})), ['plant-001']);
  assert.deepEqual(ids(filterAdminPlants(plants,{search:'WASHING MACHINE'})), ['plant-003']);
  assert.deepEqual(ids(filterAdminPlants(plants,{district:'Salem',machineType:'Washing machine'})), []);
  assert.deepEqual(ids(filterAdminPlants(plants,{search:'not-a-real-plant'})), []);
});

test('back navigation does not modify directory filters or the demo data', () => {
  const filters = Object.freeze({district:'Coimbatore',machineType:'Screening machine',search:'NESANS'});
  const before = ids(filterAdminPlants(plants,filters));
  let route = openSelectedCamera(plants,selectMachine(plants,'plant-002','p2-screen'));
  for(let i=0;i<3;i++) route=backFromPlantSelection(route);
  assert.deepEqual(route,emptyPlantSelection());
  assert.deepEqual(ids(filterAdminPlants(plants,filters)),before);
});


import { machineProductionSummary, runtimeSeconds } from '../src/adminMachineProduction.js';

test('selected crusher reports total tonnes, actual runtime and average tonnes per operating hour', () => {
  const m = plants[0].machines.find(row => row.id === 'p1-crusher');
  assert.deepEqual(machineProductionSummary(m), {total:'840 t',duration:'6h 24m',rate:'131.25 t/h'});
  assert.deepEqual(machineProductionSummary({production:30,runtime:'1:30:00'}), {total:'30 t',duration:'1h 30m',rate:'20 t/h'});
  assert.deepEqual(machineProductionSummary({production:0,runtime:'00:30'}), {total:'0 t',duration:'0h 30m',rate:'0 t/h'});
  assert.equal(machineProductionSummary({production:840,runtime:'00:00'}).rate,null);
  assert.equal(machineProductionSummary({production:840,runtime:null}).rate,null);
  assert.equal(machineProductionSummary({production:null,runtime:'06:24'}).total,'—');
  assert.equal(machineProductionSummary({production:-1,runtime:'06:24'}).rate,null);
  assert.equal(runtimeSeconds('06:60'),null);
  assert.equal(runtimeSeconds('6.24'),null);
  assert.equal(runtimeSeconds('25:00:30'),90030);
});
