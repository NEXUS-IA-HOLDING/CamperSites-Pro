/**
 * FASE 5: FEATURES PREMIUM
 * Funcionalidades avanzadas para suscripción
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Share,
  StyleSheet,
  Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { MAPBOX_ACCESS_TOKEN } from '@env';
import { VehicleRoutingService } from '../../services/VehicleRoutingService';
import { DeliveryStop, TSPOptimizationResult } from '../../types/assistant';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const formatDate = (date: Date): string => {
  return date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const generateICS = (trip: Trip): string => {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CamperSites//ES',
  ];
  trip.days.forEach((day, idx) => {
    const dtstart = day.date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    lines.push('BEGIN:VEVENT');
    lines.push(`DTSTART:${dtstart}`);
    lines.push(`SUMMARY:${trip.name} - Día ${idx + 1}`);
    lines.push(`DESCRIPTION:${day.notes || 'Sin notas'}`);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
};

// ─── Tipos ───────────────────────────────────────────────────────────────────

interface Location {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  price?: number;
}

interface DayPlan {
  date: Date;
  locations: Location[];
  notes: string;
  budget: number;
}

interface Trip {
  name: string;
  startDate: Date;
  endDate: Date;
  days: DayPlan[];
}

interface Region {
  id: string;
  name: string;
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number };
}

interface Folder {
  id: string;
  name: string;
  color: string;
  locations: Location[];
}

interface Stats {
  kmDriven: number;
  locationsVisited: number;
  daysOnRoad: number;
  countriesVisited: number;
}

// ─── Regiones predefinidas ───────────────────────────────────────────────────

const REGIONS: Region[] = [
  { id: 'andalucia', name: 'Andalucía', bounds: { minLat: 36.0, maxLat: 38.7, minLng: -7.5, maxLng: -1.7 } },
  { id: 'cataluna', name: 'Cataluña', bounds: { minLat: 40.5, maxLat: 42.9, minLng: 0.1, maxLng: 3.3 } },
  { id: 'madrid', name: 'Madrid', bounds: { minLat: 39.8, maxLat: 41.2, minLng: -4.6, maxLng: -3.0 } },
  { id: 'galicia', name: 'Galicia', bounds: { minLat: 41.8, maxLat: 43.8, minLng: -9.3, maxLng: -6.7 } },
];

// ─── 1. RUTAS MULTI-DESTINO Y REPARTO TSP (HASTA 50 PARADAS) ────────────────
export const MultiDestinationRoute = () => {
  const [stops, setStops] = useState<DeliveryStop[]>([
    { id: '1', address: 'Almacén Central (Origen)', latitude: 40.4168, longitude: -3.7038, estimatedUnloadMinutes: 0 },
    { id: '2', address: 'Calle Alcalá, 142 (Cliente A)', latitude: 40.4243, longitude: -3.6766, estimatedUnloadMinutes: 4 },
    { id: '3', address: 'Paseo de la Castellana, 89 (Cliente B)', latitude: 40.4439, longitude: -3.6923, estimatedUnloadMinutes: 5 },
    { id: '4', address: 'Gran Vía, 32 (Cliente C)', latitude: 40.4203, longitude: -3.7047, estimatedUnloadMinutes: 3 },
  ]);
  const [newStopAddress, setNewStopAddress] = useState('');
  const [isExpressMode, setIsExpressMode] = useState(false);
  const [tspResult, setTspResult] = useState<TSPOptimizationResult | null>(null);
  const [loading, setLoading] = useState(false);

  const addStop = () => {
    if (!newStopAddress.trim()) return;
    if (stops.length >= 50) {
      Alert.alert('Límite alcanzado', 'El asistente TSP soporta un máximo de 50 paradas por ruta.');
      return;
    }
    const origin = stops[0];
    // Offset sintético leve para simular geocodificación si no se dispone de conexión
    const latOffset = (Math.random() - 0.5) * 0.08;
    const lngOffset = (Math.random() - 0.5) * 0.08;
    const newStop: DeliveryStop = {
      id: `stop-${Date.now()}-${stops.length}`,
      address: newStopAddress.trim(),
      latitude: origin.latitude + latOffset,
      longitude: origin.longitude + lngOffset,
      estimatedUnloadMinutes: isExpressMode ? 2 : 4,
    };
    setStops(prev => [...prev, newStop]);
    setNewStopAddress('');
    setTspResult(null);
  };

  const removeStop = (id: string) => {
    if (stops.length <= 1) {
      Alert.alert('Aviso', 'Debes mantener al menos el punto de origen.');
      return;
    }
    setStops(prev => prev.filter(s => s.id !== id));
    setTspResult(null);
  };

  const addBulkDemoStops = (count: number) => {
    const origin = stops[0];
    const newBatch: DeliveryStop[] = [];
    const currentCount = stops.length;
    for (let i = 1; i <= count && currentCount + i <= 50; i++) {
      const latOffset = (Math.random() - 0.5) * 0.12;
      const lngOffset = (Math.random() - 0.5) * 0.12;
      newBatch.push({
        id: `batch-${Date.now()}-${i}`,
        address: `Entrega #${currentCount + i} (Paquete Express)`,
        latitude: origin.latitude + latOffset,
        longitude: origin.longitude + lngOffset,
        estimatedUnloadMinutes: isExpressMode ? 2 : 4,
      });
    }
    setStops(prev => [...prev, ...newBatch]);
    setTspResult(null);
  };

  const optimizeRoute = () => {
    if (stops.length < 2) return;
    setLoading(true);
    const origin = { latitude: stops[0].latitude, longitude: stops[0].longitude };
    const deliveryWaypoints = stops.slice(1);

    const speed = isExpressMode ? 42 : 36;
    const result = VehicleRoutingService.optimizeDeliveryStops(origin, deliveryWaypoints, speed);
    setTspResult(result);
    setLoading(false);
  };

  return (
    <View style={styles.container}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={styles.title}>Optimización de Ruta TSP ({stops.length}/50)</Text>
        <TouchableOpacity
          style={{
            backgroundColor: isExpressMode ? '#F97316' : '#E2E8F0',
            paddingVertical: 5,
            paddingHorizontal: 10,
            borderRadius: 12,
          }}
          onPress={() => setIsExpressMode(!isExpressMode)}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: isExpressMode ? '#FFF' : '#334155' }}>
            {isExpressMode ? '🚀 Modo Express (2m)' : '⏱️ Modo Estándar (4m)'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Input para añadir parada */}
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <TextInput
          style={{
            flex: 1,
            backgroundColor: '#F1F5F9',
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            fontSize: 13,
            color: '#0F172A',
          }}
          placeholder="Añadir dirección o cliente..."
          placeholderTextColor="#94A3B8"
          value={newStopAddress}
          onChangeText={setNewStopAddress}
        />
        <TouchableOpacity
          style={{
            backgroundColor: '#2E7D32',
            paddingHorizontal: 14,
            borderRadius: 10,
            justifyContent: 'center',
          }}
          onPress={addStop}>
          <Text style={{ color: '#FFF', fontWeight: '700' }}>+ Añadir</Text>
        </TouchableOpacity>
      </View>

      {/* Botón rápido para demo de 20 paradas */}
      {stops.length < 30 && (
        <TouchableOpacity
          style={{
            backgroundColor: '#F8FAFC',
            borderWidth: 1,
            borderColor: '#CBD5E1',
            borderRadius: 8,
            paddingVertical: 6,
            alignItems: 'center',
            marginBottom: 10,
          }}
          onPress={() => addBulkDemoStops(15)}>
          <Text style={{ fontSize: 11, color: '#0284C7', fontWeight: '600' }}>
            ⚡ Simular lote de 15 entregas de reparto (hasta 50 paradas)
          </Text>
        </TouchableOpacity>
      )}

      {/* Listado de paradas (o ruta optimizada) */}
      <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled={true}>
        {(tspResult ? tspResult.orderedStops : stops.slice(1)).map((s, idx) => (
          <View key={s.id} style={styles.waypoint}>
            <View style={{ flex: 1 }}>
              <Text style={styles.waypointText}>
                {s.sequenceOrder ? `#${s.sequenceOrder} ` : `${idx + 1}. `}
                {s.address}
              </Text>
              {s.estimatedArrival && (
                <Text style={{ fontSize: 11, color: '#10B981', fontWeight: '600', marginTop: 2 }}>
                  🕒 Llegada: {s.estimatedArrival} • Descarga: ~{s.estimatedUnloadMinutes} min
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={() => removeStop(s.id)}>
              <Icon name="close" size={20} color="#D32F2F" />
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      {stops.length >= 2 && (
        <TouchableOpacity
          style={[styles.optimizeBtn, loading && styles.btnDisabled]}
          onPress={optimizeRoute}
          disabled={loading}>
          <Text style={styles.optimizeBtnText}>
            {loading ? 'Optimizando TSP...' : `Optimizar Secuencia (${stops.length - 1} paradas)`}
          </Text>
        </TouchableOpacity>
      )}

      {tspResult && (
        <View style={styles.routeInfo}>
          <Text style={styles.routeInfoText}>Distancia de conducción: {tspResult.totalDistanceKm} km</Text>
          <Text style={styles.routeInfoText}>Tiempo al volante: {tspResult.totalDriveDurationMin} min</Text>
          <Text style={styles.routeInfoText}>Tiempo en descargas: {tspResult.totalServiceDurationMin} min</Text>
          <Text style={[styles.routeInfoText, { fontWeight: '800', color: '#16A34A', marginTop: 4 }]}>
            Jornada total estimada: {Math.floor(tspResult.totalDurationMin / 60)}h {tspResult.totalDurationMin % 60}m
          </Text>
        </View>
      )}
    </View>
  );
};

// ─── 2. PLANIFICADOR MULTI-DÍA ───────────────────────────────────────────────

export const TripPlanner = () => {
  const [trip, setTrip] = useState<Trip>({
    name: '',
    startDate: new Date(),
    endDate: new Date(),
    days: [],
  });

  const addDay = () => {
    const nextDate = new Date(trip.startDate);
    nextDate.setDate(nextDate.getDate() + trip.days.length);
    const newDay: DayPlan = { date: nextDate, locations: [], notes: '', budget: 0 };
    setTrip(prev => ({ ...prev, days: [...prev.days, newDay] }));
  };

  const removeDay = (idx: number) => {
    setTrip(prev => ({ ...prev, days: prev.days.filter((_, i) => i !== idx) }));
  };

  const updateDayNotes = (dayIndex: number, notes: string) => {
    setTrip(prev => {
      const updatedDays = [...prev.days];
      updatedDays[dayIndex] = { ...updatedDays[dayIndex], notes };
      return { ...prev, days: updatedDays };
    });
  };

  const calculateTripCost = () =>
    trip.days.reduce((total, day) =>
      total + day.locations.reduce((sum, loc) => sum + (loc.price || 0), 0), 0);

  const exportToCalendar = async () => {
    if (!trip.name) {
      Alert.alert('Falta nombre', 'Añade un nombre al viaje antes de exportar.');
      return;
    }
    try {
      const icsData = generateICS(trip);
      await Share.share({
        message: `Mi viaje "${trip.name}" en CamperSites\n\n${icsData}`,
        title: `Viaje: ${trip.name}`,
      });
    } catch (e) {
      console.error('exportToCalendar error:', e);
    }
  };

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.heading}>Planifica tu Viaje</Text>

      <TextInput
        placeholder="Nombre del viaje"
        placeholderTextColor="#9E9E9E"
        value={trip.name}
        onChangeText={name => setTrip(prev => ({ ...prev, name }))}
        style={styles.tripName}
      />

      {trip.days.map((day, idx) => (
        <View key={idx} style={styles.dayCard}>
          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>Día {idx + 1} — {formatDate(day.date)}</Text>
            <TouchableOpacity onPress={() => removeDay(idx)}>
              <Icon name="delete" size={18} color="#D32F2F" />
            </TouchableOpacity>
          </View>

          {day.locations.map((loc, locIdx) => (
            <View key={locIdx} style={styles.locationItem}>
              <Icon name="map-marker" size={18} color="#2E7D32" />
              <Text style={styles.locationName}>{loc.name}</Text>
              <Text style={styles.locationPrice}>{loc.price || 0}€</Text>
            </View>
          ))}

          <TextInput
            placeholder="Notas del día..."
            placeholderTextColor="#9E9E9E"
            value={day.notes}
            onChangeText={notes => updateDayNotes(idx, notes)}
            multiline
            style={styles.notes}
          />
        </View>
      ))}

      <TouchableOpacity style={styles.addDayBtn} onPress={addDay}>
        <Icon name="plus" size={20} color="#2E7D32" />
        <Text style={styles.addDayText}>Añadir día</Text>
      </TouchableOpacity>

      <View style={styles.tripSummary}>
        <Text style={styles.summaryTitle}>Resumen</Text>
        <Text style={styles.summaryText}>Duración: {trip.days.length} días</Text>
        <Text style={styles.summaryText}>
          Paradas: {trip.days.reduce((s, d) => s + d.locations.length, 0)}
        </Text>
        <Text style={styles.totalCost}>Coste estimado: {calculateTripCost()}€</Text>
      </View>

      <TouchableOpacity style={styles.exportBtn} onPress={exportToCalendar}>
        <Icon name="calendar-export" size={20} color="#FFF" />
        <Text style={styles.exportBtnText}>Exportar a Calendario</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

// ─── 3. MODO OFFLINE ─────────────────────────────────────────────────────────

export const OfflineManager = () => {
  const [downloadedRegions, setDownloadedRegions] = useState<Region[]>([]);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    loadDownloadedRegions();
  }, []);

  const loadDownloadedRegions = async () => {
    try {
      const raw = await AsyncStorage.getItem('offline_regions');
      if (raw) setDownloadedRegions(JSON.parse(raw));
    } catch (e) {
      console.error('loadDownloadedRegions error:', e);
    }
  };

  const isDownloaded = (regionId: string) =>
    downloadedRegions.some(r => r.id === regionId);

  const downloadRegion = async (region: Region) => {
    if (isDownloaded(region.id)) {
      Alert.alert('Ya guardada', `${region.name} ya está marcada en tus regiones offline.`);
      return;
    }
    setDownloading(true);

    try {
      const updated = [...downloadedRegions, region];
      setDownloadedRegions(updated);
      await AsyncStorage.setItem('offline_regions', JSON.stringify(updated));
      Alert.alert(
        'Región Offline Guardada',
        `Se han guardado los metadatos y límites de ${region.name} para consulta rápida de puntos locales. Los mapas visuales completos requieren caché previa del visor.`
      );
    } catch (e) {
      console.error('downloadRegion error:', e);
      Alert.alert('Error', 'No se pudo guardar la región offline.');
    } finally {
      setDownloading(false);
    }
  };

  const deleteRegion = async (regionId: string) => {
    Alert.alert(
      'Eliminar región',
      '¿Eliminar esta región offline guardada?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              const updated = downloadedRegions.filter(r => r.id !== regionId);
              setDownloadedRegions(updated);
              await AsyncStorage.setItem('offline_regions', JSON.stringify(updated));
            } catch (e) {
              console.error('deleteRegion error:', e);
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      style={styles.darkContainer}
      contentContainerStyle={{ paddingBottom: 110 }}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.darkHeading}>Regiones Offline (Puntos Locales)</Text>

      <View style={styles.regionList}>
        {REGIONS.map(region => (
          <TouchableOpacity
            key={region.id}
            style={[styles.darkRegionCard, isDownloaded(region.id) && styles.darkRegionDownloaded]}
            onPress={() => downloadRegion(region)}
            disabled={downloading}>
            <Icon
              name={isDownloaded(region.id) ? 'check-circle' : 'bookmark-plus-outline'}
              size={26}
              color={isDownloaded(region.id) ? '#10B981' : '#38BDF8'}
            />
            <Text style={styles.darkRegionName}>{region.name}</Text>
            <Text style={styles.darkRegionSize}>
              {isDownloaded(region.id) ? 'Guardada' : 'Guardar'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {downloadedRegions.length > 0 && (
        <View style={styles.downloadedSection}>
          <Text style={styles.darkDownloadedTitle}>Regiones Guardadas</Text>
          {downloadedRegions.map(region => (
            <View key={region.id} style={styles.darkDownloadedItem}>
              <Icon name="check-circle" size={20} color="#10B981" />
              <Text style={styles.darkDownloadedName}>{region.name}</Text>
              <TouchableOpacity onPress={() => deleteRegion(region.id)}>
                <Icon name="delete" size={20} color="#EF4444" />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
};

// ─── 4. FAVORITOS AVANZADOS ──────────────────────────────────────────────────

const FOLDERS_KEY = 'premium_folders';

export const AdvancedFavorites = () => {
  const [folders, setFolders] = useState<Folder[]>([
    { id: '1', name: 'Playas', color: '#2196F3', locations: [] },
    { id: '2', name: 'Montaña', color: '#4CAF50', locations: [] },
    { id: '3', name: 'Ciudades', color: '#FF9800', locations: [] },
  ]);
  const [newFolderName, setNewFolderName] = useState('');
  const [showNewFolder, setShowNewFolder] = useState(false);

  useEffect(() => {
    loadFolders();
  }, []);

  const loadFolders = async () => {
    try {
      const raw = await AsyncStorage.getItem(FOLDERS_KEY);
      if (raw) setFolders(JSON.parse(raw));
    } catch (e) {
      console.error('loadFolders error:', e);
    }
  };

  const saveFolders = async (updated: Folder[]) => {
    try {
      await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('saveFolders error:', e);
    }
  };

  const createFolder = () => {
    if (!newFolderName.trim()) return;
    const colors = ['#E91E63', '#9C27B0', '#3F51B5', '#00BCD4', '#009688'];
    const newFolder: Folder = {
      id: Date.now().toString(),
      name: newFolderName.trim(),
      color: colors[Math.floor(Math.random() * colors.length)],
      locations: [],
    };
    const updated = [...folders, newFolder];
    setFolders(updated);
    saveFolders(updated);
    setNewFolderName('');
    setShowNewFolder(false);
  };

  const shareFolder = async (folder: Folder) => {
    try {
      const locationList = folder.locations.map(l => `• ${l.name}`).join('\n');
      await Share.share({
        title: `Mis favoritos: ${folder.name}`,
        message: `📍 ${folder.name} — ${folder.locations.length} ubicaciones\n\n${locationList}\n\nCompartido desde CamperSites Pro`,
      });
    } catch (e) {
      console.error('shareFolder error:', e);
    }
  };

  const deleteFolder = (folderId: string) => {
    Alert.alert('Eliminar carpeta', '¿Eliminar esta carpeta y sus favoritos?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: () => {
          const updated = folders.filter(f => f.id !== folderId);
          setFolders(updated);
          saveFolders(updated);
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={styles.darkContainer}
      contentContainerStyle={{ paddingBottom: 110 }}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.darkHeading}>Carpetas de Favoritos</Text>

      {folders.map(folder => (
        <View key={folder.id} style={[styles.darkFolder, { borderLeftColor: folder.color }]}>
          <View style={styles.folderHeader}>
            <View style={styles.folderTitle}>
              <View style={[styles.colorDot, { backgroundColor: folder.color }]} />
              <Text style={styles.darkFolderName}>{folder.name}</Text>
              <Text style={styles.darkFolderCount}>({folder.locations.length})</Text>
            </View>
            <View style={styles.folderActions}>
              <TouchableOpacity onPress={() => shareFolder(folder)} style={styles.actionIcon}>
                <Icon name="share-variant" size={18} color="#38BDF8" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => deleteFolder(folder.id)} style={styles.actionIcon}>
                <Icon name="delete" size={18} color="#EF4444" />
              </TouchableOpacity>
            </View>
          </View>

          {folder.locations.length === 0 && (
            <Text style={styles.darkEmptyFolder}>Sin ubicaciones aún</Text>
          )}

          {folder.locations.map(loc => (
            <View key={loc.id} style={styles.favLocation}>
              <Icon name="map-marker" size={18} color={folder.color} />
              <Text style={styles.darkFavLocationName}>{loc.name}</Text>
            </View>
          ))}
        </View>
      ))}

      {showNewFolder ? (
        <View style={styles.darkNewFolderForm}>
          <TextInput
            placeholder="Nombre de la carpeta"
            placeholderTextColor="#64748B"
            value={newFolderName}
            onChangeText={setNewFolderName}
            style={styles.darkNewFolderInput}
            autoFocus
          />
          <View style={styles.newFolderButtons}>
            <TouchableOpacity style={styles.darkCancelBtn} onPress={() => setShowNewFolder(false)}>
              <Text style={styles.darkCancelBtnText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.darkCreateBtn} onPress={createFolder}>
              <Text style={styles.createBtnText}>Crear</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={styles.darkCreateFolderBtn} onPress={() => setShowNewFolder(true)}>
          <Icon name="folder-plus" size={22} color="#10B981" />
          <Text style={styles.darkCreateFolderText}>Crear carpeta</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
};

// ─── 5. ESTADÍSTICAS Y LOGROS ────────────────────────────────────────────────

const STATS_KEY = 'user_stats';

export const StatsAndAchievements = () => {
  const [stats, setStats] = useState<Stats>({
    kmDriven: 0,
    locationsVisited: 0,
    daysOnRoad: 0,
    countriesVisited: 0,
  });

  useEffect(() => {
    loadStats();
  }, []);

  const loadStats = async () => {
    try {
      const raw = await AsyncStorage.getItem(STATS_KEY);
      if (raw) setStats(JSON.parse(raw));
    } catch (e) {
      console.error('loadStats error:', e);
    }
  };

  const achievements = [
    {
      id: 'explorer',
      name: 'Explorador',
      description: 'Visita 10 ubicaciones',
      unlocked: stats.locationsVisited >= 10,
      icon: 'compass',
    },
    {
      id: 'adventurer',
      name: 'Aventurero',
      description: '1.000 km recorridos',
      unlocked: stats.kmDriven >= 1000,
      icon: 'road',
    },
    {
      id: 'camper',
      name: 'Camper Pro',
      description: '30 días en ruta',
      unlocked: stats.daysOnRoad >= 30,
      icon: 'trophy',
    },
    {
      id: 'worldtraveler',
      name: 'Viajero',
      description: 'Visita 3 países',
      unlocked: stats.countriesVisited >= 3,
      icon: 'earth',
    },
  ];

  const unlockedCount = achievements.filter(a => a.unlocked).length;

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.heading}>Tus Estadísticas</Text>

      <View style={styles.statsGrid}>
        <View style={styles.statCard}>
          <Icon name="road-variant" size={36} color="#2E7D32" />
          <Text style={styles.statValue}>{stats.kmDriven.toLocaleString('es-ES')}</Text>
          <Text style={styles.statLabel}>Kilómetros</Text>
        </View>
        <View style={styles.statCard}>
          <Icon name="map-marker-multiple" size={36} color="#1976D2" />
          <Text style={styles.statValue}>{stats.locationsVisited}</Text>
          <Text style={styles.statLabel}>Lugares</Text>
        </View>
        <View style={styles.statCard}>
          <Icon name="calendar" size={36} color="#FF6F00" />
          <Text style={styles.statValue}>{stats.daysOnRoad}</Text>
          <Text style={styles.statLabel}>Días en Ruta</Text>
        </View>
        <View style={styles.statCard}>
          <Icon name="earth" size={36} color="#4CAF50" />
          <Text style={styles.statValue}>{stats.countriesVisited}</Text>
          <Text style={styles.statLabel}>Países</Text>
        </View>
      </View>

      <Text style={styles.achievementsTitle}>
        Logros ({unlockedCount}/{achievements.length})
      </Text>

      {achievements.map(achievement => (
        <View
          key={achievement.id}
          style={[styles.achievement, achievement.unlocked && styles.achievementUnlocked]}>
          <Icon
            name={achievement.icon}
            size={28}
            color={achievement.unlocked ? '#FFD700' : '#BDBDBD'}
          />
          <View style={styles.achievementInfo}>
            <Text style={[styles.achievementName, achievement.unlocked && styles.achievementNameUnlocked]}>
              {achievement.name}
            </Text>
            <Text style={styles.achievementDesc}>{achievement.description}</Text>
          </View>
          {achievement.unlocked && <Icon name="check-circle" size={22} color="#4CAF50" />}
        </View>
      ))}
    </ScrollView>
  );
};

// ─── Estilos ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5', padding: 16 },
  darkContainer: { flex: 1, backgroundColor: '#0F172A', padding: 16 },
  title: { fontSize: 20, fontWeight: '700', color: '#1A1A2E', marginBottom: 16 },
  heading: { fontSize: 22, fontWeight: '800', color: '#1A1A2E', marginBottom: 20 },
  darkHeading: { fontSize: 22, fontWeight: '800', color: '#F8FAFC', marginBottom: 20 },

  // Multi-destino
  waypoint: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#FFF', padding: 12, borderRadius: 8, marginBottom: 8, elevation: 1 },
  waypointText: { fontSize: 14, color: '#333', flex: 1 },
  optimizeBtn: { backgroundColor: '#2E7D32', padding: 14, borderRadius: 10, alignItems: 'center', marginTop: 12 },
  optimizeBtnText: { color: '#FFF', fontWeight: '700', fontSize: 15 },
  btnDisabled: { opacity: 0.5 },
  routeInfo: { backgroundColor: '#E8F5E9', padding: 16, borderRadius: 10, marginTop: 12 },
  routeInfoText: { fontSize: 14, color: '#2E7D32', marginBottom: 4 },

  // Trip planner
  tripName: { backgroundColor: '#FFF', borderRadius: 8, padding: 12, fontSize: 16, marginBottom: 16, borderWidth: 1, borderColor: '#E0E0E0' },
  dayCard: { backgroundColor: '#FFF', borderRadius: 10, padding: 16, marginBottom: 12, elevation: 2 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  dayTitle: { fontSize: 15, fontWeight: '700', color: '#1A1A2E' },
  locationItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  locationName: { flex: 1, fontSize: 13, color: '#333' },
  locationPrice: { fontSize: 13, fontWeight: '600', color: '#2E7D32' },
  notes: { backgroundColor: '#F9F9F9', borderRadius: 6, padding: 10, marginTop: 8, minHeight: 60, fontSize: 13, color: '#555', borderWidth: 1, borderColor: '#E0E0E0' },
  addDayBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, backgroundColor: '#FFF', borderRadius: 10, borderWidth: 1, borderColor: '#2E7D32', marginBottom: 16 },
  addDayText: { fontSize: 14, color: '#2E7D32', fontWeight: '600' },
  tripSummary: { backgroundColor: '#E8F5E9', padding: 16, borderRadius: 10, marginBottom: 16 },
  summaryTitle: { fontSize: 16, fontWeight: '700', color: '#1B5E20', marginBottom: 8 },
  summaryText: { fontSize: 14, color: '#2E7D32', marginBottom: 2 },
  totalCost: { fontSize: 16, fontWeight: '800', color: '#1B5E20', marginTop: 8 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#1976D2', padding: 14, borderRadius: 10, marginBottom: 24 },
  exportBtnText: { color: '#FFF', fontWeight: '700', fontSize: 15 },

  // Offline manager
  regionList: { gap: 10, marginBottom: 16 },
  regionCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFF', padding: 16, borderRadius: 10, elevation: 2 },
  regionDownloaded: { backgroundColor: '#E8F5E9' },
  regionName: { flex: 1, fontSize: 15, fontWeight: '600', color: '#333' },
  regionSize: { fontSize: 12, color: '#757575' },
  progress: { backgroundColor: '#FFF', padding: 16, borderRadius: 10, marginBottom: 12 },
  progressText: { fontSize: 13, color: '#333', marginBottom: 8 },
  progressBar: { height: 8, backgroundColor: '#E0E0E0', borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#2E7D32', borderRadius: 4 },
  downloadedSection: { marginTop: 8 },
  downloadedTitle: { fontSize: 15, fontWeight: '700', color: '#1A1A2E', marginBottom: 10 },
  downloadedItem: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFF', padding: 12, borderRadius: 8, marginBottom: 8 },
  downloadedName: { flex: 1, fontSize: 14, color: '#333' },
  darkRegionCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1E293B', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#334155' },
  darkRegionDownloaded: { borderColor: '#10B981', backgroundColor: 'rgba(16, 185, 129, 0.12)' },
  darkRegionName: { flex: 1, fontSize: 15, fontWeight: '600', color: '#F8FAFC' },
  darkRegionSize: { fontSize: 12, color: '#94A3B8', fontWeight: '600' },
  darkDownloadedTitle: { fontSize: 15, fontWeight: '700', color: '#F8FAFC', marginBottom: 10 },
  darkDownloadedItem: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#1E293B', padding: 12, borderRadius: 10, marginBottom: 8, borderWidth: 1, borderColor: '#334155' },
  darkDownloadedName: { flex: 1, fontSize: 14, color: '#F8FAFC' },

  // Favorites (Dark Cockpit)
  darkFolder: { backgroundColor: '#1E293B', borderRadius: 12, padding: 16, marginBottom: 12, borderLeftWidth: 4, borderWidth: 1, borderColor: '#334155' },
  darkFolderName: { fontSize: 15, fontWeight: '700', color: '#F8FAFC' },
  darkFolderCount: { fontSize: 13, color: '#94A3B8' },
  darkEmptyFolder: { fontSize: 12, color: '#64748B', fontStyle: 'italic', marginBottom: 4 },
  darkFavLocationName: { fontSize: 13, color: '#E2E8F0' },
  darkNewFolderForm: { backgroundColor: '#1E293B', padding: 16, borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: '#334155' },
  darkNewFolderInput: { backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#334155', borderRadius: 8, padding: 10, fontSize: 14, color: '#F8FAFC', marginBottom: 12 },
  darkCancelBtn: { flex: 1, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#475569', alignItems: 'center' },
  darkCancelBtnText: { color: '#CBD5E1', fontWeight: '600' },
  darkCreateBtn: { flex: 1, padding: 10, borderRadius: 8, backgroundColor: '#10B981', alignItems: 'center' },
  darkCreateFolderBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, backgroundColor: '#1E293B', borderRadius: 12, borderWidth: 1, borderColor: '#10B981', marginBottom: 24 },
  darkCreateFolderText: { fontSize: 14, color: '#10B981', fontWeight: '700' },

  // Favorites
  folder: { backgroundColor: '#FFF', borderRadius: 10, padding: 16, marginBottom: 12, elevation: 2, borderLeftWidth: 4 },
  folderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  folderTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  colorDot: { width: 12, height: 12, borderRadius: 6 },
  folderName: { fontSize: 15, fontWeight: '700', color: '#1A1A2E' },
  folderCount: { fontSize: 13, color: '#757575' },
  folderActions: { flexDirection: 'row', gap: 4 },
  actionIcon: { padding: 4 },
  emptyFolder: { fontSize: 12, color: '#BDBDBD', fontStyle: 'italic', marginBottom: 4 },
  favLocation: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  favLocationName: { fontSize: 13, color: '#333' },
  newFolderForm: { backgroundColor: '#FFF', padding: 16, borderRadius: 10, marginBottom: 12 },
  newFolderInput: { borderWidth: 1, borderColor: '#E0E0E0', borderRadius: 8, padding: 10, fontSize: 14, marginBottom: 12 },
  newFolderButtons: { flexDirection: 'row', gap: 10 },
  cancelBtn: { flex: 1, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#E0E0E0', alignItems: 'center' },
  cancelBtnText: { color: '#757575', fontWeight: '600' },
  createBtn: { flex: 1, padding: 10, borderRadius: 8, backgroundColor: '#2E7D32', alignItems: 'center' },
  createBtnText: { color: '#FFF', fontWeight: '700' },
  createFolderBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, backgroundColor: '#FFF', borderRadius: 10, borderWidth: 1, borderColor: '#2E7D32', marginBottom: 24 },
  createFolderText: { fontSize: 14, color: '#2E7D32', fontWeight: '600' },

  // Stats
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 24 },
  statCard: { flex: 1, minWidth: '45%', backgroundColor: '#FFF', borderRadius: 10, padding: 16, alignItems: 'center', elevation: 2 },
  statValue: { fontSize: 24, fontWeight: '800', color: '#1A1A2E', marginTop: 8 },
  statLabel: { fontSize: 11, color: '#757575', marginTop: 4, textAlign: 'center' },
  achievementsTitle: { fontSize: 17, fontWeight: '700', color: '#1A1A2E', marginBottom: 12 },
  achievement: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#FFF', padding: 14, borderRadius: 10, marginBottom: 10, elevation: 1, opacity: 0.6 },
  achievementUnlocked: { opacity: 1, borderLeftWidth: 3, borderLeftColor: '#FFD700' },
  achievementInfo: { flex: 1 },
  achievementName: { fontSize: 14, fontWeight: '700', color: '#9E9E9E' },
  achievementNameUnlocked: { color: '#1A1A2E' },
  achievementDesc: { fontSize: 12, color: '#BDBDBD', marginTop: 2 },
});

// ─── Modelo de negocio ───────────────────────────────────────────────────────
/*
GRATIS:
- ✅ GPS ilimitado
- ✅ Navegación ilimitada
- ✅ Alertas radares + controles
- ✅ 5.000 ubicaciones
- ✅ 5 favoritos

PREMIUM (9.99€/mes):
- ✅ 15.000+ ubicaciones
- ✅ Rutas multi-destino optimizadas
- ✅ Planificador multi-día con exportación
- ✅ Mapas offline por región
- ✅ Carpetas favoritos ilimitadas + compartir
- ✅ Estadísticas y logros
- ✅ Sin anuncios
- ✅ Soporte prioritario
*/
