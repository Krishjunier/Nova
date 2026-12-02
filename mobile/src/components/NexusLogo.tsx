import React from 'react';
import { View, Text } from 'react-native';
import Svg, { Text as SvgText, Defs, LinearGradient, Stop } from 'react-native-svg';

interface NexusLogoProps {
  size?: number;
  showText?: boolean;
}

export function NexusLogo({ size = 32, showText = true }: NexusLogoProps) {
  return (
    <View className="flex-row items-center gap-2">
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Defs>
          <LinearGradient id="logoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#8B6FFF" />
            <Stop offset="100%" stopColor="#6C47FF" />
          </LinearGradient>
        </Defs>
        <SvgText
          x="16"
          y="24"
          textAnchor="middle"
          fontSize="26"
          fontWeight="bold"
          fill="url(#logoGrad)"
        >
          N
        </SvgText>
      </Svg>
      {showText && (
        <Text
          className="font-bold text-dark-text dark:text-dark-text"
          style={{ fontSize: size * 0.75, color: '#E8E8F0', letterSpacing: 1.5 }}
        >
          NEXUS
        </Text>
      )}
    </View>
  );
}
