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
import { useRouter, Link } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NexusLogo } from '@/components/NexusLogo';
import { useAuth } from '@/hooks/useAuth';

export default function LoginScreen() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const { login, isLoginPending } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleLogin = async () => {
    if (!username.trim() || !password.trim()) {
      Alert.alert('Error', 'Please fill in all fields.');
      return;
    }
    try {
      await login({ username: username.trim(), password });
      router.replace('/(tabs)');
    } catch (err) {
      Alert.alert('Login failed', err instanceof Error ? err.message : 'Unknown error');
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
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: 24,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Logo */}
        <View className="items-center mb-12">
          <NexusLogo size={48} />
        </View>

        <Text className="text-3xl font-bold text-dark-text mb-2">Welcome back</Text>
        <Text className="text-dark-subtext mb-8">Sign in to your NEXUS account</Text>

        {/* Username */}
        <View className="mb-4">
          <Text className="text-dark-subtext text-sm mb-1.5">Username</Text>
          <View className="flex-row items-center border border-dark-border rounded-xl bg-dark-surface px-4 py-3">
            <Ionicons name="person-outline" size={18} color="#8888A8" />
            <TextInput
              className="flex-1 ml-3 text-dark-text text-base"
              placeholder="your_username"
              placeholderTextColor="#8888A8"
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={setUsername}
            />
          </View>
        </View>

        {/* Password */}
        <View className="mb-6">
          <Text className="text-dark-subtext text-sm mb-1.5">Password</Text>
          <View className="flex-row items-center border border-dark-border rounded-xl bg-dark-surface px-4 py-3">
            <Ionicons name="lock-closed-outline" size={18} color="#8888A8" />
            <TextInput
              className="flex-1 ml-3 text-dark-text text-base"
              placeholder="••••••••"
              placeholderTextColor="#8888A8"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={handleLogin}
            />
            <TouchableOpacity onPress={() => setShowPassword((p) => !p)}>
              <Ionicons
                name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                size={18}
                color="#8888A8"
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Forgot password */}
        <Link href="/(auth)/forgot-password" asChild>
          <TouchableOpacity className="mb-8">
            <Text className="text-nexus text-sm text-right">Forgot password?</Text>
          </TouchableOpacity>
        </Link>

        {/* Login button */}
        <TouchableOpacity
          onPress={handleLogin}
          disabled={isLoginPending}
          className="bg-nexus rounded-xl py-4 items-center mb-6"
        >
          {isLoginPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="text-white font-bold text-base">Sign In</Text>
          )}
        </TouchableOpacity>

        {/* Register link */}
        <View className="flex-row items-center justify-center gap-1">
          <Text className="text-dark-subtext">Don't have an account?</Text>
          <Link href="/(auth)/register" asChild>
            <TouchableOpacity>
              <Text className="text-nexus font-semibold">Sign up</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
