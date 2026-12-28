/**
 * CamperSites Pro - App principal
 * YRYS - Aplicación Profesional para Campers
 *
 * Características:
 * - Interfaz moderna con efectos visuales profesionales
 * - Navegación intuitiva con curva de aprendizaje moderada
 * - Todas las categorías de áreas para autocaravanas
 * - Alertas de radares y controles en tiempo real
 * - Modo offline disponible
 * - Gráficos y animaciones fluidas
 */

import React, { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { UpdateAvailableBanner } from './src/components/UpdateAvailableBanner';

function App(): React.JSX.Element {
  const [isOnboarding, setIsOnboarding] = useState(true);

  return (
    <SafeAreaProvider>
      <UpdateAvailableBanner
        autoOpenModalOnMandatory={true}
        suppressed={isOnboarding}
      />
      <AppNavigator onOnboardingStateChange={setIsOnboarding} />
    </SafeAreaProvider>
  );
}

export default App;
