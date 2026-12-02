import React, { useState } from 'react';
import { View, Text, SafeAreaView, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';

export default function ComposeModalScreen() {
  const router = useRouter();
  const [content, setContent] = useState('');
  const [isPosting, setIsPosting] = useState(false);

  const handlePost = async () => {
    if (!content.trim()) return;
    setIsPosting(true);
    try {
      await api.post('/api/posts/', { content: content.trim() });
      router.back();
    } catch (err) {
      console.error(err);
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="px-4 py-3 border-b border-[#2A2A3A] flex-row justify-between items-center">
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="close" size={24} color="#8A8A9E" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handlePost}
          disabled={isPosting || !content.trim()}
          className="bg-[#6C47FF] px-4 py-1.5 rounded-full"
        >
          {isPosting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text className="text-white font-bold text-xs">Post</Text>
          )}
        </TouchableOpacity>
      </View>

      <View className="p-4 flex-1">
        <TextInput
          placeholder="What's happening?"
          placeholderTextColor="#8A8A9E"
          multiline
          value={content}
          onChangeText={setContent}
          className="text-white text-base leading-relaxed flex-1"
          autoFocus
        />
      </View>
    </SafeAreaView>
  );
}
