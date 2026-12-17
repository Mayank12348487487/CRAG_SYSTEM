import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/**
 * Interactive 3D kinetic model for the Login hero stage.
 * Renders a faceted copper core, geodesic wireframe cage, tilted gyroscope rings,
 * orbiting nodes, and particle field with drag-to-rotate and pointer parallax.
 */
export default function NeuralCore3D() {
  const mountRef = useRef(null)

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      return
    }

    const width = container.clientWidth || 480
    const height = container.clientHeight || 480
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100)
    camera.position.set(0, 0.2, 6.2)

    // 3-Point Studio Lighting
    const ambient = new THREE.AmbientLight(0xf3efe6, 0.55)
    scene.add(ambient)

    const keyLight = new THREE.DirectionalLight(0xf4a261, 2.4)
    keyLight.position.set(4, 5, 4)
    scene.add(keyLight)

    const rimLight = new THREE.PointLight(0x2dd4bf, 3.2, 18)
    rimLight.position.set(-4, -2.5, 3)
    scene.add(rimLight)

    const warmBack = new THREE.PointLight(0xe07a3c, 2.5, 16)
    warmBack.position.set(3, -3, -3)
    scene.add(warmBack)

    // Root sculptural assembly
    const rig = new THREE.Group()
    scene.add(rig)

    // 1. Inner faceted copper crystal core
    const coreGeo = new THREE.IcosahedronGeometry(1.12, 1)
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xe07a3c,
      metalness: 0.78,
      roughness: 0.22,
      flatShading: true,
      emissive: 0x3b1808,
      emissiveIntensity: 0.6,
    })
    const coreMesh = new THREE.Mesh(coreGeo, coreMat)
    rig.add(coreMesh)

    // 2. Outer geodesic wireframe shell
    const cageGeo = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.62, 1))
    const cageMat = new THREE.LineBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.42,
    })
    const cageMesh = new THREE.LineSegments(cageGeo, cageMat)
    rig.add(cageMesh)

    // 3. Precision gyroscope torus rings
    const ring1Geo = new THREE.TorusGeometry(2.15, 0.028, 16, 96)
    const ring1Mat = new THREE.MeshStandardMaterial({
      color: 0xf4a261,
      metalness: 0.88,
      roughness: 0.18,
    })
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat)
    ring1.rotation.set(Math.PI / 3.2, Math.PI / 6, 0)
    rig.add(ring1)

    const ring2Geo = new THREE.TorusGeometry(2.48, 0.02, 14, 96)
    const ring2Mat = new THREE.MeshStandardMaterial({
      color: 0x8c96a8,
      metalness: 0.82,
      roughness: 0.28,
    })
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat)
    ring2.rotation.set(-Math.PI / 2.6, Math.PI / 4, 0)
    rig.add(ring2)

    // 4. Orbiting polyhedral nodes (representing PDFs, Retriever, Grader, Memory)
    const orbitGroup = new THREE.Group()
    rig.add(orbitGroup)
    const nodeColors = [0x2dd4bf, 0xf4a261, 0xe76f51, 0xf3efe6]
    const nodeGeo = new THREE.OctahedronGeometry(0.14, 0)
    const orbitNodes = nodeColors.map((hex, i) => {
      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        metalness: 0.6,
        roughness: 0.2,
        emissive: hex,
        emissiveIntensity: 0.35,
      })
      const mesh = new THREE.Mesh(nodeGeo, mat)
      const angle = (i / nodeColors.length) * Math.PI * 2
      mesh.userData = { angle, radius: 2.15 + (i % 2) * 0.33, speed: 0.45 + i * 0.08, yAmp: 0.45 }
      orbitGroup.add(mesh)
      return mesh
    })

    // 5. Spatial particle field
    const particleCount = 180
    const positions = new Float32Array(particleCount * 3)
    for (let i = 0; i < particleCount; i++) {
      const r = 3.0 + Math.random() * 3.4
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta)
      positions[i * 3 + 2] = r * Math.cos(phi)
    }
    const particleGeo = new THREE.BufferGeometry()
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const particleMat = new THREE.PointsMaterial({
      color: 0xf3efe6,
      size: 0.032,
      transparent: true,
      opacity: 0.45,
    })
    const particles = new THREE.Points(particleGeo, particleMat)
    scene.add(particles)

    // Pointer drag & parallax state
    let isDragging = false
    let prevX = 0
    let prevY = 0
    let targetRotX = 0.15
    let targetRotY = 0.3
    let pointerX = 0
    let pointerY = 0

    const onPointerDown = (e) => {
      isDragging = true
      prevX = e.clientX
      prevY = e.clientY
    }
    const onPointerUp = () => { isDragging = false }
    const onPointerMove = (e) => {
      const rect = container.getBoundingClientRect()
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2
      if (isDragging) {
        targetRotY += (e.clientX - prevX) * 0.01
        targetRotX += (e.clientY - prevY) * 0.01
        prevX = e.clientX
        prevY = e.clientY
      }
    }

    container.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointermove', onPointerMove)

    const onResize = () => {
      if (!container) return
      const w = container.clientWidth || 480
      const h = container.clientHeight || 480
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', onResize)

    let frameId
    const clock = new THREE.Clock()

    const animate = () => {
      const t = clock.getElapsedTime()

      if (!isDragging) {
        targetRotY += 0.0035
      }

      rig.rotation.y += (targetRotY + pointerX * 0.25 - rig.rotation.y) * 0.06
      rig.rotation.x += (targetRotX + pointerY * 0.18 - rig.rotation.x) * 0.06

      coreMesh.rotation.y = t * 0.35
      coreMesh.rotation.z = t * 0.18
      cageMesh.rotation.y = -t * 0.22
      cageMesh.rotation.x = Math.sin(t * 0.4) * 0.2

      ring1.rotation.z = t * 0.25
      ring2.rotation.z = -t * 0.2

      orbitNodes.forEach((node) => {
        const { angle, radius, speed, yAmp } = node.userData
        const a = angle + t * speed
        node.position.set(
          Math.cos(a) * radius,
          Math.sin(a * 1.5) * yAmp,
          Math.sin(a) * radius,
        )
        node.rotation.y = t * 1.4
        node.rotation.x = t * 0.9
      })

      particles.rotation.y = t * 0.04

      renderer.render(scene, camera)
      frameId = requestAnimationFrame(animate)
    }
    animate()

    return () => {
      cancelAnimationFrame(frameId)
      container.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('resize', onResize)
      coreGeo.dispose()
      coreMat.dispose()
      cageGeo.dispose()
      cageMat.dispose()
      ring1Geo.dispose()
      ring1Mat.dispose()
      ring2Geo.dispose()
      ring2Mat.dispose()
      nodeGeo.dispose()
      orbitNodes.forEach((n) => n.material.dispose())
      particleGeo.dispose()
      particleMat.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  return <div ref={mountRef} className="neural-core-3d" title="Drag to rotate 3D core" />
}
