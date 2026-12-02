# Attribution and licenses

## Imagery and data
| Item | Credit | Terms |
|---|---|---|
| HiRISE imagery (Mars Trek tiles and USGS orthomosaic) | NASA/JPL-Caltech/University of Arizona; mosaics by USGS Astrogeology | NASA/USGS public domain; credit requested |
| HiRISE DTM mosaic (Mars 2020 TRN) | USGS Astrogeology / NASA | Public domain (USGS) |
| CRISM CAR, scene FRT00005C5E, 2007-05-19 | NASA/MRO, CRISM Science Team led by JHU/APL, Murchie and Hash, NASA PDS Geosciences, [MTRDR archive](https://doi.org/10.17189/2bd6-cs64) | Public PDS data |
| Global CTX Mosaic V01 | NASA/JPL/MSSS and Dickson et al., Caltech Murray Lab, streamed by Esri | [Caltech terms and mosaic description](https://murray-lab.caltech.edu/CTX/) |
| Global MOLA/HRSC blended DEM v2 (relief and derived slope) | USGS, NASA MGS/MOLA, ESA Mars Express/HRSC, streamed by Esri | [Elevation service and product metadata](https://astro.arcgis.com/arcgis/rest/services/OnMars/MDEM200M/ImageServer) |
| LERC JavaScript decoder 3.0.0 | Esri and contributors | [Apache License 2.0](app/assets/vendor/lerc/LICENSE), [source](https://github.com/Esri/lerc) |
| CTX and THEMIS tiles | NASA/JPL/MSSS; NASA/JPL/Arizona State University, via Mars Trek | NASA public domain; credit requested |
| MEDA derived data | NASA/JPL-Caltech, CAB (INTA-CSIC), MEDA team; NASA PDS Atmospheres | PDS public data |
| RAD RDR | NASA/JPL-Caltech/SwRI; NASA PDS PPI | PDS public data |
| Perseverance traverse and waypoints | NASA/JPL-Caltech (MMGIS) | NASA public data |
| Photogeologic map of the Perseverance field site | Stack et al. 2020, Space Sci. Rev. | CC BY 4.0 |
| Perseverance raw images | NASA/JPL-Caltech | NASA public data; credit "NASA/JPL-Caltech" |
| Viking MDIM 2.1 colour mosaic (globe) | NASA/JPL/USGS, via Mars Trek | NASA/USGS public domain; credit requested |
| MOLA MEGDR elevation (globe) | NASA Mars Global Surveyor, MOLA team; NASA PDS Geosciences | PDS public data |
| Geologic Map of Mars, SIM 3292 (globe) | Tanaka et al. 2014, USGS for NASA | USGS public domain |
| Star field (globe background) | NASA Goddard Scientific Visualization Studio; ESA/Gaia/DPAC | NASA SVS; credit requested |
| Column dust optical depth maps, MY24–MY36 (globe dust layer) | Montabone et al. 2015, Icarus 251; Montabone et al. 2020, JGR Planets (LMD Mars dust climatology) | **CC BY-SA 3.0**: `app/data/dust/cdod-*.u8.gz` are a derived work under the same license (seasonal means, 30° Ls bins) |
| Mars Dust Activity Database v1.1, MY28–MY32 (storm frequency) | Battalio & Wang 2021, Icarus 354; Zenodo doi:10.5281/zenodo.7480334 | CC BY 4.0 |
| Mastcam-Z 880 nm optical depth at Jezero (dust alert) | M. Lemmon, Mendeley Data doi:10.17632/gktjp9jptb.2 (marked PRELIMINARY by its author) | CC BY 4.0 |

[Leaflet 1.9.4](https://leafletjs.com/) is bundled locally for offline maps under the [BSD 2-Clause License](app/assets/vendor/leaflet/LICENSE).

## Globe and logo
- **3D globe:** built by the MARS+ team with AI assistance; integrated into the app by Claude.
- **MARS+ logo:** an **AI-generated image**. It is published with a visible "AI-generated image" label, as the Space Apps rules require.

## Software and fonts
| Item | License |
|---|---|
| Leaflet 1.9.4 | BSD-2-Clause |
| IBM Plex Sans, IBM Plex Mono | SIL Open Font License 1.1 |

## Branding
MARS+ does **not** use NASA insignia, logotypes or mission logos. "NASA" is mentioned only factually, to credit data sources.

The optional Jezero CRISM layer uses the unmodified [CAR browse PNG](https://pds-geosciences.wustl.edu/mro/mro-m-crism-5-rdr-mptargeted-v1/mrocr_4001/browse/2007/2007_139/frt00005c5e/frt00005c5e_07_brcarj_mtr3.png), including its transparency mask. The displayed bounds come from the outer pixel edges and equirectangular projection in its [PDS4 label](https://pds-geosciences.wustl.edu/mro/mro-m-crism-5-rdr-mptargeted-v1/mrocr_4001/browse/2007/2007_139/frt00005c5e/frt00005c5e_07_brcarj_mtr3.xml). CAR combines D2300, BD2500_2 and BD1900_2. The colors guide interpretation of orbital signatures and are independent of walking cost. Local PNG SHA-256 is `6505c7835894cc20ba6425656037def7baac9d8793c5ed74a55d58308db1a51d`.

## AI assistance
Source files marked `AI-assisted (Claude). Reviewed by the MARS+ team.` were written with the help of Claude (Anthropic). See README → "AI assistance".
