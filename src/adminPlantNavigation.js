// Pure helpers for the offline admin directory. IDs, not labels, scope a camera.
export const emptyPlantSelection = () => ({ plantId: null, machineId: null, cameraVisible: false });

export function resolvePlantSelection(plants, selection) {
  const plant = plants.find(item => item.id === selection.plantId);
  const machine = plant?.machines.find(item => item.id === selection.machineId);
  return { plant, machine, cameraVisible: Boolean(machine && selection.cameraVisible) };
}

export function selectPlant(plants, plantId) {
  const plant = plants.find(item => item.id === plantId);
  return plant ? { ...emptyPlantSelection(), plantId: plant.id } : emptyPlantSelection();
}

export function selectMachine(plants, plantId, machineId) {
  const selection = selectPlant(plants, plantId);
  const { plant } = resolvePlantSelection(plants, selection);
  const machine = plant?.machines.find(item => item.id === machineId);
  return machine ? { ...selection, machineId: machine.id } : selection;
}

export function openSelectedCamera(plants, selection) {
  const { plant, machine } = resolvePlantSelection(plants, selection);
  return machine
    ? { plantId: plant.id, machineId: machine.id, cameraVisible: true }
    : selectPlant(plants, selection.plantId);
}

export function backFromPlantSelection(selection) {
  if (selection.cameraVisible) return { ...selection, cameraVisible: false };
  if (selection.machineId) return { ...selection, machineId: null, cameraVisible: false };
  return emptyPlantSelection();
}

const normalized = value => String(value ?? '').trim().toLowerCase();

export function filterAdminPlants(plants, { district = 'all', machineType = 'all', search = '' } = {}) {
  const query = normalized(search);
  return plants.filter(plant => {
    if (district !== 'all' && plant.district !== district) return false;
    if (machineType !== 'all' && !plant.machines.some(machine => machine.type === machineType)) return false;
    const searchable = [
      plant.name, plant.client, plant.district, plant.location,
      ...plant.machines.flatMap(machine => [machine.name, machine.type]),
    ];
    return !query || searchable.some(value => normalized(value).includes(query));
  });
}
