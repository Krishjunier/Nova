import React from 'react';
import { View, Text } from 'react-native';
import { Image } from 'expo-image';

interface UserAvatarProps {
  uri: string | null | undefined;
  displayName: string;
  size?: number;
}

const blurhash = 'L6PZfSi_.AyE_3t7t7R**0o#DgR4';

export function UserAvatar({ uri, displayName, size = 40 }: UserAvatarProps) {
  const initials = displayName
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const fontSize = Math.round(size * 0.38);

  return (
    <View
      className="rounded-full overflow-hidden items-center justify-center bg-nexus-700"
      style={{ width: size, height: size }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: size, height: size }}
          placeholder={blurhash}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <Text
          className="font-bold text-white"
          style={{ fontSize }}
        >
          {initials || '?'}
        </Text>
      )}
    </View>
  );
}
