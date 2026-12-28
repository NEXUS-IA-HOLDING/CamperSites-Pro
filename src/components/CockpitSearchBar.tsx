/**
 * CockpitSearchBar.tsx - Barra de búsqueda inteligente de cabina y chips de filtro rápido
 * Diseño automotriz de alta gama: Glassmorphism, auto-completado y filtros de 1 toque
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  FlatList,
  ActivityIndicator,
  Platform,
  Keyboard,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import haversine from 'haversine-distance';
import { supabase } from '../lib/supabase';
import { Logger } from '../utils/logger';
import { offlineSpotVault } from '../services/OfflineSpotVaultService';

const RECENT_SEARCHES_KEY = '@campersites_recent_searches';
const MAX_RECENT_SEARCHES = 5;

export interface QuickFilter {
  id: string;
  label: string;
  icon: string;
  categories: string[];
  color: string;
}

export const QUICK_FILTERS: QuickFilter[] = [
  {
    id: 'clean',
    label: '🗺️ Mapa Limpio',
    icon: 'map-outline',
    categories: [],
    color: '#38BDF8',
  },
  {
    id: 'water',
    label: '💧 Fuentes / Agua',
    icon: 'water-pump',
    categories: ['AREA_SERVICIOS', 'LLENADO_AGUA', 'VACIADO_AGUAS', 'FUENTE_AGUA'],
    color: '#06B6D4',
  },
  {
    id: 'glp',
    label: '⛽ Gasolineras',
    icon: 'gas-station',
    categories: ['GASOLINERA_GLP', 'GASOLINERA'],
    color: '#EF4444',
  },
  {
    id: 'supermarket',
    label: '🛒 Supermercados',
    icon: 'cart',
    categories: ['SUPERMERCADO'],
    color: '#22C55E',
  },
  {
    id: 'camper',
    label: '🏕️ Campers',
    icon: 'tent',
    categories: ['CAMPING', 'AREA_DESCANSO', 'AREA_SERVICIOS'],
    color: '#10B981',
  },
  {
    id: 'free_sleep',
    label: '🌙 Dormir Gratis',
    icon: 'weather-night',
    categories: ['PERNOCTA_LIBRE', 'PARKING_PERMITIDO', 'AREA_DESCANSO'],
    color: '#818CF8',
  },
  {
    id: 'food',
    label: '🍽️ Restaurantes',
    icon: 'silverware-fork-knife',
    categories: ['RESTAURANTE', 'BAR', 'BAR_CAFETERIA'],
    color: '#FB923C',
  },
  {
    id: 'radars',
    label: '⚠️ Radares DGT',
    icon: 'speedometer',
    categories: ['RADAR'],
    color: '#DC2626',
  },
  {
    id: 'sos_help',
    label: '🆘 Farmacias / SOS',
    icon: 'lifebuoy',
    categories: ['FARMACIA', 'AREA_SERVICIOS', 'GASOLINERA_GLP', 'AREA_DESCANSO'],
    color: '#DC2626',
  },
  {
    id: 'moto_trail',
    label: '🏍️ Moto / Monte',
    icon: 'motorbike',
    categories: ['RUTA_MOTO_MONTE', 'MONTANA', 'MIRADOR', 'CASCADA'],
    color: '#EA580C',
  },
  {
    id: 'offroad_4x4',
    label: '🚙 Pistas 4x4',
    icon: 'car-traction-control',
    categories: ['PISTA_4X4', 'MONTANA', 'LAGO', 'MIRADOR', 'CASCADA'],
    color: '#4D7C0F',
  },
  {
    id: 'all',
    label: '✨ Ver Todos',
    icon: 'star-circle-outline',
    categories: [],
    color: '#64748B',
  },
];

const POPULAR_DESTINATIONS = [
  // España: Grandes Rutas y Parques Naturales
  { id: 'pop-1', name: 'Cabo de Gata & Tabernas', subtitle: 'Almería · Playas vírgenes, calas y pernocta', latitude: 36.7823, longitude: -2.2541, category: 'DESTINO_CAMPER' },
  { id: 'pop-2', name: 'Picos de Europa & Cares', subtitle: 'Asturias / Cantabria · Desfiladeros y pernocta 3D', latitude: 43.1901, longitude: -4.8288, category: 'DESTINO_CAMPER' },
  { id: 'pop-3', name: 'Pirineos / Parque Ordesa', subtitle: 'Huesca · Cumbres, valles glaciares y puertos', latitude: 42.6375, longitude: -0.0528, category: 'DESTINO_CAMPER' },
  { id: 'pop-4', name: 'Costa Brava & Cap de Creus', subtitle: 'Girona · Calas rocosas y Cadaqués', latitude: 41.9794, longitude: 3.1751, category: 'DESTINO_CAMPER' },
  { id: 'pop-5', name: 'Tarifa & Duna de Bolonia', subtitle: 'Cádiz · Costa de la Luz y Marruecos de frente', latitude: 36.0127, longitude: -5.6044, category: 'DESTINO_CAMPER' },
  { id: 'pop-6', name: 'Rías Baixas & Costa da Morte', subtitle: 'Galicia · Faros atlánticos y gastronomía', latitude: 42.4336, longitude: -8.6480, category: 'DESTINO_CAMPER' },
  { id: 'pop-7', name: 'Sierra Nevada & La Alpujarra', subtitle: 'Granada · Altas cumbres y pueblos blancos', latitude: 37.0931, longitude: -3.3986, category: 'DESTINO_CAMPER' },
  { id: 'pop-8', name: 'Bardenas Reales (Navarra)', subtitle: 'Navarra · Desierto lunar y pistas 4x4', latitude: 42.1872, longitude: -1.5034, category: 'DESTINO_CAMPER' },
  { id: 'pop-9', name: 'Cañón del Sil & Ribeira Sacra', subtitle: 'Ourense / Lugo · Miradores sobre el río', latitude: 42.4082, longitude: -7.6321, category: 'DESTINO_CAMPER' },
  { id: 'pop-10', name: 'Ruta de la Plata (N-630)', subtitle: 'Extremadura / CyL · Ruta histórica camper', latitude: 40.0381, longitude: -6.0889, category: 'DESTINO_CAMPER' },
  { id: 'pop-11', name: 'Ronda & Pueblos Blancos', subtitle: 'Málaga / Cádiz · Tajo y sierras', latitude: 36.7462, longitude: -5.1612, category: 'DESTINO_CAMPER' },
  { id: 'pop-12', name: 'Valle del Jerte', subtitle: 'Cáceres · Garganta de los Infiernos y cerezos', latitude: 40.2185, longitude: -5.7612, category: 'DESTINO_CAMPER' },
  // Destinos Europa Top Camper
  { id: 'pop-13', name: 'Costa Vicentina & Sagres', subtitle: 'Algarve, Portugal · Acantilados y pernocta libre', latitude: 37.0097, longitude: -8.9408, category: 'EUROPA_TOP' },
  { id: 'pop-14', name: 'Dolomitas & Tre Cime', subtitle: 'Alpes, Italia · Carreteras de alta montaña 3D', latitude: 46.6186, longitude: 12.2964, category: 'EUROPA_TOP' },
  { id: 'pop-15', name: 'Selva Negra (Schwarzwald)', subtitle: 'Alemania · Bosques y rutas de naturaleza', latitude: 48.0560, longitude: 8.2100, category: 'EUROPA_TOP' },
  { id: 'pop-16', name: 'Castillos del Valle del Loira', subtitle: 'Francia · Rutas fluviales y áreas camper', latitude: 47.4132, longitude: 0.9831, category: 'EUROPA_TOP' },
  { id: 'pop-17', name: 'Paso del Stelvio (2.757m)', subtitle: 'Italia / Suiza · Carretera alpina mítica', latitude: 46.5286, longitude: 10.4531, category: 'EUROPA_TOP' },
  { id: 'pop-18', name: 'Costa Amalfitana', subtitle: 'Campania, Italia · Miradores sobre el mar', latitude: 40.6340, longitude: 14.6027, category: 'EUROPA_TOP' },
  // Ciudades principales
  { id: 'pop-19', name: 'Madrid (Km 0)', subtitle: 'Comunidad de Madrid · Centro peninsular', latitude: 40.4168, longitude: -3.7038, category: 'CIUDAD' },
  { id: 'pop-20', name: 'Barcelona', subtitle: 'Catalunya · Costa mediterránea', latitude: 41.3851, longitude: 2.1734, category: 'CIUDAD' },
  { id: 'pop-21', name: 'Valencia', subtitle: 'Comunidad Valenciana · Costa Este', latitude: 39.4699, longitude: -0.3763, category: 'CIUDAD' },
  { id: 'pop-22', name: 'Sevilla', subtitle: 'Andalucía · Valle del Guadalquivir', latitude: 37.3891, longitude: -5.9845, category: 'CIUDAD' },
  { id: 'pop-23', name: 'Bilbao', subtitle: 'Bizkaia · Costa Cantábrica', latitude: 43.2630, longitude: -2.9350, category: 'CIUDAD' },
  { id: 'pop-24', name: 'Zaragoza', subtitle: 'Aragón · Valle del Ebro', latitude: 41.6488, longitude: -0.8891, category: 'CIUDAD' },
];

interface SearchResultItem {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  description?: string;
  address?: string;
  distanceKm?: number;
}

interface CockpitSearchBarProps {
  currentCoords?: { latitude: number; longitude: number } | null;
  activeFilterId: string;
  hasActiveAdvancedFilters?: boolean;
  onSelectFilter: (filter: QuickFilter) => void;
  onSelectSearchResult: (result: SearchResultItem) => void;
  onOpenAdvancedFilters?: () => void;
  onFocusChange?: (isFocused: boolean) => void;
}

export const CockpitSearchBar: React.FC<CockpitSearchBarProps> = ({
  currentCoords,
  activeFilterId,
  hasActiveAdvancedFilters = false,
  onSelectFilter,
  onSelectSearchResult,
  onOpenAdvancedFilters,
  onFocusChange,
}) => {
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [recentSearches, setRecentSearches] = useState<SearchResultItem[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const userDismissedRef = useRef<boolean>(false);
  const searchTimeout = useRef<any>(null);
  const requestSeqRef = useRef<number>(0);
  const currentCoordsRef = useRef(currentCoords);
  currentCoordsRef.current = currentCoords;

  useEffect(() => {
    AsyncStorage.getItem(RECENT_SEARCHES_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setRecentSearches(parsed.slice(0, MAX_RECENT_SEARCHES));
        }
      })
      .catch(() => {});
  }, []);

  const persistRecentSearch = async (item: SearchResultItem) => {
    try {
      const updated = [
        item,
        ...recentSearches.filter(
          (r) => r.id !== item.id && `${r.latitude.toFixed(4)}_${r.longitude.toFixed(4)}` !== `${item.latitude.toFixed(4)}_${item.longitude.toFixed(4)}`
        ),
      ].slice(0, MAX_RECENT_SEARCHES);
      setRecentSearches(updated);
      await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch {}
  };

  const scoreSearchResult = (item: SearchResultItem, qLower: string): number => {
    if (!qLower) return 0;
    const nameLower = (item.name || '').toLowerCase();
    const addrLower = `${item.address || ''} ${item.description || ''}`.toLowerCase();
    let score = 0;

    if (nameLower === qLower) score += 1000;
    else if (nameLower.startsWith(qLower)) score += 650;
    else if (nameLower.includes(` ${qLower}`) || nameLower.includes(qLower)) score += 400;
    else if (addrLower.includes(qLower)) score += 180;

    const cat = (item.category || '').toUpperCase();
    if (
      cat === 'CIUDAD' ||
      cat === 'CITY' ||
      cat === 'TOWN' ||
      cat === 'VILLAGE' ||
      cat === 'DESTINO_CAMPER' ||
      cat === 'EUROPA_TOP'
    ) {
      score += 220;
    }

    // Desempate suave por cercanía (máximo +60 puntos si está muy cerca)
    if (item.distanceKm !== undefined) {
      score += Math.max(0, 60 - Math.min(60, item.distanceKm * 0.1));
    }
    return score;
  };

  // Obtener sugerencias instantáneas locales (0ms de latencia)
  const getInstantSuggestions = (cleanQuery: string): SearchResultItem[] => {
    const combined: SearchResultItem[] = [];
    const seen = new Set<string>();
    const coords = currentCoordsRef.current;

    if (!cleanQuery) {
      // Búsquedas recientes primero (hasta 5)
      recentSearches.forEach((rec) => {
        const key = `${rec.latitude.toFixed(4)}_${rec.longitude.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push({
            ...rec,
            distanceKm: coords
              ? Math.round(
                  haversine(
                    { latitude: coords.latitude, longitude: coords.longitude },
                    { latitude: rec.latitude, longitude: rec.longitude }
                  ) / 100
                ) / 10
              : rec.distanceKm,
          });
        }
      });

      // Destinos populares sugeridos por defecto
      POPULAR_DESTINATIONS.forEach((dest) => {
        const key = `${dest.latitude.toFixed(4)}_${dest.longitude.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push({
            id: dest.id,
            name: dest.name,
            latitude: dest.latitude,
            longitude: dest.longitude,
            category: dest.category,
            description: dest.subtitle,
            address: dest.subtitle,
            distanceKm: coords
              ? Math.round(
                  haversine(
                    { latitude: coords.latitude, longitude: coords.longitude },
                    { latitude: dest.latitude, longitude: dest.longitude }
                  ) / 100
                ) / 10
              : undefined,
          });
        }
      });
      return combined;
    }

    const qLower = cleanQuery.toLowerCase();

    // Filtrar destinos populares que coincidan con la búsqueda
    POPULAR_DESTINATIONS.filter(
      (d) => d.name.toLowerCase().includes(qLower) || d.subtitle.toLowerCase().includes(qLower)
    ).forEach((dest) => {
      const key = `${dest.latitude.toFixed(4)}_${dest.longitude.toFixed(4)}`;
      seen.add(key);
      combined.push({
        id: dest.id,
        name: dest.name,
        latitude: dest.latitude,
        longitude: dest.longitude,
        category: dest.category,
        description: dest.subtitle,
        address: dest.subtitle,
        distanceKm: coords
          ? Math.round(
              haversine(
                { latitude: coords.latitude, longitude: coords.longitude },
                { latitude: dest.latitude, longitude: dest.longitude }
              ) / 100
            ) / 10
          : undefined,
      });
    });

    // Añadir coincidencias inmediatas de la bóveda local offline
    try {
      const offlineMatches = offlineSpotVault.searchSpots(cleanQuery);
      offlineMatches.slice(0, 8).forEach((spot) => {
        const key = `${spot.latitude.toFixed(4)}_${spot.longitude.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push({
            id: spot.id,
            name: spot.name,
            latitude: spot.latitude,
            longitude: spot.longitude,
            category: spot.category,
            description: spot.description,
            address: [spot.address, spot.city, spot.province].filter(Boolean).join(', '),
            distanceKm: coords
              ? Math.round(
                  haversine(
                    { latitude: coords.latitude, longitude: coords.longitude },
                    { latitude: spot.latitude, longitude: spot.longitude }
                  ) / 100
                ) / 10
              : undefined,
          });
        }
      });
    } catch {}

    combined.sort((a, b) => scoreSearchResult(b, qLower) - scoreSearchResult(a, qLower));
    return combined;
  };

  // Búsqueda inteligente continua controlada con guarda de secuencia anti-sobrescritura
  useEffect(() => {
    const cleanQuery = query.trim();

    if (userDismissedRef.current || (!isFocused && !cleanQuery)) {
      setShowResults(false);
      return;
    }

    if (!cleanQuery) {
      requestSeqRef.current += 1;
      setSearchError(null);
      if (isFocused && !userDismissedRef.current) {
        const defaultDestinations = getInstantSuggestions('');
        setResults(defaultDestinations);
        setShowResults(true);
      } else {
        setShowResults(false);
      }
      setIsSearching(false);
      return;
    }

    const instantMatches = getInstantSuggestions(cleanQuery);
    setSearchError(null);
    if (!userDismissedRef.current) {
      setResults(instantMatches);
      if (instantMatches.length > 0) {
        setShowResults(true);
      }
    }

    if (cleanQuery.length < 2) {
      setIsSearching(false);
      return;
    }

    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }

    const seq = ++requestSeqRef.current;

    searchTimeout.current = setTimeout(async () => {
      if (userDismissedRef.current || seq !== requestSeqRef.current) return;
      setIsSearching(true);
      setSearchError(null);
      let cloudFailed = false;
      let geoFailed = false;

      try {
        const safeQuery = cleanQuery.replace(/[%_,()"\\]/g, ' ').trim();
        const combinedResults: SearchResultItem[] = [...instantMatches];
        const seenKeys = new Set<string>(
          instantMatches.map((m) => `${m.latitude.toFixed(4)}_${m.longitude.toFixed(4)}`)
        );

        // 1. Puntos en la nube (Supabase)
        try {
          const { data, error } = await supabase
            .from('locations')
            .select('id, name, latitude, longitude, category, description, address')
            .or(`name.ilike.%${safeQuery}%,address.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%`)
            .limit(10);

          if (seq !== requestSeqRef.current) return;

          if (!error && data) {
            data.forEach((item) => {
              const key = `${item.latitude.toFixed(4)}_${item.longitude.toFixed(4)}`;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                combinedResults.push({
                  ...item,
                  distanceKm: currentCoordsRef.current
                    ? Math.round(
                        haversine(
                          { latitude: currentCoordsRef.current.latitude, longitude: currentCoordsRef.current.longitude },
                          { latitude: item.latitude, longitude: item.longitude }
                        ) / 100
                      ) / 10
                    : undefined,
                });
              }
            });
          } else if (error) {
            cloudFailed = true;
          }
        } catch (cloudErr) {
          cloudFailed = true;
          Logger.warn('CockpitSearchBar', 'Cloud search offline', cloudErr);
        }

        // 2. Geocodificador OpenStreetMap Photon (ciudades, pueblos, destinos en toda Europa)
        try {
          const photonLat = currentCoordsRef.current?.latitude || 40.4168;
          const photonLng = currentCoordsRef.current?.longitude || -3.7038;
          const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(cleanQuery)}&lat=${photonLat}&lon=${photonLng}&limit=6`;

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3500);
          const geoRes = await fetch(photonUrl, { signal: controller.signal });
          clearTimeout(timeoutId);

          if (seq !== requestSeqRef.current) return;

          if (geoRes.ok) {
            const geoData = await geoRes.json();
            if (geoData?.features && Array.isArray(geoData.features)) {
              geoData.features.forEach((feat: any) => {
                const p = feat.properties;
                const coords = feat.geometry?.coordinates;
                if (!coords || coords.length < 2) return;
                const lat = coords[1];
                const lng = coords[0];
                const key = `${lat.toFixed(4)}_${lng.toFixed(4)}`;
                if (!seenKeys.has(key)) {
                  seenKeys.add(key);
                  const placeName = p.name || cleanQuery;
                  const subtitle = [p.street, p.city || p.town || p.village, p.state, p.country]
                    .filter(Boolean)
                    .join(', ');
                  combinedResults.push({
                    id: `geo-${p.osm_id || Math.random()}`,
                    name: placeName,
                    latitude: lat,
                    longitude: lng,
                    category: (p.osm_value || 'DESTINO').toUpperCase(),
                    description: subtitle || 'Destino en carretera',
                    address: subtitle,
                    distanceKm: currentCoordsRef.current
                      ? Math.round(
                          haversine(
                            { latitude: currentCoordsRef.current.latitude, longitude: currentCoordsRef.current.longitude },
                            { latitude: lat, longitude: lng }
                          ) / 100
                        ) / 10
                      : undefined,
                  });
                }
              });
            }
          } else {
            geoFailed = true;
          }
        } catch (_) {
          geoFailed = true;
        }

        if (seq !== requestSeqRef.current || userDismissedRef.current) return;

        const qLower = cleanQuery.toLowerCase();
        combinedResults.sort((a, b) => scoreSearchResult(b, qLower) - scoreSearchResult(a, qLower));

        setResults(combinedResults);
        if (combinedResults.length === 0 && cloudFailed && geoFailed) {
          setSearchError('Sin conexión para buscar nuevos destinos.');
        }
        setShowResults(true);
      } catch (e) {
        Logger.error('CockpitSearchBar', 'Fallo de búsqueda', e);
        if (seq === requestSeqRef.current) {
          setSearchError('No se pudo completar la búsqueda.');
          setShowResults(true);
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setIsSearching(false);
        }
      }
    }, 180);

    return () => {
      if (searchTimeout.current) clearTimeout(searchTimeout.current);
    };
  }, [query, isFocused]);

  const handleSelectResult = (item: SearchResultItem) => {
    userDismissedRef.current = true;
    Keyboard.dismiss();
    setIsFocused(false);
    setShowResults(false);
    setQuery(item.name);
    persistRecentSearch(item);
    onSelectSearchResult(item);
  };

  const handleClear = () => {
    requestSeqRef.current += 1;
    userDismissedRef.current = true;
    setQuery('');
    setResults([]);
    setSearchError(null);
    setShowResults(false);
    setIsFocused(false);
    Keyboard.dismiss();
  };

  return (
    <View style={styles.container}>
      {/* Barra de Búsqueda de Cabina (Glassmorphism Oscuro) */}
      <View style={styles.searchBar}>
        <Icon name="magnify" size={22} color="#38BDF8" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="¿A dónde quieres ir? (Ciudad, área o ruta...)"
          placeholderTextColor="#94A3B8"
          value={query}
          onChangeText={(text) => {
            userDismissedRef.current = false;
            setQuery(text);
            const clean = text.trim();
            if (clean.length > 0) {
              const matches = getInstantSuggestions(clean);
              if (matches.length > 0) {
                setResults(matches);
                setShowResults(true);
              }
            } else {
              if (isFocused) {
                const matches = getInstantSuggestions('');
                setResults(matches);
                setShowResults(true);
              } else {
                setShowResults(false);
              }
            }
          }}
          onFocus={() => {
            userDismissedRef.current = false;
            setIsFocused(true);
            const clean = query.trim();
            const matches = getInstantSuggestions(clean);
            if (matches.length > 0) {
              setResults(matches);
              setShowResults(true);
            }
            onFocusChange?.(true);
          }}
          onBlur={() => {
            setIsFocused(false);
            onFocusChange?.(false);
          }}
          returnKeyType="search"
          autoCorrect={false}
        />
        {isSearching && (
          <ActivityIndicator size="small" color="#10B981" style={styles.loadingSpinner} />
        )}
        {query.length > 0 && !isSearching && (
          <TouchableOpacity onPress={handleClear} style={styles.clearBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Icon name="close-circle" size={18} color="#94A3B8" />
          </TouchableOpacity>
        )}
      </View>

      {/* Resultados desplegables con diseño de tarjeta táctica */}
      {showResults && (
        <View style={styles.resultsDropdown}>
          <View style={styles.dropdownHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Icon name="compass-outline" size={14} color="#38BDF8" style={{ marginRight: 6 }} />
              <Text style={styles.dropdownHeaderText}>
                {query.trim().length === 0
                  ? recentSearches.length > 0
                    ? 'RECIENTES Y RECOMENDADOS'
                    : 'DESTINOS RECOMENDADOS'
                  : 'RESULTADOS DE BÚSQUEDA'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                userDismissedRef.current = true;
                setShowResults(false);
                setIsFocused(false);
                Keyboard.dismiss();
              }}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
              <Icon name="close" size={16} color="#94A3B8" />
            </TouchableOpacity>
          </View>
          {results.length === 0 && !isSearching ? (
            <View style={styles.emptyResultBox}>
              <Icon
                name={searchError ? 'wifi-off' : 'map-search-outline'}
                size={22}
                color={searchError ? '#F87171' : '#64748B'}
                style={{ marginBottom: 6 }}
              />
              <Text style={styles.emptyResultText}>
                {searchError || `No hay resultados para "${query.trim()}"`}
              </Text>
            </View>
          ) : (
            <FlatList
              data={results}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.resultRow}
                  onPress={() => handleSelectResult(item)}
                  activeOpacity={0.7}>
                  <View style={styles.resultIconPod}>
                    <Icon
                      name={
                        item.category.includes('CAMP')
                          ? 'tent'
                          : item.category.includes('GAS')
                          ? 'gas-station'
                          : item.category.includes('REST')
                          ? 'silverware-fork-knife'
                          : item.category.includes('BAR')
                          ? 'glass-cocktail'
                          : 'map-marker'
                      }
                      size={18}
                      color="#10B981"
                    />
                  </View>
                  <View style={styles.resultInfo}>
                    <Text style={styles.resultTitle} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.resultSub} numberOfLines={1}>
                      {item.address || item.category.replace(/_/g, ' ')}
                    </Text>
                  </View>
                  {item.distanceKm !== undefined && (
                    <View style={styles.distanceBadge}>
                      <Text style={styles.distanceText}>{item.distanceKm} km</Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}
              style={{ maxHeight: 240 }}
            />
          )}
        </View>
      )}

      {/* Chips de Filtro Rápido (Desplazamiento horizontal fluido - Solo visible sin desplegable activo) */}
      {!showResults && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
          style={styles.filterContainer}>
          {onOpenAdvancedFilters && (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onOpenAdvancedFilters}
              style={[
                styles.filterChip,
                styles.advancedFilterTrigger,
                hasActiveAdvancedFilters && styles.advancedFilterTriggerActive,
              ]}>
              <Icon
                name="tune-variant"
                size={15}
                color={hasActiveAdvancedFilters ? '#FFFFFF' : '#38BDF8'}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.filterChipText,
                  { color: hasActiveAdvancedFilters ? '#FFFFFF' : '#38BDF8', fontWeight: '800' },
                ]}>
                Filtros Pro
              </Text>
            </TouchableOpacity>
          )}
          {QUICK_FILTERS.map((f) => {
            const isActive = activeFilterId === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                activeOpacity={0.8}
                onPress={() => {
                  if (activeFilterId === f.id && f.id !== 'clean') {
                    onSelectFilter(QUICK_FILTERS[0]);
                  } else {
                    onSelectFilter(f);
                  }
                }}
                style={[
                  styles.filterChip,
                  isActive && {
                    backgroundColor: f.color,
                    borderColor: f.color,
                    shadowColor: f.color,
                    shadowOpacity: 0.4,
                    elevation: 6,
                  },
                ]}>
                <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    zIndex: 100,
  },
  emptyResultBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    paddingHorizontal: 16,
  },
  emptyResultText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 14,
    height: 50,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 10,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
    paddingVertical: 0,
  },
  loadingSpinner: {
    marginLeft: 8,
  },
  clearBtn: {
    padding: 4,
    marginLeft: 6,
  },
  resultsDropdown: {
    marginTop: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 12,
  },
  dropdownHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  dropdownHeaderText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.05)',
  },
  resultIconPod: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  resultInfo: {
    flex: 1,
  },
  resultTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  resultSub: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  distanceBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  distanceText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
  },
  filterContainer: {
    marginTop: 10,
  },
  filterScroll: {
    paddingRight: 10,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  advancedFilterTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderColor: 'rgba(56, 189, 248, 0.65)',
  },
  advancedFilterTriggerActive: {
    backgroundColor: '#0284C7',
    borderColor: '#38BDF8',
  },
  filterChipText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
});

export default CockpitSearchBar;
