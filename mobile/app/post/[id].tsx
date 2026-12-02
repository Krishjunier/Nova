import React from 'react';
import { View, Text, SafeAreaView, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { PostCard } from '@/components/PostCard';

export default function PostDetailScreen() {
  const { id } = useLocalSearchParams() as { id: string };
  const router = useRouter();

  const { data: post, isLoading } = useQuery({
    queryKey: ['post-detail', id],
    queryFn: async () => {
      const res = await api.get(`/api/posts/${id}/`);
      return res.data;
    },
  });

  const { data: replies } = useQuery({
    queryKey: ['post-replies', id],
    queryFn: async () => {
      const res = await api.get(`/api/posts/${id}/replies/`);
      return res.data?.results || res.data || [];
    },
    enabled: !!post,
  });

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-[#0A0A0F] justify-center items-center">
        <ActivityIndicator size="large" color="#6C47FF" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="px-4 py-3 border-b border-[#2A2A3A] flex-row items-center">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text className="text-white text-base font-bold">Post</Text>
      </View>

      <ScrollView className="flex-1">
        {post && <PostCard post={post} />}
        <View className="px-4 py-2 bg-[#12121A] border-y border-[#2A2A3A]">
          <Text className="text-[#8A8A9E] text-xs font-semibold uppercase">Replies</Text>
        </View>
        {replies && replies.length > 0 ? (
          replies.map((reply: any) => <PostCard key={reply.id} post={reply} />)
        ) : (
          <View className="p-8 items-center">
            <Text className="text-[#8A8A9E] text-xs">No replies yet</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
