// Without a server address the app is a DEMO: the values below are SAMPLES.
// With VITE_API_URL set, they start empty and api.js fills them with live data.
export const isSample = !import.meta.env.VITE_API_URL;
export const machine = { plant: 'Plant 1', name: 'Jaw Crusher 01' };
export const status = { online: { plc: isSample, ai: isSample, camera: isSample }, simulated: false, role: null, cloudMode: false, siteOnline: false, machineDataStale: false, receivedSnapshot: false, alertsReady: false, sourceSyncedAt: null, error: '' };

// Set to true to show Motor Current, Runtime and Downtime on the dashboard again.
export const showMotorRow = false;

const sampleLive = {
  feeder: 'PARTIALLY FULL', confidence: 96.8, hzTarget: 37, mode: 'MANUAL', // machine control status: 'AUTO' or 'MANUAL'
  running: true, since: '09:10', updated: '14:02',
  hz: 38.5, hzMin: 25, hzMax: 50,
  amps: 142, ampsLimit: 180,
  runtime: '4:10', downtime: '0:42', stops: 2,
  tonnes: 820, target: 1200, tph: 197,
};
const emptyLive = {
  feeder: null, confidence: null, hzTarget: null, mode: null, running: null, since: '--:--', updated: '--:--',
  hz: null, hzMin: null, hzMax: null, amps: null, ampsLimit: null, runtime: null, downtime: null, stops: null,
  tonnes: null, target: null, tph: null, manualHz: null, crusherState: null, availability: null, performance: null, quality: null, oee: null,
};
export const live = isSample ? {...sampleLive} : {...emptyLive};

const sampleAlerts = [
  ['13:52', 'Big rock at jaw mouth', 'Alarm'],
  ['13:20', 'Motor current high', 'Warning'],
  ['12:05', 'No feed for 3 min', 'Warning'],
  ['11:41', 'Metal detected', 'Alarm'],
  ['10:18', 'Camera lens dusty', 'Warning'],
  ['09:34', 'Jaw blocked (bridging)', 'Alarm'],
  ['09:28', 'Jaw nearly full', 'Warning'],
  ['09:25', 'Feeder speed reduced', 'Warning'],
  ['09:21', 'Big rock at jaw mouth', 'Alarm'],
  ['09:18', 'Low feed', 'Warning'],
  ['09:15', 'Motor current high', 'Warning'],
  ['09:13', 'Camera connection lost', 'Alarm'],
  ['09:12', 'Camera connected again', 'Warning'],
  ['09:10', 'Crusher started without feed', 'Warning'],
];

export const alerts = isSample ? sampleAlerts : [];

export const matrix = [
  ['Normal feed', 'Keep speed', '38 Hz', 'ok'],
  ['Low / no feed', 'Feeder speed up', '+3 Hz', ''],
  ['Jaw nearly full', 'Feeder slow down', '−5 Hz', 'warn'],
  ['Big rock', 'Stop feeder, alert', '0 Hz', 'bad'],
  ['Metal / tooth', 'Stop feeder, alarm', '0 Hz', 'bad'],
  ['Jaw blocked', 'Stop feeder, call operator', '0 Hz', 'bad'],
];

export const reasons = isSample ? [['No feed', 42], ['Big rock / blocked', 33], ['Electrical', 15], ['Other', 10]] : [];


// Do not let one account's previous telemetry survive sign-out or a new login.
export function resetLiveState() {
  if (isSample) return;
  Object.assign(live, emptyLive, {performanceNote:null});
  Object.assign(machine, {plant:'Plant 1',name:'Jaw Crusher 01'});
  Object.assign(status, {online:{plc:false,ai:false,camera:false},simulated:false,role:null,
    cloudMode:false,siteOnline:false,machineDataStale:false,receivedSnapshot:false,alertsReady:false,sourceSyncedAt:null,syncAge:null,syncAgeObservedAt:null,
    vfdHardwareConnected:false,sourceConnectionReported:undefined,machineReportedOnline:false,sourceConflict:false,sourceReportedCrusherState:null,connectionNotice:'',error:''});
  alerts.splice(0); reasons.splice(0);
}

