import React from 'react';
import { View, Text, SafeAreaView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '@/store/auth';

export default function MobileSettingsScreen() {
  const router = useRouter();
  const { user, logout } = useAuthStore();

  const handleLogout = () => {
    logout();
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="px-4 py-3 border-b border-[#2A2A3A] flex-row items-center">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text className="text-white text-base font-bold">Settings</Text>
      </View>

      <View className="p-4 space-y-4">
        <View className="p-4 rounded-xl bg-[#12121A] border border-[#2A2A3A]">
          <Text className="text-white font-semibold">Account</Text>
          <Text className="text-[#8A8A9E] text-xs mt-1">Logged in as @{user?.username}</Text>
        </View>

        <TouchableOpacity
          onPress={handleLogout}
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 flex-row items-center gap-3"
        >
          <Ionicons name="log-out-outline" size={20} color="#EF4444" />
          <Text className="text-red-500 font-semibold text-sm">Log Out</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
