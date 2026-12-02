import React from 'react';
import { View, Text, SafeAreaView, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { UserAvatar } from '@/components/UserAvatar';
import { FollowButton } from '@/components/FollowButton';
import { PostCard } from '@/components/PostCard';

export default function ProfileScreen() {
  const { username } = useLocalSearchParams() as { username: string };
  const router = useRouter();

  const { data: profile, isLoading, refetch } = useQuery({
    queryKey: ['mobile-profile', username],
    queryFn: async () => {
      const res = await api.get(`/api/accounts/profile/${username}/`);
      return res.data;
    },
  });

  const { data: posts } = useQuery({
    queryKey: ['mobile-user-posts', username],
    queryFn: async () => {
      const res = await api.get('/api/posts/');
      const all = res.data?.results || res.data || [];
      return all.filter((p: any) => p.author?.username?.toLowerCase() === username.toLowerCase());
    },
    enabled: !!profile,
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
        <Text className="text-white text-base font-bold">{profile?.display_name || username}</Text>
      </View>

      <ScrollView className="flex-1">
        {/* Banner */}
        <View className="h-28 bg-[#1C1C28]" />

        <View className="px-4 pb-4 border-b border-[#2A2A3A]">
          <View className="flex-row justify-between items-end -mt-10 mb-2">
            <UserAvatar user={profile} size="lg" />
            <FollowButton
              username={profile?.username}
              initialIsFollowing={profile?.is_following}
              onToggle={() => refetch()}
            />
          </View>

          <Text className="text-white text-lg font-bold">{profile?.display_name || username}</Text>
          <Text className="text-[#8A8A9E] text-xs">@{username}</Text>

          {profile?.bio ? (
            <Text className="text-[#F0F0F8] text-sm mt-2 leading-relaxed">{profile.bio}</Text>
          ) : null}

          <View className="flex-row gap-4 mt-3">
            <Text className="text-xs text-[#8A8A9E]">
              <Text className="text-white font-bold">{profile?.following_count || 0}</Text> Following
            </Text>
            <Text className="text-xs text-[#8A8A9E]">
              <Text className="text-white font-bold">{profile?.follower_count || 0}</Text> Followers
            </Text>
          </View>
        </View>

        {posts && posts.map((p: any) => <PostCard key={p.id} post={p} />)}
      </ScrollView>
    </SafeAreaView>
  );
}
