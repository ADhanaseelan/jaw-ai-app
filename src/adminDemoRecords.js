// Phone-local demo records only. No authentication or gateway provisioning.
export const DEMO_PLANTS_KEY = 'jawai-admin-demo-plants-v1';
export const DEMO_USERS_KEY = 'jawai-admin-demo-staff-v1';

export function readDemoRecords(storage, key) {
  const records = JSON.parse(storage.getItem(key) || '[]');
  if (!Array.isArray(records)) throw new Error('Saved demo records cannot be read.');
  return records;
}
export function saveDemoRecords(storage, key, records) {
  // Do not report success if local storage is full or unavailable.
  storage.setItem(key, JSON.stringify(records));
}
const normal = value => String(value || '').trim().toLowerCase();
function field(value, label, limit, required = true) {
  const text = String(value || '').trim();
  if (required && !text) throw new Error(label + ' is required.');
  if (text.length > limit || /[\x00-\x1f\x7f]/.test(text)) throw new Error('Invalid ' + label.toLowerCase() + '.');
  return text;
}

export function newDemoPlant(values, existing, id) {
  const name = field(values.name, 'Plant name', 64);
  const client = field(values.client, 'Company name', 80);
  const district = field(values.district, 'District', 64);
  const location = field(values.location, 'Location', 120, false);
  if (!id || existing.some(p => p.id === id)) throw new Error('Plant ID already exists. Try again.');
  if (existing.some(p => normal(p.name) === normal(name) && normal(p.client) === normal(client))) {
    throw new Error('This plant already exists for the selected company.');
  }
  // A directory entry is not a connected plant; no machines or readings fabricated.
  return {id, name, client, district, location, tag:client, image:'/admin-aggregate.svg', machines:[], localOnly:true};
}

export function newDemoUser(values, existing, plants) {
  const username = String(values.username || '').trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_.-]{2,39}$/.test(username)) throw new Error('Use 3–40 letters, numbers, dots, underscores or hyphens; start with a letter.');
  if (normal(username) === 'demo' || existing.some(u=>normal(u.username)===normal(username))) throw new Error('Username already exists.');
  if (typeof values.password !== 'string' || values.password.length < 12 || values.password.length > 128) throw new Error('Password must contain 12–128 characters.');
  if (!['operator','admin'].includes(values.role)) throw new Error('Choose a valid access role.');
  if (!plants.some(p=>p.id===values.plant_id)) throw new Error('Choose an existing plant.');
  // Intentionally omit even a password hash: these records cannot authenticate.
  return {username, role:values.role, plant_id:values.plant_id, active:true, managed:true};
}

export function mergeDemoFleet(base, localPlants) {
  const ids = new Set(base.plants.map(p=>p.id));
  const additions = [];
  for (const plant of localPlants) {
    if (!plant || !plant.id || ids.has(plant.id) || !plant.name || !plant.client) continue;
    ids.add(plant.id);
    // Local plant records are directory metadata only; never trust stored readings.
    additions.push({...plant, image:'/admin-aggregate.svg', machines:[], localOnly:true});
  }
  return {...base, plants:[...base.plants, ...additions]};
}
