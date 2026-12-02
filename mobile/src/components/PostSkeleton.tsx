import React, { useEffect, useRef } from 'react';
import { View, Animated } from 'react-native';

function SkeletonBox({
  width,
  height,
  rounded,
  opacity,
}: {
  width: number | string;
  height: number;
  rounded?: boolean;
  opacity: Animated.AnimatedInterpolation<string | number>;
}) {
  return (
    <Animated.View
      style={{
        width: width as number,
        height,
        borderRadius: rounded ? height / 2 : 8,
        backgroundColor: '#1E1E2E',
        opacity,
      }}
    />
  );
}

export function PostSkeleton() {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    ).start();
  }, [anim]);

  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.85] });

  return (
    <View className="px-4 py-3 border-b border-dark-border">
      <View className="flex-row gap-3">
        <SkeletonBox width={44} height={44} rounded opacity={opacity} />
        <View className="flex-1 gap-2">
          <View className="flex-row gap-2">
            <SkeletonBox width={100} height={14} opacity={opacity} />
            <SkeletonBox width={70} height={14} opacity={opacity} />
          </View>
          <SkeletonBox width="100%" height={14} opacity={opacity} />
          <SkeletonBox width="80%" height={14} opacity={opacity} />
          <SkeletonBox width="60%" height={14} opacity={opacity} />
          <View className="flex-row gap-4 mt-1">
            <SkeletonBox width={40} height={14} opacity={opacity} />
            <SkeletonBox width={40} height={14} opacity={opacity} />
            <SkeletonBox width={40} height={14} opacity={opacity} />
            <SkeletonBox width={40} height={14} opacity={opacity} />
          </View>
        </View>
      </View>
    </View>
  );
}
