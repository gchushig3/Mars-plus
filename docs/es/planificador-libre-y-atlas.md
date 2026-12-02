# Planificador libre y atlas regional

MARS+ empieza con **Elige una zona**. En el globo, abre **Capas de Marte** y alterna entre imagen orbital, elevación, pendiente, geología y polvo histórico. Los marcadores dorados indican sectores con mapas de mayor detalle. Puedes revisar uno de esos sectores, elegir en **Buscar una zona** o tocar cualquier punto visible de Marte. **Usar centro de la vista** permite elegir la posición bajo la mira. El **Mapa 2D** ofrece la misma selección de zona con capas de terreno y geología.

Con **Abrir zona en el mapa**, el mapa se acerca al sector y muestra la fase **Define la caminata**. En Jezero aparecen los objetivos documentados y las capas locales de terreno, ciencia y candidatos de refugio o aterrizaje. En Gale y Arcadia, la imagen y el relieve o la pendiente muestran el recorte HiRISE si la capa correspondiente está activa. Selecciona el punto de partida y el destino con dos clics o escribe sus coordenadas. **Calcular recorrido** muestra distancia, fuente y resolución. **Perfil de elevación** sigue la ruta calculada.

## Del planeta al terreno

En **¿Qué quieres evaluar?** elige aterrizaje, base, investigación o regreso. El globo abre la capa correspondiente. Al tocar un punto obtienes su elevación, pendiente regional y unidad geológica. **Guardar como punto de comparación** permite contrastar dos lugares con la misma malla de referencia. En Jezero, abrir la zona desde aterrizaje o base activa las huellas candidatas del filtro local. Una base tripulada requeriría estudios específicos de suelo, hielo accesible, energía y comunicaciones. [NASA · zonas de exploración humana](https://ntrs.nasa.gov/citations/20160001040) · [NASA · cartografía SWIM](https://www.nasa.gov/solar-system/planets/mars/nasa-is-locating-ice-on-mars-with-this-new-map/)

| Lectura | Interpretación |
| --- | --- |
| Vista | Distancia horizontal por píxel de pantalla en el centro. Depende de la cámara y, en la vista plana, de la latitud. |
| Capa | Paso norte-sur de la imagen o malla visible en el centro. Al alcanzar el detalle de origen, aumentar el zoom amplía el mismo terreno. |
| Cuadrícula del recorrido | Paso del modelo de elevación empleado para trazar la ruta. Aparece junto al resultado y puede diferir de la imagen de fondo. |

La óptica cambia del mosaico Viking en color a imágenes CTX en gris. CTX V01 cubre el 99,5 % de Marte entre 88° S y 88° N y su producto está muestreado a 5 m/píxel. MARS+ solicita la vecindad visible y conserva Viking cuando el servicio no entrega una tesela. Una tesela recibida puede contener huecos propios del mosaico. Geología y polvo mantienen su escala documental al ampliar. [Caltech · mosaico CTX V01 y trazabilidad](https://murray-lab.caltech.edu/CTX/)

El relieve y la pendiente cambian de MOLA general al DEM combinado MOLA/HRSC v2, con cuadrícula de origen de 200 m. El servidor publica diferentes niveles de detalle. El lector interpola el centro entre cuatro vértices válidos y calcula la pendiente con diferencias de altura este-oeste y norte-sur. La visualización de detalle se limita a latitudes menores de 88° en valor absoluto. El color del relieve incluye sombreado ilustrativo. La ficha del punto conserva la cuadrícula regional MOLA para comparar lugares con una base común. [USGS, NASA y ESA · servicio de elevación](https://astro.arcgis.com/arcgis/rest/services/OnMars/MDEM200M/ImageServer)

## Simulacro de regreso en Jezero

En **Regreso de emergencia → Simulacro de regreso**, indica la distancia recorrida y su incertidumbre a lo largo del itinerario. El simulacro evalúa las celdas que cruza ese intervalo y toma el tiempo de vuelta más alto entre las posiciones evaluadas. Suma el tiempo de ingreso al refugio y resta ese total y la reserva del tiempo disponible del traje. La posición marcada muestra la ruta asociada a esa ubicación. La opción de marcha lenta aumenta el tiempo estimado. La incertidumbre transversal, el estado real del traje y el bloqueo de caminos quedan fuera de este ejercicio. [NASA · Concepto de operaciones de EVA](https://ntrs.nasa.gov/citations/20240011450)

Para practicar con la conexión cortada, abre **Guardar Jezero para usar sin conexión** mientras tengas internet y espera la confirmación. En ese mismo navegador puedes recargar la página y usar el relieve, las rutas y los escenarios almacenados para Issole y Rimplas. Las teselas remotas de detalle y las fuentes externas requieren conexión. Los tiempos y escenarios son para entrenamiento. La prueba de campo con tripulación y equipo representativos sigue pendiente.

## Regreso desde el camino

En un recorrido orbital resuelto sobre terreno, la vuelta al refugio se calcula con otra búsqueda sobre el mismo modelo, invirtiendo origen y destino. Para probar una interrupción, mueve **Posición en la ida** y pulsa **Calcular regreso desde aquí**. El marcador indica el vértice más cercano por distancia recorrida. La ficha muestra su distancia efectiva desde la salida y el trayecto calculado hasta el refugio. En recorridos de referencia, la aplicación solo informa la distancia geométrica de ida y vuelta.

En Jezero, la simulación local añade obstáculos y escenarios históricos de polvo y partículas solares. En otras zonas, la vuelta por relieve permite comparar distancias sin estimar el efecto sanitario de una alerta. El principio de reservar capacidad para volver se inspira en la planificación lunar. Los umbrales y velocidades del proyecto corresponden a sus propios escenarios. [NASA · planificación de caminatas de Artemis](https://ntrs.nasa.gov/citations/20250006988)

## Comparación de sectores y recorridos

**Comparar datos de las zonas** muestra la cobertura, la resolución, la procedencia y el tipo de análisis disponible. Al elegir origen y destino, el planificador actualiza la cobertura indicada en cada punto. La huella de datos se mantiene visible en el mapa del sector.

En el sector Issole, **Añadir paradas científicas** permite elegir hasta dos destinos documentados de fotografía. El botón **Probar Sid, Rochette e Issole** usa Octavia E. Butler Landing como refugio de referencia y compara las paradas adicionales primero, el destino principal primero y el recorrido directo. Cada orden recalcula espacio de trabajo, marcha, tareas y contingencia. El orden inicial se elige entre los planes que cumplen la política vigente, dando preferencia a más paradas y luego al menor tiempo. También se pueden abrir los recorridos que exceden el presupuesto y ver por qué.

El resultado muestra el margen normal y el de polvo como la diferencia entre el límite seleccionado y el máximo tiempo estimado para volver. **Ver punto crítico** sitúa el cursor de contingencia en esa posición. El intervalo de marcha compara los ritmos rápido y lento sobre el mismo trazado. Los resultados representan el escenario histórico y sus supuestos.

## Criterios de exploración y de una EVA

| Decisión | Referencia NASA | Aplicación en MARS+ |
| --- | --- | --- |
| Elegir una región | El taller marciano Landing Site/Exploration Zone recopiló propuestas de zonas con valor científico, recursos y condiciones para aterrizar y operar. MarsGIS reúne sus zonas y regiones de interés. | Las capas planetarias permiten comparar regiones. Los marcadores señalan dónde hay datos de mayor detalle en el proyecto. |
| Preparar estaciones y tareas | En el proceso de Artemis, ciencia identifica objetivos y operaciones traduce puntos de interés en estaciones, actividades y rutas que cumplen las restricciones de la tripulación. | En Jezero se pueden elegir objetivos con evidencia documentada. El refugio y la parada se usan para calcular ambas direcciones. |
| Comprobar la caminata y el regreso | El mapa de EVA de Artemis incluye estaciones, recorridos previstos y regreso de contingencia. Sus productos incluyen tiempo, distancia al módulo y elevación. | El mapa local combina imagen, pendiente, esfuerzo, clases de terreno y geología. El modelo de Jezero compara tiempo, condiciones ambientales, dosis histórica y margen de regreso. |

Fuentes de este orden de trabajo. [NASA LaRC · MarsGIS](https://software.nasa.gov/software/LAR-19183-1) · [NASA · desarrollo de EVA para Artemis](https://ntrs.nasa.gov/citations/20250006063) · [NASA · productos operativos y regreso de EVA](https://ntrs.nasa.gov/citations/20240002135)

La vista general de pendiente orbital deriva del DEM MOLA a 16 píxeles por grado (~3,7 km en el ecuador). Se calcula con diferencias centrales, corrigiendo el espaciamiento este-oeste por latitud. La imagen conserva el máximo de cada bloque de 3 × 3 celdas y marca las latitudes mayores de 88° con el color de falta de datos. Los intervalos de la leyenda son de visualización. La cartografía geológica global de USGS está a escala 1:20 000 000. Ambos productos sirven para reconocer grandes rasgos. Las estimaciones de obstáculos y regreso requieren cobertura detallada. [NASA PDS · MOLA](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html) · [USGS · geología global](https://pubs.usgs.gov/sim/3292/)

La selección de un sitio tripulado también depende de la nave, comunicaciones, iluminación y operaciones de superficie. Los candidatos cartográficos de Jezero filtran terreno en ventanas locales y se interpretan como sitios para revisar. [NASA · criterios publicados para regiones candidatas de Artemis](https://www.nasa.gov/news-release/nasa-provides-update-on-artemis-iii-moon-landing-regions/)

## Datos que usa el cálculo

| Cobertura | Fuente | Resultado |
| --- | --- | --- |
| Dos puntos en el mismo paquete detallado de Jezero | Capas locales en la cuadrícula de 2 m | Ida y vuelta, zona de trabajo y evaluación del escenario EVA. |
| Gale o Arcadia, dentro del recorte con datos válidos | DEM estéreo HiRISE proyectado a una cuadrícula de vista general | Trazado topográfico con su perfil. |
| Trayectos cortos donde se pueden leer los rangos del DEM | DEM global MOLA/HRSC del USGS, aproximadamente 200 m en el ecuador | Trazado topográfico con su perfil. |
| Resto de Marte | MOLA MEGDR, 16 píxeles por grado, aproximadamente 3,7 km en el ecuador | Trazado regional cuando la ventana de cálculo es admisible. Para saltos largos, polos o puntos en una misma celda, referencia de distancia y perfil. |

Las rutas topográficas usan la búsqueda A* existente en una ventana acotada del DEM, con un costo dependiente de la pendiente entre celdas. La elevación es la única variable de ese cálculo orbital. El arco de referencia sigue un círculo máximo. Las líneas cruzan la longitud 180° conservando la distancia corta. Solo Jezero usa el modelo de dunas, rocas, refugios, meteorología y radiación histórica para estudiar una EVA.

El PDS publica MOLA en una cuadrícula de 5760 × 2880. El exportador [build-world-terrain.py](../../pipeline/04-export/build-world-terrain.py) reorganiza las longitudes y divide el DEM de elevación en 18 bloques sin pérdida, con un SHA-256 por bloque y por producto original. La vista de relieve es una imagen derivada de esa misma cuadrícula. El producto de 200 m se consulta para distancias geodésicas de hasta 8 km, con límites de ventana y de tiempo. Las ventanas altas agrupan filas en rangos para reducir solicitudes. El resultado informa si se recurrió a MOLA por alcance, falta de datos o fallo del proveedor. [NASA PDS · MOLA MEGDR](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html) · [USGS · MOLA/HRSC](https://astrogeology.usgs.gov/search/map/Mars/Topography/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendShade_Global_200mp_v2) · [USGS · geología global](https://pubs.usgs.gov/sim/3292/)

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
