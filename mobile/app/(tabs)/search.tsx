import React, { useState } from 'react';
import { View, TextInput, FlatList, Text, SafeAreaView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { PostCard } from '@/components/PostCard';
import { EmptyState } from '@/components/EmptyState';

export default function SearchScreen() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const handleSearch = async (text: string) => {
    setQuery(text);
    if (!text.trim()) {
      setResults([]);
      return;
    }
    setIsLoading(true);
    try {
      const res = await api.get(`/api/search/?q=${encodeURIComponent(text)}&type=posts`);
      setResults(res.data?.posts || []);
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#0A0A0F]">
      <View className="p-3 border-b border-[#2A2A3A]">
        <View className="flex-row items-center bg-[#12121A] rounded-full px-3.5 py-2 border border-[#2A2A3A]">
          <Ionicons name="search" size={18} color="#8A8A9E" />
          <TextInput
            placeholder="Search NEXUS..."
            placeholderTextColor="#8A8A9E"
            value={query}
            onChangeText={handleSearch}
            className="flex-1 text-white ml-2 text-sm"
          />
        </View>
      </View>

      {results.length > 0 ? (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <PostCard post={item} />}
        />
      ) : (
        <EmptyState
          title="Search anything"
          description="Find discussions, hashtags, and thoughts on NEXUS."
        />
      )}
    </SafeAreaView>
  );
}
