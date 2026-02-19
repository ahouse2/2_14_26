import * as React from "react"
import { Canvas, useFrame } from "@react-three/fiber"
import { OrbitControls, Sphere, Line, Text } from "@react-three/drei"
import * as THREE from "three"
import { motion } from "framer-motion"
import { cn } from "@/lib/utils"
import { EffectComposer, Bloom, DepthOfField } from "@react-three/postprocessing"

interface GraphNode {
  id: string
  label: string
  x: number
  y: number
  z: number
  cluster: string
  connections: string[]
  size?: number
  color?: string
  dimmed?: boolean
  active?: boolean
}

interface Graph3DSceneProps {
  nodes: GraphNode[]
  onNodeClick?: (node: GraphNode) => void
  className?: string
  cinematicMode?: boolean
  showLabels?: boolean
  edgeOpacity?: number
}

const Node: React.FC<{
  node: GraphNode
  onClick: (node: GraphNode) => void
  cinematicMode: boolean
  showLabels: boolean
}> = ({ node, onClick, cinematicMode, showLabels }) => {
  const meshRef = React.useRef<THREE.Mesh>(null)
  const [hovered, setHovered] = React.useState(false)
  
  useFrame((state) => {
    if (meshRef.current) {
      // Add subtle floating animation
      meshRef.current.position.y = node.y + Math.sin(state.clock.elapsedTime + node.x) * 0.1
      
      // Add hover effect
      if (hovered) {
        meshRef.current.scale.setScalar(1.2)
      } else {
        const pulse = cinematicMode ? 1 + Math.sin((state.clock.elapsedTime + node.z) * 1.4) * 0.04 : 1
        meshRef.current.scale.setScalar(pulse)
      }
    }
  })

  const getColor = (cluster: string) => {
    switch (cluster) {
      case 'evidence': return '#e8e8e8'
      case 'person': return '#cfcfcf'
      case 'document': return '#ffffff'
      default: return '#d8d8d8'
    }
  }

  const color = node.color ?? getColor(node.cluster)
  const baseSize = node.size ?? 0.2
  const dimmed = Boolean(node.dimmed) && !hovered && !node.active

  return (
    <group position={[node.x, node.y, node.z]}>
      <Sphere
        ref={meshRef}
        args={[baseSize, 32, 32]}
        onClick={() => onClick(node)}
        onPointerOver={() => {
          document.body.style.cursor = 'pointer'
          setHovered(true)
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto'
          setHovered(false)
        }}
      >
        <meshStandardMaterial 
          color={color}
          emissive={color}
          emissiveIntensity={node.active ? 0.7 : hovered ? 0.5 : 0.2}
          roughness={0.5}
          metalness={0.8}
          transparent
          opacity={dimmed ? 0.35 : 0.95}
        />
      </Sphere>
      {showLabels && (
        <Text
          position={[0, baseSize + 0.25, 0]}
          fontSize={0.15}
          maxWidth={2}
          lineHeight={1}
          letterSpacing={0.02}
          textAlign="center"
          color={dimmed ? "#6f7584" : "#ececf0"}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.01}
          outlineColor="#000000"
        >
          {node.label}
        </Text>
      )}
      
      {/* Glow effect when hovered */}
      {(hovered || node.active) && (
        <Sphere args={[baseSize + 0.05, 32, 32]}>
          <meshBasicMaterial 
            color={color}
            transparent={true}
            opacity={0.3}
          />
        </Sphere>
      )}
    </group>
  )
}

const Connection: React.FC<{
  start: GraphNode
  end: GraphNode
  edgeOpacity: number
}> = ({ start, end, edgeOpacity }) => {
  const points = React.useMemo(() => [
    new THREE.Vector3(start.x, start.y, start.z),
    new THREE.Vector3(end.x, end.y, end.z)
  ], [start, end])

  return (
    <Line
      points={points}
      color="#383b44"
      lineWidth={1.5}
      transparent={true}
      opacity={edgeOpacity}
    />
  )
}

const Graph3DScene: React.FC<Graph3DSceneProps> = ({ 
  nodes, 
  onNodeClick = () => {},
  className,
  cinematicMode = true,
  showLabels = true,
  edgeOpacity = 0.68,
}) => {
  // Create connections between nodes
  const connections = React.useMemo(() => {
    const connections: { start: GraphNode; end: GraphNode }[] = []
    const visited = new Set<string>()
    nodes.forEach(node => {
      node.connections.forEach(connectionId => {
        const connectedNode = nodes.find(n => n.id === connectionId)
        const key = [node.id, connectionId].sort().join("::")
        if (connectedNode && !visited.has(key)) {
          visited.add(key)
          connections.push({ start: node, end: connectedNode })
        }
      })
    })
    return connections
  }, [nodes])

  return (
    <motion.div 
      className={cn("w-full h-full rounded-xl overflow-hidden", className)}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5 }}
    >
      <Canvas
        camera={{ position: [0, 0, 5], fov: 75 }}
        className="bg-background-canvas"
        dpr={[1, 1.5]}
      >
        <ambientLight intensity={0.5} />
        <pointLight position={[10, 10, 10]} intensity={0.86} color="#f2f2f2" />
        <pointLight position={[-10, -10, -10]} intensity={0.76} color="#b8b8b8" />
        {cinematicMode && <fog attach="fog" args={["#070b12", 6, 16]} />}
        
        {/* Visual effects */}
        <EffectComposer>
          <Bloom 
            intensity={cinematicMode ? 0.56 : 0.36} 
            luminanceThreshold={0.2} 
            luminanceSmoothing={0.9} 
            height={300}
          />
          <DepthOfField 
            focusDistance={0} 
            focalLength={cinematicMode ? 0.24 : 0.18} 
            bokehScale={cinematicMode ? 2.4 : 1.8} 
            height={480}
          />
        </EffectComposer>
        
        {/* Render connections first so they appear behind nodes */}
        {connections.map((conn, index) => (
          <Connection key={index} start={conn.start} end={conn.end} edgeOpacity={edgeOpacity} />
        ))}
        
        {/* Render nodes */}
        {nodes.map(node => (
          <Node 
            key={node.id} 
            node={node} 
            onClick={onNodeClick} 
            cinematicMode={cinematicMode}
            showLabels={showLabels}
          />
        ))}
        
        <OrbitControls 
          enablePan={true}
          enableZoom={true}
          enableRotate={true}
          autoRotate={cinematicMode}
          autoRotateSpeed={0.22}
        />
      </Canvas>
    </motion.div>
  )
}

export { Graph3DScene }
