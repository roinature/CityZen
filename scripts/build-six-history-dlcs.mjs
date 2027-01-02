#!/usr/bin/env node
/** Build six history DLC cultures with era models, missions, events and scenarios. */
import path from 'node:path';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { THREE, mat, addBox, addCyl, addCone, addGableRoof, addArch, addColonnade, exportGLB } from './lib/dlcModelKit.mjs';

/** For packs with `wallModel`, which scripts/build-wall-kits.mjs makes. */
const STONE_WALLS = `| Wall, and the deck over wide roads | stone fortress wall 3d model.glb |
| Gate over a one-cell road, and the towers (the arch's end, mirrored) | medieval fortress arch 3d model.glb |`;
const DESERT_WALLS = `| Wall, the deck over wide roads, and the towers | desert fortress wall 3d model.glb |
| Gate over a one-cell road, without its floor, doors and side walls | desert fortress gate 3d model.glb |`;
const wallCredits = id => `## Supplied city walls

| Pieces of \`city-wall.glb\` | Supplied file |
| --- | --- |
${id === 'islamic-golden-age' ? DESERT_WALLS : STONE_WALLS}

These are Tripo GLBs supplied by the user in \`Downloads/walls\` and prepared by \`scripts/build-wall-kits.mjs\`, as listed in \`scripts/lib/tripoWalls.mjs\`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
`;

