# ADR-0004: Seguridad Fail-Closed y Experiencia de Usuario Honesta

- **Estado:** Aceptado
- **Fecha:** 2026-12-09

## Contexto
Existían puertas traseras heredadas de pruebas en el código cliente: `AdminService.verifyAdminAccess()` devolvía `authorized: true` sin sesión, `AdminService.ts` contenía un IBAN personal y contraseñas en texto plano, `AuthScreen.tsx` comparaba `referralCode === ''` otorgando rol admin al registrarse sin código, `ProfileScreen.tsx` mostraba chips públicos de códigos VIP, y varios modales simulaban pagos confirmados, descargas offline de cientos de MB o lecturas de TPMS/inclinómetro mediante `Math.random()`.

## Decisión
1. `AdminService.verifyAdminAccess()` debe ser estrictamente **fail-closed** (`{ authorized: false }` salvo sesión o hash criptográfico verificado).
2. Cero secretos, IBAN personales, correos privados, contraseñas en claro o chips de códigos VIP promocionales en el código fuente cliente (`src/`).
3. Ningún botón de seguridad o hardware puede simular datos falsos como reales:
   - `OvernightSleepModeModal` usa formato dinámico N/S/E/W y marcación real `tel:112`.
   - `CamperLevelerModal` y `VehicleTelemetryModal` operan honestamente como referencia/registro manual cuando no hay sensores Hardware/OBD conectados.
   - `CamperBookingModal` presenta solicitudes de pre-reserva sin simular cobros ni emitir PINs falsos.
   - `OfflineSpotVaultService` solo incluye coordenadas reales verificadas en tierra firme.

## Alternativas descartadas
- **Ocultar el panel admin solo visualmente manteniendo `verifyAdminAccess()` permisivo:** Descartado porque cualquier llamada directa al servicio o fallo de render expondría acciones privilegiadas.

## Por qué
Un lanzamiento público en Navidad requiere confianza absoluta del usuario, seguridad ante auditorías de código y cumplimiento de las políticas de Google Play y App Store.

## Reglas verificables en CI
- Prohibido en `src/` cualquier IBAN español (`ES\d{2}\s?\d{4}`), contraseñas heredadas en claro (`campersites2026`, `equipo-ia@proton.me`) o chips públicos (`FAMILIA-VIP`).
- `AdminService.verifyAdminAccess()` debe devolver `{ authorized: false }` cuando no haya credenciales válidas.
