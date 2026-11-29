# Planificador libre y atlas regional

MARS+ abre en el globo. **Planificar recorrido** abre el mapa completo con opciones de imagen orbital, relieve y geología. Marca un punto de partida y un destino con dos clics o escribe las coordenadas. **Calcular recorrido** muestra la distancia, la fuente y la resolución de los datos. **Perfil de elevación** permite recorrer el perfil de la línea visible. Gale y Arcadia también tienen un atlas con imágenes ortorrectificadas, elevación, pendientes y unidades geológicas.

## Datos que usa el cálculo

| Cobertura | Fuente | Resultado |
| --- | --- | --- |
| Dos puntos en el mismo paquete detallado de Jezero | Capas locales en la cuadrícula de 2 m | Ida y vuelta, zona de trabajo y evaluación del escenario EVA. |
| Gale o Arcadia, dentro del recorte con datos válidos | DEM estéreo HiRISE proyectado a una cuadrícula de vista general | Trazado topográfico con su perfil. |
| Trayectos cortos donde se pueden leer los rangos del DEM | DEM global MOLA/HRSC del USGS, aproximadamente 200 m en el ecuador | Trazado topográfico con su perfil. |
| Resto de Marte | MOLA MEGDR, 16 píxeles por grado, aproximadamente 3,7 km en el ecuador | Trazado regional cuando la ventana de cálculo es admisible. Para saltos largos, polos o puntos en una misma celda, referencia de distancia y perfil. |

Las rutas topográficas usan la búsqueda A* existente en una ventana acotada del DEM, con un costo dependiente de la pendiente entre celdas. La elevación es la única variable de ese cálculo orbital. El arco de referencia sigue un círculo máximo. Las líneas cruzan la longitud 180° conservando la distancia corta. Solo Jezero usa el modelo de dunas, rocas, refugios, meteorología y radiación histórica para estudiar una EVA.

