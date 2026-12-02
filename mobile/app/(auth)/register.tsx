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

export default function RegisterScreen() {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const { register, isRegisterPending } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleRegister = async () => {
    if (!username.trim() || !email.trim() || !password || !passwordConfirm) {
      Alert.alert('Error', 'Please fill in all required fields.');
      return;
    }
    if (password !== passwordConfirm) {
      Alert.alert('Error', 'Passwords do not match.');
      return;
    }
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password,
        password_confirm: passwordConfirm,
        display_name: displayName.trim(),
      });
      router.replace('/(tabs)');
    } catch (err) {
      Alert.alert('Registration failed', err instanceof Error ? err.message : 'Unknown error');
    }
  };

  const Field = ({
    label,
    icon,
    value,
    onChange,
    placeholder,
    secure,
    keyboard,
  }: {
    label: string;
    icon: string;
    value: string;
    onChange: (v: string) => void;
    placeholder: string;
    secure?: boolean;
    keyboard?: 'email-address' | 'default';
  }) => (
    <View className="mb-4">
      <Text className="text-dark-subtext text-sm mb-1.5">{label}</Text>
      <View className="flex-row items-center border border-dark-border rounded-xl bg-dark-surface px-4 py-3">
        <Ionicons name={icon as never} size={18} color="#8888A8" />
        <TextInput
          className="flex-1 ml-3 text-dark-text text-base"
          placeholder={placeholder}
          placeholderTextColor="#8888A8"
          secureTextEntry={secure}
          autoCapitalize="none"
          keyboardType={keyboard ?? 'default'}
          value={value}
          onChangeText={onChange}
        />
        {label === 'Password' && (
          <TouchableOpacity onPress={() => setShowPassword((p) => !p)}>
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color="#8888A8"
            />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-dark-bg"
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: 24,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="items-center mb-10">
          <NexusLogo size={40} />
        </View>

        <Text className="text-3xl font-bold text-dark-text mb-2">Create account</Text>
        <Text className="text-dark-subtext mb-8">Join NEXUS — connect with the world</Text>

        <Field
          label="Display Name"
          icon="person-outline"
          value={displayName}
          onChange={setDisplayName}
          placeholder="Your Name"
        />
        <Field
          label="Username *"
          icon="at-outline"
          value={username}
          onChange={setUsername}
          placeholder="username"
        />
        <Field
          label="Email *"
          icon="mail-outline"
          value={email}
          onChange={setEmail}
          placeholder="you@example.com"
          keyboard="email-address"
        />
        <Field
          label="Password *"
          icon="lock-closed-outline"
          value={password}
          onChange={setPassword}
          placeholder="••••••••"
          secure={!showPassword}
        />
        <View className="mb-6">
          <Text className="text-dark-subtext text-sm mb-1.5">Confirm Password *</Text>
          <View className="flex-row items-center border border-dark-border rounded-xl bg-dark-surface px-4 py-3">
            <Ionicons name="lock-closed-outline" size={18} color="#8888A8" />
            <TextInput
              className="flex-1 ml-3 text-dark-text text-base"
              placeholder="••••••••"
              placeholderTextColor="#8888A8"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              value={passwordConfirm}
              onChangeText={setPasswordConfirm}
            />
          </View>
        </View>

        <TouchableOpacity
          onPress={handleRegister}
          disabled={isRegisterPending}
          className="bg-nexus rounded-xl py-4 items-center mb-6"
        >
          {isRegisterPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="text-white font-bold text-base">Create Account</Text>
          )}
        </TouchableOpacity>

        <View className="flex-row items-center justify-center gap-1">
          <Text className="text-dark-subtext">Already have an account?</Text>
          <Link href="/(auth)/login" asChild>
            <TouchableOpacity>
              <Text className="text-nexus font-semibold">Sign in</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
