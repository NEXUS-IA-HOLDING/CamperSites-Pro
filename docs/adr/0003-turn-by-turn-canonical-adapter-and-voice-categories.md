# ADR-0003: Adaptador Canónico Turn-by-Turn, Voz TTS y Límite de Velocidad Dinámico

- **Estado:** Aceptado
- **Fecha:** 2026-12-09

## Contexto
Las rutas calculadas con Valhalla Truck (`maneuvers[]`) no tenían pasos `legs[0].steps` de OSRM, por lo que `TurnByTurnNavigationEngine` colapsaba la navegación a un único paso genérico sin giros. Además, `AudioAlertService.speak()` usaba por defecto la categoría `'ui'` (desactivada por defecto), silenciando toda la navegación por voz y radares, y `MapScreen.tsx` inicializaba `currentSpeedLimit` a `90` km/h fijos.

## Decisión
1. `TurnByTurnNavigationEngine.initializeRoute()` normaliza tanto el formato OSRM (`legs[0].steps`) como el formato Valhalla (`maneuvers[]` con `begin_shape_index`, `length`, `time` e instrucciones) a un modelo interno único de pasos.
2. El ETA restante se calcula sumando duraciones reales de los pasos pendientes más la fracción del paso actual (nunca dividiendo distancia total entre velocidad instantánea).
3. Todas las llamadas de voz en `TurnByTurnNavigationEngine.ts` deben pasar explícitamente la categoría `'nav'`, y todas las de `SectionRadarTracker.ts` y avisos viales deben pasar `'safety'`.
4. `currentSpeedLimit` en `MapScreen.tsx` es `number | null` (`null` por defecto) y solo muestra señal DGT o avisa de exceso cuando existe límite real de radar, tramo o metadato `maxspeed`.

## Alternativas descartadas
- **Activar `announceUiFeedback: true` globalmente:** Descartado porque inundaría al conductor con locuciones triviales de interfaz (tocar botones o alternar vistas) durante la conducción.
- **Mantener un límite por defecto de 90 km/h:** Descartado porque genera falsos avisos de exceso de velocidad cada pocos segundos en autovías de 120 km/h y falsa sensación de límite alto en zonas urbanas de 30 km/h.

## Por qué
Garantiza guiado giro a giro real con voz fiable, ETA estable en rotondas/semáforos y alertas de seguridad creíbles en carretera.

## Reglas verificables en CI
- Ninguna llamada a `AudioAlertService.speak(` en `TurnByTurnNavigationEngine.ts` o `SectionRadarTracker.ts` puede omitir la categoría `'nav'` / `'safety'`.
- Prohibido `useState(90)` para `currentSpeedLimit` en `MapScreen.tsx`.
