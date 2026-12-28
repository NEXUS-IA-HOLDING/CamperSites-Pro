/**
 * Configuración de la app.
 * Tokens y URLs salen de .env vía @env. Sin fallbacks con claves reales.
 */

import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  MAPBOX_ACCESS_TOKEN,
  OPEN_STREET_VIEW_KEY,
} from '@env';

export const AppConfig = {
  MAPBOX: {
    TOKEN: MAPBOX_ACCESS_TOKEN || '',
  },

  OPEN_STREET_VIEW: {
    API_KEY: OPEN_STREET_VIEW_KEY || '',
  },

  ROUTING_ENGINE: {
    ENABLE_AI_OPTIMIZATION: true,
    DEFAULT_VEHICLE_PROFILE: {
      height: 2.5,
      width: 2.0,
      weight: 2000,
      type: 'camper',
      avoidSteepHills: false,
    },
  },

  SUPABASE: {
    URL: SUPABASE_URL || '',
    ANON_KEY: SUPABASE_ANON_KEY || '',
  },

  PAYMENTS: {
    PAYPAL_PRO_URL: 'https://www.paypal.com/ncp/payment/PLB-X6QRMJUUEGNX',
    PAYPAL_COFFEE_URL: 'https://www.paypal.com/ncp/payment/PLB-ALAYKCUSJDRK',
    SUPPORT_EMAIL: 'campersites-pro@nexusaiholding.com',
  },

  PLANS: {
    FREE: {
      id: 'free',
      name: 'Gratuito',
      price: 0,
      currency: 'EUR',
      features: [
        'Mapa vectorial CARTO (día y noche)',
        'Navegación GPS con perfil de vehículo y radares DGT',
        'Hasta 5 rutas avanzadas al día',
        'Incluye anuncios discretos',
      ],
    },
    PREMIUM: {
      id: 'premium',
      name: 'Pro Mensual',
      price: 4.99,
      currency: 'EUR',
      period: 'mes',
      features: [
        'Sin anuncios en toda la app',
        'Rutas ilimitadas con altura/peso y 3 alternativas',
        'Packs de zonas offline y planificador multi-destino',
        'Copiloto IA y soporte prioritario',
      ],
    },
    PREMIUM_ANNUAL: {
      id: 'premium_annual',
      name: 'Pro Anual',
      price: 29.99,
      currency: 'EUR',
      period: 'año',
      badge: 'AHORRA 50%',
      features: [
        'Todo lo incluido en Pro Mensual (2,50 €/mes)',
        'Sin anuncios durante 12 meses completos',
        'Mapas offline, rutas multi-destino y planificador',
        'Soporte prioritario y acceso anticipado',
      ],
    },
  },
};

export default AppConfig;
