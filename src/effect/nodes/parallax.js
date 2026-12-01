import { Break, Fn, If, Loop, clamp, float, mix, uniform } from 'three/tsl'
import { Vector2 } from 'three/webgpu'
import { gui } from '../../debug.js'
import { smoothDepthNode } from '../depth-map.js'
import { coverScaleNode } from './texture-fit.js'

const PARALLAX_STEPS = 28

export const uParallaxOffset = uniform(new Vector2(0, 0))
export const uParallaxStrength = uniform(0.065)
export const uFocusDepth = uniform(0.6)

export const parallaxState = {
  autoOrbit: true,
}

const targetOffset = new Vector2(0, 0)
const currentOffset = new Vector2(0, 0)
let lastPointerTime = -Infinity
let gyroActive = false
let lastFrameTime = performance.now()

export const parallaxUvNode = Fn(([baseUv]) => {
  const zoom = float(1).sub(uParallaxStrength.mul(0.8))
  const centeredUv = baseUv.sub(0.5).mul(zoom).add(0.5)

  const viewShift = uParallaxOffset.mul(uParallaxStrength).mul(coverScaleNode())

  const stepSize = float(1).div(PARALLAX_STEPS)
  const currentDepth = float(1).toVar()
  const prevDepth = float(1).toVar()
  const prevSampled = float(0).toVar()
  const resultUv = centeredUv.toVar()

  Loop(PARALLAX_STEPS + 1, () => {
    const sampleUv = clamp(
      centeredUv.add(viewShift.mul(currentDepth.sub(uFocusDepth))),
      0.001,
      0.999,
    )
    const sampledDepth = smoothDepthNode.sample(sampleUv).r

    If(sampledDepth.greaterThanEqual(currentDepth), () => {
      const afterDepth = sampledDepth.sub(currentDepth)
      const beforeDepth = prevSampled.sub(prevDepth)
      const denom = afterDepth.sub(beforeDepth)
      const weight = denom
        .abs()
        .greaterThan(0.0001)
        .select(afterDepth.div(denom), float(0))
      const finalDepth = mix(currentDepth, prevDepth, clamp(weight, 0, 1))
      resultUv.assign(
        clamp(
          centeredUv.add(viewShift.mul(finalDepth.sub(uFocusDepth))),
          0.001,
          0.999,
        ),
      )
      Break()
    })

    prevDepth.assign(currentDepth)
    prevSampled.assign(sampledDepth)
    currentDepth.subAssign(stepSize)
  })

  return resultUv
})

function onDeviceOrientation(event) {
  if (event.gamma === null || event.beta === null) return
  gyroActive = true
  const x = Math.max(-1, Math.min(1, event.gamma / 30))
  const y = Math.max(-1, Math.min(1, (event.beta - 45) / 30))
  targetOffset.set(x, -y)
}

export function setupParallax() {
  addEventListener('pointermove', (event) => {
    const ndcX = (event.clientX / innerWidth) * 2 - 1
    const ndcY = -(event.clientY / innerHeight) * 2 + 1
    targetOffset.set(ndcX, ndcY)
    lastPointerTime = performance.now()
    gyroActive = false
  })

  addEventListener('pointerleave', () => {
    targetOffset.set(0, 0)
  })

  if (typeof DeviceOrientationEvent !== 'undefined') {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      addEventListener(
        'pointerdown',
        async () => {
          try {
            const state = await DeviceOrientationEvent.requestPermission()
            if (state === 'granted') {
              addEventListener('deviceorientation', onDeviceOrientation)
            }
          } catch {
            // Ignore if user declines gyroscope permission
          }
        },
        { once: true },
      )
    } else {
      addEventListener('deviceorientation', onDeviceOrientation)
    }
  }
}

export function updateParallax() {
  const now = performance.now()
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000)
  lastFrameTime = now

  if (parallaxState.autoOrbit && !gyroActive && now - lastPointerTime > 2000) {
    const t = now * 0.001
    targetOffset.set(Math.sin(t * 0.9) * 0.5, Math.cos(t * 0.65) * 0.35)
  }

  const alpha = 1 - Math.exp(-8 * dt)
  currentOffset.lerp(targetOffset, alpha)
  uParallaxOffset.value.copy(currentOffset)
}

const parallaxFolder = gui.addFolder('Parallax 3D').close()
parallaxFolder.add(uParallaxStrength, 'value', 0, 0.18, 0.002).name('strength')
parallaxFolder.add(uFocusDepth, 'value', 0, 1, 0.01).name('focus depth')
parallaxFolder.add(parallaxState, 'autoOrbit').name('auto orbit')
