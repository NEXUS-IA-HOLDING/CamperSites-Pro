# ADR-0005: Estabilidad de UI Móvil, SafeArea e Higiene de Modales e Iconos

- **Estado:** Aceptado
- **Fecha:** 2026-12-09

## Contexto
En dispositivos móviles reales se producían cuelgues por modales nativos `<Modal>` anidados dentro de otro `<Modal>`, pérdida de foco del teclado al escribir en `ExploreScreen` (por recrear `ListHeaderComponent` como función inestable), solapamiento del `TabBar` flotante sobre fichas de destino y listas, y cajas `[?]` por usar nombres de iconos inexistentes en `MaterialCommunityIcons`.

## Decisión
1. **Cero `<Modal>` anidados:** Toda vista secundaria dentro de un modal (selector de área, simulador de anuncio, catálogo desde dimensiones) debe renderizarse como overlay absoluto interno o desacoplarse como modal hermano excluyente.
2. **Cabeceras estables:** Los campos `<TextInput>` en pantallas con `FlatList` deben permanecer fuera de callbacks `ListHeaderComponent` inestables para no desmontarse en cada pulsación.
3. **SafeArea y pila HUD secuencial:** Todas las pantallas y la barra de pestañas consumen `useSafeAreaInsets()`; los HUD superiores del mapa se apilan en un único contenedor flex vertical (`topHudStack`) y el `TabBar` se oculta durante navegación o fichas de destino.
4. **Iconografía verificada:** Todo nombre literal de icono usado con `MaterialCommunityIcons` debe existir en el glyphmap oficial de `react-native-vector-icons`.

## Alternativas descartadas
- **Ajustar márgenes `top` absolutos a mano por componente:** Descartado porque cada nuevo banner (simulación, carril, radar de tramo, sin GPS) volvía a pisar al anterior en distintas resoluciones de pantalla.

## Por qué
Evita bloqueos irreversibles en iOS/Android, asegura que el usuario pueda escribir en el buscador sin cierres de teclado y elimina defectos visuales antes de empaquetar cada release.

## Reglas verificables en CI
- Prohibido anidar `<Modal` dentro de `<Modal` en `src/components/`.
- Todos los nombres literales de iconos `MaterialCommunityIcons` en `src/` deben existir en `MaterialCommunityIcons.json`.
- `ExploreScreen.tsx` no puede usar un callback inestable en `ListHeaderComponent` que contenga `<TextInput>`.
