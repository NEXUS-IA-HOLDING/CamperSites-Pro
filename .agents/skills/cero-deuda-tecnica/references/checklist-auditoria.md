# Checklist Rápida de Auditoría Continua (Cero Deuda Técnica)

Usa esta lista cada vez que crees o modifiques un archivo en `src/` o `__tests__/`:

## 1. Comprobaciones Estáticas Rápidas
- [ ] Imports completos (ej. `Alert`, `Linking`, `Animated`, `PanResponder`, `useSafeAreaInsets`).
- [ ] Cero `NodeJS.Timeout` (usar `ReturnType<typeof setTimeout>`).
- [ ] Cero `Buffer` en código móvil de `src/`.
- [ ] Cero `World_Dark_Gray_Base` o `terrarium`.
- [ ] Cero `<Modal>` anidados en `src/components/`.
- [ ] Todos los nombres de `MaterialCommunityIcons` verificados contra `node_modules/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json`.

## 2. Reglas de Mapas y UX
- [ ] `activeFilterId` inicia en `'clean'` (mapa despejado por defecto; POIs solo al activar filtro).
- [ ] `alt-routes-source` montado en JSX antes que `route-source`, sin `belowLayerID` adelantado.
- [ ] Hojas y tarjetas emergentes sobre el mapa permiten arrastrar/mover y minimizar sin bloquear el mapa.
- [ ] Errores de red en cálculo de rutas muestran aviso claro con botón `Reintentar`.

## 3. Reglas de Seguridad y Datos
- [ ] Cero credenciales, tokens privados, IBAN reales o códigos promocionales VIP en `src/`.
- [ ] Ninguna acción destructiva o administrativa sin validación en servidor (`fail-closed`).
- [ ] Si se tocó versión móvil, sincronizar `android/app/build.gradle`, `package.json`, `src/services/UpdateService.ts` y `docs/version.json`.

## 4. Comandos de Validación
```bash
# Validación integral obligatoria (TypeScript + ESLint + Jest + Architecture Fitness Tests)
npm run ci

# Solo tests de arquitectura ADR
npm run test:arch

# Solo formato Prettier (comprobación)
npm run format:check
```
