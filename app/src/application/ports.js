// AI-assisted (Claude). Reviewed by the MARS+ team.
// Ports (contracts) used by the application layer. Implemented in infrastructure/.

/**
 * @typedef {object} SiteData
 * @property {object} params      model parameters (config/model-parameters.json)
 * @property {object} site        site configuration (points, stop targets, Trek layers)
 * @property {object} routes      official routes (runs at 1/2/5 m) + rover path
 * @property {object} stops       observation and sampling stops
 * @property {object} geology     GeoJSON FeatureCollection (Stack et al. 2020)
 * @property {boolean} [geologyUnavailable] the vector layer could not be loaded
 * @property {object|null} weather     hourly MEDA conditions per scenario
 * @property {object|null} radiation   RAD background, event and series
 * @property {object} overlays    overlay files and bounds
 * @property {object} terrainMeta terrain-2m.json
 */

/**
 * @typedef {object} SiteRepository
 * @property {() => Promise<SiteData>} loadSite
 * @property {() => Promise<object>} [loadTerrainMeta]
 * @property {() => Promise<ArrayBuffer>} loadTerrainBinary
 * @property {(path:string) => string} assetUrl
 */

/**
 * @typedef {{lon:number, lat:number}} LonLat
 * @typedef {object} RouteSolver
 * @property {(meta:object, buffer:ArrayBuffer, params:object) => Promise<void>} init
 * @property {(a:LonLat, b:LonLat) => Promise<{ok:true, stats:object, ms:number} | {ok:false, code:string}>} route
 * @property {(legs:{id:string, from:LonLat, to:LonLat}[], params:object) => Promise<{ok:boolean, legs?:Record<string,{timeMin:number}>}>} legs
 * @property {(coords:number[][]) => Promise<{ok:boolean, result?:object}>} validateTraverse
 * @property {(coords:number[][]) => Promise<{ok:boolean, coords?:number[][]}>} profileElevations
 * @property {(start:LonLat, stop:LonLat, options:object) => Promise<object>} compareRoutes
 * @property {(legs:{id:string, coords:number[][]}[]) => Promise<{ok:boolean, legs?:Record<string,{coords:number[][], cumMin:number[]}>}>} legTimeline
 * @property {() => Promise<object>} siteCandidates
 * @property {(home:LonLat, visibility:{habitatHeightM:number, crewEyeHeightM:number}, fieldId?:string) => Promise<{ok:boolean, ms?:number, visibleShare?:number}>} prepareReturn
 * @property {(points:LonLat[], fieldId?:string) => Promise<{ok:boolean, results?:{fast:object|null, dust:object|null}[]}>} returnsFrom
 * @property {(points:LonLat[], fieldId?:string) => Promise<{ok:boolean, results?:{fast:number|null, dust:number|null}[]}>} returnTimes
 * @property {(point:LonLat, radiusM:number, platformM:number) => Promise<object|null>} scienceWorkspace
 */

export {};
