import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { authApi } from '@/lib/api';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleSubmit = async () => {
    if (!email.trim()) {
      Alert.alert('Error', 'Please enter your email address.');
      return;
    }
    setLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-dark-bg"
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: 24,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Back button */}
        <TouchableOpacity onPress={() => router.back()} className="mb-8">
          <Ionicons name="arrow-back" size={24} color="#E8E8F0" />
        </TouchableOpacity>

        <Text className="text-3xl font-bold text-dark-text mb-2">Reset password</Text>
        <Text className="text-dark-subtext mb-8">
          Enter your email and we'll send you a reset link.
        </Text>

        {sent ? (
          <View className="items-center py-12 gap-4">
            <View className="w-16 h-16 rounded-full bg-nexus-900 items-center justify-center">
              <Ionicons name="checkmark-circle" size={36} color="#6C47FF" />
            </View>
            <Text className="text-dark-text font-semibold text-lg text-center">
              Check your email
            </Text>
            <Text className="text-dark-subtext text-center">
              We've sent a reset link to {email}
            </Text>
            <TouchableOpacity
              onPress={() => router.replace('/(auth)/login')}
              className="mt-4 bg-nexus rounded-xl px-8 py-3"
            >
              <Text className="text-white font-semibold">Back to login</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View className="mb-6">
              <Text className="text-dark-subtext text-sm mb-1.5">Email address</Text>
              <View className="flex-row items-center border border-dark-border rounded-xl bg-dark-surface px-4 py-3">
                <Ionicons name="mail-outline" size={18} color="#8888A8" />
                <TextInput
                  className="flex-1 ml-3 text-dark-text text-base"
                  placeholder="you@example.com"
                  placeholderTextColor="#8888A8"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={handleSubmit}
                />
              </View>
            </View>

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={loading}
              className="bg-nexus rounded-xl py-4 items-center"
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text className="text-white font-bold text-base">Send Reset Link</Text>
              )}
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
