// Jaw AI Admin Demo: replaceable TEMPORARY data, not factory or AWS telemetry.
// Demo data is intentionally centralized so the real API can replace it later.
// Never use these values as real machine states or evidence of safety/operation.
export const temporaryDashboardData = {
  generatedFor: 'offline-ui-preview',
  // Client names and logos are supplied for this mock UI; machine values remain illustrative.
  // District names below are fictional sample assignments, NOT verified facility addresses or GPS.
  company: 'Nithil Innovations',
  // Illustrative timeline only; no measurements from live sensors.
  performance: {
    day: { labels:['06','08','10','12','14','16','18'], production:[22,42,37,61,54,75,69], runtime:[34,57,72,66,85,77,92] },
    week: { labels:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], production:[38,58,45,69,54,81,73], runtime:[55,72,61,86,77,90,83] }
  },
  plants: [
    {
      id:'plant-001', district:'Salem', name:'Plant 1', client:'Kannan Blue Metals', location:'Primary crushing division', tag:'Kannan Blue Metals', image:'/admin-client-kannan.svg',
      machines:[
        {id:'p1-crusher', cameraId:'CAM-P1-JC01', name:'Jaw Crusher 01', type:'Primary crusher', state:'RUNNING', mode:'AUTO', hz:43.0, targetHz:43.0,
          amps:142, runtime:'06:24', downtime:'00:38', production:840, aiConfidence:95, feeder:'PARTIALLY FULL', camera:'Preview unavailable', events:3},
        {id:'p1-feeder', cameraId:'CAM-P1-VF01', name:'Vibrating Feeder 01', type:'Feeder', state:'RUNNING', mode:'AUTO', hz:38.5, targetHz:40.0,
          amps:57, runtime:'05:58', downtime:'00:52', production:null, aiConfidence:null, feeder:'NORMAL', camera:'Preview unavailable', events:1}
      ]
    },
    {
      id:'plant-002', district:'Coimbatore', name:'Plant 2', client:'NESANS', location:'Secondary crushing division', tag:'NESANS', image:'/admin-client-nesans.svg',
      machines:[
        {id:'p2-crusher', cameraId:'CAM-P2-CC01', name:'Cone Crusher 01', type:'Secondary crusher', state:'STOPPED', mode:'MANUAL', hz:0, targetHz:35,
          amps:0, runtime:'04:42', downtime:'02:20', production:620, aiConfidence:null, feeder:'EMPTY', camera:'Preview unavailable', events:2},
        {id:'p2-screen', cameraId:'CAM-P2-SU01', name:'Screening Unit 01', type:'Screening machine', state:'RUNNING', mode:'AUTO', hz:36, targetHz:36,
          amps:73, runtime:'06:12', downtime:'00:44', production:590, aiConfidence:null, feeder:null, camera:'Preview unavailable', events:1}
      ]
    },
    {
      id:'plant-003', district:'Erode', name:'Plant 3', client:'PITHAL Machines', location:'Material processing division', tag:'PITHAL Machines', image:'/admin-client-pithal.svg',
      machines:[
        {id:'p3-washer', cameraId:'CAM-P3-SW01', name:'Sand Washer 01', type:'Washing machine', state:'MAINTENANCE', mode:'MANUAL', hz:0, targetHz:0,
          amps:0, runtime:'02:16', downtime:'04:10', production:210, aiConfidence:null, feeder:null, camera:'Preview unavailable', events:2},
        {id:'p3-conveyor', cameraId:'CAM-P3-BC01', name:'Belt Conveyor 01', type:'Material transport', state:'RUNNING', mode:'AUTO', hz:32, targetHz:32,
          amps:46, runtime:'05:12', downtime:'01:14', production:null, aiConfidence:null, feeder:null, camera:'Preview unavailable', events:0}
      ]
    },
    {
      id:'plant-004', district:'Tiruppur', name:'Plant 4', client:'RMX', location:'Tertiary screening division', tag:'RMX', image:'/admin-client-rmx.svg',
      machines:[
        {id:'p4-screen', cameraId:'CAM-P4-VS02', name:'Vibrating Screen 02', type:'Tertiary screening', state:'RUNNING', mode:'AUTO', hz:39, targetHz:40,
          amps:65, runtime:'06:10', downtime:'00:35', production:460, aiConfidence:null, feeder:'NORMAL', camera:'Preview unavailable', events:1},
        {id:'p4-conveyor', cameraId:'CAM-P4-TC02', name:'Transfer Conveyor 02', type:'Material transport', state:'STOPPED', mode:'MANUAL', hz:0, targetHz:30,
          amps:0, runtime:'03:20', downtime:'02:45', production:null, aiConfidence:null, feeder:null, camera:'Preview unavailable', events:1}
      ]
    }
  ],
  alerts: [
    {id:'a01', plantId:'plant-001', machineId:'p1-crusher', time:'11:32', severity:'Warning', text:'Motor load above expected range'},
    {id:'a02', plantId:'plant-002', machineId:'p2-crusher', time:'11:18', severity:'Alarm', text:'Cone crusher stopped'},
    {id:'a03', plantId:'plant-003', machineId:'p3-washer', time:'10:44', severity:'Info', text:'Scheduled maintenance in progress'},
    {id:'a04', plantId:'plant-001', machineId:'p1-feeder', time:'10:12', severity:'Warning', text:'Feeder throughput adjustment'},
    {id:'a05', plantId:'plant-002', machineId:'p2-screen', time:'09:32', severity:'Info', text:'Screening unit inspected'},
    {id:'a06', plantId:'plant-003', machineId:'p3-washer', time:'09:10', severity:'Warning', text:'Maintenance checklist pending'},
    {id:'a07', plantId:'plant-004', machineId:'p4-conveyor', time:'08:48', severity:'Warning', text:'Transfer conveyor requires inspection'},
    {id:'a08', plantId:'plant-004', machineId:'p4-screen', time:'08:25', severity:'Info', text:'Vibrating screen performance checked'}
  ]
};
