import React from 'react';
import { View, FlatList, RefreshControl, Text, SafeAreaView } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ConversationItem } from '@/components/ConversationItem';
import { EmptyState } from '@/components/EmptyState';

export default function MessagesScreen() {
  const { data: conversations, isLoading, refetch } = useQuery({
    queryKey: ['mobile-conversations'],
    queryFn: async () => {
      const res = await api.get('/api/messaging/conversations/');
      return res.data;
    },
  });

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="px-4 py-3 border-b border-[#2A2A3A]">
        <Text className="text-white text-lg font-bold">Messages</Text>
      </View>

      {conversations && conversations.length > 0 ? (
        <FlatList
          data={conversations}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <ConversationItem conversation={item} />}
          refreshControl={
            <RefreshControl refreshing={isLoading} onRefresh={refetch} tintColor="#6C47FF" />
          }
        />
      ) : (
        <EmptyState
          title="No direct messages"
          description="Direct conversations with other users will show up here."
        />
      )}
    </SafeAreaView>
  );
}
