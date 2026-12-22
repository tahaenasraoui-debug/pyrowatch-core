import type { LookoutTower } from './types';

/**
 * Lookouts around the Dixie Fire. Positions are from firelookout.org (Mount Harkness: National
 * Register listing), each checked against the elevation tiles to within 100 m of a summit.
 */
export const LOOKOUTS: LookoutTower[] = [
  {
    id: 'harkness',
    name: 'Mount Harkness',
    latitude: 40.43111,
    longitude: -121.30167,
    elevationFt: 8046,
    // First satellite heat within 1.2 km. The National Park Service confirmed the loss on 6 August.
    burned: '2021-08-05'
  },
  { id: 'dyer', name: 'Dyer Mountain', latitude: 40.23905, longitude: -121.03275, elevationFt: 7474 },
  { id: 'hough', name: 'Mount Hough', latitude: 40.04432, longitude: -120.88643, elevationFt: 7232 },
  { id: 'red-rock', name: 'Red Rock', latitude: 40.29693, longitude: -120.70958, elevationFt: 7620 },
  { id: 'dixie-mountain', name: 'Dixie Mountain', latitude: 39.93882, longitude: -120.28536, elevationFt: 8327 },
  { id: 'sierra-buttes', name: 'Sierra Buttes', latitude: 39.59355, longitude: -120.64693, elevationFt: 8591 }
];
