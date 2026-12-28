/**
 * PlanSelectionScreen - Selección de Plan (Gratuito o Premium)
 * El usuario puede elegir entre plan gratuito o premium con características avanzadas
 */

import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Image,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppConfig } from '../config/AppConfig';
import { subscriptionService } from '../services/SubscriptionService';

type PlanChoiceId = 'free' | 'premium' | 'premium_annual';

interface Plan {
  id: PlanChoiceId;
  name: string;
  price: number;
  currency: string;
  period?: string;
  badge?: string;
  features: string[];
  popular?: boolean;
}

interface PlanSelectionScreenProps {
  onComplete: (plan?: 'free' | 'premium') => void;
  onSkip: () => void;
}

export default function PlanSelectionScreen({ onComplete, onSkip }: PlanSelectionScreenProps) {
  const insets = useSafeAreaInsets();
  const [selectedPlan, setSelectedPlan] = useState<PlanChoiceId>('premium_annual');
  const [loading, setLoading] = useState(false);

  const plans: Plan[] = [
    {
      ...(AppConfig.PLANS.PREMIUM_ANNUAL as Omit<Plan, 'id'> & { id: 'premium_annual' }),
      popular: true,
    },
    AppConfig.PLANS.PREMIUM as Omit<Plan, 'id'> & { id: 'premium' },
    AppConfig.PLANS.FREE as Omit<Plan, 'id'> & { id: 'free' },
  ];

  const handleVerifyPro = async () => {
    setLoading(true);
    try {
      const status = await subscriptionService.getVerifiedSubscription(true);
      if (status.isPro) {
        Alert.alert(
          'Plan Pro activado',
          'Tu suscripción ha sido verificada. ¡Disfruta de CamperSites Pro sin anuncios!'
        );
        onComplete('premium');
        return;
      }
      Alert.alert(
        'Activación pendiente',
        `Aún no consta un pago verificado en tu cuenta. Si acabas de pagar en PayPal, espera unos minutos o escribe a ${AppConfig.PAYMENTS.SUPPORT_EMAIL} con el correo usado en el pago.`,
        [
          { text: 'Seguir en Gratis', onPress: () => onComplete('free') },
          { text: 'Cerrar', style: 'cancel' },
        ]
      );
    } finally {
      setLoading(false);
    }
  };

  const handleContinue = async () => {
    setLoading(true);

    try {
      // Fail-closed (ADR-0004): nunca se auto-otorga el plan Pro desde el cliente
      await AsyncStorage.setItem('@camper_user_plan', 'free');

      if (selectedPlan === 'free') {
        onComplete('free');
        return;
      }

      const opened = await subscriptionService.openProCheckout();
      if (!opened) {
        Alert.alert(
          'No se pudo abrir PayPal',
          `Puedes completar el pago desde tu navegador en:\n${AppConfig.PAYMENTS.PAYPAL_PRO_URL}`,
          [{ text: 'Entrar en Gratis', onPress: () => onComplete('free') }]
        );
        return;
      }

      Alert.alert(
        'Pago seguro con PayPal',
        'Se ha abierto PayPal para activar tu Plan Pro (4,99 €/mes o 29,99 €/año). Indica el email de tu cuenta de CamperSites Pro en la nota del pago.\n\nDespués pulsa "Verificar Plan Pro" o entra en modo Gratis mientras se confirma.',
        [
          { text: 'Entrar en Gratis', style: 'cancel', onPress: () => onComplete('free') },
          { text: 'Verificar Plan Pro', onPress: () => { handleVerifyPro(); } },
        ]
      );
    } catch (error: any) {
      console.warn('Error en selección de plan:', error);
      onComplete('free');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Logotipo en el fondo bien centrado cubriendo la pantalla */}
      <Image
        source={require('../assets/images/logo.png')}
        style={styles.backgroundCenteredLogo}
        resizeMode="contain"
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: Math.max(insets.top + 16, 40), paddingBottom: Math.max(insets.bottom + 24, 40) },
        ]}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.logoBadge}>
            <Image
              source={require('../assets/images/logo.png')}
              style={styles.logoThumb}
              resizeMode="contain"
            />
          </View>
          <Text style={styles.title}>Elige tu Plan Nómade</Text>
          <Text style={styles.subtitle}>
            Acceso a navegación GPS de gálibo, alertas de radar y pernocta segura
          </Text>
        </View>

        {/* Plan Cards */}
        {plans.map((plan) => (
          <TouchableOpacity
            key={plan.id}
            style={[
              styles.planCard,
              selectedPlan === plan.id && styles.planCardSelected,
              plan.popular && styles.planCardPopular,
            ]}
            onPress={() => setSelectedPlan(plan.id)}
            activeOpacity={0.8}>
            
            {plan.popular && (
              <View style={styles.popularBadge}>
                <Text style={styles.popularBadgeText}>{plan.badge || 'RECOMENDADO'}</Text>
              </View>
            )}

            <View style={styles.planHeader}>
              <View>
                <Text style={styles.planName}>{plan.name}</Text>
                {plan.price > 0 ? (
                  <Text style={styles.planPrice}>
                    {plan.price} {plan.currency}/{plan.period}
                  </Text>
                ) : (
                  <Text style={styles.planPrice}>Gratis</Text>
                )}
              </View>
              <View style={[
                styles.radioButton,
                selectedPlan === plan.id && styles.radioButtonSelected,
              ]}>
                {selectedPlan === plan.id && (
                  <Icon name="check-circle" size={24} color="#0F172A" />
                )}
              </View>
            </View>

            <View style={styles.featuresList}>
              {plan.features.map((feature, index) => (
                <View key={index} style={styles.featureItem}>
                  <Icon 
                    name="check-circle-outline" 
                    size={18} 
                    color="#10B981" 
                  />
                  <Text style={styles.featureText}>{feature}</Text>
                </View>
              ))}
            </View>
          </TouchableOpacity>
        ))}

        {/* Info Box */}
        <View style={styles.infoBox}>
          <Icon name="shield-check-outline" size={20} color="#38BDF8" />
          <Text style={styles.infoText}>
            Puedes cambiar de plan en cualquier momento desde tu perfil o Ajustes.
          </Text>
        </View>

        {/* Botones de acción */}
        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.continueButton, loading && styles.buttonDisabled]}
            onPress={handleContinue}
            disabled={loading}
            activeOpacity={0.8}>
            {loading ? (
              <ActivityIndicator color="#0F172A" size="small" />
            ) : (
              <Text style={styles.continueButtonText}>
                {selectedPlan === 'free'
                  ? 'Comenzar Gratis'
                  : selectedPlan === 'premium_annual'
                    ? 'Pagar Pro Anual · 29,99 € (PayPal)'
                    : 'Pagar Pro Mensual · 4,99 € (PayPal)'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.skipButton}
            onPress={handleVerifyPro}
            disabled={loading}>
            <Text style={styles.verifyButtonText}>¿Ya pagaste en PayPal? Verificar Plan Pro</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.skipButton}
            onPress={onSkip}
            disabled={loading}>
            <Text style={styles.skipButtonText}>Entrar en modo Gratis por ahora ➔</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  backgroundCenteredLogo: {
    position: 'absolute',
    width: '90%',
    height: '90%',
    alignSelf: 'center',
    top: '5%',
    opacity: 0.08,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingTop: 50,
    paddingBottom: 40,
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#38BDF8',
  },
  logoThumb: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#F8FAFC',
    marginBottom: 6,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 12,
  },
  planCard: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: '#334155',
    position: 'relative',
    overflow: 'hidden',
  },
  planCardSelected: {
    borderColor: '#38BDF8',
    backgroundColor: '#1A2942',
  },
  planCardPopular: {
    borderColor: '#F59E0B',
  },
  popularBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: '#F59E0B',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderBottomLeftRadius: 10,
  },
  popularBadgeText: {
    color: '#0F172A',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  planHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  planName: {
    fontSize: 19,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  planPrice: {
    fontSize: 22,
    fontWeight: '800',
    color: '#38BDF8',
    marginTop: 2,
  },
  radioButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#64748B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioButtonSelected: {
    backgroundColor: '#38BDF8',
    borderColor: '#38BDF8',
  },
  featuresList: {
    gap: 10,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  featureText: {
    fontSize: 13,
    color: '#CBD5E1',
    flex: 1,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 12,
    marginBottom: 20,
    gap: 10,
    borderWidth: 1,
    borderColor: '#334155',
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: '#94A3B8',
    lineHeight: 16,
  },
  actions: {
    gap: 12,
  },
  continueButton: {
    backgroundColor: '#38BDF8',
    borderRadius: 14,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  continueButtonText: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '800',
  },
  skipButton: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  verifyButtonText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  skipButtonText: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '600',
  },
});
