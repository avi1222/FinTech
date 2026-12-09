// Simplified GeoJSON outline of India & key operational regions for offline/tile-error vector fallback
export const INDIA_STATES_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'India Outline', region: 'NATIONAL' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [68.2, 23.6], [70.5, 24.5], [71.0, 26.8], [73.8, 29.8], [74.6, 32.5],
            [77.5, 35.4], [79.5, 32.8], [81.0, 30.2], [84.5, 27.6], [88.2, 27.9],
            [92.5, 27.8], [96.5, 28.2], [95.0, 24.5], [92.8, 22.0], [89.0, 21.8],
            [86.9, 20.5], [84.8, 19.2], [82.2, 16.6], [80.2, 13.1], [79.8, 10.3],
            [77.5, 8.1], [76.2, 9.9], [74.8, 12.9], [73.4, 15.8], [72.8, 19.0],
            [72.2, 21.2], [69.0, 22.4], [68.2, 23.6],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Maharashtra', region: 'WEST' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [72.6, 20.2], [74.2, 21.6], [77.5, 21.5], [80.4, 21.2], [80.1, 18.9],
            [77.8, 17.9], [75.8, 17.2], [74.1, 15.9], [73.2, 16.5], [72.8, 19.0],
            [72.6, 20.2],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Gujarat', region: 'WEST' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [68.2, 23.6], [71.2, 24.6], [73.8, 24.2], [74.4, 22.6], [72.9, 20.4],
            [72.1, 21.4], [69.4, 22.2], [68.2, 23.6],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Karnataka', region: 'SOUTH' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [74.1, 15.9], [75.8, 17.2], [77.5, 17.8], [78.4, 14.5], [77.6, 12.2],
            [76.4, 11.7], [74.8, 12.8], [74.1, 15.9],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Tamil Nadu', region: 'SOUTH' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [76.4, 11.7], [77.6, 12.2], [78.5, 13.4], [80.3, 13.2], [79.8, 10.3],
            [77.5, 8.1], [76.9, 10.2], [76.4, 11.7],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Delhi NCR', region: 'NORTH' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [76.7, 28.9], [77.4, 28.9], [77.5, 28.3], [76.7, 28.3], [76.7, 28.9],
          ],
        ],
      },
    },
  ],
};
