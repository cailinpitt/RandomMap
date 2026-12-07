// Themed trips: a named route the bot follows for a few days. It flies to the
// first waypoint, then walks toward each one in turn (lib/journey.js) until
// it reaches `end`. Waypoints are towns along the route, [lat, lon]; walks
// zigzag between them, so they don't need to trace the route exactly. Each
// is on land in data/countries.json (test/journey.test.js checks), which at
// 1:50m can mean a few miles inland of a coastal town.
//
// `id` is stored on each stop of the trip (visits.trip), so keep ids stable.

module.exports = [
  {
    id: 'nile',
    name: 'Following the Nile',
    end: 'the Mediterranean',
    waypoints: [
      [0.42, 33.2], // Jinja, Lake Victoria
      [4.85, 31.58], // Juba
      [9.53, 31.66], // Malakal
      [15.5, 32.56], // Khartoum
      [19.17, 30.47], // Dongola
      [21.8, 31.35], // Wadi Halfa
      [24.09, 32.9], // Aswan
      [25.69, 32.64], // Luxor
      [30.04, 31.24], // Cairo
      [31.4, 30.42], // Rosetta
    ],
  },
  {
    id: 'amazon',
    name: 'Down the Amazon',
    end: 'the Atlantic',
    waypoints: [
      [-3.75, -73.25], // Iquitos
      [-4.25, -69.94], // Tabatinga
      [-3.35, -64.72], // Tefé
      [-3.12, -60.02], // Manaus
      [-2.44, -54.71], // Santarém
      [-1.37, -48.44], // Belém
    ],
  },
  {
    id: 'mississippi',
    name: 'Down the Mississippi',
    end: 'the Gulf of Mexico',
    waypoints: [
      [47.24, -95.21], // Lake Itasca
      [44.98, -93.27], // Minneapolis
      [43.8, -91.24], // La Crosse
      [41.52, -90.58], // Davenport
      [38.63, -90.2], // St. Louis
      [35.15, -90.05], // Memphis
      [32.35, -90.88], // Vicksburg
      [29.95, -90.07], // New Orleans
      [29.28, -89.35], // Venice, Louisiana
    ],
  },
  {
    id: 'danube',
    name: 'Along the Danube',
    end: 'the Black Sea',
    waypoints: [
      [47.95, 8.5], // Donaueschingen
      [48.4, 9.99], // Ulm
      [49.01, 12.1], // Regensburg
      [48.21, 16.37], // Vienna
      [47.5, 19.04], // Budapest
      [44.79, 20.45], // Belgrade
      [44.63, 22.66], // Drobeta-Turnu Severin
      [43.85, 25.97], // Ruse
      [45.18, 28.8], // Tulcea
    ],
  },
  {
    id: 'ganges',
    name: 'Following the Ganges',
    end: 'the Bay of Bengal',
    waypoints: [
      [30.99, 78.94], // Gangotri
      [30.09, 78.27], // Rishikesh
      [26.45, 80.33], // Kanpur
      [25.44, 81.85], // Prayagraj
      [25.32, 83.01], // Varanasi
      [25.59, 85.14], // Patna
      [24.8, 87.93], // Farakka
      [22.57, 88.36], // Kolkata
      [21.72, 88.08], // Sagar Island
    ],
  },
  {
    id: 'mekong',
    name: 'Down the Mekong',
    end: 'the South China Sea',
    waypoints: [
      [22.01, 100.8], // Jinghong
      [19.89, 102.13], // Luang Prabang
      [17.97, 102.63], // Vientiane
      [15.12, 105.8], // Pakse
      [12.49, 106.02], // Kratie
      [11.56, 104.93], // Phnom Penh
      [10.03, 105.78], // Can Tho
    ],
  },
  {
    id: 'route66',
    name: 'Route 66',
    end: 'Santa Monica',
    waypoints: [
      [41.88, -87.63], // Chicago
      [38.63, -90.2], // St. Louis
      [37.08, -94.51], // Joplin
      [36.15, -95.99], // Tulsa
      [35.47, -97.52], // Oklahoma City
      [35.22, -101.83], // Amarillo
      [35.08, -106.65], // Albuquerque
      [35.2, -111.65], // Flagstaff
      [34.9, -117.02], // Barstow
      [34.01, -118.5], // Santa Monica
    ],
  },
  {
    id: 'silk-road',
    name: 'The Silk Road',
    end: 'Istanbul',
    waypoints: [
      [34.34, 108.94], // Xi'an
      [36.06, 103.83], // Lanzhou
      [40.14, 94.66], // Dunhuang
      [42.95, 89.19], // Turpan
      [39.47, 75.99], // Kashgar
      [39.65, 66.96], // Samarkand
      [39.77, 64.42], // Bukhara
      [37.6, 61.83], // Mary (Merv)
      [35.69, 51.39], // Tehran
      [38.08, 46.29], // Tabriz
      [39.9, 41.27], // Erzurum
      [39.93, 32.86], // Ankara
      [41.01, 28.88], // Istanbul
    ],
  },
  {
    id: 'trans-siberian',
    name: 'The Trans-Siberian',
    end: 'Vladivostok',
    waypoints: [
      [55.76, 37.62], // Moscow
      [56.33, 44.0], // Nizhny Novgorod
      [56.84, 60.61], // Yekaterinburg
      [54.99, 73.37], // Omsk
      [55.01, 82.93], // Novosibirsk
      [56.01, 92.87], // Krasnoyarsk
      [52.29, 104.28], // Irkutsk
      [51.83, 107.58], // Ulan-Ude
      [52.03, 113.5], // Chita
      [50.29, 127.53], // Blagoveshchensk
      [48.48, 135.08], // Khabarovsk
      [43.12, 131.89], // Vladivostok
    ],
  },
  {
    id: 'cape-to-cairo',
    name: 'Cape to Cairo',
    end: 'Cairo',
    waypoints: [
      [-33.92, 18.42], // Cape Town
      [-26.2, 28.05], // Johannesburg
      [-17.83, 31.05], // Harare
      [-15.39, 28.32], // Lusaka
      [-8.91, 33.46], // Mbeya
      [-3.39, 36.68], // Arusha
      [-1.29, 36.82], // Nairobi
      [9.03, 38.74], // Addis Ababa
      [15.5, 32.56], // Khartoum
      [24.09, 32.9], // Aswan
      [30.04, 31.24], // Cairo
    ],
  },
  {
    id: 'andes',
    name: 'Down the Andes to Patagonia',
    end: 'Ushuaia',
    waypoints: [
      [-0.18, -78.47], // Quito
      [-9.53, -77.53], // Huaraz
      [-13.53, -71.97], // Cusco
      [-16.49, -68.12], // La Paz
      [-24.78, -65.41], // Salta
      [-32.89, -68.83], // Mendoza
      [-41.13, -71.31], // Bariloche
      [-45.57, -72.07], // Coyhaique
      [-50.34, -72.27], // El Calafate
      [-54.8, -68.3], // Ushuaia
    ],
  },
  {
    id: 'stuart-highway',
    name: 'Across the Outback',
    end: 'Adelaide',
    waypoints: [
      [-12.58, 131.1], // Humpty Doo, outside Darwin
      [-14.47, 132.26], // Katherine
      [-19.65, 134.19], // Tennant Creek
      [-23.7, 133.88], // Alice Springs
      [-29.01, 134.75], // Coober Pedy
      [-32.49, 137.77], // Port Augusta
      [-34.93, 138.6], // Adelaide
    ],
  },
  {
    id: 'alaska-highway',
    name: 'Up the Alaska Highway',
    end: 'Fairbanks',
    waypoints: [
      [49.28, -123.12], // Vancouver
      [53.92, -122.75], // Prince George
      [55.76, -120.24], // Dawson Creek
      [58.81, -122.7], // Fort Nelson
      [60.07, -128.71], // Watson Lake
      [60.72, -135.06], // Whitehorse
      [63.34, -142.99], // Tok
      [64.84, -147.72], // Fairbanks
    ],
  },
  {
    id: 'scandinavia',
    name: 'To the North Cape',
    end: 'the North Cape',
    waypoints: [
      [55.64, 12.08], // Roskilde, outside Copenhagen
      [57.71, 11.97], // Gothenburg
      [59.91, 10.75], // Oslo
      [63.43, 10.4], // Trondheim
      [67.32, 14.56], // Bodø
      [68.4, 17.6], // Narvik
      [69.67, 19.16], // Tromsø
      [70.98, 25.97], // North Cape
    ],
  },
]
