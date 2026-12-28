# ADR-0002: Visualización Simultánea de 3 Rutas en el Mapa y Orden Estricto de Capas

- **Estado:** Aceptado
- **Fecha:** 2026-12-09

## Contexto
Al seleccionar un destino, las 3 rutas alternativas no se dibujaban en el mapa o se mostraban incompletas:
1. `<MapLibreGL.LineLayer>` usaba `belowLayerID="alt-routes-core"` / `belowLayerID="route-core"` antes de que la capa referenciada existiera en el árbol nativo de MapLibre, provocando fallos silenciosos de inserción.
2. `calculateRoutes` solo calculaba una ruta principal o descartaba corredores distintos por similitud numérica.
3. `fitBounds` encuadraba únicamente la ruta elegida y los globos de tiempo se apilaban en el mismo punto medio (`midIdx`).

## Decisión
1. Calcular en paralelo hasta **3 corredores reales y distintos** (Valhalla Truck con `alternates: 2`, Valhalla sin peajes, Valhalla escénica con `avoidHighways: true`, OSRM `alternatives=3` y OSRM `exclude=toll`), deduplicando por geometría y distancia/tiempo.
2. Declarar las capas MapLibre en estricto orden JSX de abajo hacia arriba (`alt-routes-source` antes que `route-source`, y dentro de cada uno `casing` antes que `core`) **sin usar `belowLayerID`**.
3. Ejecutar `fitBounds` sobre el bounding box conjunto de todas las rutas calculadas y situar los globos interactivos (`routeMapBadges`) de las 3 rutas en sus puntos de máxima divergencia geométrica.

## Alternativas descartadas
- **Generar rutas alternativas sintéticas desviando un punto medio perpendicular:** Descartado porque trazaba desvíos absurdos por el mar o caminos sin salida y engañaba al conductor sobre peajes reales.
- **Usar `belowLayerID` entre hermanos dentro de `ShapeSource`:** Descartado porque el puente nativo de MapLibre React Native monta los hijos secuencialmente y falla si el `id` destino todavía no existe.

## Por qué
El usuario debe ver de un vistazo por dónde discurren las 3 opciones (rápida, sin peajes, escénica/gálibo seguro), comparar tiempos en globos que no se pisen y tocar cualquiera de ellas directamente en el mapa o en el selector inferior.

## Reglas verificables en CI
- Prohibido `belowLayerID="alt-routes-core"` y `belowLayerID="route-core"` en `src/screens/MapScreen.tsx`.
- `alt-routes-source` debe declararse en JSX antes que `route-source`.
