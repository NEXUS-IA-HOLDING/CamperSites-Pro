/**
 * CamperBookingModal.tsx
 * Motor de Reservas B2B de Parcelas y Estancias Camper
 * CamperSites Pro - Central de Reservas Integrada
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  b2bReservationService,
  validateVehicleDimensions,
  PITCH_DIMENSIONS,
  AVAILABLE_ADDONS,
  PitchType,
  B2BReservationResult,
} from '../services/B2BReservationService';
import { vehicleCatalogService } from '../services/VehicleCatalogService';
import { offlineSpotVault } from '../services/OfflineSpotVaultService';

export interface PartnerCampsite {
  id: string;
  name: string;
  region: string;
  rating: number;
  pricePerNight: number;
  availablePitches: number;
  badge: string;
}

export const PARTNER_CAMPSITES: PartnerCampsite[] = [
  // MADRID & CENTRO
  { id: 'area_sierra_madrid_01', name: 'Área Camper Sierra Norte', region: 'Madrid', rating: 4.8, pricePerNight: 16.50, availablePitches: 8, badge: 'DGT 0 Emisiones' },
  { id: 'area_aranjuez_02', name: 'Camping & Camper Resort Aranjuez', region: 'Madrid', rating: 4.7, pricePerNight: 19.00, availablePitches: 14, badge: 'Río Tajo & Jardines' },

  // CATALUÑA
  { id: 'camping_costa_brava_03', name: 'Camping Resort Costa Brava Nautic', region: 'Girona, Cataluña', rating: 4.9, pricePerNight: 24.00, availablePitches: 5, badge: 'Playa & Piscina' },
  { id: 'area_delta_ebro_04', name: 'Camper Park Delta del Ebro Ecoturismo', region: 'Tarragona, Cataluña', rating: 4.8, pricePerNight: 15.00, availablePitches: 16, badge: 'Flamencos & Arrozales' },
  { id: 'area_garrotxa_volcans_05', name: 'Área Camper La Garrotxa Santa Pau', region: 'Girona, Cataluña', rating: 4.8, pricePerNight: 14.50, availablePitches: 9, badge: 'Parque Volcánico' },
  { id: 'area_montserrat_06', name: 'Montserrat Natura Camper Haven', region: 'Barcelona, Cataluña', rating: 4.6, pricePerNight: 17.00, availablePitches: 6, badge: 'Monasterio 360°' },

  // ANDALUCÍA
  { id: 'area_cabo_gata_07', name: 'Área Ecoturismo Cabo de Gata', region: 'Almería, Andalucía', rating: 4.7, pricePerNight: 14.00, availablePitches: 12, badge: 'Parque Natural' },
  { id: 'area_tarifa_wind_08', name: 'Tarifa Camper Beach Haven', region: 'Cádiz, Andalucía', rating: 4.6, pricePerNight: 19.50, availablePitches: 6, badge: 'Kitesurf & Playa' },
  { id: 'area_ronda_malaga_09', name: 'Área Autocaravanas La Rondeña', region: 'Málaga, Andalucía', rating: 4.8, pricePerNight: 15.00, availablePitches: 10, badge: 'Tajo de Ronda' },
  { id: 'area_sevilla_bellavista_10', name: 'Camper Park Sevilla Direct Bus', region: 'Sevilla, Andalucía', rating: 4.7, pricePerNight: 18.00, availablePitches: 15, badge: 'Bus al Centro' },
  { id: 'area_cazorla_jaen_11', name: 'Área Parque Natural Sierra de Cazorla', region: 'Jaén, Andalucía', rating: 4.9, pricePerNight: 13.50, availablePitches: 11, badge: 'Nacimiento Guadalquivir' },
  { id: 'area_sierra_nevada_12', name: 'Camper Station Sierra Nevada Cumbres', region: 'Granada, Andalucía', rating: 4.7, pricePerNight: 16.00, availablePitches: 7, badge: 'Esquí & Nieve' },

  // ASTURIAS & CANTABRIA
  { id: 'camping_picos_europa_13', name: 'Camping Picos de Europa Cangas', region: 'Cangas de Onís, Asturias', rating: 4.9, pricePerNight: 21.00, availablePitches: 4, badge: 'Montaña & Covadonga' },
  { id: 'area_llanes_costa_14', name: 'Área Camper Llanes Playas Acantiladas', region: 'Asturias', rating: 4.8, pricePerNight: 15.50, availablePitches: 8, badge: 'Costas Cantábricas' },
  { id: 'area_cabarceno_15', name: 'Área Parque de la Naturaleza Cabárceno', region: 'Cantabria', rating: 4.8, pricePerNight: 12.00, availablePitches: 18, badge: 'Safari & Lago' },
  { id: 'area_san_vicente_16', name: 'San Vicente de la Barquera Surf Camper', region: 'Cantabria', rating: 4.7, pricePerNight: 17.50, availablePitches: 9, badge: 'Surf & Ría' },

  // GALICIA
  { id: 'camping_rias_baixas_17', name: 'Camping Rías Baixas O Grove', region: 'Pontevedra, Galicia', rating: 4.8, pricePerNight: 20.00, availablePitches: 9, badge: 'Gastronomía & Mar' },
  { id: 'area_fisterra_atlantico_18', name: 'Área Camper Finisterre O Cabalo', region: 'A Coruña, Galicia', rating: 4.9, pricePerNight: 13.00, availablePitches: 14, badge: 'Faro Fin del Mundo' },
  { id: 'area_ribeira_sacra_19', name: 'Camper Park Cañones del Sil Ourense', region: 'Ourense, Galicia', rating: 4.8, pricePerNight: 14.00, availablePitches: 7, badge: 'Miradores Fluviales' },

  // ARAGÓN & PIRINEOS
  { id: 'area_pirineos_ordesa_20', name: 'Camper Park Pirineos Ordesa Monte Perdido', region: 'Huesca, Aragón', rating: 4.8, pricePerNight: 18.00, availablePitches: 7, badge: 'Esquí & Senderismo' },
  { id: 'area_albarracin_medieval_21', name: 'Área Albarracín Ciudad Medieval', region: 'Teruel, Aragón', rating: 4.9, pricePerNight: 13.00, availablePitches: 12, badge: 'Patrimonio de la Humanidad' },

  // COMUNIDAD VALENCIANA & MURCIA
  { id: 'area_valencia_albufera_22', name: 'Área Albufera Camper Park El Saler', region: 'Valencia', rating: 4.7, pricePerNight: 15.00, availablePitches: 11, badge: 'Playa & Albufera' },
  { id: 'area_costa_blanca_calpe_23', name: 'Calpe Austral Camper Park', region: 'Alicante', rating: 4.8, pricePerNight: 16.50, availablePitches: 10, badge: 'Peñón de Ifach' },
  { id: 'area_manga_murcia_24', name: 'Área Camper La Manga Mar Menor', region: 'Murcia', rating: 4.6, pricePerNight: 14.00, availablePitches: 13, badge: 'Sol Todo el Año' },

  // CASTILLA Y LEÓN & EXTREMADURA
  { id: 'area_merida_romana_25', name: 'Área Camper Mérida Monumental', region: 'Badajoz, Extremadura', rating: 4.8, pricePerNight: 12.50, availablePitches: 14, badge: 'Teatro Romano' },
  { id: 'area_salamanca_tormes_26', name: 'Camper Park Salamanca Río Tormes', region: 'Salamanca, Castilla y León', rating: 4.7, pricePerNight: 14.00, availablePitches: 12, badge: 'Catedrales & Paseo' },
  { id: 'area_gredos_avila_27', name: 'Área Sierra de Gredos Valle del Tiétar', region: 'Ávila, Castilla y León', rating: 4.8, pricePerNight: 12.00, availablePitches: 8, badge: 'Cumbres & Piscinas Naturales' },
  { id: 'area_monfrague_28', name: 'Camper Monfragüe Birdwatching', region: 'Cáceres, Extremadura', rating: 4.9, pricePerNight: 15.00, availablePitches: 9, badge: 'Reserva de la Biosfera' },

  // PAÍS VASCO & NAVARRA
  { id: 'area_zarautz_euskadi_29', name: 'Gran Camping Zarautz Talai Mendi', region: 'Gipuzkoa, País Vasco', rating: 4.8, pricePerNight: 23.00, availablePitches: 6, badge: 'Vistas al Cantábrico' },
  { id: 'area_arguedas_bardenas_30', name: 'Área Arguedas Desierto de Bardenas', region: 'Navarra', rating: 4.8, pricePerNight: 10.00, availablePitches: 20, badge: 'Cuevas Trogloditas' },

  // PORTUGAL
  { id: 'area_sagres_algarve_31', name: 'Sagres ASA Cabo de São Vicente', region: 'Algarve, Portugal', rating: 4.7, pricePerNight: 13.00, availablePitches: 15, badge: 'Surf & Acantilados' },
  { id: 'area_ericeira_surf_32', name: 'Ericeira Camping World Surf Reserve', region: 'Lisboa, Portugal', rating: 4.8, pricePerNight: 18.00, availablePitches: 10, badge: 'Reserva Mundial de Surf' },
];

interface CamperBookingModalProps {
  visible: boolean;
  areaId?: string;
  areaName?: string;
  onClose: () => void;
  onBookingSuccess?: (booking: B2BReservationResult) => void;
}

const parseStrictISODate = (dateStr: string): Date | null => {
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
};

export const CamperBookingModal: React.FC<CamperBookingModalProps> = ({
  visible,
  areaId = 'area_sierra_madrid_01',
  areaName = 'Área Camper Sierra Norte (Madrid)',
  onClose,
  onBookingSuccess,
}) => {
  const [activeAreaId, setActiveAreaId] = useState(areaId);
  const [activeAreaName, setActiveAreaName] = useState(areaName);
  const [showAreaPicker, setShowAreaPicker] = useState(false);
  const [areaSearchQuery, setAreaSearchQuery] = useState('');

  const getTodayStr = () => new Date().toISOString().split('T')[0];
  const getTomorrowStr = () => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().split('T')[0];
  };

  const [pitchType, setPitchType] = useState<PitchType>('comfort_medium');
  const [vehicleLength, setVehicleLength] = useState('6.0');
  const [vehicleHeight, setVehicleHeight] = useState('2.6');
  const [selectedAddons, setSelectedAddons] = useState<string[]>(['addon_electricity']);
  const [checkInDate, setCheckInDate] = useState(getTodayStr());
  const [checkOutDate, setCheckOutDate] = useState(getTomorrowStr());
  const [licensePlate, setLicensePlate] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<B2BReservationResult | null>(null);
  const [confirmedEstimatedTotal, setConfirmedEstimatedTotal] = useState<number | null>(null);

  useEffect(() => {
    setActiveAreaId(areaId);
    setActiveAreaName(areaName);
  }, [areaId, areaName, visible]);

  useEffect(() => {
    if (visible) {
      vehicleCatalogService.loadUserVehicleSetup().then((setup) => {
        if (setup) {
          if (setup.length) setVehicleLength(String(setup.length));
          if (setup.height) setVehicleHeight(String(setup.height));
          if (setup.length > 8.0) {
            setPitchType('xxl_heavy');
          } else if (setup.length > 6.0) {
            setPitchType('comfort_medium');
          } else {
            setPitchType('standard_small');
          }
        }
      });
    }
  }, [visible]);

  const allAvailableCampsites = useMemo(() => {
    const list: PartnerCampsite[] = [...PARTNER_CAMPSITES];
    const seenIds = new Set(list.map((c) => c.id));
    const vault = offlineSpotVault.getAllSpots();
    for (const s of vault) {
      if (!seenIds.has(s.id)) {
        list.push({
          id: s.id,
          name: s.name,
          region: s.city ? `${s.city}, ${s.province || 'España'}` : s.province || 'España',
          rating: 4.8,
          pricePerNight: s.price && s.price > 0 ? s.price : 14.5,
          availablePitches: 8,
          badge: s.has_electricity ? '⚡ Luz & Agua' : '🏕️ Área Verificada',
        });
        seenIds.add(s.id);
      }
    }
    return list;
  }, []);

  const selectedArea = useMemo(
    () => allAvailableCampsites.find((c) => c.id === activeAreaId),
    [allAvailableCampsites, activeAreaId]
  );

  const dateValidation = useMemo(() => {
    const inDate = parseStrictISODate(checkInDate);
    if (!inDate) {
      return { isValid: false, message: 'Fecha de entrada inválida. Usa el formato YYYY-MM-DD.' };
    }
    const outDate = parseStrictISODate(checkOutDate);
    if (!outDate) {
      return { isValid: false, message: 'Fecha de salida inválida. Usa el formato YYYY-MM-DD.' };
    }
    const diffDays = Math.round((outDate.getTime() - inDate.getTime()) / (1000 * 3600 * 24));
    if (diffDays <= 0) {
      return { isValid: false, message: 'La fecha de salida debe ser posterior a la fecha de entrada.' };
    }
    return { isValid: true, message: '' };
  }, [checkInDate, checkOutDate]);

  const numVehicleLength = parseFloat(vehicleLength) || 0;
  const numVehicleHeight = parseFloat(vehicleHeight) || 0;
  const dimensionValidation = validateVehicleDimensions(pitchType, numVehicleLength, numVehicleHeight);

  const toggleAddon = (id: string) => {
    setSelectedAddons((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const baseQuote = b2bReservationService.calculateQuote(
    checkInDate,
    checkOutDate,
    pitchType,
    selectedAddons
  );

  const quote = useMemo(() => {
    const areaPrice = selectedArea?.pricePerNight;
    if (areaPrice && areaPrice > 0) {
      const nightlyRate = areaPrice;
      const baseTotal = Math.round(nightlyRate * baseQuote.nights * 100) / 100;
      const subtotal = baseTotal + baseQuote.addonsTotal;
      const platformFee = Math.round(subtotal * 0.1 * 100) / 100;
      const taxesTotal = Math.round((subtotal + platformFee) * 0.21 * 100) / 100;
      const totalAmount = Math.round((subtotal + platformFee + taxesTotal) * 100) / 100;
      return {
        ...baseQuote,
        nightlyRate,
        baseTotal,
        platformFee,
        taxesTotal,
        totalAmount,
      };
    }
    return baseQuote;
  }, [baseQuote, selectedArea]);

  const handleConfirmReservation = async () => {
    if (!dimensionValidation.isValid) {
      Alert.alert(
        'Dimensiones incompatibles',
        dimensionValidation.message || 'Tu vehículo supera las dimensiones permitidas para la parcela.'
      );
      return;
    }

    if (!dateValidation.isValid) {
      Alert.alert('Fechas inválidas', dateValidation.message);
      return;
    }

    if (!licensePlate.trim()) {
      Alert.alert('Matrícula requerida', 'Introduce la matrícula de tu vehículo para la solicitud de acceso.');
      return;
    }

    if (!customerEmail.trim() || !customerEmail.includes('@')) {
      Alert.alert('Correo Electrónico requerido', 'Introduce un correo válido para recibir la copia de tu solicitud de pre-reserva.');
      return;
    }

    setLoading(true);
    try {
      const res = await b2bReservationService.createReservation({
        areaId: activeAreaId,
        areaName: activeAreaName,
        checkInDate: checkInDate.trim(),
        checkOutDate: checkOutDate.trim(),
        pitchType,
        vehicleLengthMeters: numVehicleLength,
        vehicleHeightMeters: numVehicleHeight,
        licensePlate: licensePlate.trim().toUpperCase(),
        addons: selectedAddons,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim().toLowerCase(),
        customerPhone: customerPhone.trim(),
      });

      const finalBooking: B2BReservationResult = {
        ...res,
        status: 'pending_payment',
        nightlyRate: quote.nightlyRate,
        baseTotal: quote.baseTotal,
        platformFee: quote.platformFee,
        taxesTotal: quote.taxesTotal,
        totalAmount: quote.totalAmount,
      };

      setConfirmedEstimatedTotal(quote.totalAmount);
      setConfirmedBooking(finalBooking);
      onBookingSuccess?.(finalBooking);
    } catch (error: any) {
      Alert.alert('Error', error?.message || 'No se pudo enviar la solicitud. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const filteredCampsites = allAvailableCampsites.filter((c) => {
    const q = areaSearchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.region.toLowerCase().includes(q) ||
      c.badge.toLowerCase().includes(q)
    );
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>🏕️ Central de Reservas B2B</Text>
              <TouchableOpacity
                style={styles.headerAreaBadge}
                onPress={() => setShowAreaPicker(true)}
                activeOpacity={0.7}
              >
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  📍 {activeAreaName}
                </Text>
                <Icon name="chevron-down" size={14} color="#00E676" style={{ marginLeft: 4 }} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => {
                setConfirmedBooking(null);
                onClose();
              }}>
              <Icon name="close" size={24} color="#FFF" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
            {confirmedBooking ? (
              /* VISTA DE RESUMEN DE PRE-RESERVA */
              <View style={styles.confirmationWrap}>
                <View style={styles.successIconCircle}>
                  <Icon name="check-bold" size={38} color="#00E676" />
                </View>
                <Text style={styles.confTitle}>Solicitud de Pre-Reserva Enviada</Text>
                <Text style={styles.confSubtitle}>
                  El operador del área confirmará la disponibilidad, el pago y el código de barrera directamente contigo (no se ha realizado ningún cargo en la app).
                </Text>

                <View style={styles.voucherCard}>
                  <View style={styles.voucherHeader}>
                    <Text style={styles.voucherIdText}>{confirmedBooking.bookingId}</Text>
                    <Text style={styles.voucherStatusBadge}>PENDIENTE OPERADOR</Text>
                  </View>

                  <View style={styles.pinSection}>
                    <Text style={styles.pinLabel}>ACCESO Y PAGO EN EL ÁREA</Text>
                    <Text style={styles.pinInfoText}>
                      El código de barrera y las instrucciones de pago se confirman directamente por el operador del área tras revisar tu solicitud.
                    </Text>
                  </View>

                  <View style={styles.voucherDetailsGrid}>
                    <View style={styles.voucherRow}>
                      <Text style={styles.vLabel}>Área:</Text>
                      <Text style={styles.vVal}>{confirmedBooking.areaName}</Text>
                    </View>
                    <View style={styles.voucherRow}>
                      <Text style={styles.vLabel}>Matrícula:</Text>
                      <Text style={styles.vVal}>{confirmedBooking.licensePlate}</Text>
                    </View>
                    <View style={styles.voucherRow}>
                      <Text style={styles.vLabel}>Estancia:</Text>
                      <Text style={styles.vVal}>
                        {confirmedBooking.checkInDate} ➔ {confirmedBooking.checkOutDate} ({confirmedBooking.numberOfNights} noches)
                      </Text>
                    </View>
                    <View style={styles.voucherRow}>
                      <Text style={styles.vLabel}>Importe Estimado:</Text>
                      <Text style={styles.vValHighlight}>
                        {(confirmedEstimatedTotal ?? confirmedBooking.totalAmount).toFixed(2)} € (pago al operador)
                      </Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.doneBtn}
                  onPress={() => {
                    setConfirmedBooking(null);
                    setConfirmedEstimatedTotal(null);
                    onClose();
                  }}>
                  <Text style={styles.doneBtnText}>Cerrar y Volver</Text>
                </TouchableOpacity>
              </View>
            ) : (
              /* FORMULARIO DE RESERVA B2B */
              <View>
                {/* 1. Selector de Camping o Área Camper */}
                <Text style={styles.formSectionTitle}>1. Camping o Área Camper</Text>
                <TouchableOpacity
                  style={styles.campsiteChoiceCard}
                  onPress={() => setShowAreaPicker(true)}
                  activeOpacity={0.8}>
                  <View style={styles.campsiteChoiceLeft}>
                    <View style={styles.campsiteChoiceIconWrap}>
                      <Icon name="tent" size={24} color="#00E676" />
                    </View>
                    <View style={styles.campsiteChoiceInfo}>
                      <Text style={styles.campsiteChoiceName}>{activeAreaName}</Text>
                      <Text style={styles.campsiteChoiceMeta}>
                        Toca para elegir entre campings y áreas asociadas
                      </Text>
                    </View>
                  </View>
                  <View style={styles.campsiteChangeBadge}>
                    <Icon name="swap-horizontal" size={16} color="#00E676" />
                    <Text style={styles.campsiteChangeBadgeText}>Cambiar</Text>
                  </View>
                </TouchableOpacity>

                {/* 2. Selector de Tipo de Parcela según Medida */}
                <Text style={styles.formSectionTitle}>2. Dimensiones de Vehículo y Parcela</Text>

                <View style={styles.dimensionsRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Longitud Vehículo (m)</Text>
                    <TextInput
                      style={styles.textInput}
                      value={vehicleLength}
                      onChangeText={setVehicleLength}
                      placeholder="6.8"
                      placeholderTextColor="#64748B"
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Altura / Gálibo (m)</Text>
                    <TextInput
                      style={styles.textInput}
                      value={vehicleHeight}
                      onChangeText={setVehicleHeight}
                      placeholder="2.9"
                      placeholderTextColor="#64748B"
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                {/* Chip interactivo de compatibilidad de gálibo */}
                <View
                  style={[
                    styles.compatibilityChip,
                    dimensionValidation.isValid
                      ? styles.compatibilityChipValid
                      : styles.compatibilityChipInvalid,
                  ]}>
                  <Icon
                    name={dimensionValidation.isValid ? 'check-decagram' : 'alert-circle'}
                    size={20}
                    color={dimensionValidation.isValid ? '#00E676' : '#EF4444'}
                  />
                  <View style={styles.compatibilityContent}>
                    <Text
                      style={[
                        styles.compatibilityText,
                        dimensionValidation.isValid
                          ? styles.compatibilityTextValid
                          : styles.compatibilityTextInvalid,
                      ]}>
                      {dimensionValidation.message}
                    </Text>
                    {!dimensionValidation.isValid && dimensionValidation.recommendedPitchType && (
                      <TouchableOpacity
                        style={styles.switchPitchBtn}
                        onPress={() => setPitchType(dimensionValidation.recommendedPitchType!)}>
                        <Text style={styles.switchPitchBtnText}>
                          Cambiar a parcela recomendada ({dimensionValidation.recommendedPitchType === 'comfort_medium' ? 'Autocaravana' : 'Liner / XXL'})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <View style={styles.pitchTypeRow}>
                  <TouchableOpacity
                    style={[styles.pitchBtn, pitchType === 'standard_small' && styles.pitchBtnActive]}
                    onPress={() => setPitchType('standard_small')}>
                    <Icon name="van-passenger" size={24} color={pitchType === 'standard_small' ? '#000' : '#CBD5E1'} />
                    <Text style={[styles.pitchBtnTitle, pitchType === 'standard_small' && styles.pitchBtnTitleActive]}>
                      Camper Corta
                    </Text>
                    <Text style={[styles.pitchBtnSub, pitchType === 'standard_small' && styles.pitchBtnSubActive]}>
                      &lt;6.0m (16€/n)
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.pitchBtn, pitchType === 'comfort_medium' && styles.pitchBtnActive]}
                    onPress={() => setPitchType('comfort_medium')}>
                    <Icon name="caravan" size={24} color={pitchType === 'comfort_medium' ? '#000' : '#CBD5E1'} />
                    <Text style={[styles.pitchBtnTitle, pitchType === 'comfort_medium' && styles.pitchBtnTitleActive]}>
                      Autocaravana
                    </Text>
                    <Text style={[styles.pitchBtnSub, pitchType === 'comfort_medium' && styles.pitchBtnSubActive]}>
                      6-8m (22€/n)
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.pitchBtn, pitchType === 'xxl_heavy' && styles.pitchBtnActive]}
                    onPress={() => setPitchType('xxl_heavy')}>
                    <Icon name="truck-trailer" size={24} color={pitchType === 'xxl_heavy' ? '#000' : '#CBD5E1'} />
                    <Text style={[styles.pitchBtnTitle, pitchType === 'xxl_heavy' && styles.pitchBtnTitleActive]}>
                      Liner / XXL
                    </Text>
                    <Text style={[styles.pitchBtnSub, pitchType === 'xxl_heavy' && styles.pitchBtnSubActive]}>
                      &gt;8.0m (28€/n)
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* 3. Fechas de Estancia */}
                <Text style={styles.formSectionTitle}>3. Fechas y Matrícula para Barrera</Text>
                <View style={styles.datesRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Entrada</Text>
                    <TextInput
                      style={styles.textInput}
                      value={checkInDate}
                      onChangeText={setCheckInDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor="#64748B"
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Salida</Text>
                    <TextInput
                      style={styles.textInput}
                      value={checkOutDate}
                      onChangeText={setCheckOutDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor="#64748B"
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Matrícula</Text>
                    <TextInput
                      style={[styles.textInput, styles.plateInput]}
                      value={licensePlate}
                      onChangeText={setLicensePlate}
                      placeholder="9999-XXX"
                      placeholderTextColor="#64748B"
                      autoCapitalize="characters"
                    />
                  </View>
                </View>

                {/* 4. Servicios y Suplementos */}
                <Text style={styles.formSectionTitle}>4. Servicios y Tomas Eléctricas</Text>
                {AVAILABLE_ADDONS.map((addon) => {
                  const isChecked = selectedAddons.includes(addon.id);
                  return (
                    <TouchableOpacity
                      key={addon.id}
                      style={[styles.addonRow, isChecked && styles.addonRowChecked]}
                      onPress={() => toggleAddon(addon.id)}>
                      <Icon name={addon.icon} size={22} color={isChecked ? '#00E676' : '#94A3B8'} />
                      <Text style={[styles.addonName, isChecked && styles.addonNameChecked]}>
                        {addon.name}
                      </Text>
                      <Text style={styles.addonPrice}>+{addon.pricePerNight} €/noche</Text>
                      <Icon
                        name={isChecked ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
                        size={22}
                        color={isChecked ? '#00E676' : '#64748B'}
                        style={{ marginLeft: 8 }}
                      />
                    </TouchableOpacity>
                  );
                })}

                {/* 5. Datos de Contacto y Envío de PIN */}
                <Text style={styles.formSectionTitle}>5. Datos de Contacto y Envío de Voucher</Text>
                <View style={{ marginBottom: 12 }}>
                  <View style={{ flexDirection: 'row', marginBottom: 8 }}>
                    <View style={[styles.inputCol, { marginHorizontal: 0, marginRight: 6 }]}>
                      <Text style={styles.inputLabel}>Nombre y Apellidos</Text>
                      <TextInput
                        style={styles.textInput}
                        value={customerName}
                        onChangeText={setCustomerName}
                        placeholder="Nombre titular"
                        placeholderTextColor="#64748B"
                      />
                    </View>
                    <View style={[styles.inputCol, { marginHorizontal: 0, marginLeft: 6 }]}>
                      <Text style={styles.inputLabel}>Teléfono Móvil</Text>
                      <TextInput
                        style={styles.textInput}
                        value={customerPhone}
                        onChangeText={setCustomerPhone}
                        placeholder="+34 600 000 000"
                        placeholderTextColor="#64748B"
                        keyboardType="phone-pad"
                      />
                    </View>
                  </View>
                  <View>
                    <Text style={styles.inputLabel}>Correo Electrónico (Voucher & PIN barrera)</Text>
                    <TextInput
                      style={styles.textInput}
                      value={customerEmail}
                      onChangeText={setCustomerEmail}
                      placeholder="tu.correo@ejemplo.com"
                      placeholderTextColor="#64748B"
                      keyboardType="email-address"
                      autoCapitalize="none"
                    />
                  </View>
                </View>

                {/* 6. Resumen de Precios y Comisión B2B */}
                <View style={styles.quoteCard}>
                  <Text style={styles.quoteTitle}>6. Desglose de Facturación B2B</Text>
                  <View style={styles.quoteRow}>
                    <Text style={styles.qLabel}>
                      Estancia ({quote.nights} noches x {quote.nightlyRate.toFixed(2)} €):
                    </Text>
                    <Text style={styles.qVal}>{quote.baseTotal.toFixed(2)} €</Text>
                  </View>
                  <View style={styles.quoteRow}>
                    <Text style={styles.qLabel}>Suplementos seleccionados:</Text>
                    <Text style={styles.qVal}>{quote.addonsTotal.toFixed(2)} €</Text>
                  </View>
                  <View style={styles.quoteRow}>
                    <Text style={styles.qLabel}>Comisión gestión CamperSites (10%):</Text>
                    <Text style={styles.qVal}>{quote.platformFee.toFixed(2)} €</Text>
                  </View>
                  <View style={styles.quoteRow}>
                    <Text style={styles.qLabel}>IVA aplicable (21%):</Text>
                    <Text style={styles.qVal}>{quote.taxesTotal.toFixed(2)} €</Text>
                  </View>
                  <View style={[styles.quoteRow, styles.quoteTotalRow]}>
                    <Text style={styles.qTotalLabel}>Total Estimado (pago en operador):</Text>
                    <Text style={styles.qTotalVal}>{quote.totalAmount.toFixed(2)} €</Text>
                  </View>
                </View>

                {!dateValidation.isValid && (
                  <Text style={{ color: '#FCA5A5', fontSize: 12, marginBottom: 10, fontWeight: '600' }}>
                    ⚠️ {dateValidation.message}
                  </Text>
                )}

                {/* Botón de Confirmación */}
                <TouchableOpacity
                  style={[
                    styles.bookActionBtn,
                    (loading || !dimensionValidation.isValid || !dateValidation.isValid) && styles.bookActionBtnDisabled,
                  ]}
                  disabled={loading || !dimensionValidation.isValid || !dateValidation.isValid}
                  onPress={handleConfirmReservation}>
                  {loading ? (
                    <ActivityIndicator color="#000" />
                  ) : (
                    <Text
                      style={[
                        styles.bookActionBtnText,
                        (!dimensionValidation.isValid || !dateValidation.isValid) && styles.bookActionBtnTextDisabled,
                      ]}>
                      {!dimensionValidation.isValid
                        ? 'Vehículo Excede Parcela • No Permitido'
                        : !dateValidation.isValid
                        ? 'Revisa las Fechas (YYYY-MM-DD)'
                        : `Enviar Solicitud de Pre-Reserva • ${quote.totalAmount.toFixed(2)} €`}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          {/* OVERLAY INLINE SELECTOR DE CAMPINGS / ÁREAS ASOCIADAS (Sin Modal anidado) */}
          {showAreaPicker && (
            <View style={[StyleSheet.absoluteFill, styles.pickerOverlay]}>
              <View style={styles.pickerContainer}>
                <View style={styles.pickerHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickerTitle}>🏕️ Elegir Camping / Área Camper</Text>
                    <Text style={styles.pickerSubtitle}>Red de campings con solicitud directa</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.closePickerBtn}
                    onPress={() => setShowAreaPicker(false)}>
                    <Icon name="close" size={20} color="#FFF" />
                  </TouchableOpacity>
                </View>

                {/* Buscador en tiempo real */}
                <View style={styles.pickerSearchWrap}>
                  <Icon name="magnify" size={20} color="#64748B" />
                  <TextInput
                    style={styles.pickerSearchInput}
                    placeholder="Buscar camping, área o provincia..."
                    placeholderTextColor="#64748B"
                    value={areaSearchQuery}
                    onChangeText={setAreaSearchQuery}
                    autoCapitalize="none"
                  />
                  {areaSearchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setAreaSearchQuery('')}>
                      <Icon name="close-circle" size={18} color="#94A3B8" />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Lista de Campings Asociados */}
                <ScrollView style={styles.pickerList} showsVerticalScrollIndicator={false}>
                  {filteredCampsites.length === 0 ? (
                    <View style={styles.pickerEmptyState}>
                      <Icon name="tent" size={40} color="#64748B" />
                      <Text style={styles.pickerEmptyText}>No se encontraron campings con ese criterio</Text>
                    </View>
                  ) : (
                    filteredCampsites.map((c) => {
                      const isSelected = c.id === activeAreaId;
                      return (
                        <TouchableOpacity
                          key={c.id}
                          style={[styles.pickerItem, isSelected && styles.pickerItemSelected]}
                          onPress={() => {
                            setActiveAreaId(c.id);
                            setActiveAreaName(`${c.name} (${c.region})`);
                            setShowAreaPicker(false);
                          }}>
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <View style={styles.pickerItemHeaderRow}>
                              <Text style={styles.pickerItemName}>{c.name}</Text>
                              <View style={styles.pickerItemBadge}>
                                <Text style={styles.pickerItemBadgeText}>{c.badge}</Text>
                              </View>
                            </View>
                            <Text style={styles.pickerItemRegion}>📍 {c.region} • ⭐ {c.rating} • {c.availablePitches} parcelas libres</Text>
                            <Text style={styles.pickerItemPrice}>Desde {c.pricePerNight.toFixed(2)} € / noche</Text>
                          </View>
                          {isSelected ? (
                            <Icon name="check-circle" size={24} color="#00E676" />
                          ) : (
                            <Icon name="chevron-right" size={22} color="#64748B" />
                          )}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: '#121820',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: '90%',
    paddingBottom: 24,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  headerTitle: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '800',
  },
  headerSubtitle: {
    color: '#00E676',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: '#1E293B',
  },
  content: {
    padding: 16,
  },
  formSectionTitle: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 8,
  },
  pitchTypeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pitchBtn: {
    flex: 1,
    backgroundColor: '#1A222D',
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: '#263445',
  },
  pitchBtnActive: {
    backgroundColor: '#00E676',
    borderColor: '#00E676',
  },
  pitchBtnTitle: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 6,
  },
  pitchBtnTitleActive: {
    color: '#000',
    fontWeight: '800',
  },
  pitchBtnSub: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 2,
  },
  pitchBtnSubActive: {
    color: '#121820',
    fontWeight: '700',
  },
  datesRow: {
    flexDirection: 'row',
    marginBottom: 14,
  },
  inputCol: {
    flex: 1,
    marginHorizontal: 4,
  },
  inputLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: '#0A0E14',
    borderWidth: 1,
    borderColor: '#263445',
    borderRadius: 8,
    color: '#FFF',
    paddingHorizontal: 8,
    paddingVertical: 8,
    fontSize: 12,
  },
  plateInput: {
    color: '#00E676',
    fontWeight: '800',
    textAlign: 'center',
  },
  addonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1A222D',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#263445',
  },
  addonRowChecked: {
    borderColor: '#00E676',
    backgroundColor: '#13281E',
  },
  addonName: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 12,
    marginLeft: 10,
  },
  addonNameChecked: {
    color: '#FFF',
    fontWeight: '700',
  },
  addonPrice: {
    color: '#FFD600',
    fontSize: 11,
    fontWeight: '700',
  },
  quoteCard: {
    backgroundColor: '#1A222D',
    borderRadius: 12,
    padding: 14,
    marginTop: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#263445',
  },
  quoteTitle: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 8,
  },
  quoteRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 3,
  },
  qLabel: {
    color: '#94A3B8',
    fontSize: 11,
  },
  qVal: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  quoteTotalRow: {
    borderTopWidth: 1,
    borderTopColor: '#263445',
    paddingTop: 8,
    marginTop: 6,
  },
  qTotalLabel: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '800',
  },
  qTotalVal: {
    color: '#00E676',
    fontSize: 16,
    fontWeight: '900',
  },
  bookActionBtn: {
    backgroundColor: '#00E676',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 20,
  },
  bookActionBtnDisabled: {
    backgroundColor: '#334155',
  },
  bookActionBtnText: {
    color: '#000',
    fontSize: 14,
    fontWeight: '900',
  },
  confirmationWrap: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  successIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#13281E',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#00E676',
    marginBottom: 12,
  },
  confTitle: {
    color: '#FFF',
    fontSize: 17,
    fontWeight: '800',
  },
  confSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  voucherCard: {
    backgroundColor: '#1A222D',
    borderRadius: 16,
    padding: 16,
    width: '100%',
    marginVertical: 16,
    borderWidth: 1,
    borderColor: '#263445',
    alignItems: 'center',
  },
  voucherHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    borderBottomWidth: 1,
    borderBottomColor: '#263445',
    paddingBottom: 8,
    marginBottom: 12,
  },
  voucherIdText: {
    color: '#00E676',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: 1,
  },
  voucherStatusBadge: {
    backgroundColor: '#00E676',
    color: '#000',
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  qrPlaceholder: {
    alignItems: 'center',
    marginVertical: 8,
  },
  qrCodeText: {
    color: '#64748B',
    fontSize: 9,
    marginTop: 4,
  },
  pinSection: {
    backgroundColor: '#0A0E14',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    marginVertical: 10,
    alignItems: 'center',
    width: '100%',
  },
  pinLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
  },
  pinInfoText: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  voucherDetailsGrid: {
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: '#263445',
    paddingTop: 8,
    marginTop: 6,
  },
  voucherRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 2,
  },
  vLabel: {
    color: '#94A3B8',
    fontSize: 11,
  },
  vVal: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  vValHighlight: {
    color: '#00E676',
    fontSize: 13,
    fontWeight: '800',
  },
  doneBtn: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 24,
    width: '100%',
    alignItems: 'center',
  },
  doneBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  dimensionsRow: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  compatibilityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    marginTop: 4,
    marginBottom: 12,
  },
  compatibilityChipValid: {
    backgroundColor: '#13281E',
    borderColor: '#00E676',
  },
  compatibilityChipInvalid: {
    backgroundColor: '#2C1214',
    borderColor: '#EF4444',
  },
  compatibilityContent: {
    flex: 1,
    marginLeft: 8,
  },
  compatibilityText: {
    fontSize: 11,
    fontWeight: '600',
  },
  compatibilityTextValid: {
    color: '#00E676',
  },
  compatibilityTextInvalid: {
    color: '#FCA5A5',
  },
  switchPitchBtn: {
    marginTop: 6,
    backgroundColor: '#EF4444',
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    alignSelf: 'flex-start',
  },
  switchPitchBtnText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '800',
  },
  bookActionBtnTextDisabled: {
    color: '#94A3B8',
  },
  headerAreaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  campsiteChoiceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16,
  },
  campsiteChoiceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  campsiteChoiceIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#00E67640',
  },
  campsiteChoiceInfo: {
    flex: 1,
  },
  campsiteChoiceName: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '700',
  },
  campsiteChoiceMeta: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  campsiteChangeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#00E67618',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#00E67650',
  },
  campsiteChangeBadgeText: {
    color: '#00E676',
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 4,
  },
  pickerOverlay: {
    zIndex: 50,
    elevation: 50,
    backgroundColor: 'rgba(0,0,0,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  pickerContainer: {
    width: '100%',
    maxHeight: '80%',
    backgroundColor: '#1E293B',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 16,
  },
  pickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  pickerTitle: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '800',
  },
  pickerSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  closePickerBtn: {
    padding: 6,
    borderRadius: 16,
    backgroundColor: '#0F172A',
  },
  pickerSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  pickerSearchInput: {
    flex: 1,
    color: '#FFF',
    fontSize: 13,
    marginLeft: 6,
  },
  pickerList: {
    maxHeight: 380,
  },
  pickerEmptyState: {
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerEmptyText: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 10,
    textAlign: 'center',
  },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    backgroundColor: '#0F172A',
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  pickerItemSelected: {
    borderColor: '#00E676',
    backgroundColor: '#13281E',
  },
  pickerItemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  pickerItemName: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  pickerItemBadge: {
    backgroundColor: '#00E67620',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  pickerItemBadgeText: {
    color: '#00E676',
    fontSize: 10,
    fontWeight: '700',
  },
  pickerItemRegion: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  pickerItemPrice: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
});
