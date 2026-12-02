import React, { useState } from 'react';
import { View, Text, SafeAreaView, FlatList, TextInput, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMessages } from '@/hooks/useMessages';
import { MessageBubble } from '@/components/MessageBubble';
import { useAuthStore } from '@/store/auth';

export default function MobileChatScreen() {
  const { id } = useLocalSearchParams() as { id: string };
  const router = useRouter();
  const { user } = useAuthStore();
  const { messages, sendMessage } = useMessages(id);
  const [input, setInput] = useState('');

  const handleSend = () => {
    if (!input.trim()) return;
    sendMessage(input.trim());
    setInput('');
  };

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="px-4 py-3 border-b border-[#2A2A3A] flex-row items-center">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text className="text-white text-base font-bold">Chat</Text>
      </View>

      <FlatList
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <MessageBubble
            message={item}
            isSelf={item.sender?.id === user?.id || item.sender?.username === user?.username}
          />
        )}
        className="flex-1 p-4"
      />

      <View className="p-3 border-t border-[#2A2A3A] flex-row items-center gap-2">
        <TextInput
          placeholder="Message..."
          placeholderTextColor="#8A8A9E"
          value={input}
          onChangeText={setInput}
          className="flex-1 bg-[#12121A] text-white px-4 py-2.5 rounded-full border border-[#2A2A3A] text-sm"
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!input.trim()}
          className="w-10 h-10 rounded-full bg-[#6C47FF] items-center justify-center"
        >
          <Ionicons name="send" size={16} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
