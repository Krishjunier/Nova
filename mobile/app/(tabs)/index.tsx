import React from 'react';
import { View, FlatList, RefreshControl, Text, SafeAreaView } from 'react-native';
import { useFeed } from '@/hooks/useFeed';
import { PostCard } from '@/components/PostCard';
import { PostSkeleton } from '@/components/PostSkeleton';
import { EmptyState } from '@/components/EmptyState';
import { NexusLogo } from '@/components/NexusLogo';

export default function HomeFeedScreen() {
  const { posts, isLoading, isError, refetch } = useFeed('home');

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      {/* Top Header */}
      <View className="px-4 py-3 flex-row items-center justify-between border-b border-[#2A2A3A]">
        <NexusLogo size={28} />
      </View>

      {isLoading ? (
        <View className="p-4">
          <PostSkeleton />
          <PostSkeleton />
          <PostSkeleton />
        </View>
      ) : posts && posts.length > 0 ? (
        <FlatList
          data={posts}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <PostCard post={item} />}
          refreshControl={
            <RefreshControl refreshing={isLoading} onRefresh={refetch} tintColor="#6C47FF" />
          }
        />
      ) : (
        <EmptyState
          title="Your feed is quiet"
          description="Follow some creators or share what's on your mind."
        />
      )}
    </SafeAreaView>
  );
}
