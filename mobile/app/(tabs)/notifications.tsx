import React from 'react';
import { View, FlatList, RefreshControl, Text, SafeAreaView } from 'react-native';
import { useNotifications } from '@/hooks/useNotifications';
import { NotificationItem } from '@/components/NotificationItem';
import { EmptyState } from '@/components/EmptyState';

export default function NotificationsScreen() {
  const { notifications, isLoading, refetch } = useNotifications();

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="px-4 py-3 border-b border-[#2A2A3A]">
        <Text className="text-white text-lg font-bold">Notifications</Text>
      </View>

      {notifications && notifications.length > 0 ? (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <NotificationItem notification={item} />}
          refreshControl={
            <RefreshControl refreshing={isLoading} onRefresh={refetch} tintColor="#6C47FF" />
          }
        />
      ) : (
        <EmptyState
          title="No alerts yet"
          description="When other users interact with your posts, you'll be notified here."
        />
      )}
    </SafeAreaView>
  );
}