El PDS publica MOLA en una cuadrícula de 5760 × 2880. El exportador [build-world-terrain.py](../../pipeline/04-export/build-world-terrain.py) reorganiza las longitudes y divide el DEM de elevación en 18 bloques sin pérdida, con un SHA-256 por bloque y por producto original. La vista de relieve es una imagen derivada de esa misma cuadrícula. El producto de 200 m se consulta por rangos de bytes sin descargar el GeoTIFF completo. Si tarda demasiado o no devuelve el rango, se usa el MOLA publicado con MARS+. [NASA PDS · MOLA MEGDR](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html) · [USGS · MOLA/HRSC](https://astrogeology.usgs.gov/search/map/Mars/Topography/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendShade_Global_200mp_v2) · [USGS · geología global](https://pubs.usgs.gov/sim/3292/)

## Planificación en Jezero

1. Marca el **punto de partida** de la caminata. Si los dos puntos están dentro de otro paquete detallado de Jezero, la aplicación cambia de paquete y conserva los puntos. El botón del ejemplo usa Octavia E. Butler Landing como referencia histórica. En las opciones avanzadas se puede marcar un aterrizaje distinto.
2. Elige un objetivo documentado o marca un punto. La ficha muestra las unidades de lecho y superficie de la cartografía local cuando hay cobertura. La opción de muestreo se habilita para objetivos con muestras históricas documentadas en el catálogo del proyecto.
3. Pulsa **Calcular recorrido**. El algoritmo busca un espacio de trabajo en los alrededores del objetivo. Las dos direcciones se calculan por separado con el modelo existente. El trayecto de acceso desde el aterrizaje se informa aparte. Se aplican la ventana meteorológica, la dosis histórica y la política elegida de margen de regreso.
4. **Comparar objetivos** calcula una visita fotográfica a cada punto documentado en el sector desde el mismo refugio. Presenta primero las alternativas que cumplen el escenario y muestra el motivo cuando quedan descartadas. El archivo de escenario guarda los puntos, el tipo de actividad y la selección de datos.
5. En **Regreso de emergencia**, cambia la distancia recorrida para ver la ruta hacia el refugio elegido bajo las condiciones de polvo o partículas solares. La ida, la vuelta y el acceso terrestre disponible entran en el selector de perfil. Cada refugio usa su propio campo de retorno.

Las capas de candidatos aplican un cribado preliminar sobre todas las celdas de cada recuadro. Para el aterrizaje, el prototipo comprueba recuadros de 20 × 20 celdas, alrededor de 40 m de lado en la cuadrícula, con cobertura completa y al menos 95 % de celdas que cumplen pendiente ≤ 8°, rugosidad ≤ 0,30 m, fracción de duna grande ≤ 0,1 y la máscara existente de obstáculos. Para el refugio usa un recuadro de 6 × 6 celdas, pendiente ≤ 5°, rugosidad ≤ 0,20 m, la misma fracción de duna y 100 % de celdas según el filtro. El centro seleccionado también pasa el filtro. Son ventanas y umbrales exploratorios del proyecto. La aptitud de descenso y construcción requiere análisis específicos para la nave, el emplazamiento y la operación. [Zonas de exploración de NASA](https://ntrs.nasa.gov/citations/20160001040) · [Mapa de peligros de Jezero](https://www.jpl.nasa.gov/images/pia24167-jezeros-hazard-map/) · [Mapa fotogeológico de Stack et al.](https://doi.org/10.1007/s11214-020-00739-x)

## Atlas regional

| Región | Elevación original | Vista web | Productos |
| --- | --- | --- | --- |
| Gale, cauce invertido | 1,01 m/píxel | 8,3 × 13,3 m/píxel | DTEEC_009149_1750_009294_1750_U01 y PSP_009149_1750_RED_C_01_ORTHO. [NASA/JPL-Caltech/UArizona](https://www.uahirise.org/dtm/PSP_009149_1750) |
| Arcadia Planitia | 1,00 m/píxel | 7,9 × 9,2 m/píxel | DTEEC_060706_2195_060416_2195_A01 y ESP_060706_2195_RED_C_01_ORTHO. [NASA/JPL-Caltech/UArizona](https://www.uahirise.org/dtm/dtm.php?ID=ESP_060706_2195) |

Cada escena tiene relieve con escala de elevación, pendiente calculada en la cuadrícula de la vista, ortoimagen y geología global. La consulta en el mapa devuelve elevación, pendiente y unidad geológica de la celda. La escala de elevación usa los percentiles 1 y 99 para mejorar el contraste. Los valores consultados incluyen el intervalo completo del relieve disponible. Los vacíos del modelo estéreo permanecen transparentes y se indican al consultar. Los valores son estimaciones a la escala de la vista. [Tanaka et al., geología 1:20.000.000](https://pubs.usgs.gov/sim/3292/)

La escena de Arcadia está identificada en el catálogo como zona estudiada para SpaceX Starship. El enlace a SWIM permite consultar el indicio regional de hielo. Gale y Arcadia funcionan como áreas de reconocimiento. Las EVA calculadas y sus alertas usan los paquetes validados de Jezero. Extender ese cálculo necesita, para cada nueva región, datos locales sobre obstáculos, respaldo de los objetivos científicos y condiciones ambientales atribuibles. [NASA/JPL · SWIM](https://www.jpl.nasa.gov/images/pia26045-swim-map-shows-subsurface-water-ice-on-mars/)

## Reproducción y referencias

Descarga los cuatro archivos IMG y JP2 con los enlaces de la tabla. Ejecuta `python pipeline/04-export/build-regional-atlas.py CARPETA_PDS` desde Python de QGIS con GDAL, NumPy y Pillow. El catálogo resultante registra la proyección original, los productos, el tamaño de píxel y los SHA-256 de los originales y de los derivados. Las pruebas comprueban los dos paquetes del atlas, sus sumas de comprobación y la coherencia del regreso cuando cambia el refugio.

M.A.R.T.E. sirvió de referencia para encontrar las capas de NASA/USGS desde el mapa. Angarak remitió a la documentación de selección del sitio de Mars 2020. El código, los criterios exploratorios y el flujo se desarrollaron sobre MARS+ y los archivos originales publicados. [Demo de M.A.R.T.E.](https://joelmisaelprofessionaworks.github.io/M.A.R.T.E/) · [Ficha de Angarak](https://2020.spaceappschallenge.org/challenges/connect/can-you-hear-me-now/teams/angarak/)
