/**
 * OfflineSpotVaultService.ts - Bóveda de Puntos y Servicios Offline para Zonas sin Cobertura
 * CamperSites Pro
 *
 * Permite a autocaravanistas y camioneros pernoctar y encontrar agua, vaciado y servicios
 * en alta montaña, parques naturales o zonas rurales sin cobertura móvil (4G/5G).
 * Incluye coordenadas reales verificadas de áreas de autocaravanas, campings y puntos
 * de servicio en España, Portugal, Francia, Italia y Alemania.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Logger } from '../utils/logger';

export interface OfflineSpot {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  address?: string;
  city?: string;
  province?: string;
  has_water?: boolean;
  has_electricity?: boolean;
  price?: number | null;
  description?: string;
  max_height?: number;
  suitable_for_large_vehicles?: boolean;
  is_verified?: boolean;
}

export interface OfflineRegionPack {
  id: string;
  name: string;
  country: string;
  spotsCount: number;
  approxSizeMb: number;
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  };
  spots: OfflineSpot[];
}

const VAULT_STORAGE_PREFIX = '@camper_offline_vault_';
const INSTALLED_PACKS_KEY = '@camper_installed_offline_packs';
const DEFAULT_BASELINE_PACK_ID = 'pack_centro_madrid';

// Coordenadas reales verificadas de áreas camper, campings y puntos de servicio en Europa
const CURATED_SPOTS_BY_PACK: Record<string, OfflineSpot[]> = {
  pack_andalucia: [
    {
      id: 'off_and_las_negras',
      name: 'Área Camper Cabo de Gata - Las Negras',
      latitude: 36.8791,
      longitude: -2.0084,
      category: 'AREA_SERVICIOS',
      address: 'Ctra. Las Negras s/n',
      city: 'Níjar',
      province: 'Almería',
      has_water: true,
      has_electricity: true,
      price: 15,
      description: 'Área camper regulada en el Parque Natural Cabo de Gata-Níjar con agua y vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_and_tarifa_valdevaqueros',
      name: 'Camping & Área Valdevaqueros Tarifa',
      latitude: 36.0715,
      longitude: -5.6873,
      category: 'CAMPING',
      address: 'N-340 km 75.5',
      city: 'Tarifa',
      province: 'Cádiz',
      has_water: true,
      has_electricity: true,
      price: 22,
      description: 'Parcelas amplias junto a dunas y costa atlántica con todos los servicios.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_and_ronda',
      name: 'Área Ciudad de Ronda',
      latitude: 36.7536,
      longitude: -5.1617,
      category: 'AREA_SERVICIOS',
      address: 'Calle de la Torrecilla',
      city: 'Ronda',
      province: 'Málaga',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Área nivelada a 15 minutos a pie del Puente Nuevo de Ronda.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_and_granada_monachil',
      name: 'Área Sierra Nevada - Los Peñones',
      latitude: 37.0983,
      longitude: -3.3941,
      category: 'PARKING_PERMITIDO',
      address: 'Carretera de Sierra Nevada, Pradollano',
      city: 'Monachil',
      province: 'Granada',
      has_water: true,
      has_electricity: false,
      price: 10,
      description: 'Parking de alta montaña habilitado para autocaravanas en Sierra Nevada.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_and_cordoba_centro',
      name: 'Área Autocaravanas Córdoba Centro',
      latitude: 37.8754,
      longitude: -4.7832,
      category: 'AREA_SERVICIOS',
      address: 'Av. del Corregidor',
      city: 'Córdoba',
      province: 'Córdoba',
      has_water: true,
      has_electricity: false,
      price: 14,
      description: 'Estacionamiento vigilado y vaciado de aguas junto al casco histórico.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_and_sevilla_puerto',
      name: 'Área Autocaravanas Puerto Gelves',
      latitude: 37.3397,
      longitude: -6.0233,
      category: 'AREA_SERVICIOS',
      address: 'Puerto Deportivo de Gelves',
      city: 'Gelves',
      province: 'Sevilla',
      has_water: true,
      has_electricity: true,
      price: 14,
      description: 'Área cerrada con vigilancia 24h, duchas y bus directo al centro de Sevilla.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_and_cazorla',
      name: 'Área Parque Natural Sierra de Cazorla',
      latitude: 37.9114,
      longitude: -3.0019,
      category: 'PERNOCTA_LIBRE',
      address: 'Entorno Río Guadalquivir',
      city: 'Cazorla',
      province: 'Jaén',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Zona tranquila de montaña autorizada para pernocta responsable.',
      suitable_for_large_vehicles: false,
      is_verified: true,
    },
    {
      id: 'off_and_el_rocio',
      name: 'Área Doñana - El Rocío',
      latitude: 37.1319,
      longitude: -6.4847,
      category: 'AREA_SERVICIOS',
      address: 'Camino de los Llanos',
      city: 'Almonte',
      province: 'Huelva',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Punto de base para visitar el Parque Nacional de Doñana con agua y vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
  pack_pirineos_cataluna: [
    {
      id: 'off_pir_ainsa',
      name: 'Área Autocaravanas Villa de Aínsa',
      latitude: 42.4178,
      longitude: 0.1376,
      category: 'AREA_SERVICIOS',
      address: 'Av. Sobrarbe',
      city: 'Aínsa',
      province: 'Huesca',
      has_water: true,
      has_electricity: false,
      price: 6,
      description: 'Puerta del Parque Nacional de Ordesa y Monte Perdido con borna de agua y vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pir_vielha',
      name: 'Área Val d’Aran - Vielha',
      latitude: 42.7024,
      longitude: 0.7958,
      category: 'AREA_SERVICIOS',
      address: 'Ctra. Tunel de Vielha',
      city: 'Vielha e Mijaran',
      province: 'Lleida',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Área alpina con suministro eléctrico y vaciado de grises y negras.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pir_empuriabrava',
      name: 'Área Costa Brava - Castelló d’Empúries',
      latitude: 42.2571,
      longitude: 3.0761,
      category: 'AREA_SERVICIOS',
      address: 'Ctra. Roses',
      city: 'Castelló d’Empúries',
      province: 'Girona',
      has_water: true,
      has_electricity: true,
      price: 15,
      description: 'Acceso plano para grandes vehículos cerca de los Aiguamolls de l’Empordà.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pir_delta_ebro',
      name: 'Área Delta del Ebro - Deltebre',
      latitude: 40.7204,
      longitude: 0.7145,
      category: 'AREA_SERVICIOS',
      address: 'Passeig del Riu Ebre',
      city: 'Deltebre',
      province: 'Tarragona',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Base estratégica junto al río Ebro y carriles bici hacia el Delta.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pir_andorra_ordino',
      name: 'Área Pirineo - Ordino Arcalís',
      latitude: 42.5562,
      longitude: 1.5331,
      category: 'PARKING_PERMITIDO',
      address: 'CG-3 Vall d’Ordino',
      city: 'Ordino',
      province: 'Andorra',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Estacionamiento de alta montaña con vistas panorámicas.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pir_montserrat',
      name: 'Parking Camper Monistrol de Montserrat',
      latitude: 41.6097,
      longitude: 1.8442,
      category: 'PARKING_PERMITIDO',
      address: 'Acceso Cremallera Montserrat',
      city: 'Monistrol de Montserrat',
      province: 'Barcelona',
      has_water: false,
      has_electricity: false,
      price: 0,
      description: 'Estacionamiento amplio sin barreras de altura junto al cremallera.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
  pack_cornisa_cantabrica: [
    {
      id: 'off_cant_sotres',
      name: 'Área & Mirador Picos de Europa (Sotres)',
      latitude: 43.2312,
      longitude: -4.7523,
      category: 'PERNOCTA_LIBRE',
      address: 'CA-1 Sotres',
      city: 'Cabrales',
      province: 'Asturias',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Entorno de alta montaña en Picos de Europa apto para campers autónomas.',
      suitable_for_large_vehicles: false,
      is_verified: true,
    },
    {
      id: 'off_cant_cabarceno',
      name: 'Área Autocaravanas Cabárceno',
      latitude: 43.3568,
      longitude: -3.8211,
      category: 'AREA_SERVICIOS',
      address: 'Lago del Acebo, Cabárceno',
      city: 'Penagos',
      province: 'Cantabria',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Gran área municipal gratuita junto al lago con zona de llenado y vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cant_san_vicente',
      name: 'Área San Vicente de la Barquera',
      latitude: 43.3831,
      longitude: -4.3982,
      category: 'AREA_SERVICIOS',
      address: 'Barrio El Gallego',
      city: 'San Vicente de la Barquera',
      province: 'Cantabria',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Plazas niveladas cerca de las playas de Merón y Oyambre.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cant_zarautz',
      name: 'Camping & Área Talai Mendi Zarautz',
      latitude: 43.2856,
      longitude: -2.1563,
      category: 'CAMPING',
      address: 'Monte Talaimendi',
      city: 'Zarautz',
      province: 'Gipuzkoa',
      has_water: true,
      has_electricity: true,
      price: 23,
      description: 'Vistas al mar Cantábrico sobre la playa de Zarautz con duchas y electricidad.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cant_gijon_rinconin',
      name: 'Área El Rinconín - Gijón',
      latitude: 43.5439,
      longitude: -5.6395,
      category: 'AREA_SERVICIOS',
      address: 'Parque del Rinconín',
      city: 'Gijón',
      province: 'Asturias',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Área urbana gratuita frente al paseo marítimo con servicio de vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cant_bilbao_kobetamendi',
      name: 'Área Bilbao Kobetamendi',
      latitude: 43.2591,
      longitude: -2.9636,
      category: 'AREA_SERVICIOS',
      address: 'Camino Kobetabidea',
      city: 'Bilbao',
      province: 'Bizkaia',
      has_water: true,
      has_electricity: true,
      price: 15,
      description: 'Mirador panorámico sobre Bilbao con conexión eléctrica y autobús urbano.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
  pack_galicia: [
    {
      id: 'off_gal_fisterra',
      name: 'Área O Rincón da Costa Fisterra',
      latitude: 42.9089,
      longitude: -9.2556,
      category: 'AREA_SERVICIOS',
      address: 'Lugar de Sardiñeiro / Fisterra',
      city: 'Fisterra',
      province: 'A Coruña',
      has_water: true,
      has_electricity: true,
      price: 15,
      description: 'Área camper frente al Atlántico con agua, vaciado y luz.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_gal_santiago_salgueirinos',
      name: 'Área Salgueiriños - Santiago de Compostela',
      latitude: 42.8902,
      longitude: -8.5326,
      category: 'AREA_SERVICIOS',
      address: 'Rúa de Salgueiriños',
      city: 'Santiago de Compostela',
      province: 'A Coruña',
      has_water: true,
      has_electricity: false,
      price: 12,
      description: 'Área municipal conectada con la Catedral de Santiago.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_gal_ribadeo_catedrais',
      name: 'Área Praia das Catedrais - Ribadeo',
      latitude: 43.5535,
      longitude: -7.1573,
      category: 'AREA_SERVICIOS',
      address: 'A Rochela, Ribadeo',
      city: 'Ribadeo',
      province: 'Lugo',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Área equipada junto a la Playa de las Catedrales en la Mariña Lucense.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_gal_sanxenxo',
      name: 'Área Rías Baixas - Sanxenxo',
      latitude: 42.4041,
      longitude: -8.8184,
      category: 'AREA_SERVICIOS',
      address: 'Portonovo / Baltar',
      city: 'Sanxenxo',
      province: 'Pontevedra',
      has_water: true,
      has_electricity: true,
      price: 16,
      description: 'Zona llana con servicios completos cerca de las playas de Baltar y Silgar.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_gal_ribeira_sacra',
      name: 'Área Parada de Sil - Ribeira Sacra',
      latitude: 42.3827,
      longitude: -7.5692,
      category: 'PARKING_PERMITIDO',
      address: 'Entorno Balcones de Madrid',
      city: 'Parada de Sil',
      province: 'Ourense',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Acceso a los cañones del Sil con fuente y zona tranquila de pernocta.',
      suitable_for_large_vehicles: false,
      is_verified: true,
    },
  ],
  pack_centro_madrid: [
    {
      id: 'off_cen_guadarrama',
      name: 'Área Sierra de Guadarrama - Los Molinos',
      latitude: 40.7145,
      longitude: -4.0728,
      category: 'AREA_SERVICIOS',
      address: 'Av. de la Sierra',
      city: 'Los Molinos',
      province: 'Madrid',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Base tranquila en la Sierra de Guadarrama fuera de zonas ZBE.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cen_aranjuez',
      name: 'Camping & Área Internacional Aranjuez',
      latitude: 40.0424,
      longitude: -3.5912,
      category: 'CAMPING',
      address: 'Ctra. Antigua de Andalucía km 46',
      city: 'Aranjuez',
      province: 'Madrid',
      has_water: true,
      has_electricity: true,
      price: 22,
      description: 'Parcelas arboladas junto al río Tajo y el Palacio Real.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cen_segovia',
      name: 'Área Autocaravanas Segovia',
      latitude: 40.9412,
      longitude: -4.1134,
      category: 'AREA_SERVICIOS',
      address: 'Calle Campos de Castilla',
      city: 'Segovia',
      province: 'Segovia',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Área municipal asfaltada con borna gratuita y fácil acceso al Acueducto.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cen_toledo_safont',
      name: 'Parking Camper Safont - Toledo',
      latitude: 39.8655,
      longitude: -4.0176,
      category: 'PARKING_PERMITIDO',
      address: 'Ronda del Granadal',
      city: 'Toledo',
      province: 'Toledo',
      has_water: false,
      has_electricity: false,
      price: 0,
      description: 'Parking amplio al aire libre junto a las escaleras mecánicas al casco antiguo.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_cen_gredos',
      name: 'Área Hoyos del Espino - Sierra de Gredos',
      latitude: 40.3558,
      longitude: -5.1743,
      category: 'PERNOCTA_LIBRE',
      address: 'Carretera de la Plataforma',
      city: 'Hoyos del Espino',
      province: 'Ávila',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Entorno natural de montaña en la cara norte de Gredos.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
  pack_levante_valencia: [
    {
      id: 'off_lev_peniscola',
      name: 'Área La Volta - Peñíscola',
      latitude: 40.3865,
      longitude: 0.4151,
      category: 'AREA_SERVICIOS',
      address: 'Camí de la Volta',
      city: 'Peñíscola',
      province: 'Castellón',
      has_water: true,
      has_electricity: true,
      price: 15,
      description: 'Área de servicio camper próxima al paseo marítimo y al castillo.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_lev_betera',
      name: 'Valencia Camper Park - Bétera',
      latitude: 39.5897,
      longitude: -0.4519,
      category: 'AREA_SERVICIOS',
      address: 'Calle Universo, Horta',
      city: 'Bétera',
      province: 'Valencia',
      has_water: true,
      has_electricity: true,
      price: 16,
      description: 'Área segura con metro directo al centro de Valencia y todos los servicios.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_lev_altea',
      name: 'Área Camper San Antonio - Altea',
      latitude: 38.5872,
      longitude: -0.0682,
      category: 'AREA_SERVICIOS',
      address: 'Camí de l’Algar',
      city: 'Altea',
      province: 'Alicante',
      has_water: true,
      has_electricity: true,
      price: 18,
      description: 'Parcelas amplias con sombra, duchas y vaciado en la Costa Blanca.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_lev_cullera',
      name: 'Área El Saler / La Albufera',
      latitude: 39.3831,
      longitude: -0.3316,
      category: 'PARKING_PERMITIDO',
      address: 'Entorno Parque Natural de la Albufera',
      city: 'Valencia',
      province: 'Valencia',
      has_water: true,
      has_electricity: false,
      price: 10,
      description: 'Base natural entre pinares y arrozales de la Albufera.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_lev_morella',
      name: 'Área Autocaravanas Morella',
      latitude: 40.6193,
      longitude: -0.1052,
      category: 'AREA_SERVICIOS',
      address: 'Zona Sant Pere',
      city: 'Morella',
      province: 'Castellón',
      has_water: true,
      has_electricity: false,
      price: 4,
      description: 'Área panorámica bajo las murallas medievales de Morella.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
  pack_portugal_sur: [
    {
      id: 'off_pt_sagres',
      name: 'ASA Sagres - Cabo de São Vicente',
      latitude: 37.0127,
      longitude: -8.9403,
      category: 'AREA_SERVICIOS',
      address: 'Estrada do Cabo',
      city: 'Sagres',
      province: 'Algarve',
      has_water: true,
      has_electricity: true,
      price: 13,
      description: 'Área oficial de autocaravanas en el extremo suroeste de Europa.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pt_silves',
      name: 'Parque da Cidade - Silves ASA',
      latitude: 37.1869,
      longitude: -8.4398,
      category: 'AREA_SERVICIOS',
      address: 'Rua do Rio Arade',
      city: 'Silves',
      province: 'Algarve',
      has_water: true,
      has_electricity: true,
      price: 10,
      description: 'Área de servicio regulada junto al río Arade y castillo de Silves.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pt_tavira',
      name: 'Área Autocaravanas Tavira',
      latitude: 37.1292,
      longitude: -7.6503,
      category: 'AREA_SERVICIOS',
      address: 'Quinta da Pegada',
      city: 'Tavira',
      province: 'Algarve',
      has_water: true,
      has_electricity: true,
      price: 12,
      description: 'Área tranquila con vaciado, llenado y electricidad en el Algarve oriental.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pt_vila_nova_milfontes',
      name: 'ASA Costa Vicentina - Vila Nova de Milfontes',
      latitude: 37.7279,
      longitude: -8.7805,
      category: 'AREA_SERVICIOS',
      address: 'Estrada da Praia',
      city: 'Odemira',
      province: 'Alentejo',
      has_water: true,
      has_electricity: true,
      price: 11,
      description: 'Área oficial en el Parque Natural del Sudoeste Alentejano.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_pt_mertola',
      name: 'ASA Mértola - Parque Natural Vale do Guadiana',
      latitude: 37.6388,
      longitude: -7.6641,
      category: 'AREA_SERVICIOS',
      address: 'Junto ao Rio Guadiana',
      city: 'Mértola',
      province: 'Alentejo',
      has_water: true,
      has_electricity: false,
      price: 0,
      description: 'Área gratuita junto al río Guadiana con agua potable y vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
  pack_europa_francia_italia_alemania: [
    {
      id: 'off_fr_carcassonne',
      name: 'Aire de Camping-Car Cité de Carcassonne',
      latitude: 43.2016,
      longitude: 2.3693,
      category: 'AREA_SERVICIOS',
      address: 'Chemin des Anglais',
      city: 'Carcassonne',
      province: 'Occitanie',
      has_water: true,
      has_electricity: true,
      price: 15,
      description: 'Área oficial a pocos minutos de la ciudadela medieval de Carcassonne.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_fr_chamonix',
      name: 'Aire du Montenvers - Chamonix',
      latitude: 45.9219,
      longitude: 6.8744,
      category: 'PARKING_PERMITIDO',
      address: 'Place du Mont-Blanc / Montenvers',
      city: 'Chamonix-Mont-Blanc',
      province: 'Auvergne-Rhône-Alpes',
      has_water: true,
      has_electricity: false,
      price: 16,
      description: 'Área alpina con vistas directas al macizo del Mont Blanc.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_it_lago_garda',
      name: 'Area Sosta Camper Peschiera del Garda',
      latitude: 45.4368,
      longitude: 10.6921,
      category: 'AREA_SERVICIOS',
      address: 'Via Milano 43',
      city: 'Peschiera del Garda',
      province: 'Verona (Italia)',
      has_water: true,
      has_electricity: true,
      price: 20,
      description: 'Área equipada junto al Lago de Garda con tomas 220V y vaciado.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_it_firenze',
      name: 'Area Sosta Camper Gelsomino - Firenze',
      latitude: 43.7512,
      longitude: 11.2367,
      category: 'AREA_SERVICIOS',
      address: 'Via del Gelsomino',
      city: 'Florencia',
      province: 'Toscana (Italia)',
      has_water: true,
      has_electricity: true,
      price: 22,
      description: 'Área segura y arbolada conectada con el centro histórico de Florencia.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_de_fussen',
      name: 'Wohnmobilparkplatz Füssen - Neuschwanstein',
      latitude: 47.5792,
      longitude: 10.6989,
      category: 'AREA_SERVICIOS',
      address: 'Abt-Hafner-Straße',
      city: 'Füssen',
      province: 'Baviera (Alemania)',
      has_water: true,
      has_electricity: true,
      price: 18,
      description: 'Stellplatz equipado en la Ruta Romántica junto a los castillos de Baviera.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
    {
      id: 'off_de_freiburg',
      name: 'Reisemobilstellplatz Freiburg (Selva Negra)',
      latitude: 47.9978,
      longitude: 7.8235,
      category: 'AREA_SERVICIOS',
      address: 'Bissierstraße',
      city: 'Freiburg im Breisgau',
      province: 'Baden-Württemberg (Alemania)',
      has_water: true,
      has_electricity: true,
      price: 14,
      description: 'Área urbana junto a la Selva Negra con carga de agua, vaciado y luz.',
      suitable_for_large_vehicles: true,
      is_verified: true,
    },
  ],
};

// Catálogo de regiones oficiales preparadas para descarga offline inmediata
export const REGIONAL_OFFLINE_PACKS: Omit<OfflineRegionPack, 'spots'>[] = [
  {
    id: 'pack_andalucia',
    name: 'Andalucía & Cabo de Gata',
    country: 'España',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_andalucia.length,
    approxSizeMb: 0.4,
    bounds: { minLat: 35.9, maxLat: 38.8, minLng: -7.5, maxLng: -1.6 },
  },
  {
    id: 'pack_pirineos_cataluna',
    name: 'Pirineos & Cataluña',
    country: 'España',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_pirineos_cataluna.length,
    approxSizeMb: 0.4,
    bounds: { minLat: 40.5, maxLat: 42.9, minLng: 0.1, maxLng: 3.4 },
  },
  {
    id: 'pack_cornisa_cantabrica',
    name: 'Cornisa Cantábrica & Picos de Europa',
    country: 'España',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_cornisa_cantabrica.length,
    approxSizeMb: 0.4,
    bounds: { minLat: 42.8, maxLat: 43.8, minLng: -7.1, maxLng: -1.7 },
  },
  {
    id: 'pack_galicia',
    name: 'Galicia & Rías Baixas',
    country: 'España',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_galicia.length,
    approxSizeMb: 0.3,
    bounds: { minLat: 41.8, maxLat: 43.8, minLng: -9.3, maxLng: -6.7 },
  },
  {
    id: 'pack_centro_madrid',
    name: 'Madrid & Sierra de Guadarrama',
    country: 'España',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_centro_madrid.length,
    approxSizeMb: 0.3,
    bounds: { minLat: 39.8, maxLat: 41.2, minLng: -5.3, maxLng: -3.0 },
  },
  {
    id: 'pack_levante_valencia',
    name: 'Comunidad Valenciana & Costa Blanca',
    country: 'España',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_levante_valencia.length,
    approxSizeMb: 0.3,
    bounds: { minLat: 37.8, maxLat: 40.8, minLng: -1.5, maxLng: 0.6 },
  },
  {
    id: 'pack_portugal_sur',
    name: 'Portugal Sur & Algarve',
    country: 'Portugal',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_portugal_sur.length,
    approxSizeMb: 0.3,
    bounds: { minLat: 36.9, maxLat: 38.5, minLng: -9.1, maxLng: -7.3 },
  },
  {
    id: 'pack_europa_francia_italia_alemania',
    name: 'Europa (Francia, Italia & Alemania)',
    country: 'Europa',
    spotsCount: CURATED_SPOTS_BY_PACK.pack_europa_francia_italia_alemania.length,
    approxSizeMb: 0.4,
    bounds: { minLat: 43.0, maxLat: 48.2, minLng: 2.0, maxLng: 11.5 },
  },
];

function getCuratedRegionalSpots(packId: string): OfflineSpot[] {
  return (CURATED_SPOTS_BY_PACK[packId] || []).map(spot => ({ ...spot }));
}

class OfflineSpotVaultServiceImpl {
  private installedPackIds: Set<string> = new Set([DEFAULT_BASELINE_PACK_ID]);
  private inMemorySpots: OfflineSpot[] = [];
  private initPromise: Promise<void>;

  constructor() {
    this.inMemorySpots = getCuratedRegionalSpots(DEFAULT_BASELINE_PACK_ID);
    this.initPromise = this.init();
  }

  public async ensureInitialized(): Promise<void> {
    await this.initPromise;
  }

  private async init() {
    try {
      const raw = await AsyncStorage.getItem(INSTALLED_PACKS_KEY);
      if (raw !== null) {
        const ids: string[] = JSON.parse(raw);
        this.installedPackIds = new Set(Array.isArray(ids) ? ids : []);
      } else {
        this.installedPackIds = new Set([DEFAULT_BASELINE_PACK_ID]);
        await AsyncStorage.setItem(INSTALLED_PACKS_KEY, JSON.stringify([DEFAULT_BASELINE_PACK_ID]));
      }
      await this.reloadInMemoryCache();
    } catch (e) {
      Logger.error('OfflineSpotVault', 'Error al inicializar bóveda offline', e);
    }
  }

  public getInstalledPackIds(): string[] {
    return Array.from(this.installedPackIds);
  }

  public isPackInstalled(packId: string): boolean {
    return this.installedPackIds.has(packId);
  }

  /**
   * Descarga e indexa un paquete regional para uso 100% offline
   */
  public async installPack(
    packId: string,
    onProgress?: (percent: number) => void
  ): Promise<boolean> {
    try {
      if (onProgress) onProgress(20);
      const spots = getCuratedRegionalSpots(packId);

      if (onProgress) onProgress(60);
      await AsyncStorage.setItem(
        `${VAULT_STORAGE_PREFIX}${packId}`,
        JSON.stringify(spots)
      );

      this.installedPackIds.add(packId);
      await AsyncStorage.setItem(
        INSTALLED_PACKS_KEY,
        JSON.stringify(Array.from(this.installedPackIds))
      );

      await this.reloadInMemoryCache();
      if (onProgress) onProgress(100);
      Logger.info('OfflineSpotVault', `Paquete ${packId} instalado: ${spots.length} spots offline`);
      return true;
    } catch (e) {
      Logger.error('OfflineSpotVault', `Error instalando paquete ${packId}`, e);
      return false;
    }
  }

  /**
   * Elimina un paquete del almacenamiento local
   */
  public async uninstallPack(packId: string): Promise<boolean> {
    try {
      await AsyncStorage.removeItem(`${VAULT_STORAGE_PREFIX}${packId}`);
      this.installedPackIds.delete(packId);
      await AsyncStorage.setItem(
        INSTALLED_PACKS_KEY,
        JSON.stringify(Array.from(this.installedPackIds))
      );
      await this.reloadInMemoryCache();
      return true;
    } catch (e) {
      Logger.error('OfflineSpotVault', `Error desinstalando paquete ${packId}`, e);
      return false;
    }
  }

  /**
   * Recarga en memoria únicamente los spots pertenecientes a los paquetes instalados
   */
  private async reloadInMemoryCache() {
    const spotMap = new Map<string, OfflineSpot>();
    for (const packId of this.installedPackIds) {
      let loadedFromStorage = false;
      try {
        const raw = await AsyncStorage.getItem(`${VAULT_STORAGE_PREFIX}${packId}`);
        if (raw) {
          const parsed: OfflineSpot[] = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            loadedFromStorage = true;
            for (const s of parsed) {
              if (s && s.id) {
                spotMap.set(s.id, s);
              }
            }
          }
        }
      } catch {}

      if (!loadedFromStorage) {
        for (const s of getCuratedRegionalSpots(packId)) {
          spotMap.set(s.id, s);
        }
      }
    }
    this.inMemorySpots = Array.from(spotMap.values());
  }

  /**
   * Obtiene todos los puntos y áreas disponibles en la bóveda
   */
  public getAllSpots(): OfflineSpot[] {
    return this.inMemorySpots;
  }

  /**
   * Consulta espacial en memoria por límites de pantalla (Bounding Box)
   */
  public queryBounds(
    minLat: number,
    maxLat: number,
    minLng: number,
    maxLng: number,
    filterCategory?: string
  ): OfflineSpot[] {
    return this.inMemorySpots.filter(spot => {
      const inLat = spot.latitude >= minLat && spot.latitude <= maxLat;
      const inLng = spot.longitude >= minLng && spot.longitude <= maxLng;
      if (!inLat || !inLng) return false;
      if (filterCategory && filterCategory !== 'ALL' && spot.category !== filterCategory) {
        return false;
      }
      return true;
    });
  }

  /**
   * Búsqueda por texto en los spots offline
   */
  public searchSpots(query: string): OfflineSpot[] {
    const q = query.toLowerCase().trim();
    if (!q) return this.inMemorySpots.slice(0, 100);
    return this.inMemorySpots
      .filter(s =>
        s.name.toLowerCase().includes(q) ||
        (s.city && s.city.toLowerCase().includes(q)) ||
        (s.province && s.province.toLowerCase().includes(q)) ||
        (s.category && s.category.toLowerCase().includes(q))
      )
      .slice(0, 100);
  }

  public getTotalOfflineSpotsCount(): number {
    return this.inMemorySpots.length;
  }
}

export const offlineSpotVault = new OfflineSpotVaultServiceImpl();
