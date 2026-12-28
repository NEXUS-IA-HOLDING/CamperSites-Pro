---
name: cero-deuda-tecnica
description: >-
  Skill activa de auditoría continua en tiempo real para analizar cada archivo creado o modificado
  antes y después de escribirlo, evitando deuda técnica, violaciones de ADRs, fugas de seguridad,
  errores de tipado o regresiones de UX móvil.
---

# Skill: Guardián Cero Deuda Técnica (Auditoría Continua)

Esta skill actúa como filtro obligatorio de ingeniería cada vez que un agente IA o desarrollador crea, edita o refactoriza un archivo en **CamperSites Pro**. Su objetivo es que **ningún cambio entre al repositorio con deuda técnica ni rompa una decisión arquitectónica**.

---

## Fase 1: Lectura Previa de ADRs (Antes de Editar)

1. Consulta [docs/adr/README.md](../../../docs/adr/README.md) e identifica los ADRs aplicables al área que vas a tocar:
   - **Mapas, POIs y filtros:** [ADR-0001](../../../docs/adr/0001-vector-maps-and-clustered-pois.md)
   - **Rutas simultáneas y orden de capas MapLibre:** [ADR-0002](../../../docs/adr/0002-multi-route-visualization-and-layer-order.md)
   - **Navegación Turn-by-Turn, voz TTS y velocidad:** [ADR-0003](../../../docs/adr/0003-turn-by-turn-canonical-adapter-and-voice-categories.md)
   - **Seguridad *fail-closed* y honestidad de UX:** [ADR-0004](../../../docs/adr/0004-fail-closed-security-and-honest-ux.md)
   - **Estabilidad UI móvil, SafeArea, modales e iconos:** [ADR-0005](../../../docs/adr/0005-mobile-ui-stability-safe-area-and-modal-hygiene.md)
2. Si necesitas tomar una nueva decisión arquitectónica o modificar una existente:
   - Documenta un nuevo ADR o actualiza el correspondiente con las secciones obligatorias: `## Contexto`, `## Decisión`, `## Alternativas descartadas` y `## Por qué`.
   - Añade su regla verificable en [__tests__/architectureRules.test.ts](../../../__tests__/architectureRules.test.ts).

---

## Fase 2: Radar de Deuda en Tiempo Real (Archivo por Archivo)

Antes de cerrar la creación o edición de **cualquier** `.ts` o `.tsx`, verifica estos 5 bloques:

### 1. TypeScript y Runtime React Native / Hermes
- **Cero errores de tipos:** nada de `tsc` rotos ni supresiones `@ts-ignore` injustificadas.
- **Sin APIs exclusivas de Node.js en `src/`:** prohibido `Buffer` o `NodeJS.Timeout` (usa `ReturnType<typeof setTimeout>` y codificación JS pura).
- **Guardas de entorno:** cualquier acceso a `performance.now()` debe estar protegido ante entornos RN sin polyfill.
- **Limpieza de recursos y closures:** todo `setTimeout`, `setInterval`, `watchPosition` o suscripción debe limpiarse en el `return` de `useEffect`, y los callbacks dentro de `BackgroundTimer` / GPS deben leer `useRef` sincronizados (nunca closures obsoletas).

### 2. MapLibre, Capas y Mapa Limpio
- **Estilos vectoriales:** usar CARTO (`voyager-gl-style` en día y `dark-matter-gl-style` en noche). Prohibido `World_Dark_Gray_Base` o `terrarium` DEM.
- **Mapa limpio por defecto (Filter-Driven):** `activeFilterId` debe arrancar en `'clean'`. En reposo no se satura el mapa con pines ni radares; solo se dibujan cuando el usuario activa un filtro o inicia conducción/navegación.
- **Clustering en GPU:** todos los POIs en `MapScreen` van en `<MapLibreGL.ShapeSource id="locations-source" cluster={true}>` + `CircleLayer` / `SymbolLayer`. Prohibido `visibleLocations.map(` en `PointAnnotation`.
- **Orden estricto de capas de rutas:** nunca usar `belowLayerID` hacia capas aún no montadas; `alt-routes-source` siempre antes de `route-source`.

### 3. UI Móvil, SafeArea y UX Fluida
- **Cero `<Modal>` anidados** dentro de `src/components/`.
- **Márgenes seguros:** usar `useSafeAreaInsets()` para evitar choques con notch, Dynamic Island o barra de gestos Android.
- **Ventanas emergentes manejables:** las tarjetas y sheets sobre el mapa (`cleanDestinationCard`, `CockpitLocationDetailSheet`, `MarkedPointDetailSheet`) deben incluir barra táctil arrastrable (`PanResponder`) para poder **moverlas y minimizarlas**.
- **Cabeceras estables:** nunca usar `ListHeaderComponent={renderFn}` en `FlatList`; pasar un elemento memoizado/externo para no perder foco de teclado.
- **Iconos verificados:** todo `<Icon name="..." />` o `icon: '...'` en `MaterialCommunityIcons` debe existir literalmente en `MaterialCommunityIcons.json`.

### 4. Navegación y Seguridad
- **Categorías TTS explícitas:** `TurnByTurnNavigationEngine` y `SectionRadarTracker` deben pasar `'nav'` o `'safety'` en cada `AudioAlertService.speak(...)`.
- **Velocidad dinámica:** prohibido fijar `currentSpeedLimit` a `90` por defecto (`useState<number | null>(null)`).
- **Seguridad *fail-closed*:** `verifyAdminAccess()` siempre deniega por defecto ante duda o error (`authorized: false`). Prohibido dejar secretos, IBANs reales o códigos VIP (`FAMILIA-VIP`) en el cliente.

### 5. Higiene del Diff y Sincronización de Release
- **Código sin duplicación:** reutiliza helpers/servicios existentes en lugar de copiar bloques.
- **Sin archivos sensibles:** jamás añadas `.env*` o `.keystore` a Git.
- **Checklist detallada:** consulta [checklist-auditoria.md](./references/checklist-auditoria.md).

---

## Fase 3: Compuerta Automática Obligatoria (CI Local)

Ningún cambio queda validado hasta ejecutar en la raíz del proyecto:

```bash
npm run ci
```

Este comando ejecuta secuencialmente:
1. `npm run typecheck` (`npx tsc --noEmit`)
2. `npm run lint` (`npx eslint "src/**/*.{ts,tsx}" "__tests__/**/*.{ts,tsx}" --quiet`)
3. `npm test` (incluyendo los tests de arquitectura de [__tests__/architectureRules.test.ts](../../../__tests__/architectureRules.test.ts))

Si alguno falla, **corrige la causa raíz de inmediato** y vuelve a ejecutar `npm run ci` hasta obtener **100% PASS**.
