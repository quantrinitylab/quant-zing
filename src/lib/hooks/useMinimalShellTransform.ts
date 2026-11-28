import {interpolate, useAnimatedStyle} from 'react-native-reanimated'

import {useMinimalShellMode} from '#/state/shell/minimal-mode'
import {useShellLayout} from '#/state/shell/shell-layout'

// Keep these separated so that we only pay for useAnimatedStyle that gets used.

export function useMinimalShellFooterTransform() {
  const {footerMode} = useMinimalShellMode()
  const {footerHeight} = useShellLayout()

  const footerTransform = useAnimatedStyle(() => {
    const footerModeValue = footerMode.get()
    // Fall back to a sane height before onLayout has run so the bar always
    // has enough travel to leave the viewport completely.
    const travel = Math.max(footerHeight.get(), 64)
    return {
      pointerEvents: footerModeValue === 0 ? 'auto' : 'none',
      opacity: Math.max(0, 1 - footerModeValue * 1.15),
      transform: [
        {
          translateY: interpolate(footerModeValue, [0, 1], [0, travel]),
        },
      ],
    }
  })

  return footerTransform
}

export function useMinimalShellFabTransform() {
  const {footerMode} = useMinimalShellMode()

  const fabTransform = useAnimatedStyle(() => {
    return {
      transform: [
        {
          translateY: interpolate(footerMode.get(), [0, 1], [-44, 0]),
        },
      ],
    }
  })
  return fabTransform
}
