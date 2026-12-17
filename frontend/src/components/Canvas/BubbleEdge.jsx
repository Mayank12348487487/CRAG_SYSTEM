import { getSmoothStepPath } from 'reactflow'

export default function BubbleEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
}) {
  const [edgePath] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetPosition,
    targetX,
    targetY,
  })

  return (
    <>
      <path
        id={id}
        style={{ ...style, fill: 'none' }}
        className="react-flow__edge-path"
        d={edgePath}
        markerEnd={markerEnd}
      />

      <circle r="3.2" fill="#e07a3c" style={{ filter: 'drop-shadow(0 0 6px #e07a3c)' }}>
        <animateMotion dur="2.4s" repeatCount="indefinite" path={edgePath} begin="0s" />
      </circle>
      <circle r="2.6" fill="#2dd4bf" style={{ filter: 'drop-shadow(0 0 5px #2dd4bf)' }}>
        <animateMotion dur="2.4s" repeatCount="indefinite" path={edgePath} begin="1.2s" />
      </circle>
    </>
  )
}
