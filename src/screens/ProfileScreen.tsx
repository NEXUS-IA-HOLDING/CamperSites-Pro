/**
 * ProfileScreen - Perfil, vehículo y reputación
 * CamperSites Pro - YRYS
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  Alert,
  TextInput,
  Modal,
  Image,
  Linking,
  Share,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import {
  getUserTrustProfile,
  getProgressToNextLevel,
  TRUST_LEVELS,
  type UserTrustProfile,
  type TrustLevel,
} from '../lib/communityAlerts';
import AdminActivationPanel from '../components/AdminActivationPanel';
import { CamperSitesTheme as theme } from '../theme';
import {
  OfflineManager,
  StatsAndAchievements,
  TripPlanner,
  MultiDestinationRoute,
} from '../features/premium';
import { VEHICLE_CURSORS, VehicleCursorType } from '../types/assistant';
import { CamperRewardsModal } from '../components/CamperRewardsModal';
import { camperRewardsService } from '../services/CamperRewardsService';
import Geolocation from 'react-native-geolocation-service';
import { AffiliatePartnersModal } from '../components/AffiliatePartnersModal';
import { CamperBookingModal } from '../components/CamperBookingModal';
import { CamperTravelPlannerModal } from '../components/CamperTravelPlannerModal';
import { GooglePlaySupportCard } from '../components/GooglePlaySupportCard';
import { AdminDashboardModal, AdminTab } from '../components/AdminDashboardModal';
import { adminService, UserPlan, UserRole } from '../services/AdminService';
import { subscriptionService } from '../services/SubscriptionService';
import { AppConfig } from '../config/AppConfig';
import { CURRENT_VERSION } from '../services/UpdateService';
import { AudioAlertService } from '../services/AudioAlertService';
import { VehicleCatalogModal } from '../components/VehicleCatalogModal';
import { vehicleCatalogService, UserVehicleSetup } from '../services/VehicleCatalogService';
import AuthScreen from './AuthScreen';

const VEHICLE_STORAGE_KEY = '@camper_vehicle_config';

// Tipos de vehículo predefinidos (Multivehículo: Camper, Moto, 4x4, Coche, MTB, Camión y SOS)
const VEHICLE_TYPES = [
  { key: 'furgoneta', label: 'Furgoneta Camper', emoji: '🚐', maxHeight: 2.6, maxWidth: 2.0, maxLength: 6.0 },
  { key: 'autocaravana_s', label: 'Autocaravana <6m', emoji: '🏕️', maxHeight: 3.0, maxWidth: 2.3, maxLength: 5.9 },
  { key: 'autocaravana_m', label: 'Autocaravana 6-7m', emoji: '🚌', maxHeight: 3.2, maxWidth: 2.3, maxLength: 7.0 },
  { key: 'autocaravana_l', label: 'Autocaravana >7m', emoji: '🚍', maxHeight: 3.5, maxWidth: 2.5, maxLength: 9.0 },
  { key: 'caravana', label: 'Coche + Caravana', emoji: '🏠', maxHeight: 2.8, maxWidth: 2.3, maxLength: 10.0 },
  { key: 'moto_trail', label: 'Moto Trail / Monte', emoji: '🏍️', maxHeight: 1.4, maxWidth: 0.95, maxLength: 2.2 },
  { key: 'moto_carretera', label: 'Moto Carretera / Sport', emoji: '🏁', maxHeight: 1.25, maxWidth: 0.85, maxLength: 2.1 },
  { key: 'offroad_4x4', label: '4x4 Off-Road / Overland', emoji: '🚙', maxHeight: 2.15, maxWidth: 2.0, maxLength: 4.9 },
  { key: 'coche', label: 'Coche Turismo / SUV', emoji: '🚗', maxHeight: 1.6, maxWidth: 1.9, maxLength: 4.5 },
  { key: 'bicicleta_mtb', label: 'Bicicleta MTB / Gravel', emoji: '🚵', maxHeight: 1.2, maxWidth: 0.7, maxLength: 1.8 },
  { key: 'camion_rigido', label: 'Camión Rígido / Pesado', emoji: '🚚', maxHeight: 3.8, maxWidth: 2.5, maxLength: 10.0 },
  { key: 'camion_trailer', label: 'Tráiler / Articulado', emoji: '🚛', maxHeight: 4.0, maxWidth: 2.55, maxLength: 16.5 },
  { key: 'furgon_reparto', label: 'Courier / Furgón Pro', emoji: '🚐💨', maxHeight: 2.7, maxWidth: 2.1, maxLength: 6.5 },
  { key: 'sos_rescate', label: 'Modo SOS / Perdido', emoji: '🆘', maxHeight: 0, maxWidth: 0, maxLength: 0 },
  { key: 'custom', label: 'Personalizado', emoji: '📐', maxHeight: 0, maxWidth: 0, maxLength: 0 },
];

export interface VehicleConfig {
  type: string;
  height: string; // metros
  width: string;  // metros
  length: string; // metros
  weight: string; // kg / MMA
  axles: string;  // número de ejes (2, 3, 4+)
  fuelType: string; // diesel, diesel_plus, gasolina, glp, gnc, electrico, hibrido
  rangeKm: string;  // km
  tankCapacity: string; // L o kWh
  avgConsumption: string; // L/100km o kWh/100km
  environmentalBadge: string; // 0, ECO, C, B, SIN_DISTINTIVO
  name: string; // nombre personalizado
}

const PREFERENCES_STORAGE_KEY = '@camper_driving_preferences';

// ============================================
// SETTING ROW
// ============================================
function SettingRow({ icon, iconColor = '#666', title, subtitle, onPress, rightElement }: {
  icon: string; iconColor?: string; title: string; subtitle?: string;
  onPress?: () => void; rightElement?: React.ReactNode;
}) {
  return (
    <TouchableOpacity style={styles.settingRow} onPress={onPress} activeOpacity={onPress ? 0.6 : 1} disabled={!onPress}>
      <View style={[styles.settingIcon, { backgroundColor: iconColor + '15' }]}>
        <Icon name={icon} size={22} color={iconColor} />
      </View>
      <View style={styles.settingInfo}>
        <Text style={styles.settingTitle}>{title}</Text>
        {subtitle && <Text style={styles.settingSubtitle}>{subtitle}</Text>}
      </View>
      {rightElement || (onPress && <Icon name="chevron-right" size={22} color="#CCC" />)}
    </TouchableOpacity>
  );
}

// ============================================
// TRUST LEVEL CARD
// ============================================
function TrustLevelCard({ trustProfile }: { trustProfile: UserTrustProfile }) {
  const progress = getProgressToNextLevel(trustProfile.trust_score);
  const levelConfig = TRUST_LEVELS[trustProfile.trust_level as TrustLevel] ?? TRUST_LEVELS['NOVATO'];
  const nextLevelConfig = progress.nextLevel ? TRUST_LEVELS[progress.nextLevel] : null;

  return (
    <View style={styles.trustCard}>
      <View style={styles.trustHeader}>
        <View style={[styles.trustBadge, { backgroundColor: levelConfig.color + '20' }]}>
          <Icon name={levelConfig.icon} size={32} color={levelConfig.color} />
        </View>
        <View style={styles.trustInfo}>
          <Text style={styles.trustLevelText}>{levelConfig.label}</Text>
          <Text style={styles.trustPerks}>{levelConfig.perks}</Text>
        </View>
        <View style={styles.pointsContainer}>
          <Text style={styles.pointsNumber}>{trustProfile.total_points}</Text>
          <Text style={styles.pointsLabel}>puntos</Text>
        </View>
      </View>

      {nextLevelConfig && (
        <View style={styles.progressSection}>
          <View style={styles.progressHeader}>
            <Text style={styles.progressLabel}>
              Siguiente: {nextLevelConfig.label}
            </Text>
            <Text style={styles.progressPercent}>{progress.progress}%</Text>
          </View>
          <View style={styles.progressBarBg}>
            <View style={[styles.progressBarFill, { width: `${progress.progress}%`, backgroundColor: levelConfig.color }]} />
          </View>
          <Text style={styles.progressHint}>Faltan {progress.pointsNeeded} puntos</Text>
        </View>
      )}

      <View style={styles.trustStats}>
        <View style={styles.trustStat}>
          <Text style={styles.trustStatNum}>{trustProfile.alerts_created}</Text>
          <Text style={styles.trustStatLabel}>Alertas</Text>
        </View>
        <View style={styles.trustStatDivider} />
        <View style={styles.trustStat}>
          <Text style={styles.trustStatNum}>{trustProfile.alerts_confirmed}</Text>
          <Text style={styles.trustStatLabel}>Confirmadas</Text>
        </View>
        <View style={styles.trustStatDivider} />
        <View style={styles.trustStat}>
          <Text style={styles.trustStatNum}>{trustProfile.streak_days}</Text>
          <Text style={styles.trustStatLabel}>Racha</Text>
        </View>
        <View style={styles.trustStatDivider} />
        <View style={styles.trustStat}>
          <Text style={styles.trustStatNum}>
            {trustProfile.alerts_accuracy > 0 ? `${Math.round(trustProfile.alerts_accuracy)}%` : '-'}
          </Text>
          <Text style={styles.trustStatLabel}>Precisión</Text>
        </View>
      </View>
    </View>
  );
}

// ============================================
// MAIN PROFILE SCREEN
// ============================================
export default function ProfileScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [trustProfile, setTrustProfile] = useState<UserTrustProfile | null>(null);
  const [activePremiumTool, setActivePremiumTool] = useState<'offline' | 'stats' | 'trips' | 'multidest' | null>(null);

  // Preferencias de Conducción Granulares (Pilar 5)
  const [radarDistance, setRadarDistance] = useState<number>(1000);
  const [controlDistance, setControlDistance] = useState<number>(5000);
  const [clearanceDistance, setClearanceDistance] = useState<number>(1000);
  const [audioAlertMode, setAudioAlertMode] = useState<'multimedia' | 'bluetooth_hfp' | 'silent_visual'>('multimedia');
  const [tachographEnabled, setTachographEnabled] = useState<boolean>(false);

  // Vehículo y Ficha Técnica (Pilar 2)
  const [vehicleConfig, setVehicleConfig] = useState<VehicleConfig>({
    type: '', height: '', width: '', length: '', weight: '', axles: '2',
    fuelType: 'diesel', rangeKm: '', tankCapacity: '', avgConsumption: '',
    environmentalBadge: 'C', name: '',
  });
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [catalogInitialTab, setCatalogInitialTab] = useState<'catalogo' | 'autodoc' | 'amazon'>('catalogo');
  const [exactVehicleSetup, setExactVehicleSetup] = useState<UserVehicleSetup | null>(null);

  // Cursor del Vehículo en Ruta (Pilar 3)
  const [selectedCursor, setSelectedCursor] = useState<VehicleCursorType>('camper_arca');

  // Club Camper, Puntos Recompensas y Afiliados
  const [showRewardsModal, setShowRewardsModal] = useState(false);
  const [rewardsGpsSpeedKmH, setRewardsGpsSpeedKmH] = useState(0);

  useEffect(() => {
    let watchId: number | null = null;
    if (showRewardsModal) {
      try {
        Geolocation.getCurrentPosition(
          (pos) => {
            const rawSpeed = pos.coords.speed;
            const spd = rawSpeed && rawSpeed > 0 ? rawSpeed * 3.6 : 0;
            setRewardsGpsSpeedKmH(Math.max(0, spd));
          },
          () => {},
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 1000 }
        );

        watchId = Geolocation.watchPosition(
          (pos) => {
            const rawSpeed = pos.coords.speed;
            const spd = rawSpeed && rawSpeed > 0 ? rawSpeed * 3.6 : 0;
            setRewardsGpsSpeedKmH(Math.max(0, spd));
          },
          () => {},
          { enableHighAccuracy: true, distanceFilter: 1, interval: 1000 }
        );
      } catch (e) {}
    } else {
      setRewardsGpsSpeedKmH(0);
    }

    return () => {
      if (watchId !== null) {
        Geolocation.clearWatch(watchId);
      }
    };
  }, [showRewardsModal]);
  const [showAffiliatesModal, setShowAffiliatesModal] = useState(false);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [bookingAreaName, setBookingAreaName] = useState('Área Camper Sierra Norte (Madrid)');
  const [showTravelPlannerModal, setShowTravelPlannerModal] = useState(false);
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('servers');
  const [isAdminAuthorized, setIsAdminAuthorized] = useState(false);
  const [verifiedPro, setVerifiedPro] = useState(false);

  // Códigos de Invitación, Referidos y Privilegios Activos
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [activePrivilege, setActivePrivilege] = useState<{
    plan: UserPlan;
    role: UserRole;
    codeUsed?: string;
    label?: string;
    bonusPoints?: number;
    offlineCredits?: number;
    activatedAt?: string;
  } | null>(null);

  useFocusEffect(
    useCallback(() => {
      checkAuth();
      loadVehicleConfig();
      loadDrivingPreferences();
      loadVehicleCursor();
      loadActivePrivilege();
    }, [])
  );

  const loadActivePrivilege = async () => {
    const priv = await adminService.getActiveUserPrivilege();
    if (priv) setActivePrivilege(priv);
    const sub = await subscriptionService.getVerifiedSubscription();
    setVerifiedPro(sub.isPro);
  };

  const isProEntitled = Boolean(activePrivilege) || verifiedPro;

  const showProUpgradeAlert = (featureName?: string) => {
    Alert.alert(
      featureName ? `${featureName} · Plan Pro` : 'CamperSites Pro',
      'Activa tu Plan Pro mediante pago seguro con PayPal:\n\n• Pro Mensual: 4,99 €/mes\n• Pro Anual: 29,99 €/año (ahorra 50%)\n\nIncluye: sin anuncios, mapas offline, planificador multi-día, rutas multi-destino y soporte prioritario.\n\nIndica el email de tu cuenta en la nota del pago.',
      [
        { text: 'Cerrar', style: 'cancel' },
        {
          text: 'Verificar pago',
          onPress: async () => {
            const sub = await subscriptionService.getVerifiedSubscription(true);
            setVerifiedPro(sub.isPro);
            if (sub.isPro) {
              Alert.alert('Plan Pro activado', 'Tu suscripción está verificada y activa.');
            } else {
              Alert.alert(
                'Activación pendiente',
                `Aún no consta un pago verificado en tu cuenta. Si acabas de pagar, espera unos minutos o escribe a ${AppConfig.PAYMENTS.SUPPORT_EMAIL}.`
              );
            }
          },
        },
        {
          text: 'Pagar con PayPal',
          onPress: async () => {
            const opened = await subscriptionService.openProCheckout();
            if (!opened) {
              Alert.alert('No se pudo abrir PayPal', AppConfig.PAYMENTS.PAYPAL_PRO_URL);
            }
          },
        },
      ]
    );
  };

  const handleOpenPremiumTool = (tool: 'offline' | 'stats' | 'trips' | 'multidest', label: string) => {
    if (tool !== 'stats' && !isProEntitled) {
      showProUpgradeAlert(label);
      return;
    }
    setActivePremiumTool(tool);
  };

  const handleRedeemInviteCode = async () => {
    if (!inviteCodeInput.trim()) {
      Alert.alert(
        'Introduce tu código',
        'Escribe el código personal de invitación o referido que hayas recibido.'
      );
      return;
    }

    const res = await adminService.redeemInviteCode(
      inviteCodeInput,
      userName || userEmail || vehicleConfig.name || 'Viajero Invitado'
    );

    if (res.ok) {
      setInviteCodeInput('');
      await loadActivePrivilege();
      Alert.alert('🎉 ¡Privilegios Desbloqueados!', res.message);
    } else {
      Alert.alert('Código no válido', res.message);
    }
  };

  const handleShareFriendReferral = async () => {
    const codeLine = activePrivilege?.codeUsed
      ? `🎟️ Usa este código de invitación en tu Perfil: *${activePrivilege.codeUsed}*\n`
      : '';
    const msg =
      `🚐✨ ¡Únete a *CamperSites Pro* conmigo! El navegador GPS 3D para Campers, Motos, 4x4 y Coches con +517.000 ubicaciones y radares.\n\n` +
      codeLine +
      `📲 Descárgala aquí: https://nexus-ia-holding.github.io/CamperSites-Pro/`;

    try {
      await Share.share({
        title: 'Invitación CamperSites Pro',
        message: msg,
      });
    } catch {}
  };

  const loadVehicleCursor = async () => {
    try {
      const saved = await AsyncStorage.getItem('@camper_cursor_type');
      if (saved) setSelectedCursor(saved as VehicleCursorType);
    } catch (e) {}
  };

  const checkAuth = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setIsLoggedIn(true);
      setUserEmail(user.email || '');
      setUserName(user.user_metadata?.display_name || 'Viajero');
      loadTrustProfile();
    }
    // Verificación de credenciales de Administrador Maestro
    try {
      const authCheck = await adminService.verifyAdminAccess();
      setIsAdminAuthorized(authCheck.authorized);
    } catch {
      setIsAdminAuthorized(false);
    }
  };

  const loadTrustProfile = async () => {
    const profile = await getUserTrustProfile();
    if (profile) setTrustProfile(profile);
  };

  const loadDrivingPreferences = async () => {
    try {
      const saved = await AsyncStorage.getItem(PREFERENCES_STORAGE_KEY);
      if (saved) {
        const p = JSON.parse(saved);
        if (p.radarAlertDistance) setRadarDistance(p.radarAlertDistance);
        if (p.controlAlertDistance) setControlDistance(p.controlAlertDistance);
        if (p.clearanceAlertDistance) setClearanceDistance(p.clearanceAlertDistance);
        if (p.audioMode) setAudioAlertMode(p.audioMode);
        if (p.tachographWarningsEnabled !== undefined) setTachographEnabled(p.tachographWarningsEnabled);
        if (p.notificationsEnabled !== undefined) setNotificationsEnabled(p.notificationsEnabled);
      }
    } catch (e) {}
  };

  const updatePreference = async (key: string, value: any) => {
    try {
      const saved = await AsyncStorage.getItem(PREFERENCES_STORAGE_KEY);
      const current = saved ? JSON.parse(saved) : {};
      const updated = { ...current, [key]: value };
      await AsyncStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(updated));
      if (key === 'audioMode') {
        AudioAlertService.setAudioMode(value);
      }
    } catch (e) {}
  };

  const loadVehicleConfig = async () => {
    try {
      const exact = await vehicleCatalogService.loadUserVehicleSetup();
      setExactVehicleSetup(exact);
      const saved = await AsyncStorage.getItem(VEHICLE_STORAGE_KEY);
      if (saved) {
        setVehicleConfig(JSON.parse(saved));
      } else if (exact) {
        setVehicleConfig({
          type: exact.category,
          height: String(exact.height),
          width: String(exact.width),
          length: String(exact.length),
          weight: String(Math.round(exact.weight * 1000)),
          axles: '2',
          fuelType: exact.fuelType,
          rangeKm: '',
          tankCapacity: String(exact.tankCapacityL),
          avgConsumption: String(exact.avgConsumptionL100km),
          environmentalBadge: exact.environmentalBadge,
          name: `${exact.brand} ${exact.model}`,
        });
      }
    } catch (e) {}
  };

  const handleVehicleSavedFromCatalog = (setup: UserVehicleSetup) => {
    setExactVehicleSetup(setup);
    setVehicleConfig({
      type: setup.category,
      height: String(setup.height),
      width: String(setup.width),
      length: String(setup.length),
      weight: String(Math.round(setup.weight * 1000)),
      axles: '2',
      fuelType: setup.fuelType,
      rangeKm: '',
      tankCapacity: String(setup.tankCapacityL),
      avgConsumption: String(setup.avgConsumptionL100km),
      environmentalBadge: setup.environmentalBadge,
      name: `${setup.brand} ${setup.model}`,
    });
    setShowCatalogModal(false);
  };

  const openVehicleModal = () => {
    setCatalogInitialTab('catalogo');
    setShowCatalogModal(true);
  };

  const handleLogout = async () => {
    Alert.alert('Cerrar sesión', '¿Seguro que quieres salir?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir', style: 'destructive',
        onPress: async () => {
          await supabase.auth.signOut();
          await AsyncStorage.removeItem('@camper_session_active');
          setIsLoggedIn(false);
          setTrustProfile(null);
        },
      },
    ]);
  };

  const getVehicleEmoji = () => {
    const found = VEHICLE_TYPES.find(v => v.key === vehicleConfig.type);
    return found?.emoji || '🚐';
  };

  const getVehicleSummary = () => {
    if (!vehicleConfig.type) return 'Sin configurar';
    const parts = [];
    if (vehicleConfig.name) parts.push(vehicleConfig.name);
    if (vehicleConfig.length) parts.push(`${vehicleConfig.length}m`);
    if (vehicleConfig.height) parts.push(`↕${vehicleConfig.height}m`);
    return parts.join(' · ') || 'Configurado';
  };

  return (
    <View style={styles.container}>
      {/* Marca de agua elegante del logo en el fondo */}
      <Image
        source={require('../assets/images/logo.png')}
        style={styles.backgroundCenteredLogo}
        resizeMode="contain"
      />
      {/* Header con Logo Oficial de la App */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 24) }]}>
        <View style={styles.headerRow}>
          <Image
            source={require('../assets/images/logo.png')}
            style={styles.headerLogo}
            resizeMode="cover"
          />
          <View style={styles.headerTextContainer}>
            <Text style={styles.headerTitle}>CamperSites Pro</Text>
            <Text style={styles.headerSubtitle}>Asistente Inteligente de Ruta</Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 108 }]}
        showsVerticalScrollIndicator={false}>

        {/* User Card */}
        {isLoggedIn ? (
          <View style={styles.userCard}>
            <View style={styles.avatar}>
              {trustProfile ? (
                <Icon name={TRUST_LEVELS[trustProfile.trust_level as TrustLevel]?.icon || 'account'} size={30}
                  color={TRUST_LEVELS[trustProfile.trust_level as TrustLevel]?.color || theme.colors.primary.main} />
              ) : (
                <Icon name="account" size={30} color={theme.colors.primary.main} />
              )}
            </View>
            <View style={styles.userInfo}>
              <Text style={styles.userName}>{userName}</Text>
              <Text style={styles.userEmail}>{userEmail}</Text>
            </View>
            {trustProfile && (
              <View style={[styles.levelBadge, { backgroundColor: TRUST_LEVELS[trustProfile.trust_level as TrustLevel]?.color + '20' }]}>
                <Text style={[styles.levelBadgeText, { color: TRUST_LEVELS[trustProfile.trust_level as TrustLevel]?.color }]}>
                  {TRUST_LEVELS[trustProfile.trust_level as TrustLevel]?.label}
                </Text>
              </View>
            )}
          </View>
        ) : (
          <TouchableOpacity
            style={styles.loginCard}
            onPress={() => setShowAuthModal(true)}
            activeOpacity={0.85}>
            <View style={styles.loginIconContainer}>
              <Icon name="account-plus" size={32} color={theme.colors.primary.main} />
            </View>
            <View style={styles.loginInfo}>
              <Text style={styles.loginTitle}>Inicia sesión o Regístrate</Text>
              <Text style={styles.loginSubtitle}>Reporta alertas, gana puntos y sube de nivel</Text>
            </View>
            <Icon name="chevron-right" size={24} color="#CBD5E1" />
          </TouchableOpacity>
        )}

        {/* Trust Level Card */}
        {trustProfile && <TrustLevelCard trustProfile={trustProfile} />}

        {/* Tarjeta Ejecutiva de Acceso al Centro de Mando & Panel de Administración (solo administradores autorizados) */}
        {isAdminAuthorized && (
          <TouchableOpacity
            style={styles.adminDashboardBanner}
            onPress={() => {
              setAdminInitialTab('servers');
              setShowAdminDashboard(true);
            }}
            activeOpacity={0.85}>
            <View style={styles.adminBannerIconBox}>
              <Icon name="shield-crown" size={26} color="#F59E0B" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.adminBannerTitle}>PANEL DE ADMIN EN TIEMPO REAL</Text>
                <View style={styles.adminLiveBadge}>
                  <Text style={styles.adminLiveText}>EN VIVO</Text>
                </View>
              </View>
              <Text style={styles.adminBannerSub}>
                Servidores, alertas, generador de códigos VIP/familiares, analítica y equipo
              </Text>
            </View>
            <Icon name="chevron-right" size={22} color="#38BDF8" />
          </TouchableOpacity>
        )}

        {/* ============================================ */}
        {/* VEHÍCULO - SECCIÓN NUEVA */}
        {/* ============================================ */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🚐 Mi vehículo</Text>
          <TouchableOpacity style={styles.vehicleCard} onPress={openVehicleModal} activeOpacity={0.7}>
            <Text style={styles.vehicleEmoji}>{getVehicleEmoji()}</Text>
            <View style={styles.vehicleInfo}>
              <Text style={styles.vehicleName}>
                {vehicleConfig.name || 'Configura tu vehículo'}
              </Text>
              <Text style={styles.vehicleDetails}>{getVehicleSummary()}</Text>
            </View>
            <View style={styles.vehicleAction}>
              <Icon name="pencil" size={18} color={theme.colors.primary.main} />
            </View>
          </TouchableOpacity>
          {vehicleConfig.type && (
            <View style={styles.vehicleDimensions}>
              {vehicleConfig.length ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>📏</Text>
                  <Text style={styles.dimText}>{vehicleConfig.length}m largo</Text>
                </View>
              ) : null}
              {vehicleConfig.height ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>↕️</Text>
                  <Text style={styles.dimText}>{vehicleConfig.height}m alto</Text>
                </View>
              ) : null}
              {vehicleConfig.width ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>↔️</Text>
                  <Text style={styles.dimText}>{vehicleConfig.width}m ancho</Text>
                </View>
              ) : null}
              {vehicleConfig.weight ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>⚖️</Text>
                  <Text style={styles.dimText}>{vehicleConfig.weight}kg</Text>
                </View>
              ) : null}
              {vehicleConfig.axles ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>🛣️</Text>
                  <Text style={styles.dimText}>{vehicleConfig.axles} ejes</Text>
                </View>
              ) : null}
              {vehicleConfig.fuelType ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>⛽</Text>
                  <Text style={styles.dimText}>{vehicleConfig.fuelType.toUpperCase()}</Text>
                </View>
              ) : null}
              {vehicleConfig.environmentalBadge ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>🏷️</Text>
                  <Text style={styles.dimText}>ZBE: {vehicleConfig.environmentalBadge}</Text>
                </View>
              ) : null}
              {vehicleConfig.rangeKm ? (
                <View style={styles.dimBadge}>
                  <Text style={styles.dimIcon}>🔋</Text>
                  <Text style={styles.dimText}>{vehicleConfig.rangeKm}km</Text>
                </View>
              ) : null}
            </View>
          )}
          <Text style={styles.vehicleHint}>
            Las rutas se adaptarán a las dimensiones de tu vehículo
          </Text>

          {/* Accesos Rápidos a Catálogo, Recambios Autodoc y Gadgets Amazon */}
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
            <TouchableOpacity
              style={styles.vehicleQuickBtn}
              activeOpacity={0.8}
              onPress={() => {
                setCatalogInitialTab('catalogo');
                setShowCatalogModal(true);
              }}>
              <Icon name="book-open-page-variant" size={14} color="#38BDF8" style={{ marginRight: 4 }} />
              <Text style={styles.vehicleQuickBtnText}>Catálogo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.vehicleQuickBtn, { borderColor: 'rgba(16, 185, 129, 0.4)' }]}
              activeOpacity={0.8}
              onPress={() => {
                setCatalogInitialTab('autodoc');
                setShowCatalogModal(true);
              }}>
              <Icon name="wrench" size={14} color="#10B981" style={{ marginRight: 4 }} />
              <Text style={[styles.vehicleQuickBtnText, { color: '#10B981' }]}>Autodoc</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.vehicleQuickBtn, { borderColor: 'rgba(251, 191, 36, 0.4)' }]}
              activeOpacity={0.8}
              onPress={() => {
                setCatalogInitialTab('amazon');
                setShowCatalogModal(true);
              }}>
              <Icon name="storefront-outline" size={14} color="#FBBF24" style={{ marginRight: 4 }} />
              <Text style={[styles.vehicleQuickBtnText, { color: '#FBBF24' }]}>Amazon</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ============================================ */}
        {/* ICONO DEL VEHÍCULO EN EL MAPA (Pilar 3) */}
        {/* ============================================ */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🎯 Icono del Vehículo en Ruta</Text>
          <Text style={styles.vehicleHint}>
            Personaliza el vehículo que marca tu posición en el mapa y rota 360° en tiempo real
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cursorScrollContent}
            style={styles.cursorScrollView}>
            {(Object.keys(VEHICLE_CURSORS) as VehicleCursorType[]).map((cKey) => {
              const cur = VEHICLE_CURSORS[cKey];
              const isSelected = selectedCursor === cKey;
              return (
                <TouchableOpacity
                  key={cKey}
                  activeOpacity={0.8}
                  onPress={async () => {
                    setSelectedCursor(cKey);
                    await AsyncStorage.setItem('@camper_cursor_type', cKey);
                  }}
                  style={[
                    styles.cursorChoiceCard,
                    isSelected && styles.cursorChoiceCardActive,
                  ]}>
                  <View style={[styles.cursorBadgeIcon, isSelected && { backgroundColor: cur.color + '22' }]}>
                    <Text style={{ fontSize: 26 }}>{cur.badge}</Text>
                  </View>
                  <Text
                    style={[styles.cursorChoiceLabel, isSelected && { color: cur.color, fontWeight: '800' }]}
                    numberOfLines={1}>
                    {cur.label}
                  </Text>
                  {isSelected && (
                    <View style={styles.cursorSelectedBadge}>
                      <Icon name="check-circle" size={16} color={cur.color} />
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* ============================================ */}
        {/* CÓDIGOS DE INVITACIÓN, REFERIDOS Y ACCESO VIP (FAMILIA, AMIGOS, COMPAÑEROS) */}
        {/* ============================================ */}
        <View
          style={{
            backgroundColor: '#1E293B',
            borderRadius: 18,
            padding: 16,
            marginBottom: 16,
            borderWidth: 1.5,
            borderColor: activePrivilege ? '#10B981' : '#F59E0B',
          }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Icon
                name="ticket-confirmation"
                size={24}
                color={activePrivilege ? '#10B981' : '#F59E0B'}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#F8FAFC', fontSize: 15, fontWeight: '900' }}>
                  🎟️ Códigos de Invitación, Referidos y VIP
                </Text>
                <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 1 }}>
                  Pases para familiares, amigos, compañeros de ruta y primeros usuarios
                </Text>
              </View>
            </View>

            {isAdminAuthorized && (
              <TouchableOpacity
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.2)',
                  borderWidth: 1,
                  borderColor: '#F59E0B',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 10,
                }}
                onPress={() => {
                  setAdminInitialTab('codes');
                  setShowAdminDashboard(true);
                }}>
                <Text style={{ color: '#F59E0B', fontSize: 10, fontWeight: '900' }}>
                  ⚙️ Crear Códigos
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {activePrivilege && (
            <View
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.14)',
                borderWidth: 1,
                borderColor: '#10B981',
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ color: '#10B981', fontSize: 13, fontWeight: '900' }}>
                  {activePrivilege.plan === 'lifetime_vip'
                    ? '💎 PASE ACTIVO: VIP VITALICIO'
                    : activePrivilege.plan === 'pro_annual'
                    ? '🚀 PASE ACTIVO: PRO ANUAL (1 AÑO)'
                    : '🚐 PASE ACTIVO: PRO MENSUAL'}
                </Text>
                <View
                  style={{
                    backgroundColor: '#0F172A',
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 6,
                  }}>
                  <Text style={{ color: '#38BDF8', fontSize: 10, fontWeight: '800' }}>
                    ROL: {activePrivilege.role.toUpperCase()}
                  </Text>
                </View>
              </View>
              <Text style={{ color: '#CBD5E1', fontSize: 12, marginTop: 4 }}>
                {activePrivilege.label || 'Invitación verificada'} · Código: {activePrivilege.codeUsed}
              </Text>
              <TouchableOpacity
                style={{
                  marginTop: 10,
                  backgroundColor: '#10B981',
                  borderRadius: 10,
                  paddingVertical: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
                onPress={handleShareFriendReferral}>
                <Icon name="share-variant" size={16} color="#0F172A" />
                <Text style={{ color: '#0F172A', fontSize: 12, fontWeight: '900' }}>
                  📲 Compartir Invitación con Familia o Amigos
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={{
                flex: 1,
                backgroundColor: '#0F172A',
                borderWidth: 1,
                borderColor: '#334155',
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                color: '#F8FAFC',
                fontSize: 13,
                fontWeight: '700',
              }}
              placeholder="Introduce tu código de invitación..."
              placeholderTextColor="#64748B"
              autoCapitalize="characters"
              value={inviteCodeInput}
              onChangeText={setInviteCodeInput}
            />
            <TouchableOpacity
              style={{
                backgroundColor: '#0284C7',
                borderRadius: 12,
                paddingHorizontal: 16,
                justifyContent: 'center',
                alignItems: 'center',
              }}
              onPress={handleRedeemInviteCode}>
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>CANJEAR</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Premium */}
        <TouchableOpacity
          style={[
            styles.premiumCard,
            isProEntitled && { borderColor: '#10B981', backgroundColor: 'rgba(16, 185, 129, 0.12)' },
          ]}
          onPress={() => {
            if (activePrivilege) {
              Alert.alert(
                '👑 CamperSites Pro Activo',
                `Tienes activo tu pase "${activePrivilege.label}" (Código: ${activePrivilege.codeUsed}).\n\nDisfrutas de todas las funciones sin anuncios, mapas offline, rutas multi-destino y planificador de viajes.`
              );
            } else if (verifiedPro) {
              Alert.alert(
                '👑 CamperSites Pro Activo',
                'Tu suscripción Pro está verificada y activa. Disfrutas de todas las funciones sin anuncios.'
              );
            } else {
              showProUpgradeAlert();
            }
          }}>
          <View style={styles.premiumContent}>
            <Text style={styles.premiumEmoji}>{isProEntitled ? '💎' : '👑'}</Text>
            <View style={styles.premiumInfo}>
              <Text style={styles.premiumTitle}>
                {isProEntitled ? 'CamperSites Pro Activo' : 'CamperSites Pro'}
              </Text>
              <Text style={styles.premiumSubtitle}>
                {activePrivilege
                  ? `Activado con código ${activePrivilege.codeUsed} · Sin anuncios`
                  : verifiedPro
                    ? 'Suscripción verificada · Sin anuncios'
                    : 'Sin anuncios + herramientas Pro (PayPal seguro)'}
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.premiumPrice,
              isProEntitled && { backgroundColor: 'rgba(16, 185, 129, 0.25)' },
            ]}>
            <Text
              style={[
                styles.premiumPriceText,
                isProEntitled && { color: '#10B981' },
              ]}>
              {activePrivilege ? 'ACTIVO · 0€' : verifiedPro ? 'PRO ACTIVO' : 'desde 4,99€'}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Tarjeta de Apoyo Comunitario & Meta Google Play */}
        <GooglePlaySupportCard onOpenIati={() => setShowAffiliatesModal(true)} />

        {/* Banner Oficial TikTok & Material de Creadores */}
        <TouchableOpacity
          style={{
            marginHorizontal: 16,
            marginBottom: 16,
            backgroundColor: 'rgba(254, 44, 85, 0.1)',
            borderWidth: 1.5,
            borderColor: 'rgba(254, 44, 85, 0.4)',
            borderRadius: 16,
            padding: 16,
            flexDirection: 'row',
            alignItems: 'center',
          }}
          activeOpacity={0.85}
          onPress={() => {
            Linking.openURL('https://www.tiktok.com/@campersites_oficial_es').catch(() => {});
          }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: '#FE2C55',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 14,
            }}>
            <Icon name="music-note" size={24} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>
              TikTok Oficial @campersites_oficial_es
            </Text>
            <Text style={{ color: '#94A3B8', fontSize: 12, marginTop: 2 }}>
              Calas secretas, vídeos virales y trucos camper para tu viaje
            </Text>
          </View>
          <Icon name="chevron-right" size={20} color="#FE2C55" />
        </TouchableOpacity>

        {/* Puntos */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>⭐ Cómo ganar puntos</Text>
          <View style={styles.sectionCard}>
            {[
              { reason: 'Crear alerta', points: '+10', emoji: '🔔' },
              { reason: 'Primera alerta', points: '+25', emoji: '🌟' },
              { reason: 'Alerta confirmada', points: '+15', emoji: '✅' },
              { reason: '5 confirmaciones', points: '+25', emoji: '👥' },
              { reason: '10 confirmaciones', points: '+50', emoji: '🏆' },
              { reason: 'Confirmar alerta', points: '+3', emoji: '👍' },
              { reason: 'Negar alerta falsa', points: '+2', emoji: '👎' },
              { reason: 'Racha 7 días', points: '+100', emoji: '🔥' },
              { reason: 'Alerta falsa', points: '-20', emoji: '⚠️' },
            ].map((item, index, arr) => (
              <React.Fragment key={item.reason}>
                <View style={styles.pointsGuideRow}>
                  <Text style={styles.pointsEmoji}>{item.emoji}</Text>
                  <Text style={styles.pointsGuideReason}>{item.reason}</Text>
                  <Text style={[styles.pointsGuidePoints, { color: item.points.startsWith('-') ? '#D32F2F' : '#2E7D32' }]}>
                    {item.points}
                  </Text>
                </View>
                {index < arr.length - 1 && <View style={styles.separator} />}
              </React.Fragment>
            ))}
          </View>
        </View>

        {/* Niveles */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🎖️ Niveles de confianza</Text>
          <View style={styles.sectionCard}>
            {(['NOVATO', 'EXPLORADOR', 'GUARDIAN', 'VETERANO', 'LEYENDA'] as TrustLevel[]).map((level, index) => {
              const config = TRUST_LEVELS[level];
              const isCurrent = trustProfile?.trust_level === level;
              return (
                <React.Fragment key={level}>
                  <View style={[styles.levelRow, isCurrent && styles.levelRowCurrent]}>
                    <View style={[styles.levelIcon, { backgroundColor: config.color + '15' }]}>
                      <Icon name={config.icon} size={22} color={config.color} />
                    </View>
                    <View style={styles.levelInfo}>
                      <Text style={[styles.levelName, isCurrent && { color: config.color, fontWeight: '700' }]}>
                        {config.label}
                      </Text>
                      <Text style={styles.levelPerks}>{config.perks}</Text>
                    </View>
                    <Text style={styles.levelScore}>{config.minScore}+</Text>
                    {isCurrent && <Icon name="check-circle" size={20} color={config.color} />}
                  </View>
                  {index < 4 && <View style={styles.separator} />}
                </React.Fragment>
              );
            })}
          </View>
        </View>

        {/* Herramientas Premium */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>⭐ Herramientas Premium</Text>
          <View style={styles.sectionCard}>
            <SettingRow
              icon="cloud-download"
              iconColor="#1976D2"
              title="Mapas Offline"
              subtitle={isProEntitled ? 'Descarga regiones para navegar sin cobertura' : 'Plan Pro · Descarga regiones offline'}
              onPress={() => handleOpenPremiumTool('offline', 'Mapas Offline')}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="trophy"
              iconColor="#FFB300"
              title="Estadísticas y Logros"
              subtitle="Tus viajes, kilómetros y medallas"
              onPress={() => handleOpenPremiumTool('stats', 'Estadísticas y Logros')}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="calendar-clock"
              iconColor="#2E7D32"
              title="Planificador de Viajes"
              subtitle={isProEntitled ? 'Itinerarios multi-día y exportación .ICS' : 'Plan Pro · Itinerarios multi-día y .ICS'}
              onPress={() => handleOpenPremiumTool('trips', 'Planificador de Viajes')}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="routes"
              iconColor="#E65100"
              title="Ruta Multi-Destino"
              subtitle={isProEntitled ? 'Optimización de paradas (algoritmo TSP)' : 'Plan Pro · Optimización de paradas TSP'}
              onPress={() => handleOpenPremiumTool('multidest', 'Ruta Multi-Destino')}
            />
          </View>
        </View>

        {/* Club Camper, Puntos de Recompensa, Afiliados y B2B */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>💎 Club Camper, Recompensas y Ventajas</Text>
          <View style={styles.sectionCard}>
            <SettingRow
              icon="crown"
              iconColor="#FFD600"
              title="Pirámide de Niveles & CamperPoints"
              subtitle="Gana puntos, sube de nivel y canjea pases seguros"
              onPress={() => setShowRewardsModal(true)}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="map-clock-outline"
              iconColor="#38BDF8"
              title="Travel Planner & Itinerarios Camper"
              subtitle="Rutas legendarias y planificación multidía por etapas"
              onPress={() => setShowTravelPlannerModal(true)}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="handshake"
              iconColor="#00E676"
              title="Descuentos en GLP, Ferries y Seguros"
              subtitle="Repsol Waylet, Cepsa Gow, Baleària, Trasmed y Allianz"
              onPress={() => setShowAffiliatesModal(true)}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="calendar-check"
              iconColor="#00B0FF"
              title="Central de Reservas B2B de Parcelas"
              subtitle="Reservas garantizadas y códigos PIN de barreras"
              onPress={() => setShowBookingModal(true)}
            />
            <View style={styles.separator} />
            <SettingRow
              icon="account-multiple-plus"
              iconColor="#A78BFA"
              title="Invitar Amigos y Ganar 1 Mes Pro Gratis"
              subtitle="Gana 500 pts + 1 Mes Pro por cada suscriptor anual"
              onPress={() => {
                const code = camperRewardsService.getUserReferralCode();
                Share.share({
                  title: '¡Únete a CamperSites Pro!',
                  message: `¡Hola! Te invito a probar CamperSites Pro, el mejor mapa y copiloto GPS para autocaravanas y campers. Usa mi código ${code} al suscribirte y llévate un 20% de descuento directo: https://camper.nexusaiholding.com/`,
                }).catch(() => {});
              }}
            />
          </View>
        </View>

        {/* Preferencias de Conducción y Alertas Granulares (Pilar 5) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🔔 Preferencias de Conducción y Alertas</Text>
          <View style={styles.sectionCard}>
            <SettingRow
              icon="bell"
              iconColor="#FF6F00"
              title="Notificaciones en Ruta"
              subtitle="Alertas de radares, controles y peligros"
              rightElement={
                <Switch
                  value={notificationsEnabled}
                  onValueChange={v => {
                    setNotificationsEnabled(v);
                    updatePreference('notificationsEnabled', v);
                  }}
                  trackColor={{ false: '#334155', true: theme.colors.primary.light }}
                  thumbColor={notificationsEnabled ? theme.colors.primary.main : '#94A3B8'}
                />
              }
            />

            {/* Distancia de Preaviso para Radares */}
            <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#F8FAFC', marginBottom: 6 }}>
                ⚠️ Distancia de Preaviso - Radares:
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[500, 1000, 2000].map(dist => (
                  <TouchableOpacity
                    key={dist}
                    style={[
                      { flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5, borderColor: '#334155', backgroundColor: '#0F172A', alignItems: 'center' },
                      radarDistance === dist && { borderColor: '#38BDF8', backgroundColor: 'rgba(56, 189, 248, 0.16)' },
                    ]}
                    onPress={() => {
                      setRadarDistance(dist);
                      updatePreference('radarAlertDistance', dist);
                    }}>
                    <Text style={[{ fontSize: 12, fontWeight: '600', color: '#CBD5E1' }, radarDistance === dist && { color: '#38BDF8', fontWeight: '800' }]}>
                      {dist >= 1000 ? `${dist / 1000} km` : `${dist} m`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.separator} />

            {/* Distancia de Preaviso para Controles */}
            <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#F8FAFC', marginBottom: 6 }}>
                🚔 Distancia de Preaviso - Controles Policiales:
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[2000, 5000, 10000].map(dist => (
                  <TouchableOpacity
                    key={dist}
                    style={[
                      { flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5, borderColor: '#334155', backgroundColor: '#0F172A', alignItems: 'center' },
                      controlDistance === dist && { borderColor: '#FB923C', backgroundColor: 'rgba(255, 111, 0, 0.18)' },
                    ]}
                    onPress={() => {
                      setControlDistance(dist);
                      updatePreference('controlAlertDistance', dist);
                    }}>
                    <Text style={[{ fontSize: 12, fontWeight: '600', color: '#CBD5E1' }, controlDistance === dist && { color: '#FB923C', fontWeight: '800' }]}>
                      {dist / 1000} km
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.separator} />

            {/* Distancia de Preaviso para Gálibos / Puentes Bajos */}
            <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#F8FAFC', marginBottom: 6 }}>
                🌉 Distancia de Preaviso - Gálibo / Puentes Bajos:
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[500, 1000].map(dist => (
                  <TouchableOpacity
                    key={dist}
                    style={[
                      { flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5, borderColor: '#334155', backgroundColor: '#0F172A', alignItems: 'center' },
                      clearanceDistance === dist && { borderColor: '#F87171', backgroundColor: 'rgba(239, 68, 68, 0.18)' },
                    ]}
                    onPress={() => {
                      setClearanceDistance(dist);
                      updatePreference('clearanceAlertDistance', dist);
                    }}>
                    <Text style={[{ fontSize: 12, fontWeight: '600', color: '#CBD5E1' }, clearanceDistance === dist && { color: '#F87171', fontWeight: '800' }]}>
                      {dist >= 1000 ? `${dist / 1000} km` : `${dist} m`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.separator} />

            {/* Canal de Audio / Salida Sonora */}
            <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#F8FAFC', marginBottom: 6 }}>
                🔊 Modo de Aviso de Audio:
              </Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[
                  { mode: 'multimedia', label: 'Altavoz / Media', icon: 'volume-high' },
                  { mode: 'bluetooth_hfp', label: 'Bluetooth HFP', icon: 'bluetooth-audio' },
                  { mode: 'silent_visual', label: 'Solo Visual', icon: 'volume-off' },
                ].map(opt => (
                  <TouchableOpacity
                    key={opt.mode}
                    style={[
                      { flex: 1, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 8, borderWidth: 1.5, borderColor: '#334155', backgroundColor: '#0F172A', alignItems: 'center' },
                      audioAlertMode === opt.mode && { borderColor: '#38BDF8', backgroundColor: 'rgba(25, 118, 210, 0.22)' },
                    ]}
                    onPress={() => {
                      setAudioAlertMode(opt.mode as any);
                      updatePreference('audioMode', opt.mode);
                    }}>
                    <Icon name={opt.icon} size={16} color={audioAlertMode === opt.mode ? '#38BDF8' : '#CBD5E1'} />
                    <Text style={[{ fontSize: 10, fontWeight: '600', color: '#CBD5E1', marginTop: 2, textAlign: 'center' }, audioAlertMode === opt.mode && { color: '#38BDF8', fontWeight: '800' }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 4 }}>
                * Bluetooth HFP simula una llamada telefónica para pausar la radio del coche al alertar.
              </Text>
            </View>

            <View style={styles.separator} />

            {/* Tacógrafo inteligente */}
            <SettingRow
              icon="clock-digital"
              iconColor="#10B981"
              title="Alarma Tacógrafo (Camiones)"
              subtitle="Alarma inteligente a las 3h 45m para buscar área de descanso antes de las 4h 30m reglamentarias"
              rightElement={
                <Switch
                  value={tachographEnabled}
                  onValueChange={v => {
                    setTachographEnabled(v);
                    updatePreference('tachographWarningsEnabled', v);
                  }}
                  trackColor={{ false: '#334155', true: theme.colors.primary.light }}
                  thumbColor={tachographEnabled ? theme.colors.primary.main : '#94A3B8'}
                />
              }
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>⚙️ Cuenta</Text>
          <View style={styles.sectionCard}>
            {/* Panel de activación de administrador (solo visible en entorno de desarrollo) */}
            {__DEV__ && (
              <>
                <AdminActivationPanel />
                <View style={styles.separator} />
              </>
            )}
            <SettingRow
              icon="information"
              iconColor="#38BDF8"
              title="Acerca de CamperSites Pro"
              subtitle={`v${CURRENT_VERSION} • Soporte: contacto@nexusaiholding.com`}
              onPress={() =>
                Alert.alert(
                  `CamperSites Pro v${CURRENT_VERSION}`,
                  'Navegación GPS y Asistente de Conducción Especializado para Autocaravanas y Campers.\n\nDesarrollado por NEXUS AI HOLDING.\nContacto y Soporte: campersites-pro@nexusaiholding.com\n\n¿Deseas abrir la Política de Privacidad y Términos?',
                  [
                    { text: 'Cerrar', style: 'cancel' },
                    {
                      text: 'Ver Privacidad y Legal',
                      onPress: () =>
                        Linking.openURL('https://camper.nexusaiholding.com/privacy.html').catch(() => {}),
                    },
                  ]
                )
              }
            />
            <View style={styles.separator} />
            <SettingRow
              icon="star"
              iconColor="#FFD700"
              title="Valorar la app en Google Play"
              subtitle="Ayúdanos con 5 estrellas"
              onPress={() =>
                Linking.openURL('market://details?id=com.campersitespro').catch(() =>
                  Linking.openURL('https://play.google.com/store/apps/details?id=com.campersitespro').catch(() => {})
                )
              }
            />
            {isLoggedIn && (
              <>
                <View style={styles.separator} />
                <SettingRow icon="logout" iconColor="#D32F2F" title="Cerrar sesión" onPress={handleLogout} />
              </>
            )}
          </View>
        </View>

        <Text style={styles.version}>CamperSites Pro v{CURRENT_VERSION} — YRYS</Text>
      </ScrollView>

      {/* ============================================ */}
      {/* MODAL HERRAMIENTAS PREMIUM */}
      {/* ============================================ */}
      <Modal visible={!!activePremiumTool} animationType="slide" onRequestClose={() => setActivePremiumTool(null)}>
        <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: Math.max(insets.top + 12, 24), paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: '#EEEEEE' }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: theme.colors.text.primary }}>
              {activePremiumTool === 'offline' && '🗺️ Mapas Offline'}
              {activePremiumTool === 'stats' && '🏆 Estadísticas y Logros'}
              {activePremiumTool === 'trips' && '🗓️ Planificador de Viajes'}
              {activePremiumTool === 'multidest' && '📍 Ruta Multi-Destino'}
            </Text>
            <TouchableOpacity onPress={() => setActivePremiumTool(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Icon name="close" size={24} color="#333" />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }}>
            {activePremiumTool === 'offline' && <OfflineManager />}
            {activePremiumTool === 'stats' && <StatsAndAchievements />}
            {activePremiumTool === 'trips' && <TripPlanner />}
            {activePremiumTool === 'multidest' && <MultiDestinationRoute />}
          </ScrollView>
        </View>
      </Modal>

      {/* MODAL CLUB CAMPER & RECOMPENSAS */}
      <CamperRewardsModal
        visible={showRewardsModal}
        currentSpeedKmH={rewardsGpsSpeedKmH}
        onClose={() => setShowRewardsModal(false)}
      />

      {/* MODAL AFILIADOS (GLP, FERRIES, SEGUROS) */}
      <AffiliatePartnersModal
        visible={showAffiliatesModal}
        onClose={() => setShowAffiliatesModal(false)}
      />

      {/* MODAL RESERVAS B2B */}
      <CamperBookingModal
        visible={showBookingModal}
        areaId="area_sierra_madrid_01"
        areaName={bookingAreaName}
        onClose={() => setShowBookingModal(false)}
      />

      {/* MODAL TRAVEL PLANNER */}
      <CamperTravelPlannerModal
        visible={showTravelPlannerModal}
        onClose={() => setShowTravelPlannerModal(false)}
        onStartNavigation={async (startCity, endCity, coordinates) => {
          try {
            await AsyncStorage.setItem(
              '@campersites_jump_to_location',
              JSON.stringify({
                id: `plan_dest_${Date.now()}`,
                name: `${endCity} (Itinerario)`,
                latitude: coordinates[1],
                longitude: coordinates[0],
                category: 'AREA_SERVICIOS',
                address: `Ruta desde ${startCity} hacia ${endCity}`,
                description: 'Destino de etapa generado por el Planificador Camper',
                _autoCalculateRoute: true,
              })
            );
            setShowTravelPlannerModal(false);
            navigation.navigate('Mapa' as never);
          } catch {
            setShowTravelPlannerModal(false);
          }
        }}
        onOpenB2BBooking={(overnightName) => {
          setBookingAreaName(overnightName || 'Área Camper Sierra Norte (Madrid)');
          setShowTravelPlannerModal(false);
          setShowBookingModal(true);
        }}
      />

      {/* MODAL PANEL DE ADMINISTRACIÓN EJECUTIVO (solo renderizado si autorizado) */}
      {isAdminAuthorized && (
        <AdminDashboardModal
          visible={showAdminDashboard}
          initialTab={adminInitialTab}
          onClose={() => {
            setShowAdminDashboard(false);
            loadActivePrivilege();
          }}
        />
      )}

      {/* MODAL CATÁLOGO OFICIAL DE VEHÍCULOS, MEDIDAS Y RECAMBIOS */}
      <VehicleCatalogModal
        visible={showCatalogModal}
        initialTab={catalogInitialTab}
        onClose={() => setShowCatalogModal(false)}
        onVehicleSaved={handleVehicleSavedFromCatalog}
      />

      {/* MODAL DE AUTENTICACIÓN / LOGIN */}
      <Modal visible={showAuthModal} animationType="slide" onRequestClose={() => setShowAuthModal(false)}>
        <View style={{ flex: 1, backgroundColor: '#0F172A' }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'flex-end',
              paddingHorizontal: 16,
              paddingTop: Math.max(insets.top + 10, 24),
              paddingBottom: 8,
              backgroundColor: '#0F172A',
            }}>
            <TouchableOpacity
              onPress={() => setShowAuthModal(false)}
              style={{ padding: 8, borderRadius: 20, backgroundColor: '#1E293B' }}>
              <Icon name="close" size={20} color="#CBD5E1" />
            </TouchableOpacity>
          </View>
          <AuthScreen
            onAuthSuccess={() => {
              setShowAuthModal(false);
              checkAuth();
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

// ============================================
// STYLES
// ============================================
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  backgroundCenteredLogo: {
    position: 'absolute',
    width: '90%',
    height: '90%',
    alignSelf: 'center',
    top: '5%',
    opacity: 0.05,
  },
  header: {
    backgroundColor: '#1E293B',
    paddingTop: 54,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerLogo: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    marginRight: 14,
  },
  headerTextContainer: {
    flex: 1,
  },
  headerTitle: { fontSize: 24, fontWeight: '800', color: '#F8FAFC', letterSpacing: -0.5 },
  headerSubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '600',
    marginTop: 2,
  },
  cursorScrollView: {
    marginTop: 10,
    marginBottom: 4,
  },
  cursorScrollContent: {
    paddingRight: 10,
    gap: 10,
  },
  cursorChoiceCard: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    width: 108,
    borderWidth: 1.5,
    borderColor: '#334155',
    position: 'relative',
  },
  cursorChoiceCardActive: {
    borderColor: '#38BDF8',
    backgroundColor: '#1A2942',
  },
  cursorBadgeIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  cursorChoiceLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
    textAlign: 'center',
  },
  cursorSelectedBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
  },
  scrollView: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 100 },

  // User Card
  userCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E293B',
    borderRadius: 18, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#334155',
  },
  avatar: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 1.5, borderColor: '#38BDF8',
  },
  userInfo: { flex: 1, marginLeft: 14 },
  userName: { fontSize: 18, fontWeight: '700', color: '#F8FAFC' },
  userEmail: { fontSize: 13, color: '#94A3B8', marginTop: 2 },
  levelBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  levelBadgeText: { fontSize: 12, fontWeight: '700' },

  // Login Card
  loginCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E293B',
    borderRadius: 18, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#334155',
  },
  loginIconContainer: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    justifyContent: 'center', alignItems: 'center',
  },
  loginInfo: { flex: 1, marginLeft: 14 },
  loginTitle: { fontSize: 18, fontWeight: '700', color: '#38BDF8' },
  loginSubtitle: { fontSize: 13, color: '#94A3B8', marginTop: 2 },

  // Trust Card
  trustCard: {
    backgroundColor: '#1E293B', borderRadius: 18, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#334155',
  },
  trustHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trustBadge: { width: 56, height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  trustInfo: { flex: 1 },
  trustLevelText: { fontSize: 20, fontWeight: '800', color: '#F8FAFC' },
  trustPerks: { fontSize: 13, color: '#94A3B8', marginTop: 2 },
  pointsContainer: { alignItems: 'center' },
  pointsNumber: { fontSize: 24, fontWeight: '800', color: '#38BDF8' },
  pointsLabel: { fontSize: 11, color: '#94A3B8' },

  // Progress
  progressSection: { marginTop: 14 },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  progressLabel: { fontSize: 13, color: '#94A3B8' },
  progressPercent: { fontSize: 13, fontWeight: '700', color: '#38BDF8' },
  progressBarBg: { height: 8, backgroundColor: '#0F172A', borderRadius: 4, overflow: 'hidden' },
  progressBarFill: { height: '100%', borderRadius: 4 },
  progressHint: { fontSize: 12, color: '#64748B', marginTop: 4 },

  // Trust Stats
  trustStats: { flexDirection: 'row', marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#334155' },
  trustStat: { flex: 1, alignItems: 'center' },
  trustStatNum: { fontSize: 18, fontWeight: '800', color: '#F8FAFC' },
  trustStatLabel: { fontSize: 11, color: '#94A3B8', marginTop: 2 },
  trustStatDivider: { width: 1, backgroundColor: '#334155' },

  // Vehicle
  vehicleCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E293B',
    borderRadius: 16, padding: 16, gap: 12,
    borderWidth: 1, borderColor: '#334155',
  },
  vehicleEmoji: { fontSize: 36 },
  vehicleInfo: { flex: 1 },
  vehicleName: { fontSize: 16, fontWeight: '700', color: '#F8FAFC' },
  vehicleDetails: { fontSize: 13, color: '#94A3B8', marginTop: 2 },
  vehicleAction: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    justifyContent: 'center', alignItems: 'center',
  },
  vehicleDimensions: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10,
  },
  dimBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#0F172A', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 10, borderWidth: 1, borderColor: '#334155',
  },
  dimIcon: { fontSize: 14 },
  dimText: { fontSize: 13, fontWeight: '600', color: '#CBD5E1' },
  vehicleHint: {
    fontSize: 12, color: '#64748B', marginTop: 8, fontStyle: 'italic', textAlign: 'center',
  },
  vehicleQuickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E293B',
    borderRadius: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  vehicleQuickBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#38BDF8',
  },

  // Premium
  premiumCard: {
    backgroundColor: '#0F2744', borderRadius: 18, padding: 18, marginBottom: 16,
    borderWidth: 1.5, borderColor: '#0284C7',
  },
  premiumContent: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  premiumEmoji: { fontSize: 28 },
  premiumInfo: { flex: 1 },
  premiumTitle: { fontSize: 18, fontWeight: '700', color: '#F8FAFC' },
  premiumSubtitle: { fontSize: 13, color: '#94A3B8', marginTop: 2 },
  premiumPrice: {
    backgroundColor: 'rgba(56, 189, 248, 0.2)', alignSelf: 'flex-start',
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, marginTop: 12,
  },
  premiumPriceText: { fontSize: 15, fontWeight: '800', color: '#38BDF8' },

  // Sections
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#38BDF8', marginBottom: 8, marginLeft: 4, letterSpacing: 0.5 },
  sectionCard: {
    backgroundColor: '#1E293B', borderRadius: 16, overflow: 'hidden',
    borderWidth: 1, borderColor: '#334155',
  },

  // Settings Row
  settingRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  settingIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  settingInfo: { flex: 1 },
  settingTitle: { fontSize: 15, fontWeight: '600', color: '#F8FAFC' },
  settingSubtitle: { fontSize: 12, color: '#94A3B8', marginTop: 1 },
  separator: { height: 1, backgroundColor: '#334155', marginLeft: 66 },

  // Points Guide
  pointsGuideRow: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  pointsEmoji: { fontSize: 20, width: 34, textAlign: 'center' },
  pointsGuideReason: { flex: 1, fontSize: 14, color: '#CBD5E1' },
  pointsGuidePoints: { fontSize: 15, fontWeight: '800', color: '#10B981' },

  // Levels
  levelRow: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  levelRowCurrent: { backgroundColor: 'rgba(56, 189, 248, 0.12)' },
  levelIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  levelInfo: { flex: 1 },
  levelName: { fontSize: 15, fontWeight: '600', color: '#F8FAFC' },
  levelPerks: { fontSize: 12, color: '#94A3B8', marginTop: 1 },
  levelScore: { fontSize: 13, fontWeight: '600', color: '#CBD5E1', marginRight: 4 },

  // Version
  version: { textAlign: 'center', fontSize: 12, color: '#94A3B8', marginTop: 20 },
  adminDashboardBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.95)',
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(245, 158, 11, 0.5)',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
  },
  adminBannerIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  adminBannerTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: 0.5,
  },
  adminLiveBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  adminLiveText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#F59E0B',
  },
  adminBannerSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
});
