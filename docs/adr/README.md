# Architectural Decision Records (ADRs) — CamperSites Pro

Este directorio contiene las decisiones de arquitectura vigentes en lenguaje natural. **Todo agente IA o desarrollador humano DEBE leer y respetar estos documentos antes de modificar mapas, navegación, seguridad o UI.**

Cada regla aquí documentada está protegida automáticamente por los tests de arquitectura en `__tests__/architectureRules.test.ts` y por el pipeline de CI (`.github/workflows/ci.yml`).

## Índice de ADRs

| ADR | Título | Estado | Regla clave |
| :--- | :--- | :--- | :--- |
| [ADR-0001](file:///Users/mrhardcore/Desktop/campersites-pro/CamperSites-Pro/docs/adr/0001-vector-maps-and-clustered-pois.md) | Mapas Vectoriales y Clustering Nativo de POIs | Aceptado | Prohibido `World_Dark_Gray_Base`; usar estilos vectoriales y `ShapeSource cluster={true}`. |
| [ADR-0002](file:///Users/mrhardcore/Desktop/campersites-pro/CamperSites-Pro/docs/adr/0002-multi-route-visualization-and-layer-order.md) | Visualización de 3 Rutas Simultáneas y Orden de Capas | Aceptado | Prohibido `belowLayerID` adelantado; `alt-routes-source` antes de `route-source`; hasta 3 corredores reales. |
| [ADR-0003](file:///Users/mrhardcore/Desktop/campersites-pro/CamperSites-Pro/docs/adr/0003-turn-by-turn-canonical-adapter-and-voice-categories.md) | Adaptador Turn-by-Turn Canónico y Categorías de Voz TTS | Aceptado | Soportar Valhalla y OSRM; pasar categoría `'nav'`/`'safety'` al TTS; límite de velocidad nunca fijo a `90`. |
| [ADR-0004](file:///Users/mrhardcore/Desktop/campersites-pro/CamperSites-Pro/docs/adr/0004-fail-closed-security-and-honest-ux.md) | Seguridad Fail-Closed y Experiencia Honesta | Aceptado | `verifyAdminAccess()` fail-closed; cero secretos/IBAN/códigos VIP en cliente; SOS 112 real. |
| [ADR-0005](file:///Users/mrhardcore/Desktop/campersites-pro/CamperSites-Pro/docs/adr/0005-mobile-ui-stability-safe-area-and-modal-hygiene.md) | Estabilidad UI Móvil, SafeArea e Higiene de Modales | Aceptado | Cero `<Modal>` anidados; `useSafeAreaInsets`; cabeceras estables; iconos validados en glyphmap. |

## Convención obligatoria para nuevos cambios
1. Si introduces una nueva decisión arquitectónica o cambias una existente, añade o actualiza un ADR con las secciones: **Contexto**, **Decisión**, **Alternativas descartadas** y **Por qué**.
2. Ejecuta `npm run ci` (`typecheck`, `lint`, `test:arch` y `test`) antes de dar cualquier cambio por terminado.