const ROOT = path.resolve('dlc');
/** They share the zone buildings made by scripts/build-judea-zones.mjs. */
const JUDEA_PACKS = ['before-the-kings', 'kingdom-of-israel', 'second-temple-days', 'hasmonean-crossroads'];
const JUDEA_ZONES = `## Homes, shops and workshops

Eight zone buildings shared with the other Judea and Israel packs, in this pack's own stone, plaster and cloth: Pillared House, Hill Farmstead, House with an Upper Room, Courtyard House, Street Shops, Gate Market, Olive Press, and Dyers' and Potters' Yard. Their editable Bob sources are in \`scripts/judea\`. Rebuild them with \`npm run dlc:judea-zones\`.
`;
/** Made by scripts/build-abbasid-zones.mjs. */
const ABBASID_ZONES = `## Homes, shops and workshops

Eight original zone buildings: Court House, Terrace House, Palm Farm, Samarra Mansion, Suq Shops, Merchants' Khan, Paper Works, and Glass and Pottery Works. Their editable Bob sources are in \`scripts/abbasid\`. Rebuild them with \`npm run dlc:abbasid-zones\`.
`;
const SOURCES = {
  iron: 'https://www.metmuseum.org/toah/ht/04/wae.html',
  israel: 'https://www.metmuseum.org/ko/perspectives/cyrus-and-the-judean-diaspora',
  temple: 'https://resources.metmuseum.org/resources/metpublications/pdf/The_World_between_Empires_Art_and_Identity_in_the_Ancient_Middle_East.pdf',
  islam: 'https://www.metmuseum.org/essays/the-art-of-the-abbasid-period-750-1258',
  medicine: 'https://www.metmuseum.org/learn/educators/curriculum-resources/art-of-the-islamic-world/unit-four/medicine',
  refugees: 'https://encyclopedia.ushmm.org/content/en/article/postwar-refugee-crisis-and-the-establishment-of-the-state-of-israel',
  palestine: 'https://www.un.org/unispal/en/about-the-nakba',
};
const ANCIENT_DISABLED = [
  'road_highway', 'road_roundabout_highway', 'rail_track', 'rail_electrified', 'rail_crossing', 'rail_depot', 'rail_freight_yard',
  'parking', 'auto_garage', 'gas_station', 'utility_power_line', 'utility_sewage_pipe', 'energy_substation',
  'energy_wind_turbine', 'energy_solar_farm', 'energy_coal_plant', 'energy_nuclear_plant', 'sewage_pump_station',
  'water_sewage_plant', 'water_treatment', 'fire_helicopter', 'trans_bus_depot', 'trans_taxi_station',
  'trans_train_station', 'trans_small_airport', 'trans_airport', 'waterfront_marina', 'waterfront_ferry',
  'police_academy', 'health_research_center', 'tour_amusement', 'edu_high_school',
  'stunt_ramp', 'stunt_straight', 'stunt_climb', 'stunt_landing', 'stunt_turn_left', 'stunt_turn_right',
  'stunt_loop', 'stunt_corkscrew', 'stunt_wall_ride',
];
const schemes = {
  hills: ['#b6a482','#d6c2a0','#805d42','#9a6e49','#62724b'],
  crown: ['#c1ad88','#e5d5b4','#8b6547','#a94e34','#536b4c'],
  temple: ['#d4c4a5','#eee1c8','#887661','#a9603d','#6f8055'],
  hasmonean: ['#c8b79a','#e2d4b9','#755f52','#9b563e','#60745b'],
  islam: ['#d7c29b','#f0dfbd','#795d48','#287c88','#5d7d58'],
  modern: ['#b8aa94','#ddd1bc','#676c69','#bd7048','#63816a'],
};
const packs = [
  {
    id:'before-the-kings', name:'Before the Kings', eraLabel:'Hill Country Communities', year:-1120, money:'S', scheme:'hills',
    description:'Build a network of hill-country villages through water, farming, communal storage and local councils before the first kings.',
    towns:['Shiloh','Mizpah','Bethel','Shechem','Gilgal','Hebron'], streets:['Spring','Olive','Terrace','Shepherd','Harvest','Oak'],
    buildings:[
      ['gov_city_hall','Village Assembly','hall','A shared meeting place for village decisions.'],
      ['tour_museum','Communal Granary','granary','Stone and timber storage for lean seasons.'],
      ['water_pump_station','Spring House','well','Sheltered access to a reliable spring.'],
      ['police_station','Village Watch','tower','A lookout and muster point for neighboring settlements.'],
    ],
    facts:[
      ['Hill-country villages','The period associated with the Judges included small villages and towns in the central highlands.','Archaeology shows a varied landscape of highland settlements. The biblical narrative and archaeological chronology do not map onto each other perfectly.',SOURCES.iron,'gov_city_hall'],
      ['Water and terraces','Water access and hillside cultivation shaped where communities could grow.','A reliable spring and managed fields mattered to settlements whose food supply depended on local rainfall and labor.',SOURCES.iron,'water_pump_station'],
      ['From villages to kings','Regional kingdoms emerged from a landscape of smaller communities.','The shift toward monarchy was gradual and remains an area of historical debate. This scenario treats it as a civic choice rather than a single inevitable moment.',SOURCES.israel,'tour_museum'],
    ],
    missions:[
      ['The Spring','Secure water and a first residential quarter.',[['water_pump_station',1],['zone:residential',3]]],
      ['The Lean Year','Build shared storage and fields for the villages.',[['tour_museum',1],['zone:agriculture',4]]],
      ['A Common Council','Raise an assembly and a village watch.',[['gov_city_hall',1],['police_station',1]]],
    ],
    event:['The Villages Confer','Families from nearby settlements ask to share a spring and granary. Their cooperation strengthens the region, but each village keeps its own needs.'],
    choice:['Open the Storehouses','Share supplies across the villages.','Keep Stores Local','Preserve reserves for your own settlement.'],
    scenarios:[['The Spring and the Granary',-1120,'Build a network of villages around water and food stores.'],['A Council of Villages',-1080,'Start with a tighter treasury and establish a shared council.']],
  },
  {
    id:'kingdom-of-israel', name:'Kingdom of Israel', eraLabel:'Northern Kingdom', year:-880, money:'S', scheme:'crown',
    description:'Grow Samaria and its hinterland through royal administration, market exchange, roads and regional diplomacy.',
    towns:['Samaria','Megiddo','Jezreel','Hazor','Bethel','Dan'], streets:['Royal','Market','Olive','Cedar','Gate','Valley'],
    buildings:[
      ['gov_city_hall','Royal Court','palace','Administrative center of the kingdom.'],
      ['tour_museum','Royal Storehouse','granary','Storehouse for regional produce and tribute.'],
      ['police_station','City Gate Watch','gate','Fortified city gate and watch post.'],
      ['gov_courthouse','Council Chamber','hall','A place for petitions and royal judgments.'],
    ],
    facts:[
      ['Israel and Judah','The northern Kingdom of Israel and southern Kingdom of Judah had different capitals.','Samaria served as the political center of Israel; Jerusalem was the capital of Judah. Their histories overlapped but were not identical.',SOURCES.israel,'gov_city_hall'],
      ['Regional powers','Israel traded and contested territory with neighboring states.','The northern kingdom was part of a connected Levantine political and economic world, not an isolated state.',SOURCES.iron,'tour_museum'],
      ['Assyrian expansion','Assyrian campaigns put intense pressure on Levantine kingdoms.','Samaria was captured by Assyria in the late eighth century BCE. The game does not allow a building objective to erase this event.',SOURCES.iron,'police_station'],
    ],
    missions:[
      ['The Northern Capital','Build the court and a market quarter.',[['gov_city_hall',1],['zone:commercial',3]]],
      ['Roads and Storehouses','Support the capital with stores and farms.',[['tour_museum',1],['zone:agriculture',4]]],
      ['Hear the Districts','Provide civic judgment and city security.',[['gov_courthouse',1],['police_station',1]]],
    ],
    event:['The Royal Levy','The court calls for additional goods to support major works. District leaders ask that the harvest remain available locally.'],
    choice:['Fund the Works','Commit treasury to royal works.','Protect Local Stores','Keep resources close to the districts.'],
    scenarios:[['Samaria Rising',-880,'Establish a northern capital with markets, stores and civic buildings.'],['The Border Districts',-760,'Sustain settlements under the pressure of larger regional powers.']],
  },
  {
    id:'second-temple-days', name:'Second Temple Days', eraLabel:'Return and Rebuild', year:-520, money:'S', scheme:'temple',
    readme:'## Supplied vessel\n\n| Model | Name | Supplied file |\n| --- | --- | --- |\n| `galilee-boat` | Galilee Fishing Boat | wooden sailing boat 3d model.glb |\n\nThis is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.\n',
    description:'Rebuild Jerusalem and support residents, craftspeople, merchants and pilgrims in the early Second Temple era.',
    towns:['Jerusalem','Jericho','Bethlehem','Lachish','Emmaus','Hebron'], streets:['Pilgrim','Market','Olive','Upper Gate','Spring','Garden'],
    buildings:[
      ['tour_landmark','Second Temple Precinct','temple','The city’s central sacred precinct.'],
      ['gov_city_hall','Civic Assembly','hall','Public meeting place for civic decisions.'],
      ['tour_museum','Pilgrim Guesthouse','courtyard','Lodging and gathering space for visitors.'],
      ['water_pump_station','Stone Cistern','well','Storage for a city with seasonal demand.'],
    ],
    facts:[
      ['The Second Temple','The Temple was a focal point for Jerusalem in this era.','Its precinct shaped the city’s sacred geography and the routes that visitors took through it.',SOURCES.temple,'tour_landmark'],
      ['Pilgrimage seasons','Festivals brought visitors into Jerusalem.','Pilgrims enlarged the city’s temporary population and supported markets while increasing demand for food, water and lodging.',SOURCES.temple,'tour_museum'],
      ['Changing rulers','Judaea passed through successive imperial systems.','Persian and later Hellenistic rule influenced civic institutions and regional trade in different ways.',SOURCES.temple,'gov_city_hall'],
    ],
    missions:[
      ['A City Rebuilt','Provide water and new housing.',[['water_pump_station',1],['zone:residential',4]]],
      ['The Festival Route','Build the precinct and space for visitors.',[['tour_landmark',1],['tour_museum',1]]],
      ['A Living City','Balance civic needs and market activity.',[['gov_city_hall',1],['zone:commercial',3]]],
    ],
    event:['Visitors at the Gates','A festival draws more people to Jerusalem. Residents and guests need food, water and room to move through the city.'],
    choice:['Expand Guest Lodging','Invest in visitor services.','Strengthen Water Stores','Prioritize water resilience.'],
    scenarios:[['Return and Rebuild',-520,'Restore a working city around the Temple precinct.'],['Festival City',-300,'Plan for a large temporary population during pilgrimage seasons.']],
  },
  {
    id:'hasmonean-crossroads', name:'Hasmonean Crossroads', eraLabel:'Before Roman Rule', year:-140, money:'S', scheme:'hasmonean',
    description:'Steer independent Judaea through rebuilding, civic factions and the approach of Roman power.',
    towns:['Jerusalem','Jericho','Modiin','Emmaus','Hebron','Joppa'], streets:['Council','Market','Olive','Gate','Hill','Stone'],
    buildings:[
      ['gov_city_hall','Hasmonean Council','hall','Seat of civic and royal decisions.'],
      ['tour_landmark','Temple Precinct','temple','Sacred precinct at the heart of Jerusalem.'],
      ['police_station','Wall Watch','tower','A watch post for the city walls.'],
      ['gov_courthouse','Civic Court','courtyard','A forum for civic disputes and decrees.'],
    ],
    facts:[
      ['Hasmonean independence','The Hasmonean dynasty governed an independent Judaea.','Independence followed the Maccabean revolt and developed into a kingdom with its own political tensions.',SOURCES.temple,'gov_city_hall'],
      ['Competing claims','Leadership contests affected the state’s stability.','Disputes within the dynasty helped draw outside powers into Judaean affairs.',SOURCES.temple,'gov_courthouse'],
      ['Pompey and Rome','Pompey intervened in Jerusalem in 63 BCE.','His intervention ended Hasmonean independence and made Judaea a client of Rome, setting the stage for the Roman era.',SOURCES.temple,'police_station'],
    ],
    missions:[
      ['An Independent Capital','Build council and residential districts.',[['gov_city_hall',1],['zone:residential',4]]],
      ['A City of Institutions','Build the precinct and court.',[['tour_landmark',1],['gov_courthouse',1]]],
      ['The Crossroads','Support trade and guard the city.',[['zone:commercial',4],['police_station',1]]],
    ],
    event:['Rival Petitioners','Competing leaders seek support from the city. Local institutions must continue serving residents while the dispute grows.'],
    choice:['Back the Council','Support local civic decision-making.','Fund the Watch','Increase protection for city services.'],
    scenarios:[['Independent Judaea',-140,'Build an independent capital with functioning institutions.'],['On the Roman Frontier',-70,'Prepare the city for the crisis that leads into the Roman DLC.']],
  },
  {
    id:'islamic-golden-age', name:'Islamic Golden Age', eraLabel:'Abbasid Cities', year:830, money:'د', scheme:'islam',
    description:'Connect markets, workshops, care and scholarship in an Abbasid-inspired river city.',
    readme:'## Supplied model\n\n`models/blue-dome-gate.glb`, the landmark, is a Tripo GLB supplied by the user as `Downloads/buildings/ornate arch gateway 3d model.glb` and prepared by `scripts/import-tripo-cars.mjs`. It is an imagined gate, not a reconstruction. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.\n\n## Supplied vessel\n\n| Model | Name | Supplied file |\n| --- | --- | --- |\n| `lateen-fishing-boat` | Lateen Fishing Boat | wooden sailboat 3d model.glb |\n\nThis is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.\n\n## Supplied temples\n\n| Model | Used for | Supplied file |\n| --- | --- | --- |\n| `brick-ziggurat` | Ancient Ziggurat (`art_gallery`) | ziggurat temple 3d model.glb |\n| `cone-domed-shrine` | Cone-Domed Shrine (`health_cemetery`) | temple 3d model.glb |\n\nThese are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. The shrine is modelled on Lalish, whose cones are later than 830. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.\n',
    towns:['Baghdad','Samarra','Basra','Kufa','Mosul','Rayy'], streets:['River','Market','Paper','Garden','Brass','Caravan'],
    buildings:[
      ['edu_library','House of Books','library','Library and translation workshop supporting scholarship.'],
      ['tour_museum','Covered Bazaar','market','A market for local craft and long-distance exchange.'],
      ['health_hospital','Bimaristan','hospital','Hospital providing care and medical learning.'],
      ['gov_city_hall','City Administration','courtyard','Civic administration for a connected city.'],
    ],
    facts:[
      ['Abbasid cities','Baghdad became a major cultural and commercial center.','The Abbasid court and urban economy supported building, scholarship, crafts and far-reaching exchange.',SOURCES.islam,'gov_city_hall'],
      ['Books and translation','Scientific and medical texts were translated and studied.','Learning drew on Greek, Persian, Indian and other traditions, with contributions from people of varied backgrounds.',SOURCES.medicine,'edu_library'],
      ['Hospitals and medicine','Physicians developed and exchanged medical knowledge.','Medical study and practice were part of the wider scholarly networks of the medieval Islamic world.',SOURCES.medicine,'health_hospital'],
    ],
    missions:[
      ['River Market','Establish commerce and city administration.',[['tour_museum',1],['gov_city_hall',1]]],
      ['The Paper Trail','Build a library and active workshop district.',[['edu_library',1],['zone:industrial',3]]],
      ['A City of Care','Support hospital services and population growth.',[['health_hospital',1],['zone:residential',5]]],
    ],
    event:['A Caravan of Books','Merchants arrive carrying paper, texts and craft techniques. Scholars and makers ask for space and support.'],
    choice:['Fund the Library','Invest in books and teaching.','Expand the Market','Invest in commercial exchange.'],
    scenarios:[['City of Books',830,'Grow a river city around trade, scholarship and care.'],['Merchants of the River',860,'Use a smaller treasury to connect workshops to markets.']],
  },
  {
    id:'early-israel-1933-1950', name:'Early Israel: 1933–1950', eraLabel:'Mandate to Statehood', year:1933, money:'₪', scheme:'modern', modern:true,
    readme:'## Supplied vessel\n\n| Model | Name | Supplied file |\n| --- | --- | --- |\n| `coasting-ketch` | Coasting Ketch | sailing ship 3d model.glb |\n\nThis is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.\n',
    description:'Plan housing, water, schools and medical care from Mandatory Palestine through the first years of Israel, including the human consequences of war and displacement.',
    towns:['Tel Aviv','Haifa','Jerusalem','Jaffa','Nazareth','Acre'], streets:['Harbor','School','Garden','Market','Carmel','Olive'],
    buildings:[
      ['gov_city_hall','Municipal Office','modern-hall','A civic office for planning and public services.'],
      ['health_clinic','Community Clinic','modern-clinic','Local health care for residents and newcomers.'],
      ['tour_museum','Community Archive','modern-archive','Records of residents, neighborhoods and places.'],
      ['edu_elementary','Neighborhood School','modern-school','School serving children through rapid change.'],
    ],
    facts:[
      ['Mandatory Palestine','The years before 1948 were under the British Mandate.','The 1933 starting point predates the State of Israel. Jewish and Palestinian Arab communities lived in the territory under British administration.',SOURCES.refugees,'gov_city_hall'],
      ['Refuge and immigration','Many Jews sought refuge during and after the Holocaust.','Routes to safety were severely constrained; postwar survivors faced urgent needs for housing, care and a place to rebuild their lives.',SOURCES.refugees,'health_clinic'],
      ['1948 and displacement','The 1948 war brought statehood for Israel and the Nakba for Palestinians.','The war and its aftermath caused widespread Palestinian displacement and lasting loss of homes and communities. The scenario keeps these outcomes visible rather than turning displacement into a reward.',SOURCES.palestine,'tour_museum'],
    ],
    missions:[
      ['A Growing Town','Provide homes, a clinic and a school.',[['zone:residential',5],['health_clinic',1],['edu_elementary',1]]],
      ['Civic Capacity','Build a municipal office and improve water coverage.',[['gov_city_hall',1],['utility:water',60]]],
      ['Keep the Record','Preserve community records and continue public services.',[['tour_museum',1],['health_clinic',1]]],
    ],
    event:['New Families Arrive','Families arrive needing homes, care and schooling. Existing neighborhoods also need reliable services and space to continue daily life.'],
    choice:['Expand Housing Services','Fund housing and neighborhood services.','Expand Medical Care','Fund community clinics.'],
    scenarios:[['Mandate Years',1933,'Build civic capacity before statehood, then face the upheaval of 1948.'],['After 1948',1948,'Provide services and preserve community records in the first years after the war.']],
  },
];

