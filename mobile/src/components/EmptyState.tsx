import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface EmptyStateProps {
  icon: string;
  title: string;
  subtitle?: string;
}

export function EmptyState({ icon, title, subtitle }: EmptyStateProps) {
  return (
    <View className="flex-1 items-center justify-center py-20 px-8 gap-4">
      <View className="w-20 h-20 rounded-full bg-nexus-900 items-center justify-center">
        <Ionicons name={icon as never} size={36} color="#6C47FF" />
      </View>
      <Text className="text-dark-text font-bold text-xl text-center">{title}</Text>
      {subtitle && (
        <Text className="text-dark-subtext text-center text-sm leading-5">{subtitle}</Text>
      )}
    </View>
  );
}
