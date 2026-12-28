# ADR-0001: Mapas Vectoriales de Navegación y Clustering Nativo de POIs en GPU

- **Estado:** Aceptado
- **Fecha:** 2026-12-09

## Contexto
El mapa principal (`MapScreen.tsx`) y el mapa de radar cercano (`ExploreScreen.tsx`) mostraban un lienzo gris vacío sin red viaria en modo nocturno (`World_Dark_Gray_Base`), arrancaban con zoom `5` mostrando toda la península y renderizaban hasta 35 `<MapLibreGL.PointAnnotation>` individuales apilados sobre Madrid, impidiendo leer calles y saturando la vista principal.

## Decisión
1. Usar estilos vectoriales completos con calles, rotondas, nombres de vías y edificios:
   - Estilo diurno (`day`): `https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json`.
   - Estilo nocturno (`dark`): `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`.
   - Mantener `hybrid`, `satellite` y `topo` sin capas `terrarium` DEM que degradan rendimiento en Android.
2. Centrar la cámara inicialmente en la ubicación GPS real o última conocida con zoom `13.5` (nivel ciudad/carretera).
3. Renderizar todos los POIs en `MapScreen.tsx` mediante un único `<MapLibreGL.ShapeSource id="locations-source" cluster={true} ...>` acompañado de `<MapLibreGL.CircleLayer>` y `<MapLibreGL.SymbolLayer>`, sustituyendo las listas de `PointAnnotation`.
4. **Mapa limpio por defecto (Filter-Driven POIs):** `activeFilterId` DEBE inicializarse en `'clean'` (`🗺️ Mapa Limpio`). En navegación libre en reposo no se muestran pines de POIs, radares ni alertas comunitarias saturando las vías; solo se muestran los servicios correspondientes cuando el usuario activa un filtro explícito o inicia conducción/navegación activa.

## Alternativas descartadas
- **Seguir usando Esri `World_Dark_Gray_Base` o tiles raster de OSM como vista principal:** Descartado porque en modo noche oculta calles secundarias y al rotar el mapa en 3D los textos raster se giran cabeza abajo o se pixelan.
- **Agrupación de marcadores en JavaScript en cada tick GPS:** Descartado por consumo de CPU/memoria en dispositivos móviles; MapLibre ejecuta el clustering en C++/GPU de forma nativa.

## Por qué
Un navegador comparable a Google Maps o Waze requiere lectura instantánea de vías, rótulos siempre orientados en modo 3D y cero solapamiento de pines en zonas densas sin sacrificar 60 fps.

## Reglas verificables en CI
- Prohibido referenciar `World_Dark_Gray_Base` en `src/screens/MapScreen.tsx` o `src/screens/ExploreScreen.tsx`.
- Prohibido renderizar `visibleLocations.map(` dentro de `<MapLibreGL.PointAnnotation>` en `src/screens/MapScreen.tsx`.
- `activeFilterId` en `src/screens/MapScreen.tsx` debe inicializarse en `'clean'` para mantener el mapa limpio por defecto.
