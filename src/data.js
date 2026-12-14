// All SAMPLE data lives here. To connect the real plant, replace these values
// with calls to your backend. The screens do not need to change.
export const isSample = true;
export const machine = { plant: 'Plant 1', name: 'Jaw Crusher 01' };

// Set to true to show Motor Current, Runtime and Downtime on the dashboard again.
export const showMotorRow = false;

export const live = {
  feeder: 'PARTIALLY FULL', confidence: 96.8, hzTarget: 37, mode: 'MANUAL', // machine control status: 'AUTO' or 'MANUAL', read from the controller
  running: true, since: '09:10', updated: '14:02',
  hz: 38.5, hzMin: 25, hzMax: 50,
  amps: 142, ampsLimit: 180,
  runtime: '4:10', downtime: '0:42', stops: 2,
  tonnes: 820, target: 1200, tph: 197,
};

export const alerts = [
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

export const matrix = [
  ['Normal feed', 'Keep speed', '38 Hz', 'ok'],
  ['Low / no feed', 'Feeder speed up', '+3 Hz', ''],
  ['Jaw nearly full', 'Feeder slow down', '−5 Hz', 'warn'],
  ['Big rock', 'Stop feeder, alert', '0 Hz', 'bad'],
  ['Metal / tooth', 'Stop feeder, alarm', '0 Hz', 'bad'],
  ['Jaw blocked', 'Stop feeder, call operator', '0 Hz', 'bad'],
];

export const reports = {
  Day: { tonnes: '820', run: '4.2', down: '0.7', unit: 'by hour', bars: [['10', 180], ['11', 210], ['12', 195], ['13', 235]] },
  Week: { tonnes: '8.4k', run: '52', down: '6', unit: 'by day', bars: [['Mon', 1250], ['Tue', 1400], ['Wed', 1180], ['Thu', 1520], ['Fri', 1330], ['Sat', 1720]] },
  Month: { tonnes: '34k', run: '210', down: '23', unit: 'by week', bars: [['W1', 8100], ['W2', 8600], ['W3', 7900], ['W4', 9400]] },
};

export const reasons = [['No feed', 42], ['Big rock / blocked', 33], ['Electrical', 15], ['Other', 10]];
