import type { LookoutTower } from './types';

export const HISTORIC_LOOKOUT_TOWERS: LookoutTower[] = [
  {
    id: 'TWR-TAMALPAIS',
    name: 'East Peak Fire Lookout',
    region: 'Mount Tamalpais, Marin CA',
    latitude: 37.9235,
    longitude: -122.5965,
    elevationFt: 2571,
    established: 1934,
    status: 'ACTIVE_STAFFED'
  },
  {
    id: 'TWR-BUCK-ROCK',
    name: 'Buck Rock Lookout',
    region: 'Sequoia National Forest, CA',
    latitude: 36.7328,
    longitude: -118.8617,
    elevationFt: 8502,
    established: 1923,
    status: 'ACTIVE_STAFFED'
  },
  {
    id: 'TWR-BLACK-MTN',
    name: 'Black Mountain Lookout',
    region: 'San Diego County, CA',
    latitude: 33.155,
    longitude: -116.821,
    elevationFt: 4048,
    established: 1926,
    status: 'ACTIVE_STAFFED'
  },
  {
    id: 'TWR-DEVILS-HEAD',
    name: 'Devils Head Lookout',
    region: 'Pike National Forest, Colorado',
    latitude: 39.2589,
    longitude: -105.1011,
    elevationFt: 9748,
    established: 1912,
    status: 'HISTORIC_PRESERVED'
  },
  {
    id: 'TWR-SIERRA-BUTTES',
    name: 'Sierra Buttes Lookout',
    region: 'Tahoe National Forest, CA',
    latitude: 39.5936,
    longitude: -120.6403,
    elevationFt: 8591,
    established: 1915,
    status: 'HISTORIC_PRESERVED'
  },
  {
    id: 'TWR-PIC-DU-MIDI',
    name: 'Pic du Midi de Bigorre',
    region: 'Hautes-Pyrénées, France',
    latitude: 42.9369,
    longitude: 0.1411,
    elevationFt: 9439,
    established: 1882,
    status: 'AUTOMATED_OPTICAL'
  }
];