function buildModel(form, scheme) {
  const [stone, light, dark, accent, green] = schemes[scheme].map(c => mat(Number.parseInt(c.slice(1), 16)));
  const g = new THREE.Group(); g.name = form;
  addBox(g, 13, .5, 12, dark, 0, 0, 0);
  const base = (w=10,h=5,d=8,roof=true) => {
    addBox(g,w,h,d,stone,0,.5,-.2);
    if (roof) addGableRoof(g,w+.6,2.1,d+.6,accent,0,h+.5,-.2);
    addBox(g,2.2,2.9,.18,dark,0,.5,d/2-.1);
    for(const x of [-3.2,3.2]) addBox(g,1.35,1.45,.2,light,x,2.3,d/2-.06);
  };
  if (form === 'well') {
    addBox(g,7,.8,7,stone,0,.5,0); addBox(g,5,.15,5,mat(0x5290a0),0,1.27,0);
    for(const x of [-3,3]) for(const z of [-3,3]) addCyl(g,.3,.35,3.2,light,x,1.3,z);
    addGableRoof(g,7.6,1.5,7.6,accent,0,4.5,0);
  } else if(form === 'granary') {
    base(10,5.2,8); for(const x of [-4,-2,0,2,4]) addBox(g,.38,3,.45,dark,x,1.3,4.2);
    for(const x of [-3,0,3]) addCyl(g,.7,.72,1.3,light,x,.5,5);
  } else if(form === 'temple') {
    addBox(g,11,5.5,8,light,0,1.4,-1); addBox(g,12,1,10,stone,0,.5,-.3);
    for(const x of [-4.6,-2.3,0,2.3,4.6]) addCyl(g,.36,.45,5,light,x,1.5,4);
    addBox(g,12,.7,9,accent,0,6.9,-.3); addBox(g,4,2,.25,dark,0,1.5,3.2);
  } else if(form === 'tower' || form === 'gate') {
    for(const x of [-3.8,3.8]) {addBox(g,2.8,8,3.3,stone,x,.5,0); addBox(g,3.2,.7,3.7,dark,x,8.5,0);}
    addArch(g,5.8,4.6,2.6,light,0,.5,0); addBox(g,2.6,3,.3,dark,0,.5,1.4);
  } else if(form === 'library') {
    base(11,5.8,9); for(const x of [-3.4,-1.1,1.1,3.4]) addArch(g,2,2.7,.6,light,x,.5,4.4);
    addBox(g,5,.3,2,accent,0,4.6,4.6);
  } else if(form === 'market') {
    addBox(g,11,3.5,7,stone,0,.5,-1.5); addGableRoof(g,12,1.8,8,accent,0,4,-1.5);
    for(const x of [-3.6,0,3.6]) {addBox(g,2.8,2,.6,dark,x,.5,3.2); addBox(g,3.5,.2,2.4,light,x,2.6,3.6);}
  } else if(form === 'modern-clinic' || form === 'modern-school' || form === 'modern-archive' || form === 'modern-hall') {
    base(form === 'modern-school' ? 11 : 10,4.7,8,false); addBox(g,11,.35,9,dark,0,5.2,-.2);
    addBox(g,6,.25,1.9,accent,0,3.6,4.6);
    if(form === 'modern-clinic') {addBox(g,.8,2,.15,accent,0,5.5,3.2); addBox(g,2,.8,.15,accent,0,6.1,3.2);}
    if(form === 'modern-school') for(const x of [-3.6,-1.2,1.2,3.6]) addBox(g,1.4,1.3,.2,light,x,3.3,4);
  } else if(form === 'palace') {
    base(11,6,8); for(const x of [-4.1,-2.1,2.1,4.1]) addCyl(g,.36,.44,4.2,light,x,.5,4.5);
    addBox(g,3.2,.5,2.6,accent,0,6.8,-.2);
  } else if(form === 'hospital') {
    base(11,5.3,9); for(const x of [-3,0,3]) addArch(g,2.5,2.5,.6,light,x,.5,4.6);
    addBox(g,4,.25,2,accent,0,3.5,5.1);
  } else {
    base(); if(form === 'courtyard') {addBox(g,5,.6,3,light,0,.5,5); addCyl(g,.8,.8,.6,green,0,1.1,5);}
    if(form === 'hall') for(const x of [-3.6,3.6]) addCyl(g,.3,.35,3.8,light,x,.5,4.4);
  }
  return g;
}
function objective(id, spec, i, buildingLabels) {
  const [type,n] = spec;
  if(type.startsWith('zone:')) return {id:`${id}-o${i}`,description:`Zone ${n} ${type.slice(5)} areas`,kind:'zone_count',zone:type.slice(5),count:n};
  if(type.startsWith('utility:')) return {id:`${id}-o${i}`,description:`Reach ${n}% ${type.slice(8)} coverage`,kind:'utility_coverage',utility:type.slice(8),targetPct:n};
  return {id:`${id}-o${i}`,description:`Build ${n} ${buildingLabels.get(type) ?? type.replaceAll('_',' ')}`,kind:'build',buildingType:type,count:n};
}
function makePack(s) {
  const buildingLabels=new Map(s.buildings.map(([type,label])=>[type,label]));
  const facts=s.facts.map(([title,summary,body,sourceUrl,bt],i)=>({id:`${s.id}-fact-${i+1}`,title,summary,body,sourceUrl,category:i===1?'society':'culture',relatedBuildings:[bt],unlockOnStart:i===0}));
  const missions=s.missions.map(([title,briefing,objectives],i)=>({
    id:`${s.id}-mission-${i+1}`,title,subtitle:s.eraLabel,briefing,
    completionText:`${title} is complete. Your city has gained a stronger foundation.`,
    factIds:[facts[i].id],...(i?{prerequisiteMissionIds:[`${s.id}-mission-${i}`]}:{}),
    objectives:objectives.map((o,j)=>objective(`${s.id}-m${i+1}`,o,j+1,buildingLabels)),
    reward:{money:12000+i*6000,badge:i===s.missions.length-1?`${s.eraLabel} Steward`:title},
  }));
  const eventId=`${s.id}-event-1`;
  const events=[
    {id:`${s.id}-opening`,title:s.scenarios[0][0],narrative:s.description,trigger:{kind:'on_start'},factIds:[facts[0].id]},
    {id:eventId,title:s.event[0],narrative:s.event[1],trigger:{kind:'game_year',gameYear:2},
      choices:[{id:'fund-services',label:s.choice[0],outcomeText:s.choice[1],moneyDelta:-3500},
        {id:'local-priority',label:s.choice[2],outcomeText:s.choice[3],moneyDelta:0}]},
    {id:`${s.id}-finale`,title:`${s.name}: A City Takes Shape`,narrative:`The campaign reaches its final civic milestone. The city carries its earlier decisions into the next chapter.`,trigger:{kind:'mission_completed',missionId:missions.at(-1).id},factIds:[facts.at(-1).id]},
  ];
  if(s.modern) {
    events.push({id:`${s.id}-1948`,title:'War and Displacement',yearLabel:'1948',narrative:'War accompanies the end of the British Mandate and the founding of Israel. Many Palestinian residents are displaced from their homes. Keep the losses visible in the city record while providing care and services to people now in need.',scenarioId:`${s.id}-scenario-1`,trigger:{kind:'game_year',gameYear:16},factIds:[facts[2].id]});
    events.push({id:`${s.id}-1948-opening`,title:'The First Years After 1948',yearLabel:'1948',narrative:'The new state faces urgent needs for housing, schools and medical care. Palestinian displacement remains a lasting human and civic consequence of the war.',scenarioId:`${s.id}-scenario-2`,trigger:{kind:'on_start'},factIds:[facts[2].id]});
  }
  const scenarios=s.scenarios.map(([title,startYear,description],i)=>({
    id:`${s.id}-scenario-${i+1}`,title,yearLabel:startYear<0?`${-startYear} BCE`:`${startYear}`,startYear,
    cityName:s.towns[i],description,historicalContext:s.facts[0][2],difficulty:i?'challenge':'story',
    startingMoney:i?65000:95000,missionIds:missions.map(m=>m.id),
    eventIds:i?[eventId,`${s.id}-finale`,...(s.modern?[`${s.id}-1948-opening`]:[])]:events.filter(e=>e.id!==`${s.id}-1948-opening`).map(e=>e.id),
    factIds:facts.map(f=>f.id),
  }));
  const [stone,light,dark,roof,green]=schemes[s.scheme];
  const old=!s.modern;
  const palette={asphalt:stone,dirt:dark,walk:light,kerb:stone,concrete:light,lawn:green,paint:light,centreLine:stone,
    downtown:[stone,light,dark],apartments:[stone,light,roof],shops:[light,stone,roof],houses:[light,stone],industry:[stone,dark],
    flatRoof:dark,houseRoofs:[roof,dark,stone],leaves:[green],pines:[green]};
  const rules={requiresPower:!old,requiresWater:true,requiresSewage:!old,roadVehicles:!old,boats:!old || s.id==='islamic-golden-age',
    railTraffic:!old,airTraffic:false,billboards:false,roadMarkings:!old,trafficSignals:!old,
    maxBuildingHeight:old?(s.id==='islamic-golden-age'?1:0.7):3.2,pitchedRoofs:!old,streetFurniture:old?'lantern':'modern'};
  const disabled=old?ANCIENT_DISABLED:[
    'energy_nuclear_plant','energy_solar_farm','energy_wind_turbine','fire_helicopter','trans_airport',
    'stunt_ramp','stunt_straight','stunt_climb','stunt_landing','stunt_turn_left','stunt_turn_right','stunt_loop','stunt_corkscrew','stunt_wall_ride',
  ];
  return {cultures:[{
    id:s.id,name:s.name,description:s.description,eraLabel:s.eraLabel,startYear:s.year,currencySymbol:s.money,
    baseStyle:s.modern?'classic':'mediterranean',palette,rules,disabledBuildings:disabled,
    townNames:s.towns,streetNames:{roots:s.streets,xSuffixes:['Road','Way'],zSuffixes:['Lane','Walk']},
    citizenColors:{tops:[light,stone,roof,green],bottoms:[dark,stone,light]},
    farmAnimals:old?{cattle:['sheep','brown-cow','sheep'],horse:['camel','horse','donkey']}:{cattle:['dairy-cow','brown-cow','sheep'],horse:['horse','camel','donkey']},
    farmBarn:'stone-stable',
    ...(old?{waterworksModels:{pump:'models/well.glb',tower:'models/well.glb'}}:{}),
    ...(s.id==='islamic-golden-age'?{exclusiveBoats:true,boats:[{id:'abbasid-river-barge',name:'River Cargo Barge',file:'models/river-barge.glb',roles:['cargo','ferry','sailboat']}]}:{}),
    buildings:s.buildings.map(([type,label,form,description])=>({id:`${s.id}-${form}`,name:label,description,file:`models/${form}.glb`,kind:'building',buildingType:type})),
    buildingOverrides:Object.fromEntries(s.buildings.map(([type,label,form,description])=>[type,{label,description,icon:`icons/${form}.svg`}])),
    toolbar:{categories:{Roads:{label:old?'Paths and Roads':'Streets',icon:`icons/${s.buildings[0][2]}.svg`},Zones:{label:'Neighborhoods and Fields',icon:`icons/${s.buildings[1][2]}.svg`},Services:{label:s.eraLabel,icon:`icons/${s.buildings[0][2]}.svg`}},
      services:[{id:'era',label:s.eraLabel,icon:`icons/${s.buildings[0][2]}.svg`,types:s.buildings.map(b=>b[0])}]},
    facts,missions,storyEvents:events,scenarios,
  }]};
}
function buildRiverBarge(scheme) {
  const [stone,light,dark,accent]=schemes[scheme].map(c=>mat(Number.parseInt(c.slice(1),16)));
  const g=new THREE.Group(); g.name='abbasid-river-barge';
  addBox(g,12,1.2,4.2,dark,0,-.55,0);
  addBox(g,8,.35,3.4,stone,0,.65,0);
  addBox(g,3.4,2.2,3,light,-3.2,1,0);
  addBox(g,.18,5,.18,dark,1.5,1,0);
  addBox(g,3.5,3,.08,light,1.6,3,-.05);
  for(const x of [-1.2,.3,2.7]) addBox(g,1.1,.9,1.1,accent,x,1,.6);
  return g;
}
function svgIcon(form, scheme) {
  const [stone,light,dark,accent,green]=schemes[scheme];
  const feature=form==='well' ? `<ellipse cx="80" cy="91" rx="34" ry="18" fill="#5290a0" stroke="${light}" stroke-width="9"/>` :
    form==='tower'||form==='gate' ? `<rect x="41" y="45" width="23" height="71" fill="${stone}"/><rect x="96" y="45" width="23" height="71" fill="${stone}"/><path d="M64 114V76Q80 57 96 76V114" fill="${dark}"/>` :
    form==='temple' ? `<rect x="34" y="58" width="92" height="58" fill="${stone}"/><path d="M28 58L80 31L132 58Z" fill="${accent}"/>${[47,68,91,112].map(x=>`<rect x="${x}" y="65" width="8" height="42" fill="${light}"/>`).join('')}` :
    `<rect x="35" y="55" width="90" height="62" fill="${stone}"/><path d="M30 55L80 30L130 55Z" fill="${accent}"/><rect x="71" y="82" width="18" height="35" fill="${dark}"/><rect x="47" y="70" width="15" height="16" fill="${light}"/><rect x="98" y="70" width="15" height="16" fill="${light}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" rx="24" fill="${green}"/><circle cx="122" cy="36" r="13" fill="${light}"/><path d="M0 119Q80 106 160 119V160H0Z" fill="${dark}"/>${feature}<rect x="25" y="116" width="110" height="7" fill="${light}"/></svg>`;
}
for(const s of packs) {
  const dir=path.join(ROOT,s.id); await mkdir(path.join(dir,'models'),{recursive:true}); await mkdir(path.join(dir,'icons'),{recursive:true});
  for(const [type,label,form] of s.buildings) {
    await exportGLB(buildModel(form,s.scheme),path.join(dir,'models',`${form}.glb`));
    // Placeholder SVGs are only written while a pack has no painted .webp icon for that building.
    try { await stat(path.join(dir,'icons',`${form}.webp`)); }
    catch { await writeFile(path.join(dir,'icons',`${form}.svg`),svgIcon(form,s.scheme)); }
  }
  if(!s.modern && !s.buildings.some(([, , form])=>form==='well')) await exportGLB(buildModel('well',s.scheme),path.join(dir,'models','well.glb'));
  if(s.id==='islamic-golden-age') await exportGLB(buildRiverBarge(s.scheme),path.join(dir,'models','river-barge.glb')); 
  // Packs that already ship painted .webp toolbar icons keep their hand-finished pack.json
  // (toolbar layout and icon mappings); only their models are regenerated.
  const packPath=path.join(dir,'pack.json');
  const hasPaintedIcons=(await readdir(path.join(dir,'icons'))).some(f=>f.endsWith('.webp'));
  if(hasPaintedIcons) console.log(`Keeping existing ${s.id}/pack.json (painted WebP icons)`);
  else await writeFile(packPath,JSON.stringify(makePack(s),null,2)+'\n');
  // The hand-finished pack.json is the source of the history content, so count from it.
  const c=JSON.parse(await readFile(packPath,'utf8')).cultures[0];
  await writeFile(path.join(dir,'README.md'),`# ${s.name}\n\n${s.description}\n\nStart: ${s.year<0?`${-s.year} BCE`:`${s.year} CE`}. Includes ${s.buildings.length} original procedural GLB buildings, ${c.missions.length} missions, ${c.scenarios.length} scenarios, ${c.facts.length} sourced Chronicle facts and ${c.storyEvents.length} story events.\n\nRegenerate: \`node scripts/build-six-history-dlcs.mjs\`. Pack: \`npm run dlc:pack -- dlc/${s.id}\`.\n${JUDEA_PACKS.includes(s.id)?`\n${JUDEA_ZONES}`:''}${s.id==='islamic-golden-age'?`\n${ABBASID_ZONES}`:''}${s.readme?`\n${s.readme}`:''}${c.wallModel?`\n${wallCredits(s.id)}`:''}`);
  console.log(`Built ${s.id}`);
}
