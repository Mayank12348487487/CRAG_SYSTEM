import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/**
 * Ambient 3D spatial terrain + floating geometric shards behind the workflow canvas.
 */
export function PipelineStage3D({ active = false }) {
  const mountRef = useRef(null)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      return
    }

    const width = container.clientWidth || 800
    const height = container.clientHeight || 600
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    renderer.setSize(width, height)
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100)
    camera.position.set(0, 3.2, 10.5)
    camera.lookAt(0, 0, 0)

    const key = new THREE.DirectionalLight(0xf4a261, 1.5)
    key.position.set(6, 8, 5)
    scene.add(key)
    const fill = new THREE.PointLight(0x2dd4bf, 2.0, 25)
    fill.position.set(-6, 3, 2)
    scene.add(fill)

    // Subtle 3D wireframe architectural grid terrain
    const planeGeo = new THREE.PlaneGeometry(26, 18, 28, 20)
    planeGeo.rotateX(-Math.PI / 2.2)
    const planeMat = new THREE.MeshBasicMaterial({
      color: 0xe07a3c,
      wireframe: true,
      transparent: true,
      opacity: 0.075,
    })
    const terrain = new THREE.Mesh(planeGeo, planeMat)
    terrain.position.y = -2.2
    scene.add(terrain)

    const basePos = Float32Array.from(planeGeo.attributes.position.array)

    // Floating low-poly 3D prisms
    const shardGeo = new THREE.OctahedronGeometry(0.24, 0)
    const shards = []
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0xe07a3c : 0x2dd4bf,
        metalness: 0.7,
        roughness: 0.25,
        transparent: true,
        opacity: 0.45,
      })
      const m = new THREE.Mesh(shardGeo, mat)
      m.position.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.4) * 5,
        (Math.random() - 0.5) * 6 - 1.5,
      )
      m.userData = {
        baseY: m.position.y,
        speed: 0.4 + Math.random() * 0.6,
        phase: Math.random() * Math.PI * 2,
      }
      scene.add(m)
      shards.push(m)
    }

    let pointerX = 0
    let pointerY = 0
    const onPointerMove = (e) => {
      pointerX = (e.clientX / window.innerWidth - 0.5) * 2
      pointerY = (e.clientY / window.innerHeight - 0.5) * 2
    }
    window.addEventListener('pointermove', onPointerMove)

    const onResize = () => {
      if (!container) return
      const w = container.clientWidth || 800
      const h = container.clientHeight || 600
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', onResize)

    let frameId
    const clock = new THREE.Clock()

    const animate = () => {
      const t = clock.getElapsedTime()
      const speedMult = activeRef.current ? 2.4 : 1.0

      // Animate terrain wave
      const posAttr = planeGeo.attributes.position
      for (let i = 0; i < posAttr.count; i++) {
        const bx = basePos[i * 3]
        const by = basePos[i * 3 + 1]
        const bz = basePos[i * 3 + 2]
        const wave = Math.sin(bx * 0.45 + t * 0.7 * speedMult) * Math.cos(bz * 0.45 + t * 0.5) * 0.35
        posAttr.setY(i, by + wave)
      }
      posAttr.needsUpdate = true
      planeMat.opacity = activeRef.current ? 0.13 : 0.07

      shards.forEach((s) => {
        const { baseY, speed, phase } = s.userData
        s.position.y = baseY + Math.sin(t * speed * speedMult + phase) * 0.35
        s.rotation.x = t * 0.4 * speed * speedMult
        s.rotation.y = t * 0.6 * speed * speedMult
      })

      camera.position.x += (pointerX * 0.8 - camera.position.x) * 0.03
      camera.position.y += (3.2 - pointerY * 0.4 - camera.position.y) * 0.03
      camera.lookAt(0, 0, 0)

      renderer.render(scene, camera)
      frameId = requestAnimationFrame(animate)
    }
    animate()

    return () => {
      cancelAnimationFrame(frameId)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('resize', onResize)
      planeGeo.dispose()
      planeMat.dispose()
      shardGeo.dispose()
      shards.forEach((s) => s.material.dispose())
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  return <div ref={mountRef} className="pipeline-stage-3d" aria-hidden="true" />
}

/**
 * Compact interactive 3D core telemetry widget rendered inside the canvas HUD.
 */
export function CoreTelemetry3D({ active = false, docCount = 0 }) {
  const mountRef = useRef(null)
  const stateRef = useRef({ active, docCount })
  stateRef.current = { active, docCount }

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      return
    }

    const size = 64
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(size, size)
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50)
    camera.position.set(0, 0, 3.6)

    const key = new THREE.DirectionalLight(0xf4a261, 2.2)
    key.position.set(3, 4, 3)
    scene.add(key)
    const rim = new THREE.PointLight(0x2dd4bf, 2.5, 10)
    rim.position.set(-3, -2, 2)
    scene.add(rim)

    const coreGeo = new THREE.DodecahedronGeometry(0.88, 0)
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xe07a3c,
      metalness: 0.78,
      roughness: 0.2,
      flatShading: true,
    })
    const core = new THREE.Mesh(coreGeo, coreMat)
    scene.add(core)

    const ringGeo = new THREE.TorusGeometry(1.22, 0.04, 12, 48)
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      metalness: 0.8,
      roughness: 0.2,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.rotation.x = Math.PI / 3
    scene.add(ring)

    let frameId
    const clock = new THREE.Clock()

    const animate = () => {
      const t = clock.getElapsedTime()
      const { active: isBusy } = stateRef.current
      const mult = isBusy ? 3.2 : 1.0

      core.rotation.y = t * 0.7 * mult
      core.rotation.x = t * 0.4 * mult
      ring.rotation.z = -t * 0.9 * mult
      ring.rotation.y = Math.sin(t * 0.5) * 0.5
      coreMat.emissive.setHex(isBusy ? 0x2dd4bf : 0x3b1808)
      coreMat.emissiveIntensity = isBusy ? 0.55 + Math.sin(t * 6) * 0.2 : 0.35

      renderer.render(scene, camera)
      frameId = requestAnimationFrame(animate)
    }
    animate()

    return () => {
      cancelAnimationFrame(frameId)
      coreGeo.dispose()
      coreMat.dispose()
      ringGeo.dispose()
      ringMat.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  return <div ref={mountRef} className="telemetry-3d-canvas" />
}
